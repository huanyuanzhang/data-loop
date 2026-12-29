# AGENT.md — gt_push_prehandle 知识库入口（AI Agent 必读）

> 本文件是其他 AI Agent 理解本项目的**唯一入口**。先读本文件，再按需跳转专题文档。
> 所有结论均基于真实代码勘探，引用路径可跳转验证。行号为勘探快照，定位以函数名/类名为准。

## 1. 项目一句话定位

**gt_push_prehandle 是自动驾驶数据闭环中的「真值（GT）数据推送预处理算法组件」**：把标注产出的真值与原始采集 clip 对齐、清洗、格式标准化后推送到训练数据 BOS 桶。三段流水线——**前置**（CSV+标签 JSON→tasks）、**解析**（逐 clip 13 步：下载→转换→推送）、**后置**（BOS 扫描→交付报告+scene 统计 JSON）。以 `pipeline_sdk.component.PipelineComponent` 形式注册到 pipeline-platform，由 adc-data-mining 的 tagger 派发 run 触发；也可用 `test_run.py` 本地 CLI 运行。

- 语言/形态：Python 包（无 setup.py，42 个 .py，约 1.5 万行），靠 `sys.path` 注入父目录导入
- 业务模块：`three_d_fusion`（3D 融合）、`lane_bev_2d`（2D 车道线 BEV）、`avm`（全景环视）；`occ` 仅在推送配置表中占位、无注册模块
- 对象存储：百度 BOS（`bce-python-sdk`），源桶/目标桶双凭证
- 关键依赖：numpy / opencv-python / scipy / pypcd4 / protobuf / rosbags（见 `P/requirements.txt`）

## 2. 路径约定（全知识库通用）

项目根：`/Users/deepway/self-test/data-loop/gt_push_prehandle`

| 缩写 | 展开 |
|---|---|
| `P` | `/Users/deepway/self-test/data-loop/gt_push_prehandle`（项目根=包根） |
| `C` | `P/common`（公共层，19 个 .py） |
| `T` | `P/three_d_fusion`（3D 融合业务模块） |
| `L` | `P/lane_bev_2d`（车道线 BEV 业务模块） |
| `A` | `P/avm`（全景环视业务模块） |

例：`C/runner.py` = `/Users/deepway/self-test/data-loop/gt_push_prehandle/common/runner.py`。
平台组件三件套在包根：`P/preprocess_component.py`、`P/component.py`、`P/postprocess_component.py`。

## 3. 文档导航（按需读取）

| 文档 | 内容 | 什么时候读 |
|---|---|---|
| [01-overview.md](01-overview.md) | 定位、目录/模块结构、技术栈、三种运行方式 | 初次接触项目 |
| [02-architecture.md](02-architecture.md) | 四层架构、Protocol+注册表、三段流水线、ThreadPool+Ray 并发、幂等护栏 | 改代码前理解架构约束 |
| [03-data-model.md](03-data-model.md) | CSV 列、tasks JSON、clip 目录布局、frame v2、GT_OBJECT_V2/GT_HDMAP_V4、localization/meta.json、push_verify、坐标系 | 涉及数据结构/文件格式 |
| [04-api.md](04-api.md) | 函数式 API、BaseModule 协议、7 个平台组件类、test_run CLI 全 flag、公共 helper 签名 | 对接接口/改入口 |
| [05-business-flows.md](05-business-flows.md) | 6 大核心流函数级调用链 + mermaid + 关键算法举例 | 理解/修改业务逻辑 |
| [06-data-flows.md](06-data-flows.md) | BOS 路径全景、环境变量、组件输入输出契约、Ray 数据流、上下游集成 | 排查数据去向/集成 |
| [07-config-deploy.md](07-config-deploy.md) | 配置加载链、PROJECT_PUSH_CONFIG、环境变量全表、业务配置项、部署、已知坑 | 改配置/排障/部署 |
| [08-glossary.md](08-glossary.md) | 领域术语表（clip/GT/ego/aligned_map/BEV/db3/ebag/scene/fan-out…） | 遇到不懂的黑话 |

