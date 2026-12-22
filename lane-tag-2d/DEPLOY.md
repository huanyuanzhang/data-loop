# lane_tag_3d 部署文档

本工程是车道线标注全链路工具：**BOS 数据下载 → BEV 全图生成 → clip 切分 → Web 标注 → clip 融合 → 单帧真值生成**。核心服务为 `lane_label_tool/app.py`（单进程同时提供 Pipeline 管理页与标注页），其余脚本为独立 CLI 工具。

---

## 1. 环境要求

| 项目 | 要求 |
|------|------|
| 操作系统 | Linux / macOS |
| Python | ≥ 3.10 |
| 磁盘 | 按数据集规模预留（BEV 全图 + clips，单数据集通常数 GB） |
| 网络 | 可访问 BOS（百度对象存储） |

安装依赖（项目根目录）：

```bash
cd /path/to/lane_tag_3d
python3 -m venv .venv          # 或使用已有 conda/micromamba 环境
source .venv/bin/activate
pip install -r requirements.txt
```

`requirements.txt` 关键依赖：`numpy`、`opencv-python`、`scipy`、`bce-python-sdk`（BOS SDK）、`rosbags`、`apsw`、`pyproj`、`matplotlib` 等。

验证环境：

```bash
python3 -c "import cv2, numpy, scipy; from baidubce.services.bos.bos_client import BosClient; print('ok')"
```

---

## 2. 环境变量（BOS 凭证）

Pipeline 下载功能依赖以下环境变量（缺失时提交任务会报 `BOS_AK 和 BOS_SK 环境变量未配置`）：

| 变量 | 说明 | 默认值 |
|------|------|--------|
| `BOS_AK` | BOS Access Key | 无（必填） |
| `BOS_SK` | BOS Secret Key | 无（必填） |
| `BOS_ENDPOINT` | BOS 服务地址 | `bj.bcebos.com` |

```bash
export BOS_AK="xxxxxxxx"
export BOS_SK="xxxxxxxx"
export BOS_ENDPOINT="bj.bcebos.com"
```

> 建议写入启动脚本或 systemd unit 的 `Environment=`，不要提交到代码库。

---

## 3. 目录结构约定

```text
lane_tag_3d/
├── lane_label_tool/           # Web 服务（app.py + pipeline.py + 前端 static/）
├── gen_clip.py                # clip 切分（被 pipeline 复用，也可独立运行）
├── bev_mapping.py             # BEV 建图核心
├── merge_clip_2.py            # 标注融合（推荐）/ merge_clip.py（旧版）
├── generate_map_gt.py         # GT_HDMAP_V3 单帧真值生成
├── prepare_data.py 风格的 db3 提取工具位于 lane_label_tool/prepare_data.py
├── calib/
│   └── car_configs/<车辆ID>/  # 各车标定（hardware_config.json 等）
├── requirements.txt
└── pipeline_workspace/        # 默认工作目录（--work-dir 可改）
    ├── prepared/<数据集名>/   # BOS 下载落地 + BEV 全图 + clips_200x100
    └── .pipeline/             # 任务状态 tasks.json 与任务日志 <task_id>.log
```

- `calib/` 必须随工程部署，服务启动时默认取 `<项目根>/calib`，可用 `--calib-dir` 覆盖。
- `pipeline_workspace/prepared/` 具有缓存语义：同一 BOS 路径重复提交会跳过下载、直接复用本地数据。

---

## 4. 启动主服务

```bash
cd /path/to/lane_tag_3d
export BOS_AK="..." BOS_SK="..." BOS_ENDPOINT="bj.bcebos.com"

python3 lane_label_tool/app.py \
  --host 0.0.0.0 \
  --port 8765 \
  --work-dir ./pipeline_workspace \
  --calib-dir ./calib \
  --workers 8
```

参数说明：

| 参数 | 默认值 | 说明 |
|------|--------|------|
| `--host` | `127.0.0.1` | 监听地址；多人访问需 `0.0.0.0` |
| `--port` | `8765` | 监听端口 |
| `--dataset-root` | 无 | 启动时预加载的默认数据集目录（含 `clips_manifest.json` 或其父目录） |
| `--work-dir` | `<cwd>/pipeline_workspace` | 下载/生成产物工作目录 |
| `--calib-dir` | `<项目根>/calib` | 标定根目录（含 `car_configs/`） |
| `--workers` | `8` | Pipeline 最大并行任务数 |

启动成功输出示例：

```text
Lane label tool: http://0.0.0.0:8765
Dataset root: <unset>
Pipeline work dir: .../pipeline_workspace
Calib dir: .../calib
Max workers: 8
```

### 4.1 页面入口

| 页面 | 地址 | 用途 |
|------|------|------|
| Pipeline 管理 | `http://<IP>:<port>/pipeline` | 提交 BOS 下载+切 clip 任务、查看进度/日志、取消 |
| 标注工具 | `http://<IP>:<port>/` | clip 标注；任务完成后点「标注」按钮会自动带 `?root=<数据集路径>` 跳转并加载 |

