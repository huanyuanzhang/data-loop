# 01 — 项目总览（gt_push_prehandle）

> 路径约定见 [AGENT.md](AGENT.md)（P=项目根，C=common/，T=three_d_fusion/，L=lane_bev_2d/，A=avm/）。

## 1. 定位与职责

gt_push_prehandle 是数据闭环中的**真值（Ground Truth, GT）推送预处理算法组件**。标注工具产出的真值（3D 目标框 / 2D 车道线地图）与原始采集 clip 在时间戳、坐标系、文件格式上并不一致，本组件负责：

1. **对齐**：GT 按帧时间戳精确绑定、定位数据最近邻匹配并删除未匹配项。
2. **清洗**：删除不完整帧（`complete=false` / 无 GT / 缺传感器）、去重传感器引用、回收孤儿文件。
3. **标准化**：frames JSON 迁移到 v2、标定转 `meta.json`、PCD 统一到自车（ego）坐标系、PNG→JPG、生成预览 MP4。
4. **推送**：处理后的 clip 推到训练数据 BOS 桶；统计信息 `{clip_name}.json` 推回源桶供看板/后置消费。
5. **交付**：后置扫描统计 JSON，产出交付报告 CSV 与 scene 统计 JSON。

它**不是常驻服务**，而是一次性批处理算法：以 pipeline-platform 组件形式被调度运行，或本地 CLI 运行。

## 2. 三段流水线

| 阶段 | 入口 | 输入 | 输出 | 平台组件 |
|---|---|---|---|---|
| 前置 preprocess | `C/preprocess.py:run_preprocess`(L433) / `P/run.py:run_preprocess`(L34) | CSV + 标签 JSON | tasks 列表 + check_info 丢弃行 | `P/preprocess_component.py:GtPushPreprocessComponent` |
| 解析 parse | `C/runner.py:run_pipeline`(L619) → `process_one_clip`(L743) | tasks（或 CSV 直连） | 逐 clip 13 步处理 + 推送 + `{clip_name}.json` | `P/component.py:GtPushPipelineComponent` |
| 后置 postprocess | `P/postprocess_component.py:_run_postprocess`(L937) | BOS 扫描 `gt_push_info/parse/{date}/` | 交付报告 CSV + scene JSON | `P/postprocess_component.py:GtPushPostprocessComponent` |

解析阶段 13 步（Step 0–13.5）详见 [05-business-flows.md](05-business-flows.md) 流 2。

## 3. 目录与模块结构

```
P/
├── 包根入口（8 .py）：__init__ / base / registry / run / test_run
│                     + preprocess_component / component / postprocess_component
├── common/（C，19 .py）：公共编排与工具层
├── three_d_fusion/（T，4 .py）：3D 融合业务模块
├── lane_bev_2d/（L，6 .py + util/1）：车道线 BEV 业务模块
├── avm/（A，4 .py）：全景环视业务模块（frames_updater 独立副本）
└── calib/：ROS 标定包 + car_configs/{vehicle_id}/（105 车型 hardware_config.json|.prototxt 兜底）
```

- 全项目 **42 个 .py**，约 1.5 万行；核心编排 `C/runner.py` 1516 行、`P/test_run.py` 783 行、`P/postprocess_component.py` 约 1200 行。
- 业务模块结构统一：`__init__.py`（`@register` 注册）+ `config.py`（dataclass 配置）+ `converter.py`（`convert_one_clip` + Module 类）；3df/avm 另有 `frames_updater.py`，lane 另有 `clip_splitter.py`/`map_gt_per_frame.py`/`pose.py`。
- `calib/` 是**非 Python** 资产：`CMakeLists.txt`/`package.xml`/`README.md` 表明它原是一个 ROS 包；`car_configs/` 下 105 个车型目录各含 `hardware_config.json` 与 `.prototxt`，作为 clip 包内无标定时的兜底源（`C/calib_converter.py:ensure_meta_json` L215）。

### 公共层（C）职责速查