## 4. 模块地图（速查）

```
gt_push_prehandle/                  # P：既是项目根也是 Python 包根
├── __init__.py                     # import 三业务模块触发@register + 重导出API + 旧路径stub(.pipeline/.config)
├── base.py                         # BaseModule（PEP544 Protocol）：name/push_subdir/config_from_base/convert
├── registry.py                     # @register / _REGISTRY / get_module / list_modules
├── run.py                          # 函数式API：run_preprocess / run_module / get_module_config_class
├── test_run.py                     # 本地CLI（783行）：前置/tasks/CSV直连/db3解析/quick-test 五模式
├── preprocess_component.py         # 平台前置组件 GtPushPreprocess{Component,Launcher,Worker}
├── component.py                    # 平台解析组件 GtPushPipeline{Component,Launcher,Worker}（拆job+Ray）
├── postprocess_component.py        # 平台后置组件 GtPushPostprocessComponent（BOS扫描→报告+scene JSON）
├── requirements.txt                # 7 个依赖
├── 功能说明.md                      # 人写功能说明（吸收进KB，但与代码有出入，以代码为准，见07文档§7）
├── common/                         # C：公共层（19 .py）
│   ├── runner.py                   # ★核心编排（1516行）：run_pipeline(L619) + process_one_clip(L743) 13步
│   ├── preprocess.py               # 前置：build_tasks(L326)/_validate_and_dedup(L187) 四规则
│   ├── base_config.py              # BosCredential(env) + BaseConfig + apply_project(L71)
│   ├── project_config.py           # PROJECT_PUSH_CONFIG 集中推送目录表 + render_template/resolve_push_config
│   ├── pusher.py                   # check_already_pushed(L23)/verify_pushed_files(L194)/push_clip(L395)/push_clip_stats_info(L444)/push_gt_to_src_bos(L502)
│   ├── clip_downloader.py          # prepare_clip(L20)/extract_zip(L124)/download_lane_localization(L149)/download_gt(L265)
│   ├── calib_converter.py          # ensure_meta_json(L169)/clip_is_ego_by_name(L42)/_convert_hardware_to_meta(L83)
│   ├── loc_handler.py              # ensure_localization_json(L583)/align_localization_to_frames(L710)/db3+ebag解析
│   ├── pcd_reader.py               # transform_clip_pcds_lidar_to_ego(L429)（pypcd4优先numpy兜底,scipy ZYX）
│   ├── video_maker.py              # generate_videos(L538)（点云投影+BEV,无标定降级相机宫格）
│   ├── image_converter.py          # convert_png_to_jpg(L68)
│   ├── bos_utils.py                # parse_bos_url/make_bos_client/list/download/upload + 限流重试
│   ├── csv_loader.py               # fetch_csv/load_rows（REQUIRED_COLUMNS 7列）
│   ├── tag_loader.py               # TagLoader(L47) 标签JSON→tags.json
│   ├── clip_layout.py              # resolve_data_root(L21)（MAX_DEPTH=3 找frames/或*_lidar）
│   ├── lidar_frame_detect.py       # 填充点启发式判定点云坐标系（ego vs lidar）
│   ├── msg_defs.py                 # MSG_DEFS 20个.msg定义（db3解析用,源自send_label_api_4_pingcode）
│   ├── ebag_reader.py              # 纯Python ROS bag v2.1 容器解析（op 0x01-0x07,bz2）
│   └── ebag_parser.py              # protobuf FileDescriptorSet 动态消息类
├── three_d_fusion/                 # T：__init__(@register)/config/converter/frames_updater
│   ├── converter.py                # ThreeDFusionModule.convert 仅 migrate_frames_json_v2
│   ├── config.py                   # ThreeDFusionConfig（keep_pcd/jpg_quality/loc_delta_ms/gt_subdir/video_fps…）
│   └── frames_updater.py           # bind_gt_to_frames(L252)/bind_localization_to_frames(L350)/migrate_frames_json_v2(L471)
├── lane_bev_2d/                    # L：__init__(@register)/config/converter/clip_splitter/map_gt_per_frame/pose/util
│   ├── converter.py                # convert_one_clip(L139)：全图JSON→GT_HDMAP_V4+clips_200x100（复用T.frames_updater）
│   ├── map_gt_per_frame.py         # densify_points_image(L204,1m加密)/split_full_map_to_frames(L313)
│   ├── clip_splitter.py            # split_clips_from_full_map(L287)/build_clip_windows(L231)（200x100重叠10m warp）
│   ├── pose.py                     # build_global2ego_matrix(L19)（列向量4x4）
│   └── util/densify_points.py      # 独立加密CLI
├── avm/                            # A：__init__(@register)/config/converter/frames_updater（独立副本,不引用T）
│   ├── converter.py                # AvmModule.convert 仅 migrate_frames_json_v2
│   └── frames_updater.py           # 与T同构的独立副本（616行）,runner按project运行时切换
└── calib/                          # 非Python：ROS包(CMakeLists/package.xml/README)+car_configs/{vehicle_id}/（105车型标定兜底）
```

