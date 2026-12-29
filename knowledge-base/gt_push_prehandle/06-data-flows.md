# 06 — 数据流与集成（gt_push_prehandle）

> 路径约定见 [AGENT.md](AGENT.md)。本项目数据流 = **BOS 对象读写 + 本地文件产物 + 平台组件 outputs 透传**，无 MQ/DB。

## 1. 全景数据流

```mermaid
flowchart LR
    CSV[输入CSV+标签JSON<br/>源BOS] --> PRE[前置组件]
    PRE -->|tasks| PIPE[解析组件]
    PRE -->|check_info.csv| SRC[(源BOS<br/>gt_push_info/check)]
    PIPE -->|逐clip 13步| DST[(目标训练桶<br/>nn_data/bucket/training.*)]
    PIPE -->|GT回传| SRC2[(源BOS<br/>clip_addr/gt_subdir)]
    PIPE -->|{clip_name}.json| SRC3[(源BOS<br/>gt_push_info/parse)]
    SRC3 -->|BOS扫描| POST[后置组件]
    PIPE -.outputs {project,date}.-> POST
    POST -->|scene JSON| DST2[(目标桶<br/>push_dir/tag)]
    POST -->|delivery_report.csv| SRC4[(源BOS<br/>gt_push_info/delivery_report)]
    MINING[adc-data-mining tagger] -.派发run.-> PLATFORM[pipeline-platform]
    PLATFORM -.调度.-> PRE & PIPE & POST
```

## 2. BOS 路径全景（共享存储契约）

| 产物 | 路径 | 桶/凭证 | 写入方 |
|---|---|---|---|
| check_info CSV | `bos:/{src_bucket}/gt_push_info/check/{date}/{源csv名}_check_info.csv` | 源（BOS_AK） | 前置 `_upload_check_info_csv`(preprocess_component L226) |
| clip 统计 JSON | `bos:/{BOS_BUCKET}/gt_push_info/parse/{date}/{project}/{clip_name}.json` | 源（BOS_AK） | 解析 `push_clip_stats_info`(pusher L444) |
| 交付报告 CSV | `bos:/{src_bucket}/gt_push_info/delivery_report/{date}/{date}_{project}_delivery_report.csv` | 源（BOS_AK） | 后置 `_generate_and_upload_delivery_report`(L848) |
| 处理后 clip | `bos:/{dst_bucket}/{push_dir}/{clip_name}/` | 目标（DST_BOS_AK） | 解析 `push_clip`(pusher L395) |
| scene JSON | `bos:/{dst_bucket}/{push_dir}/tag/{scene}.json` | 目标（DST_BOS_AK） | 后置 `_build_scene_json_bos_url`(L567) |
| GT 回传 | `bos:/{src_bucket}/{clip_addr_key}/{gt_subdir}/` | 源（BOS_AK） | 解析 Step3 `push_gt_to_src_bos`(pusher L502) |
| zip 解压上传 | `bos:/{unzip_upload_bucket}/send_label/gt_upload/{date}/{module_name}/` | 源 | BaseConfig.unzip_upload_base（默认） |

- `gt_push_info/{check,parse,delivery_report}` 是本项目与看板/下游的**共享契约目录**，均在源桶（BOS_BUCKET）。
- `push_dir` 由 `C/project_config.py:PROJECT_PUSH_CONFIG`(L18) 按 project 渲染：

| project | push_dir 模板 | 渲染例（date=20260817） |
|---|---|---|
| three_d_fusion | `nn_data/bucket/training.od/{date}/` | nn_data/bucket/training.od/20260817 |
| lane_bev_2d | `nn_data/bucket/training.ld/{date}/` | nn_data/bucket/training.ld/20260817 |
| avm | `nn_data/bucket/training.avm/{date}/` | nn_data/bucket/training.avm/20260817 |
| occ | `nn_data/od_gt_data/{date}/` | （仅配置占位，无注册模块） |

- 目标桶解析 `_resolve_bucket`(project_config L68)：`DST_BOS_BUCKET` > `BOS_BUCKET` > `adc-data-label-test`（硬编码兜底）。
- 后置 scene JSON 的 dst_bucket 另由 `_resolve_dst_bucket`(postprocess L528) 从 results[*].push_addr 解析（与 clip 推送同桶），兜底 unzip_upload_url/env/UPLOAD_BUCKET(adc-data-label-test)。

## 3. 环境变量数据流

