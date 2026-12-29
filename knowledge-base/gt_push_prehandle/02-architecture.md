# 02 — 架构（gt_push_prehandle）

> 路径约定见 [AGENT.md](AGENT.md)。行号为勘探快照，定位以函数名/类名为准。

## 1. 四层架构

```mermaid
flowchart TB
    subgraph L1[平台组件层 P/*.py]
        PRE[preprocess_component.py<br/>GtPushPreprocessComponent]
        PIPE[component.py<br/>GtPushPipelineComponent]
        POST[postprocess_component.py<br/>GtPushPostprocessComponent]
    end
    subgraph L2[编排层]
        RUN[run.py 函数式API]
        RUNNER[common/runner.py<br/>run_pipeline + process_one_clip 13步]
        PREPROC[common/preprocess.py<br/>build_tasks]
    end
    subgraph L3[公共能力层 common/]
        CFG[base_config / project_config]
        DL[clip_downloader / bos_utils]
        PUSH[pusher]
        CALIB[calib_converter / lidar_frame_detect]
        LOC[loc_handler / ebag_reader / ebag_parser / msg_defs]
        PCD[pcd_reader / image_converter / video_maker]
        LAYOUT[clip_layout / csv_loader / tag_loader]
    end
    subgraph L4[业务模块层 T/L/A]
        REG[registry.py @register]
        BASE[base.py BaseModule Protocol]
        T3[three_d_fusion]
        LN[lane_bev_2d]
        AV[avm]
    end
    SDK[pipeline_sdk.PipelineComponent<br/>ImportError→空基类fallback]
    PRE --> PREPROC
    PIPE --> RUNNER
    POST --> PUSH
    RUN --> RUNNER
    RUN --> PREPROC
    RUNNER --> DL & PUSH & CALIB & LOC & PCD & LAYOUT & CFG
    RUNNER --> REG
    REG --> T3 & LN & AV
    T3 & LN & AV -.实现.-> BASE
    PRE & PIPE & POST -.继承.-> SDK
```

- **平台组件层**：适配 pipeline-platform 的 `PipelineComponent.run(ctx)→outputs dict` 协议；负责参数解析、凭证兜底、job 拆分、Ray 提交、结果透传。三组件均含 `_ensure_repo_on_path`/`_ensure_package_context`（stub 包注入）以支持「作为脚本直接运行」和「Ray worker 远程执行」。
- **编排层**：`C/runner.py` 是真正的业务编排核心，平台组件与本地 CLI 最终都汇入 `run_pipeline`。前置 `C/preprocess.py` 独立产 tasks。
- **公共能力层**：19 个 helper 模块，纯函数/类，无业务路由逻辑。
- **业务模块层**：通过 Protocol + 注册表接入，编排层只依赖 `BaseModule` 契约，不硬编码业务。

## 2. 业务模块接入机制（Protocol + 注册表）

### 2.1 契约（`P/base.py:BaseModule`，PEP 544 `@runtime_checkable Protocol`）

| 成员 | 语义 |
|---|---|
| `name`（property） | 唯一模块名，与 CSV `project` 列 / registry key 一致 |
| `push_subdir`（property） | 推送子目录（默认=name） |
| `config_from_base(base)` | 从 BaseConfig 派生本模块 ModuleConfig（dataclass） |
| `convert(clip_dir, row, config, ctx)` | 业务转换主入口，返回 dict（status/error/业务指标） |

### 2.2 注册与查找（`P/registry.py`）

- `_REGISTRY: dict`（L24）存**类而非实例**（多实例/重入安全）。
- `@register`（L27）：按类属性 `name` 注册；重复注册不同类会 warning 覆盖。
- `get_module(name)`（L44）：查表并**实例化**返回；不存在则列出可选项 raise。
- `list_modules()`（L53）：排序返回已注册名。

### 2.3 注册触发链

```mermaid
flowchart LR
    INIT["P/__init__.py L29-31<br/>import three_d_fusion/lane_bev_2d/avm"] --> SUB["各模块 __init__.py<br/>@register class Registered(XxxModule)"]
    SUB --> REG["_REGISTRY[name]=cls"]
    COMP["P/component.py:_import_business_modules L76<br/>逐个import _BUSINESS_MODULES L69"] --> SUB
```