## 5. 十条关键架构事实（改代码前必知）

1. **三段流水线 + 13 步解析**：前置 `C/preprocess.py` 产 tasks；解析 `C/runner.py:process_one_clip`(L743) 顺序执行 Step 0–13.5；后置 `P/postprocess_component.py` 扫描 BOS 产报告。Step 编号以 runner 为准（`功能说明.md` 与 pusher docstring 残留旧编号 Step 5.5/6/7，见 07§7）。
2. **Protocol + 注册表解耦**：业务模块实现 `P/base.py:BaseModule`（PEP544），在各自 `__init__.py` 用 `@register` 注册到 `P/registry.py:_REGISTRY`；根 `__init__.py` import 三模块触发注册。**新增模块须同步两处**：根 `__init__.py` 的 import 行 + `P/component.py:_BUSINESS_MODULES`(L69)（Ray stub 包不执行 `__init__.py`）。
3. **BOS_BUCKET 环境变量必填**：`run_pipeline`(L664) 起手校验，缺失直接 raise——它同时用于 Step 0 幂等护栏查询和 `{clip_name}.json` 统计上传，两端必须同桶否则护栏失效。
4. **Step 0 幂等护栏**：`C/pusher.py:check_already_pushed`(L23) 读 `bos:/{BOS_BUCKET}/gt_push_info/parse/{date}/{project}/{clip_name}.json`，若 `push_verify.passed==true` 则跳过全部步骤并复用远端 stats（runner L834）。`--force-reprocess` 可禁用。
5. **逐 task 路由 project + date**：`run_pipeline`(L684) 每个 task 用自己的 `project` 切换模块、`date` 覆盖 push_date，再 `apply_project`(L699) 重渲染推送前缀；调用方显式 `dst_prefix` 不被覆盖。
6. **GT 精确绑定、定位最近邻**：GT 按 main_sensor 时间戳**严格精确匹配、一 GT 一 frame**（`T/frames_updater.py:bind_gt_to_frames` L252，avm 同构 L230）；定位**贪心最近邻、一 loc 一 frame**，绑定阈值 50ms（`bind_localization_to_frames` L350）、对齐删除阈值 20ms（`C/loc_handler.py:align_localization_to_frames` L710）。
7. **坐标系 cutoff 20260501**：`C/calib_converter.py:clip_is_ego_by_name`(L42) 按 clip 名日期判定，≥20260501 直接认定 ego（自车）系跳过检测；否则用 `lidar_frame_detect` 填充点启发式。Step 7 仅对 lidar 系 PCD 做 lidar→ego 变换（scipy ZYX 就地改写）。
8. **avm 独立副本、lane 复用 3df**：avm 有自己的 `A/frames_updater.py`（不引用 T），runner 在 `project=="avm"` 时切换全局 `_frames_updater`(L858)；lane converter 复用 `T/frames_updater.py`(L39)。Step 4d/4e 对 3df 和 avm **都**执行（runner L1073/L1093）。
9. **并发两层**：平台解析组件 `P/component.py` 把 tasks 按 `TASKS_PER_JOB=10`(L128) 拆 job，ThreadPool 并行 job；每 job 内 `ray.remote(_run_single_task)` 每 task 一个 remote（资源默认 2C/6G），Ray 缺失降级串行。本地 CLI 无 Ray，逐 clip 串行。
10. **后置仅 BOS 扫描、project 强校验**：`_load_postprocess_input`(L678) 只从 `gt_push_info/parse/{date}/` 扫描，src_bucket+date 缺失即 raise；scene JSON 推送要求 `primary_project` 必须在 `PROJECT_PUSH_CONFIG` 中否则 raise（L1042）。scene JSON 落 `bos:/{dst_bucket}/{push_dir}/tag/{scene}.json`（L601）。

