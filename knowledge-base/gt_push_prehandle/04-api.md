# 04 — 接口与入口（gt_push_prehandle）

> 路径约定见 [AGENT.md](AGENT.md)。本项目无 HTTP/RPC 接口，「API」= 函数式 API + 平台组件协议 + CLI。

## 1. 函数式 API（`P/run.py`）

### run_preprocess（L34）

```python
def run_preprocess(csv_path: str, tag_file: str = "", output: str = "",
                   ak: str = "", sk: str = "", endpoint: str = "",
                   work_dir: str = "./gt_push_work") -> tuple:
    # 返回 (tasks, check_info_rows)
```
委托 `C/preprocess.py:run_preprocess`(L433)。tasks=通过校验去重的 task 列表；check_info_rows=被丢弃行（上层上传为 check_info.csv）。

### run_module（L68）

```python
def run_module(module_name: str, base_config: BaseConfig, csv_url: str = "",
               tasks: Optional[list] = None, tasks_file: str = "",
               module_config: Optional[object] = None, cleanup: bool = False) -> list:
```
- 输入二选一：tasks/tasks_file（推荐）或 csv_url（兼容直连）。
- 校验模块已注册（`list_modules`）→ `get_module(module_name)` 实例化 → module_config 为 None 时 `config_from_base` 派生 → 调 `run_pipeline`。
- 返回逐 clip 结果 dict 列表。

### get_module_config_class（L122）

```python
def get_module_config_class(module_name: str):  # 返回配置类，如 ThreeDFusionConfig
```
约定：import `gt_push_prehandle.{module_name}.config`，类名 = 模块名各段首字母大写 + `Config`（`three_d_fusion`→`ThreeDFusionConfig`）。

### 包根重导出（`P/__init__.py`）

`from gt_push_prehandle import BaseModule, get_module, list_modules, register, BaseConfig, BosCredential, DEFAULT_ENDPOINT, run_pipeline, run_preprocess, run_module, PipelineConfig`。
旧路径兼容：`gt_push_prehandle.pipeline`（stub→根包）、`gt_push_prehandle.config`（stub→base_config）；`PipelineConfig = BaseConfig` 别名。

## 2. BaseModule 协议（`P/base.py`）

见 [02-architecture.md](02-architecture.md)§2.1。业务模块实现 `name`/`push_subdir`/`config_from_base`/`convert` 四成员，`@register` 注册。`convert(clip_dir, row, config, ctx) -> dict`（推荐字段 status/error/业务指标）。

## 3. 平台组件类（7 个，继承 `pipeline_sdk.component.PipelineComponent`）

协议：`run(ctx) -> Optional[Dict]`（outputs）。ctx 提供 `input(name, default)`（参数，支持 `{source: "nodeId.output"}` 上游引用解析）、`parameters`、`upstream_outputs`、`resources`、`runtime`。SDK 缺失时回退空基类。

| 类 | 文件:行 | 职责 | 输出 |
|---|---|---|---|
| `GtPushPreprocessComponent` | `P/preprocess_component.py:429` | 前置编排，委托 `_run_preprocess`(L331) | `{source, component, task_count, tasks, check_info, status}` |
| `GtPushPreprocessLauncher` | 同上:410 | 前置 fan-out 占位，直接委托 `_run_preprocess` | 同上 |
| `GtPushPreprocessWorker` | 同上:422 | 前置 worker，直接委托 `_run_preprocess` | 同上 |
| `GtPushPipelineComponent` | `P/component.py:562` | 解析编排：拆 job + ThreadPool + Ray | `_first_task_meta` = `{project, date}` |
| `GtPushPipelineLauncher` | 同上:658 | 解析拆分：按 tasks_per_job 拆 job 供平台 fan-out | `{project, date}` |
| `GtPushPipelineWorker` | 同上:673 | 解析 worker：执行 job_index 对应 job | `{project, date}` |
| `GtPushPostprocessComponent` | `P/postprocess_component.py:1105` | 后置编排，委托 `_run_postprocess`(L937) | `{source, component, result_count, scene_stats, scene_files, scene_bos_urls, delivery_reports, status}` |

> 后置**只有 Component**，无 Launcher/Worker（不拆 job）。前置 Launcher/Worker 与 Component 行为相同（前置不拆分）。

### 解析组件关键参数（`ctx.input`）

