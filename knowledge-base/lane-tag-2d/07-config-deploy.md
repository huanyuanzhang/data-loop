# 07 — 配置与部署（lane-tag-2d）

> 路径约定见 [AGENT.md](AGENT.md)。权威来源：`DEPLOY.md`（部署）、`T/app.py main`（L1677，启动参数）、`T/nnmap_adapter.py`（BOS 凭证）。敏感值一律占位符。

## 1. 环境要求

| 项 | 要求 | 证据 |
|---|---|---|
| OS | Linux / macOS | DEPLOY.md §1 |
| Python | ≥ 3.10 | DEPLOY.md §1 |
| 磁盘 | 单数据集数 GB（BEV 全图 + clips） | DEPLOY.md §1 |
| 网络 | 可访问百度 BOS | DEPLOY.md §1 |
| 外部命令 | ffmpeg（仅批量视频质检需要） | batch_visualize_gt.py |

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python3 -c "import cv2, numpy, scipy; from baidubce.services.bos.bos_client import BosClient; print('ok')"
```

历史部署环境（文档记载，供溯源）：gpu04 服务器 micromamba 环境 `wfc`（AGENTS.md/README）；离线批量脚本默认 `PYTHON_BIN` 指向 seaweedfs 挂载的 torch 环境（run_gen_clip_batch.sh，可用环境变量覆盖）。

## 2. 环境变量（BOS 凭证，唯一敏感配置）

| 变量 | 说明 | 默认 |
|---|---|---|
| `BOS_AK` | BOS Access Key | 无（必填，缺失提交任务即报「BOS_AK 和 BOS_SK 环境变量未配置」） |
| `BOS_SK` | BOS Secret Key | 无（必填） |
| `BOS_ENDPOINT` | BOS 服务地址 | `bj.bcebos.com` |

读取点：`T/nnmap_adapter.py _create_bos_client`（L151）；`utils/down_bos.py` 同款。**仓库代码与 yaml 中无硬编码密钥**；DEPLOY.md 建议写入启动脚本或 systemd `Environment=`，不要提交代码库。

```bash
export BOS_AK="<占位符>" BOS_SK="<占位符>" BOS_ENDPOINT="bj.bcebos.com"
```

## 3. 启动参数（`T/app.py main` L1677）

| 参数 | 默认 | 说明 |
|---|---|---|
| `--host` | 127.0.0.1 | 多人访问需 0.0.0.0 |
| `--port` | 8765 | 历史文档常用 8767 |
| `--dataset-root` | 无 | 启动预加载数据集（含 clips_manifest.json 或其父目录） |
| `--work-dir` | `<cwd>/pipeline_workspace` | 下载/生成产物 + .pipeline/.upload 任务目录 |
| `--calib-dir` | `<项目根>/calib` | 标定根（含 car_configs/） |
| `--workers` | 8 | pipeline 最大并行任务数 |
| `--viewer-workers` | 0（=min(8,CPU)） | viewer 帧渲染并行数 |

注意：`PipelineManager` 构造时若未传 calib_dir，回退 `<项目根父目录>/send_label_4_collect/calib`（`T/pipeline.py` L127-129，历史工程布局残留）；app.py 总是显式传入，正常部署不触发。

启动成功输出：`Lane label tool: http://<host>:<port>` + Dataset root / Pipeline work dir / Calib dir / Max workers。

## 4. 部署方式（DEPLOY.md）

### 4.1 前台/简易后台

```bash
cd /path/to/lane-tag-2d
export BOS_AK="<占位符>" BOS_SK="<占位符>" BOS_ENDPOINT="bj.bcebos.com"
python3 lane_label_tool/app.py --host 0.0.0.0 --port 8765 \
  --work-dir ./pipeline_workspace --calib-dir ./calib --workers 8
# 简易后台
nohup python3 lane_label_tool/app.py --host 0.0.0.0 --port 8765 > app.log 2>&1 &
```

### 4.2 systemd 常驻（DEPLOY.md §4.2）