## 6. 核心领域概念速览（详见 08-glossary.md）

- **clip**：一段自动驾驶采集数据片段，业务键 `clip_name`；数据根含 `frames/`、`*_lidar/`、`*_camera/`、`localization/`、`calibration/`、`meta.json`。
- **GT（真值）**：标注产物。3df/avm 用 `GT_OBJECT_V2/`（每帧 3D 目标 JSON）；lane 用 `GT_HDMAP_V4/`（每帧 ego 系车道线/路沿）+ `clips_200x100/`（200m×100m BEV 切片）。
- **task / job / work**：task=一个 clip 的处理单元（前置产出）；job=10 个 task 的批（平台拆分）；work=Ray 远程执行的一个 task。
- **frame v2**：`{frame_index:06d}_{ns_ts}.json`，含 `sensors{key:filename}`、`complete`、`main_sensor`、`timestamp`。
- **ego / lidar 系**：自车坐标系 vs 雷达坐标系；cutoff 20260501 后采集默认 ego。
- **aligned_map / world / ego**：lane 全图米制全局系 / 世界系 / 自车系；`global2ego` 列向量 4×4 矩阵转换。
- **scene**：场景标签（如「盲区机动车」），后置按 date×scene 聚合 clip_count/frame_count/clip_list。
- **check_info / delivery_report / push_verify**：前置丢弃行报告 / 后置交付报告 / 推送完整性校验结果。

## 7. 与其他项目的关系（详见 ../CROSS-PROJECT-MAP.md 与 06-data-flows.md）

- **pipeline-platform**：提供 `pipeline_sdk.component.PipelineComponent` 基类与运行上下文（`ctx.parameters/upstreamOutputs/resources`）；本项目三组件以 `entry_script`+`class_name` 注册为平台 `PipelineComponentVersion`，解析组件用 Ray 分布式执行。
- **adc-data-mining**：tagger 缺口攒批后派发 pipeline run，GT 推送是其中一类算法组件；mining 侧契约见 `../adc-data-mining/05-business-flows.md` 流 5/6。
- **lane-tag-2d**（上游标注工具）：lane 全图 JSON / `clips_200x100` 切分逻辑与其 `gen_clip.py` 对齐（`L/clip_splitter.py` docstring）。
- **gt_web_8769**（下游消费）：localization JSON 格式、calib_meta、png2jpg、lidar_frame_detect 均迁移自它（`C/loc_handler.py` docstring）。
- **send_label_api_4_pingcode**：v2 frames 格式与 `msg_defs.py` 消息定义来源（`C/msg_defs.py` L18）。
- **BOS 共享存储**：源桶（`BOS_BUCKET`，原始 clip+GT+gt_push_info）与目标桶（`DST_BOS_BUCKET`，训练数据 nn_data）分离；`gt_push_info/{check,parse,delivery_report}` 是本项目与看板/下游的共享契约目录。
```