| 参数 | 默认 | 说明 |
|---|---|---|
| `tasks` | 必填 | task 列表（JSON 字符串或 list，`_parse_tasks_list` L259 解析） |
| `project` | three_d_fusion | 兜底项目（task 自带 project 优先） |
| `tasks_per_job` | 10（TASKS_PER_JOB L128） | 每 job task 数 |
| `job_index` | — | fan-out 模式必填分片号 |
| `ak/sk/endpoint` | env BOS_* | 源凭证 |
| `dst_ak/dst_sk/dst_endpoint` | env DST_BOS_*→src | 目标凭证 |
| `dst_bucket` | env DST_BOS_BUCKET→BOS_DST_BUCKET→BOS_BUCKET | 目标桶 |
| `upload_base` | 空（用项目配置） | zip 解压上传根 |
| `work_dir` | PIPELINE_OUTPUT_ROOT（默认 /tmp/pipeline-platform/gt_push） | 本地工作目录 |
| `dry_run` | false | 预览 |
| `resources.worker` | count/numCpus=2/memoryGb=6 | Ray 资源 |

project 别名（`_project_alias` L251）：`3d_fusion`/`3df` → `three_d_fusion`。

### 前置组件参数

`csv_path`（必填，支持 bos:/）、`tag_path`、`ak/sk/endpoint`、`work_dir`、`src_bucket`（check_info 上传，兜底 env BOS_BUCKET）。

### 后置组件参数

`src_bucket`+`date`（必填，缺失 raise）、`project`（可选，优先上游 outputs 透传）、`ak/sk/endpoint`、`dst_ak/dst_sk/dst_endpoint`、`work_dir`（默认 /tmp/gt_push_postprocess）。

## 4. 本地 CLI（`P/test_run.py`，main L452）

### 五种模式

| 模式 | 触发 | 行为 |
|---|---|---|
| A 仅前置 | `--preprocess --csv X [--tag-file Y] [-o tasks.json]` | run_preprocess；有 check_info 且 `--src-bucket` 时上传 |
| B tasks 解析 | `--tasks tasks.json [--project P]` | run_pipeline(tasks_file=...) |
| C CSV 直连 | `--csv X`（无 tasks/tag） | run_pipeline(csv_bos_url=...)（兼容旧流程） |
| 串联 | `--csv X --tag-file Y`（无 --preprocess） | 先前置再解析 |
| D db3 本地解析 | `--db3 X.db3 [--clip-name N] [--output-dir D] [--max-frames M]` | `_run_db3_parse_mode`(L138)，纯本地不涉 BOS |
| quick-test | `--quick-test` | 自动用默认 CSV/tag（需自备），默认跳过 Step 3/11/13 |

> 模式分发顺序（L602-768）：`--list` → `--db3`(D) → `--preprocess`(A) → tasks(B)/csv+tag(串联)/csv(C)。

### 全 flag 清单

**模式/输入**：`--preprocess` `--tasks` `--csv` `--tag-file` `-o/--output` `--db3` `--clip-name` `--output-dir` `--max-frames` `--quick-test` `--csv-default`(默认 20260817_test_list.csv) `--tag-default`(默认 tag_20260817_test.json) `--skip-steps`(默认 "3,11,13") `--full` `--force-reprocess` `--list`

**项目/凭证**：`--project`(默认 three_d_fusion) `--ak` `--sk` `--endpoint` `--dst-bucket` `--dst-prefix` `--dst-ak` `--dst-sk` `--dst-endpoint` `--src-bucket`

**公共**：`--unzip-upload-base` `--unzip-upload-bucket` `--work-dir`(默认 ./gt_push_work) `--upload-workers`(4) `--gt-download-workers`(8) `--cleanup` `--dry-run` `--log-level`(INFO)

**three_d_fusion 业务**：`--gt-subdir`(GT_OBJECT_V2) `--gt-delta-ms`(50) `--loc-delta-ms`(50) `--keep-pcd` `--jpg-quality`(None) `--keep-png` `--video-fps`(10) `--no-projection`

> 其他模块业务配置走 `get_module_config_class` 动态加载默认值（L697-704），CLI 无专属 flag。
> `--skip-steps` 对**所有解析模式**生效（非仅 quick-test）：`--full` 清空跳过集，否则解析 skip_steps（L753-757）。默认跳过 3（GT 回传源桶）/11（清理未匹配传感器）/13（推送目标桶），适合本地验证。
> `--force-reprocess` 禁用 Step 0 幂等护栏（`skip_already_pushed=not args.force_reprocess` L767）。

## 5. 组件自带 CLI（各文件 `__main__`，本地测试用）