- 正常导入根包即触发注册（`P/__init__.py` L29-31）。
- **Ray worker 例外**：`_ensure_package_context` 注入的是 stub `ModuleType`，**不执行** `__init__.py` 的 import；故 `P/component.py` 用 `_BUSINESS_MODULES`(L69) 元组 + `_import_business_modules`(L76) 手动逐个 import 触发注册。**新增业务模块必须同步这两处**（根 `__init__.py` + `_BUSINESS_MODULES`），否则 Ray 上 `get_module` 找不到模块。
- `C/runner.py:run_pipeline`(L644) 特意 `from gt_push_prehandle.registry import get_module`（子模块导入）而非 `from gt_push_prehandle import get_module`（包根属性），因为 stub 包没有重导出属性，但经 `stub.__path__` 导入子模块是通的。

### 2.4 三模块实现对比

| 模块 | Module 类 | convert 做什么 | frames_updater | 特有 |
|---|---|---|---|---|
| three_d_fusion | `T/converter.py:ThreeDFusionModule`(L37) | 仅 `migrate_frames_json_v2` | `T/frames_updater.py`（原版） | GT_OBJECT_V2 绑定、PCD 坐标变换 |
| avm | `A/converter.py:AvmModule`(L40) | 仅 `migrate_frames_json_v2` | `A/frames_updater.py`（**独立副本**，不引用 T） | 无 keep_pcd（AVM 恒 ego 系） |
| lane_bev_2d | `L/converter.py:LaneBev2dModule`(L338) | 全图→GT_HDMAP_V4+clips_200x100+标定/迁移/定位/png/视频 | **复用** `T/frames_updater.py`(L39) | 不绑定 GT 到 frames、推送排除 GT_OBJECT_V2 |

> 3df/avm 的 convert 极薄（GT 对齐/标定/定位/png/pcd/视频都由 runner 统一调度）；lane 的 convert 厚（自带全图切分逻辑）。avm 运行时切换见 §4。

## 3. 三段流水线与并发模型

### 3.1 平台解析组件并发（`P/component.py:GtPushPipelineComponent.run` L565）

```mermaid
flowchart TB
    TASKS["ctx.input('tasks')<br/>N个task"] --> SPLIT["split_tasks_into_jobs L351<br/>TASKS_PER_JOB=10"]
    SPLIT --> J0[job 0: 10 tasks]
    SPLIT --> J1[job 1: 10 tasks]
    SPLIT --> JN[job k...]
    J0 & J1 & JN --> POOL["ThreadPoolExecutor<br/>max_workers=min(job数, platform_worker_count)"]
    POOL --> RAY["_run_job_with_ray_works L462<br/>ray.remote(_run_single_task).options(2C/6G)"]
    RAY --> W0[work: task0] & W1[work: task1] & WN[work: taskN]
    W0 & W1 & WN --> RP["run_pipeline(tasks=[task])<br/>逐clip 13步"]
    RAY -.ImportError.-> SERIAL["_run_job_serial L495 串行"]
```

- **两层并发**：job 间 ThreadPool（`job_workers=min(len(jobs), _platform_worker_count)` L606）；job 内每 task 一个 Ray remote（`ray.remote(_run_single_task).options(**_ray_remote_options)` L476）。
- **资源**：`_ray_remote_options`(L322) 读 `ctx.resources.worker`，默认 `num_cpus=2`（`DEFAULT_PLATFORM_WORKER_CPU` L130）、`memory=6GB`（L131）。
- **Ray 初始化**：`_RAY_INIT_LOCK`(L141) 保护 `ray.init(ignore_reinit_error=True)`。
- **降级**：`import ray` 失败 → `_run_job_serial`(L495) 逐 task 串行。
- **失败语义**：任一 job 抛错 → 收集 traceback，全部 job 完成后 `raise RuntimeError`（L650），**不部分成功**。
- **fan-out 模式**：`_is_fan_out_context`(L273) 为真时走分片分支（L589），按 `ctx.input('job_index')` 只跑一个 job，供平台 Launcher/Worker 调度。
- **输出极简**：顶层只返回 `_first_task_meta`(L512) = `{project, date}`（取 tasks[0]），供下游 postprocess 透传读取；**不再返回 scene 聚合/统计**（统计已落 BOS `{clip_name}.json`）。

### 3.2 本地 CLI 并发

`P/test_run.py` → `run_pipeline` 逐 task **串行**（无 Ray）；clip 内部文件下载/上传用线程池（`download_workers=8` / `upload_workers=4`，`C/bos_utils.py`）。

### 3.3 前置/后置组件

- 前置 `GtPushPreprocessComponent.run`(L436) → `_run_preprocess`(L331)：下载 csv/tag → run_preprocess → check_info 上传 → 输出 `{tasks, check_info, task_count, status}`。Launcher/Worker(L410/L422) 均直接委托 `_run_preprocess`（前置不拆 job）。
- 后置 `GtPushPostprocessComponent.run`(L1108) → `_run_postprocess`(L937)：单进程 BOS 扫描+聚合+上传，无并发拆分。