| 文件 | 职责 |
|---|---|
| `runner.py` | 通用编排：run_pipeline 逐 task 路由 + process_one_clip 13 步 + 帧清洗 helper（_prune_*/_dedup_*/_cleanup_*） |
| `preprocess.py` | 前置：CSV 加载、标签匹配、四规则校验去重、build_tasks |
| `base_config.py` | BosCredential（env 兜底）+ BaseConfig + apply_project（按项目填推送目录/凭证） |
| `project_config.py` | PROJECT_PUSH_CONFIG 集中映射表 + render_template（{date}/{module_name}）+ resolve_push_config |
| `pusher.py` | 幂等校验 / 完整性校验 / clip 推送 / 统计 JSON 上传 / GT 回传源桶 |
| `clip_downloader.py` | clip 下载（zip 优先/avm 例外）/ 解压 / lane 定位下载 / GT 覆盖下载 |
| `calib_converter.py` | hardware_config→meta.json 转换 + ego 系判定 + 标定兜底 |
| `loc_handler.py` | db3/ebag 定位解析→localization JSON + 帧对齐删除 |
| `pcd_reader.py` | PCD 读写（pypcd4 优先 numpy 兜底）+ lidar→ego 坐标变换 |
| `video_maker.py` | 点云投影+BEV 预览视频（无标定降级相机宫格） |
| `image_converter.py` | PNG→JPG + frames JSON 引用更新 |
| `bos_utils.py` | BOS 客户端/列举/上传/下载 + 限流指数退避重试 |
| `csv_loader.py` / `tag_loader.py` | CSV 加载（7 必填列）/ 标签 JSON→tags.json |
| `clip_layout.py` | resolve_data_root（深度≤3 找 frames/ 或 *_lidar 定位数据根） |
| `lidar_frame_detect.py` | 填充点启发式判定点云在 ego 还是 lidar 系 |
| `msg_defs.py` / `ebag_reader.py` / `ebag_parser.py` | 20 个 .msg 定义 / 纯 Python ROS bag v2.1 容器 / protobuf 动态消息类 |

## 4. 技术栈与依赖

`P/requirements.txt`（7 项，无版本上限除 protobuf）：

| 依赖 | 用途 |
|---|---|
| `bce-python-sdk>=0.9.0` | 百度 BOS 对象存储客户端 |
| `numpy` | 点云/坐标矩阵/轨迹数值计算 |
| `opencv-python` | PNG→JPG、BEV warp、视频编码（mp4v→XVID 兜底） |
| `protobuf>=3.20.0` | ebag 定位消息动态解析（FileDescriptorSet） |
| `pypcd4` | PCD 点云读写（优先；不可用时 numpy 手工解析兜底） |
| `scipy` | `Rotation.from_euler("ZYX")` 构造 lidar→ego / global2ego 旋转矩阵 |
| `rosbags` | db3（ROS2 bag）CDR 反序列化定位消息 |

- **无 setup.py / pyproject.toml**：不是可安装包，靠把包父目录加入 `sys.path` 导入（`P/component.py:_ensure_repo_on_path` L59）。
- **平台 SDK 可选**：`from pipeline_sdk.component import PipelineComponent`，ImportError 时回退空基类（三个组件文件均有 fallback），本地无平台也能跑。
- **Ray 可选**：解析组件 `import ray` 失败降级串行（`P/component.py:_run_job_with_ray_works` L462）。
- Python 版本：代码用 `from __future__ import annotations`、`int | None` 等语法，需 **Python 3.10+**。

## 5. 三种运行方式

### 5.1 平台组件（生产）

三组件注册到 pipeline-platform（`entry_script` + `class_name`，对应平台 `PipelineComponentVersion.entry_class_name`）：

| 组件 | entry_script | class_name |
|---|---|---|
| 前置 | `preprocess_component.py` | `GtPushPreprocessComponent` |
| 解析 | `component.py` | `GtPushPipelineComponent` |
| 后置 | `postprocess_component.py` | `GtPushPostprocessComponent` |

每个组件另有 Launcher/Worker 变体支持平台 fan-out 分片调度（见 [04-api.md](04-api.md)§3）。典型编排：前置 → 解析（fan-out 多 job）→ 后置。

### 5.2 本地 CLI（`P/test_run.py`）

```bash
# 前置：CSV+标签→tasks
python test_run.py --preprocess --csv input.csv --tag-file tags.json -o tasks.json
# 解析：tasks 驱动
python test_run.py --tasks tasks.json --project three_d_fusion
# 一键快速测试（默认跳过 Step 3/11/13，需自备测试 CSV/tag）
python test_run.py --quick-test
# db3 本地解析（纯本地不涉 BOS）
python test_run.py --db3 xxx.db3 --clip-name my_clip
# 列出已注册模块
python test_run.py --list
```

五种模式与全 flag 见 [04-api.md](04-api.md)§4。注意：`--quick-test` 默认引用的 `20260817_test_list.csv` / `tag_20260817_test.json` **未随仓库提供**，需用户自备（`P/test_run.py` L542-545）。

### 5.3 函数式 API（`P/run.py`）

```python
from gt_push_prehandle.run import run_preprocess, run_module
from gt_push_prehandle.common.base_config import BaseConfig, BosCredential

tasks, check_info = run_preprocess(csv_path="input.csv", tag_file="tags.json")
base = BaseConfig(src=BosCredential(), dst=BosCredential(), project="three_d_fusion")
results = run_module("three_d_fusion", base_config=base, tasks=tasks)
```

详见 [04-api.md](04-api.md)§1。

## 6. 与既有文档的关系

项目内 `P/功能说明.md` 是人写功能说明，已吸收进本知识库，但**与代码存在多处出入**（Step 编号、msg 计数、lane GT 下载、CLI bug 等），一律以代码为准，差异清单见 [07-config-deploy.md](07-config-deploy.md)§7。