| 文件 | 必填参数 | 行为 | 已知 bug |
|---|---|---|---|
| `P/preprocess_component.py`(L446) | `--csv` | SimpleCtx→`_run_preprocess` | `--output` 时 `f.write(result["tasks"])`(L477) 写 list → **TypeError**（应 json.dumps） |
| `P/component.py`(L701) | `--tasks` | SimpleCtx→`_run_job_serial`（无 Ray） | 无 |
| `P/postprocess_component.py`(L1128) | `--src-bucket --date` | SimpleCtx→`_run_postprocess` | `--output` 时引用 `result["csv_path"]`(L1177)，但返回 dict 无此 key → **KeyError** |

> 这两个 CLI bug 仅影响「组件文件直接运行 + --output」路径；平台模式（run(ctx)）与 test_run.py 不受影响。详见 [07-config-deploy.md](07-config-deploy.md)§7。

## 6. 公共 helper 关键签名（C）

| 函数 | 签名要点 | 返回 |
|---|---|---|
| `runner.run_pipeline`(L619) | `(project, base_config, csv_bos_url="", tasks=None, tasks_file="", cleanup=False, module_config=None, skip_steps=None, skip_already_pushed=True)` | list[dict] |
| `runner.process_one_clip`(L743) | `(row, base, ctx, module, module_config)` | dict（13 步结果） |
| `preprocess.build_tasks`(L326) | `(csv_path, tag_file="", push_date="", ...)` | (tasks, check_info_rows) |
| `pusher.check_already_pushed`(L23) | `(ak, sk, endpoint, src_bucket, date, project, clip_name, ...)` | dict（passed/reason/remote_key/stats） |
| `pusher.verify_pushed_files`(L194) | `(push_addr, ak, sk, endpoint, actual_frame_count, project="", data_root_prefix="", expected_videos=0)` | push_verify dict |
| `pusher.push_clip`(L395) | `(clip_dir, clip_name, dst_ak, dst_sk, dst_endpoint, dst_upload_base, upload_workers=4, dry_run=False, exclude_patterns=None)` | (push_addr, error) |
| `pusher.push_clip_stats_info`(L444) | `(src_ak, src_sk, src_endpoint, src_bucket, date, clip_name, stats, tag="", project="", dry_run=False)` | (bos_url, error) |
| `pusher.push_gt_to_src_bos`(L502) | `(clip_dir, clip_addr, src_ak, src_sk, src_endpoint, gt_subdir="label_result", ...)` | (bos_url, error) |
| `clip_downloader.prepare_clip`(L20) | `(row, work_dir, ak, sk, endpoint, dry_run=False, download_workers=8, exclude_dirs=None)` | (clip_dir, src_kind, zip_local, error) |
| `clip_downloader.download_gt`(L265) | `(gt_path, clip_dir, ak, sk, endpoint, project="", download_workers=8)` | (gt_local, error) |
| `calib_converter.ensure_meta_json`(L169) | `(clip_dir, tag="", vehicle_id="", calib_root=None)` | (meta_path, error) |
| `loc_handler.ensure_localization_json`(L583) | `(clip_dir, row, work_dir, ak, sk, endpoint, tag="")` | (n_json, error) |
| `loc_handler.align_localization_to_frames`(L710) | `(clip_dir, tag="", delta_ms=20)` | (matched, deleted, error) |
| `frames_updater.bind_gt_to_frames`(T L252/A L230) | `(clip_dir, tag="")` | (bound, error) |
| `frames_updater.bind_localization_to_frames`(T L350/A L319) | `(clip_dir, tag="", delta_ms=50)` | (bound, error) |
| `pcd_reader.transform_clip_pcds_lidar_to_ego`(L429) | `(clip_dir, meta, tag="")` | (n_transformed, error) |
| `video_maker.generate_videos`(L538) | `(clip_dir, tag="", fps=10, projection=True)` | (video_paths, error) |
| `image_converter.convert_png_to_jpg`(L68) | `(clip_dir, tag="", remove_png=True, jpg_quality=None)` | (error, n_jpg, n_json) |
| `map_gt_per_frame.split_full_map_to_frames`(L313) | `(full_map_data, output_dir, config=None)` | manifest dict |
| `clip_splitter.split_clips_from_full_map`(L287) | `(data, bev_png_path, out_dir)` | manifest dict |

> BOS 工具（`C/bos_utils.py`）：`parse_bos_url`(L45)→(bucket,key)、`make_bos_client`(L75)、`list_bos_objects`(L92)、`download_bos_dir`(L162)、`download_bos_file`(L261)、`upload_dir`(L280)、`upload_file`(L381)、`upload_single_file`(L421)。限流重试 `_retry_wait`(L33) 指数退避 10→60s，`BOS_RATE_LIMIT_MAX_RETRIES` 默认 5。