## 4. 运行时模块切换（avm 独立副本）

`C/runner.py:process_one_clip`(L856-865)：

```python
global _frames_updater, update_frames_json, bind_localization_to_frames
if project == "avm":
    from gt_push_prehandle.avm.frames_updater import (
        update_frames_json as _avm_update_frames_json,
        bind_localization_to_frames as _avm_bind_loc,
    )
    update_frames_json = _avm_update_frames_json
    bind_localization_to_frames = _avm_bind_loc
```

- runner 模块级默认 import 的是 `T/frames_updater.py` 的函数；当 `project=="avm"` 时**用全局变量切换**到 `A/frames_updater.py` 的同名函数。
- 设计意图：avm 不引用 three_d_fusion（独立演进），但编排逻辑复用 runner。
- **隐患**：全局切换非线程安全——同一进程内若并发处理不同 project 的 clip 会互相污染。平台模式下每 task 一个 Ray remote（独立进程）规避了此问题；本地串行也安全。
- Step 4d/4e（传感器缺失清理/引用去重）对 **3df 和 avm 都执行**（runner L1073/L1093），`功能说明.md` 表格说「仅 3df」是错的。

## 5. 幂等与一致性护栏

| 护栏 | 位置 | 机制 |
|---|---|---|
| Step 0 已推送跳过 | `C/pusher.py:check_already_pushed`(L23) + runner L787 | 读 `gt_push_info/parse/{date}/{project}/{clip_name}.json`，`push_verify.passed==true` 则跳过全部步骤、复用远端 stats |
| BOS_BUCKET 强制 | runner L664 | 起手 raise，保证护栏查询与统计上传同桶 |
| GT 覆盖下载 | `C/clip_downloader.py:download_gt`(L265) | 下载前清空本地 GT 目录，避免「已存在即跳过」残留旧数据 |
| zip 强制重下 | `C/clip_downloader.py:prepare_clip`(L78) | 清掉残留同名 zip 再下载 |
| 推送完整性校验 | `C/pusher.py:verify_pushed_files`(L194) | Step 13.5 对照 actual_frame_count 校验 frames/*_lidar/*_camera/GT_OBJECT_V2 计数 + meta.json 存在 + 视频数；**不阻断仅记录** |
| 帧清洗四道 | runner _prune_non_complete(L206)/_prune_incomplete(L266)/_prune_missing_sensors(L357)/_dedup(L456) | 保证推送帧集合完整且传感器引用唯一 |
| 本地清理 | runner L725/L1497 | 每 clip 结束无论成败都 rmtree（dry_run/skip_steps 非空除外） |

## 6. 配置驱动的路由

- **project 路由**：CSV 行级 `project` 列 → task.project → `run_pipeline` 逐 task `get_module(task_project)`（L684）→ 决定走哪个业务模块 + 哪套推送目录。
- **推送目录集中表**：`C/project_config.py:PROJECT_PUSH_CONFIG`(L18) 按 project 映射 `push_dir` 模板（含 `{date}`/`{module_name}` 占位符），`BaseConfig.apply_project`(L71) 渲染。新增项目改一行即可。
- **凭证分层**：源（BOS_AK/SK）与目标（DST_BOS_AK/SK）独立；目标缺省回落源；模块级可配专属凭证（当前全空=用默认 dst 账号）。详见 [07-config-deploy.md](07-config-deploy.md)。

## 7. 关键架构约束（改代码前必守）

1. 新增业务模块：实现 BaseModule + `@register` + 根 `__init__.py` import + `component.py:_BUSINESS_MODULES` 同步 + `PROJECT_PUSH_CONFIG` 加行。
2. 不要在 runner 里硬编码业务分支以外的模块逻辑；业务转换放 `convert`。
3. avm frames_updater 是独立副本，改 T 不会自动同步 A（反之亦然）；lane 复用 T，改 T 会影响 lane。
4. Step 编号以 runner 为准；pusher/downloader docstring 残留旧编号（Step 5.5/6/7），改代码时勿被误导。
5. 幂等护栏依赖 BOS_BUCKET 同桶；改统计上传路径必须同步改 check_already_pushed 查询路径。
6. 平台组件输出契约极简（解析只透传 {project,date}）；下游 postprocess 靠 BOS 扫描而非上游 outputs 取统计，改输出结构需同步 postprocess。