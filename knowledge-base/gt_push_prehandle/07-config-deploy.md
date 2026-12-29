# 07 — 配置与部署（gt_push_prehandle）

> 路径约定见 [AGENT.md](AGENT.md)。环境变量全表见 [06-data-flows.md](06-data-flows.md)§3，本文聚焦配置加载链、业务配置项、部署与已知坑。

## 1. 配置加载链

```mermaid
flowchart TB
    ENV[环境变量 BOS_AK/SK/ENDPOINT] --> CRED["BosCredential.__post_init__<br/>base_config L28"]
    CRED --> BASE["BaseConfig(src,dst,project,...)<br/>base_config L41"]
    BASE --> APPLY["apply_project L71"]
    APPLY --> RESOLVE["resolve_push_config<br/>project_config L73"]
    RESOLVE --> TABLE["PROJECT_PUSH_CONFIG L18<br/>按project取push_dir模板"]
    TABLE --> RENDER["render_template L54<br/>{date}/{module_name}替换"]
    RENDER --> FILL["填充dst_bucket/dst_prefix/dst凭证<br/>显式入参优先"]
    FILL --> PROP["dst_upload_base property L110<br/>bos:/{dst_bucket}/{dst_prefix}"]
```

1. **BosCredential**（`C/base_config.py` L22）：ak/sk/endpoint 显式传入优先，否则 `__post_init__`(L28) 读 env（BOS_AK→BOS_ACCESS_KEY_ID；BOS_SK→BOS_SECRET_ACCESS_KEY；BOS_ENDPOINT→DEFAULT_ENDPOINT）。`validate`(L33) 缺 AK/SK 报错。
2. **BaseConfig**（L41）：公共字段 dataclass。`apply_project`(L71) 按 project 调 `resolve_push_config` 填推送目录/凭证；**显式 dst_bucket/dst_prefix 优先于项目配置**；模块级 dst_ak/sk/endpoint 非空时覆盖默认 dst 账号（当前全空）。
3. **PROJECT_PUSH_CONFIG**（`C/project_config.py` L18）：集中映射表，新增项目加一行。`render_template`(L54) 渲染 `{date}`（显式 date 或今天）/`{module_name}`。`_resolve_bucket`(L68)：DST_BOS_BUCKET > BOS_BUCKET > adc-data-label-test。
4. **逐 task 重渲染**：`C/runner.py:run_pipeline`(L697-699) 每个 task 设 project/push_date 后调 apply_project；调用方显式 dst_prefix（_explicit_prefix）不被覆盖。

### BaseConfig 字段全表（`C/base_config.py` L41-69）

| 字段 | 默认 | 说明 |
|---|---|---|
| src / dst | BosCredential() | 源/目标凭证 |
| project | "" | 业务模块名 |
| dst_bucket | "" | 目标桶（显式优先于项目配置） |
| dst_prefix | "" | 目标前缀（支持 {date}，显式优先） |
| unzip_upload_base | send_label/gt_upload/{date}/{module_name} | zip 解压上传根 |
| unzip_upload_bucket | adc-data-label-test | zip 上传桶（空读 BOS_BUCKET） |
| work_dir | ./gt_push_work | 本地工作目录 |
| upload_workers | 4 | 上传并行数 |
| gt_download_workers | 8 | GT 下载并行数 |
| dry_run | False | 预览不实际下载/上传 |
| tag_file | "" | 标签文件路径 |
| push_date | "" | 推送日期（空=今天，来自 task.date） |

> `PipelineConfig = BaseConfig` 别名（L117，旧 API 兼容）。

## 2. 业务模块配置项

### ThreeDFusionConfig（`T/config.py` L11）

| 字段 | 默认 | 说明 |
|---|---|---|
| keep_pcd | False | PCD 转换后保留原 pcd（当前 PCD 不转 npy，保持原格式） |
| jpg_quality | None | png→jpg 质量 1-100（None=cv2 默认） |
| remove_png | True | 转换后删原 png |
| loc_delta_ms | 50 | 定位最近邻绑定阈值（ms） |
| gt_delta_ms | 50 | GT 阈值（ms，当前 GT 走精确匹配，此字段保留） |
| gt_subdir | GT_OBJECT_V2 | GT 子目录名 |
| video_fps | 10 | 视频帧率 |
| video_projection | True | 投影模式（无标定自动降级相机宫格） |