### 4.2 后台常驻部署（systemd 示例）

`/etc/systemd/system/lane-tag-3d.service`：

```ini
[Unit]
Description=Lane Tag 3D annotation service
After=network.target

[Service]
Type=simple
User=<部署用户>
WorkingDirectory=/path/to/lane_tag_3d
Environment=BOS_AK=xxxxxxxx
Environment=BOS_SK=xxxxxxxx
Environment=BOS_ENDPOINT=bj.bcebos.com
ExecStart=/path/to/python lane_label_tool/app.py --host 0.0.0.0 --port 8765 --work-dir ./pipeline_workspace --workers 8
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now lane-tag-3d
```

简易方式（无 systemd）：

```bash
nohup python3 lane_label_tool/app.py --host 0.0.0.0 --port 8765 > app.log 2>&1 &
```

> 注意：服务重启后，处于 running 状态的历史任务会被标记为 error（可重新提交，本地已缓存数据不会重复下载）。

---

## 5. Pipeline 使用流程

1. 打开 `/pipeline`，在输入框填入 BOS 目录路径（支持批量，每行一个）：
   `bos:/<bucket>/path/to/<数据集名>/`
2. 服务自动探测 BOS 一级子目录，判定两种情况：
   - **情况 1**（BOS 已含 `localization_bev` / `localization_v2_bev`）：下载
     `calibration / front_wide_camera / localization_bev / localization_v2_bev / localization / localization_v2 / frames`，直接切 clip；
   - **情况 2**（仅原始数据）：额外下载 `front_long_lidar`，先本地生成两套 BEV 全图，再切 clip。
3. 切分产物位于 `pipeline_workspace/prepared/<数据集名>/clips_200x100/`，每个 clip 目录含两套
   `{localization,localization_v2}_bev.png` 与对应 `_lanes.json`。
4. 任务完成后点击「标注」按钮，跳转标注页并自动加载该数据集。

任务状态与日志：

- 状态文件：`<work-dir>/.pipeline/tasks.json`
- 单任务日志：`<work-dir>/.pipeline/<task_id>.log`（页面「日志」按钮同内容）

---

## 6. 独立 CLI 工具（可选部署）

以下脚本不依赖 Web 服务，可在同一 Python 环境直接运行（详细参数见 `readme.md`）：

```bash
# 本地已有数据集直接切 clip
python3 gen_clip.py --root /path/to/dataset --outdir /path/to/dataset/clips_200x100 \
  --pose-source localization --workers 8

# db3 提取为 prepared 目录结构
python3 lane_label_tool/prepare_data.py --input bag.db3 --output ./prepared

# 标注融合
python3 merge_clip_2.py --clips-dir /path/to/clips_200x100 \
  --out /path/to/clips_200x100/merged_lanes.json

# 单帧真值
python3 generate_map_gt.py --clips-dir /path/to/clips_200x100 \
  --merged-json /path/to/clips_200x100/merged_lanes.json --target both

# 批量切 clip（离线服务器）
PYTHON_BIN=/path/to/python ./run_gen_clip_batch.sh /data/root_dir
```

---

## 7. 部署验证清单

1. **依赖**：`python3 -m py_compile lane_label_tool/app.py lane_label_tool/pipeline.py lane_label_tool/nnmap_adapter.py` 通过。
2. **服务**：`curl -s http://127.0.0.1:8765/api/manifest` 返回 JSON。
3. **页面**：浏览器打开 `/pipeline` 与 `/` 均正常渲染。
4. **BOS**：提交一个小数据集任务，确认下载进度正常推进（AK/SK 错误会立即报校验失败）。
5. **标定**：标注页打开投影预览不报 `front_wide_camera projection unavailable`，说明 `calib/` 与数据集 `calibration/` 就位。
6. **写权限**：运行服务的用户对 `prepared/<数据集>/clips_200x100/clip_*/lanes.json` 及其目录有写权限，否则保存会失败。

---

## 8. 常见问题

| 现象 | 原因与处理 |
|------|-----------|
| 提交任务报 `BOS_AK 和 BOS_SK 环境变量未配置` | 服务进程未继承环境变量；systemd 需加 `Environment=`，nohup 需先 `export` |
| `BOS 目录校验失败` / 下载 0 文件 | AK/SK 无权限、endpoint 与 bucket 区域不符、路径拼写错误 |
| 端口被占用 | `ss -ltnp \| grep ':8765'` 查占用，或换 `--port` |
| 标注页保存失败 | 检查 clip 目录与 `*_lanes.json` 写权限（服务不会写其它位置） |
| 数据集目录迁移后加载失败 | manifest 内 `root` 失效时自动回退 clips 目录的父目录；仍失败则重新执行切分 |
| 任务中断后重跑 | 重新提交同一 BOS 路径即可：本地缓存命中跳过下载，clip 切分幂等重跑 |

---

## 相关文档

- `readme.md`：完整工作流与各脚本参数详解
- `lane_label_tool/README.md`：标注工具操作手册
- `车道线标注.md`：标注规范