```ini
[Unit]
Description=Lane Tag 3D annotation service
After=network.target

[Service]
Type=simple
User=<部署用户>
WorkingDirectory=/path/to/lane-tag-2d
Environment=BOS_AK=<占位符>
Environment=BOS_SK=<占位符>
Environment=BOS_ENDPOINT=bj.bcebos.com
ExecStart=/path/to/python lane_label_tool/app.py --host 0.0.0.0 --port 8765 --work-dir ./pipeline_workspace --workers 8
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

`sudo systemctl daemon-reload && sudo systemctl enable --now lane-tag-3d`。

### 4.3 部署约束

- `calib/` 必须随工程部署（投影预览依赖；缺失报 `front_wide_camera projection unavailable`）。
- 运行用户对 `prepared/<数据集>/clips_200x100/clip_*/` 及 `*_lanes.json` 必须有**写权限**（保存只写真实数据目录，无 overlay）。
- 服务重启：running 的 pipeline/upload/viewer 任务置 error，可重新提交；不跨进程恢复。
- 热更新：前端刷新即可（Ctrl+F5）；后端改动必须重启。
- 停止：前台 Ctrl+C；后台 `ss -ltnp | grep :8765` 找 PID kill。

### 4.4 部署验证清单（DEPLOY.md §7）

1. `python3 -m py_compile lane_label_tool/app.py lane_label_tool/pipeline.py lane_label_tool/nnmap_adapter.py`
2. `curl -s http://127.0.0.1:8765/api/manifest` 返回 JSON
3. 浏览器 `/pipeline` 与 `/` 正常渲染
4. 提交小数据集任务，下载进度推进（AK/SK 错误立即校验失败）
5. 标注页投影预览不报 projection unavailable（calib/ 与数据集 calibration/ 就位）
6. clip 目录写权限验证（保存成功）

## 5. pipeline_workspace 用途（W）

默认数据工作目录（`--work-dir` 可改），**运行时数据非源码**：

```
pipeline_workspace/
├── prepared/<数据集名>/        # pipeline 产物：BOS 下载子目录 + 两套 *_bev 全图 + clips_200x100
│                               #（DEPLOY.md 约定；当前仓库快照中数据直接落在 W 根下，见下）
├── .pipeline/                  # tasks.json + <task_id>.log（PipelineManager）
├── .upload/                    # tasks.json + <task_id>.log（UploadManager）
├── 0827_1m/                    # 样例数据集（frames/多相机/ins_data/localization_bev/clips_200x100/meta.json/tags.json）
├── collect-E2507_2809-20260716162030-20260716162100/   # 样例 collect 数据集
├── down_origin/                # utils/down_bos.py 下载样例（新布局：ins_data_bev/localization_bev）
├── GT_HDMAP_V4/                # 单帧真值样例（下游格式，viewer_ego 回放数据源）
└── lane_data.zip               # 数据打包样例
```

- `get_prepared_root`（`T/pipeline.py` L364）：`W/prepared/{BOS 路径末级名}`；目录存在即缓存命中判定入口（`local_dataset_mode`）。
- 上传排除目录：`viewer_frames/`、`cache/`（`T/upload.py` L49）。
- `utils/lane_label_tool/down_origin/`：down_bos 默认输出目录的历史残留。

## 6. 批处理脚本配置（离线服务器）

| 脚本 | 关键环境变量 | 默认 |
|---|---|---|
| run_gen_clip_batch.sh | PYTHON_BIN / WORKERS / DATASET_FILTER / MAX_DATASETS | 历史 torch 环境路径 / 8 / 空 / 0 |
| run_gt_visualize_batch.sh | PARALLEL / WORKERS / FPS / CRF / KEEP_PNGS / CLIPS_SUBDIR / FORCE | 4 / 4 / 10 / 25 / 0 / clips_200x100 / 0 |
| run_merge_visualize_batch.sh | VIEW_STEM / CLIPS_SUBDIR / PYTHON_BIN / FORCE | mapillary_bev / clips_200x100 / python3 / 0 |

成功/失败日志文件实现断点续跑（grep -Fqx 去重）；`--force` 忽略成功记录。使用说明见同名 .md。

## 7. 常见问题（DEPLOY.md §8 + 代码校验）

| 现象 | 原因与处理 |
|---|---|
| 提交报 BOS_AK/SK 未配置 | 服务进程未继承环境变量；systemd 加 Environment=，nohup 先 export |
| BOS 目录校验失败 / 下载 0 文件 | AK/SK 无权限、endpoint 与 bucket 区域不符、路径拼写错误 |
| 端口占用 | `ss -ltnp \| grep :8765`，或换 --port |
| 标注保存失败 | clip 目录/文件写权限；挂载盘拒绝临时文件时代码已回退直写（app.py L165） |
| 数据集迁移后加载失败 | manifest root 失效自动回退 clips 父目录（app.py L453）；仍失败重新切分 |
| 任务中断重跑 | 重新提交同一 BOS 路径（注意：当前代码每次删旧重下重切，见下） |
| merge 后车道线断裂 | 放宽 --min-overlap-meters / --point-distance-meters / --direction-cosine-threshold |
| 投影预览报 unavailable | calib/ 或数据集 calibration/hardware_config.json 缺失、无 front_wide_camera 条目 |

> ⚠️ **文档与代码差异**：DEPLOY.md 称「prepared 具有缓存语义，重复提交跳过下载」，但当前 `T/pipeline.py _step_download`（L401-408）会无条件删除 `_BOS_DATA_SUBDIRS` 全部旧目录（含 clips_200x100、GT_HDMAP_V3）再重新下载切分。`download_dataset_from_bos` 内部虽有同大小跳过逻辑，实际因先删目录而不生效。重跑前注意备份已有标注。