### AvmConfig（`A/config.py` L11）

同 ThreeDFusionConfig 但**无 keep_pcd**（AVM 恒 ego 系，无需 lidar 校验/PCD 变换）。jpg_quality=None/remove_png=True/loc_delta_ms=50/gt_delta_ms=50/gt_subdir=GT_OBJECT_V2/video_fps=10/video_projection=True。

### LaneBev2dConfig（`L/config.py` L7）

| 字段 | 默认 | 说明 |
|---|---|---|
| jpg_quality / remove_png | None / True | 同 3df |
| loc_delta_ms | 50 | 定位绑定阈值 |
| video_fps / video_projection | 10 / True | 视频 |
| forward_min_meters | 0.0 | 每帧前向范围下限 |
| forward_max_meters | 150.0 | 前向上限 |
| lateral_max_meters | 20.0 | 横向 ±20m |
| per_frame_target | "both" | lanes/curbs/both |

> lane **无 gt_delta_ms/gt_subdir/keep_pcd**（不绑定 GT 到 frames）。docstring「不下载 GT」指不参与业务转换，公共 Step 2 仍下载（见 §7 差异 5）。

## 3. 依赖与运行环境

`P/requirements.txt`（7 项）：bce-python-sdk>=0.9.0 / numpy / opencv-python / protobuf>=3.20.0 / pypcd4 / scipy / rosbags。用途见 [01-overview.md](01-overview.md)§4。

- **Python 3.10+**（`int | None`、`from __future__ import annotations`）。
- **无 setup.py/pyproject.toml**：非可安装包，靠 sys.path 注入父目录导入。
- **可选依赖降级**：pipeline_sdk 缺失→空基类；ray 缺失→串行；scipy 缺失→视频降级相机宫格/PCD 变换跳过；pypcd4 缺失→numpy 手工解析 PCD；rosbags 缺失→db3 解析跳过。

## 4. 部署（平台组件）

### 4.1 组件注册

三组件注册到 pipeline-platform 的 `PipelineComponentVersion`（`entry_script` + `class_name` = 平台 `entry_class_name`）：

| 阶段 | entry_script | class_name |
|---|---|---|
| 前置 | preprocess_component.py | GtPushPreprocessComponent |
| 解析 | component.py | GtPushPipelineComponent |
| 后置 | postprocess_component.py | GtPushPostprocessComponent |

典型编排：前置 → 解析（fan-out 多 job，Launcher 拆分 + Worker 执行）→ 后置。组件参数（ctx.input）见 [04-api.md](04-api.md)§3。

### 4.2 Ray 资源

- 解析组件每 task 一个 Ray remote，资源 `ctx.resources.worker{count,numCpus,memoryGb}`，默认 numCpus=2 / memoryGb=6（`P/component.py` L130-131）。
- job 间 ThreadPool 并行，job_workers=min(job 数, platform_worker_count)。
- Ray 不可用降级串行（`_run_job_serial` L495）。

### 4.3 脚本直接运行

三组件文件均可 `python xxx_component.py` 直接运行（`_ensure_repo_on_path`+`_ensure_package_context` 注入包上下文），自带 SimpleCtx CLI（见 04§5，注意两处 --output bug）。

### 4.4 标定兜底资产

`P/calib/car_configs/{vehicle_id}/hardware_config.json|.prototxt`（105 车型）随包部署，作为 clip 包内无标定时的兜底源（`C/calib_converter.py:ensure_meta_json` L215）。calib/ 原是 ROS 包（CMakeLists.txt/package.xml/README.md）。

## 5. 本地测试