| 变量 | 必填 | 默认/兜底 | 用途 |
|---|---|---|---|
| `BOS_BUCKET` | **✓**（run_pipeline L664 raise） | — | 源桶：幂等护栏查询 + {clip_name}.json + check_info + delivery_report |
| `BOS_AK` / `BOS_ACCESS_KEY_ID` | ✓ | — | 源 AK（BosCredential.__post_init__ L29） |
| `BOS_SK` / `BOS_SECRET_ACCESS_KEY` | ✓ | — | 源 SK |
| `BOS_ENDPOINT` | — | https://bj.bcebos.com | 源 endpoint |
| `DST_BOS_BUCKET` | — | →BOS_BUCKET→adc-data-label-test | 目标训练桶 |
| `DST_BOS_AK` / `DST_BOS_ACCESS_KEY_ID` | — | →源 AK | 目标 AK |
| `DST_BOS_SK` / `DST_BOS_SECRET_ACCESS_KEY` | — | →源 SK | 目标 SK |
| `DST_BOS_ENDPOINT` | — | →源 endpoint | 目标 endpoint |
| `BOS_DST_BUCKET` | — | 目标桶兜底链之一 | 兼容旧名 |
| `BOS_SRC_BUCKET` | — | 源桶兜底链之一 | 兼容旧名 |
| `BOS_RATE_LIMIT_MAX_RETRIES` | — | 5 | BOS 限流重试次数（指数退避 10→60s，bos_utils L33） |
| `PIPELINE_OUTPUT_ROOT` | — | /tmp/pipeline-platform/gt_push | 平台解析组件默认 work_dir（component L129） |

> `BOS_UPLOAD_INTERVAL` 已废弃。凭证一律占位符表示，不落真实密钥；bucket 名（adc-data-label-test 等）是代码默认配置非密钥。
> 凭证优先级（组件 `_run_single_task` L375-411）：ctx.input > env DST_BOS_* > env BOS_* > 源兜底。

## 4. 平台组件输入输出契约

### 4.1 前置 → 解析

```mermaid
flowchart LR
    PRE["GtPushPreprocessComponent<br/>outputs:{tasks,check_info,task_count,status}"] -->|tasks| PIPE["GtPushPipelineComponent<br/>ctx.input('tasks')"]
```

- 前置 outputs.tasks = task 列表（每 task 内嵌 project/date）。
- 解析组件 `_parse_tasks_list`(component L259) 接受 JSON 字符串或 list；逐 task 校验 project（缺失用 default_project 兜底，L573-583）。

### 4.2 解析 → 后置（极简透传 + BOS 扫描）

- 解析组件顶层 outputs **仅 `{project, date}`**（`_first_task_meta` L512，取 tasks[0]）；**不返回统计/scene 聚合**（统计已落 BOS {clip_name}.json）。
- 后置 `_pick_field_from_upstream`(L243) 从 ctx.upstream_outputs 提取 project/date，兼容多种结构（`_pick_field_from_shard_list` L172）：
  - `{"jobs":[{id,outputs:{date,project}}]}` 顶层包裹
  - `[{"id","result":{"outputs":{...}}}]` 带 result 包装列表
  - `[{"id","outputs":{...}}]` 无包装列表
  - `{"shards":{"outputs":[...]}}` fan-out 聚合
  - `{"<node_id>":{date,project}}` dict 嵌套（递归 values）
- 后置**统计输入不靠上游 outputs**，而靠 BOS 扫描 `gt_push_info/parse/{date}/`（`_load_postprocess_input` L678）；上游 outputs 仅提供 project/date 路由。

### 4.3 后置 outputs

`{source:"gt_push_prehandle", component:"postprocess", result_count, scene_stats:{date:{scene:{clip_count,frame_count,clip_list}}}, scene_files:{date:{scene:本地path}}, scene_bos_urls:{date:{scene:bos_url}}, delivery_reports:{date_project:{local_path,bos_url,row_count,csv_name}}, status:"success"}`。

## 5. Ray 分布式数据流（解析组件）

```mermaid
flowchart TB
    CTX["ctx(parameters+resources)"] --> SPLIT["split_tasks_into_jobs<br/>TASKS_PER_JOB=10"]
    SPLIT --> TP["ThreadPoolExecutor(job_workers)"]
    TP --> JOB["_run_job_with_ray_works L462"]
    JOB --> INIT["ray.init(_RAY_INIT_LOCK保护)"]
    INIT --> REMOTE["ray.remote(_run_single_task).options(num_cpus=2,memory=6GB)"]
    REMOTE -->|每task一个remote| W["Ray worker进程"]
    W --> STUB["_ensure_package_context stub包注入<br/>_import_business_modules手动注册"]
    STUB --> RP["run_pipeline(tasks=[task])"]
    RP --> BOS[(BOS下载/上传)]
    W -->|ray.get| RESULT["results汇总"]
```