```bash
pip install -r requirements.txt
export BOS_BUCKET=<源桶> BOS_AK=<AK> BOS_SK=<SK>       # 必填
export DST_BOS_BUCKET=<目标桶> DST_BOS_AK=<AK> DST_BOS_SK=<SK>
python test_run.py --quick-test                        # 默认跳过Step3/11/13,需自备测试CSV/tag
python test_run.py --preprocess --csv input.csv --tag-file tags.json -o tasks.json
python test_run.py --tasks tasks.json --project three_d_fusion --full
python test_run.py --db3 xxx.db3 --clip-name my_clip   # 纯本地db3解析
```

> `--quick-test` 默认 CSV/tag（20260817_test_list.csv / tag_20260817_test.json）**未随仓库提供**，需自备（test_run L542-545）。

## 6. 日志

- logging.basicConfig（test_run L596，格式 `%(asctime)s %(levelname)s %(name)s: %(message)s`）。
- 各模块 logger=logging.getLogger(__name__)；process_one_clip 内 log() 闭包带 clip_name+耗时。
- 凭证脱敏：`_mask_credential`（pusher L432 / postprocess L662 / component L436）显示前 4 后 4 中间 *。

## 7. 已知坑与差异清单（改代码/排障必读）

### 7.1 CLI bug（仅影响组件文件直接运行 + --output）

| 位置 | 问题 | 影响 |
|---|---|---|
| `P/preprocess_component.py` L477 | `f.write(result["tasks"])` 写 list | **TypeError**（应 json.dumps）；平台模式/test_run 不受影响 |
| `P/postprocess_component.py` L1177 | 引用 `result["csv_path"]`，但 _run_postprocess 返回 dict 无此 key | **KeyError**；--output 时崩溃 |

### 7.2 与 `功能说明.md` 的差异（以代码为准）

1. **Step 编号**：功能说明说 Step 5.5 重命名 label_result→GT_OBJECT_V2，代码在 **Step 4a**（runner L1019）。pusher/downloader docstring 残留旧编号：push_clip L419 打印「Step 6」、push_gt_to_src_bos L511 与 download_gt L281 提「Step 5.5」。
2. **msg 计数**：`C/msg_defs.py` header 说 20 个（实际 MSG_DEFS **20 键**），但 header 列举含 Vector3D（dict 中无此键）；`C/loc_handler.py` L35 注释说 **21 个**（过时）。以实际 20 键为准。
3. **lane GT 下载**：功能说明/lane config docstring 说「不下载 GT」，但公共 Step 2 **确实下载** clips_200x100 或全图 json（clip_downloader L265）；lane 只是不绑定 GT 到 frames、推送排除 GT_OBJECT_V2。
4. **Step 4d/4e 范围**：功能说明表说仅 three_d_fusion，代码对 **3df 和 avm 都执行**（runner L1073/L1093）。
5. **视频位置**：功能说明说 videos/ 子目录，代码输出在**数据根** {name}.mp4（video_maker L565）；verify_pushed_files 先查 videos/ 再兜底根目录。
6. **occ 模块**：PROJECT_PUSH_CONFIG 有 occ 配置（nn_data/od_gt_data/{date}/），但**无 occ 模块注册**（根 __init__ 只 import 3df/lane/avm）；用 occ 会 get_module 报错。

### 7.3 架构隐患

7. **stub 包同步**：Ray worker 不执行根 __init__.py，`P/component.py:_BUSINESS_MODULES`(L69) 需手动与根 __init__ 的 import 行同步；新增模块漏改 → Ray 上 get_module 找不到模块。
8. **avm 全局切换非线程安全**：runner L858 用 global 切换 _frames_updater，同进程并发不同 project 会污染；平台每 task 独立 Ray 进程/本地串行规避。
9. **frames_updater 副本**：avm 独立副本（改 T 不同步 A）；lane 复用 T（改 T 影响 lane）。
10. **幂等护栏同桶约束**：BOS_BUCKET 必须同时用于 check_already_pushed 查询与 push_clip_stats_info 上传，改一端必须同步另一端，否则护栏失效。
11. **GT 覆盖下载**：download_gt 先清空本地 GT 目录再下载，避免「已存在即跳过」残留旧数据；下载失败直接报错不静默用旧数据。