- **stub 包注入**：Ray worker 不执行 `P/__init__.py`，`_ensure_package_context`(component L90) 注入 `types.ModuleType` 占位（设 `__path__`），再 `_import_business_modules`(L76) 逐个 import `_BUSINESS_MODULES`(L69) 触发 @register。**新增模块须同步 _BUSINESS_MODULES**。
- **资源**：`_ray_remote_options`(L322) 读 ctx.resources.worker{count,numCpus,memoryGb}，默认 2C/6G（L130-131）。
- **降级**：import ray 失败 → `_run_job_serial`(L495) 串行。
- **每 task 独立进程**：规避 runner 全局 `_frames_updater` 切换（avm）的线程安全问题（见 02§4）。
- **失败语义**：任一 job 失败 → 全部完成后 raise RuntimeError（L650），不部分成功。

## 6. 上下游集成点

| 对端 | 方向 | 契约 | 锚点 |
|---|---|---|---|
| **pipeline-platform** | 被调度 | `pipeline_sdk.component.PipelineComponent.run(ctx)→outputs`；组件以 entry_script+class_name 注册为 PipelineComponentVersion；ctx.parameters/upstreamOutputs/resources.worker；Ray 分布式 | 三组件文件 try import PipelineComponent（ImportError fallback） |
| **adc-data-mining** | 上游触发 | tagger 缺口攒批→派发 pipeline run（GT 推送是算法组件之一）；mining 侧 HttpPipelinePlatformClient.startPipelineRunByParameters | ../adc-data-mining/05-business-flows.md 流5/6；../CROSS-PROJECT-MAP.md §2.2 |
| **lane-tag-2d** | 上游标注 | lane 全图 JSON / clips_200x100 切分逻辑与其 gen_clip.py 对齐 | L/clip_splitter.py docstring L288 |
| **gt_web_8769** | 下游消费 | localization JSON 格式 / calib_meta（distortion_coeffcients 拼写）/ png2jpg / lidar_frame_detect 迁移自它 | C/loc_handler.py docstring L21；C/calib_converter.py L126 |
| **send_label_api_4_pingcode** | 格式来源 | v2 frames 格式（{frame_index:06d}_{ts}.json）+ msg_defs 消息定义来源 | T/frames_updater.py docstring L15；C/msg_defs.py L18 |
| **BOS 共享存储** | 读写 | 源桶（原始 clip+GT+gt_push_info）/ 目标桶（训练数据 nn_data）；gt_push_info/{check,parse,delivery_report} 共享契约 | §2 |

### 在数据闭环中的位置

```mermaid
flowchart LR
    COLLECT[采集] --> MGMT[adc-data-management]
    MGMT --> MINING[adc-data-mining标签中枢]
    LABEL[标注工具<br/>lane-tag-2d等] -->|GT+clip| GT[gt_push_prehandle]
    MINING -.tagger派发run.-> PLATFORM[pipeline-platform]
    PLATFORM -.调度.-> GT
    GT -->|训练数据| TRAIN[(目标训练桶nn_data)]
    GT -->|gt_push_info统计| MGMT
    GT -.格式对齐.-> WEB[gt_web_8769下游消费]
```

> GT 推送把标注真值标准化后送入训练数据桶，是「标注→训练」的关键预处理环节；统计信息回写源桶供 mining/看板消费。../CROSS-PROJECT-MAP.md L22 已标 GT[gt_push_prehandle/lane-tag-2d] -.GT产物.-> MGMT。

## 7. 本地文件产物流

- 工作目录 `work_dir`（默认 ./gt_push_work，平台默认 PIPELINE_OUTPUT_ROOT）：`{clip_name}/` 逐 clip 下载/处理，`_zip_cache/` 暂存 zip。
- 每 clip 结束**无论成败都 rmtree 本地目录**（runner L725/L1497，dry_run/skip_steps 非空除外）——产物在远端 BOS，本地不保留。
- 后置临时产物：`{work_dir}/{date}/tag/{scene}.json`（默认 /tmp/gt_push_postprocess）；交付报告/统计 JSON 用 tempfile 临时文件上传后删除。