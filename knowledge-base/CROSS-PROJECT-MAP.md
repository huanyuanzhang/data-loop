# 跨项目关系图谱（data-loop 数据闭环）

> 状态：完整版。以下契约均由各项目知识库勘探确证（双端或单端代码证据），锚点见各项目知识库 06-data-flows.md。
> 工作区外依赖（adc-open 网关、adc-gw、logsim-platform 后端、data-label 标注服务、数仓 ETL、BOS、Milvus、模型服务）已标注。

## 1. 全局数据闭环

```mermaid
flowchart TB
    subgraph 车端与采集
        VEH[车端 Kafka 7 topic]
        COLLECT[adc-data-collection<br/>触发配置/事件上报/BOS STS直传/打标台]
    end
    subgraph 数据管理
        MGMT[adc-data-management<br/>入湖→切clip→标准化→GT→数据集→viz]
        BOS[(BOS 对象存储)]
    end
    subgraph 标签与检索
        MINING[adc-data-mining<br/>标签树/标签结果/检索引擎/tagger]
        KNN[knn-search<br/>SelectDB+Milvus 多模态检索]
        SDW[(SelectDB 数仓<br/>外部ETL)]
        PG[(PG 业务库)]
    end
    subgraph 执行与算法
        PIPE[pipeline-platform<br/>DAG编排/Ray Jobs/可靠通知]
        GT[gt_push_prehandle<br/>GT推送预处理组件]
        LANE[lane-tag-2d<br/>车道线标注/地图GT]
    end
    subgraph 系统
        PORTAL[adc-portal<br/>OAuth2/RBAC/租户/开放平台管控]
        OPENGW[adc-open 网关<br/>工作区外]
    end
    subgraph 前端
        ADMIN[adc-portal-admin<br/>wujie 宿主]
        OPENFE[adc-open-frontend<br/>门户/打标台]
        VIEWER[clip-viewer]
        LICHT[lichtblick/Dviz]
        LOGSIMFE[logsim-platform-frontend]
        KNNFE[knn-search-fe]
    end
    VEH --> COLLECT
    COLLECT -- MQ trigger-upload-completed --> MGMT
    COLLECT -- Feign TagResultApi DC_MANUAL --> MINING
    MGMT -- 写 dm_clip 三表 --> PG
    MGMT -- MQ clip-standardize-callback --> MINING
    MGMT -- MQ clip-standardize-callback --> COLLECT
    MGMT --> BOS
    SDW --> MINING & KNN
    MINING -- Feign/HTTP 发起run --> PIPE
    PIPE -- MQ clip-tagger-callback --> MINING
    PIPE -- Ray 调度 --> GT
    LANE -- BOS GT_HDMAP产物 --> GT
    GT -- BOS 推送 --> BOS
    MINING & MGMT & COLLECT & KNN -. CommonApi/token .-> PORTAL
    ADMIN --> MINING & MGMT & COLLECT & PORTAL & PIPE
    ADMIN -. wujie嵌入 .-> OPENFE & VIEWER & LICHT & LOGSIMFE & KNNFE
    OPENFE -- /open/** 签名转发 --> OPENGW --> COLLECT & PORTAL
    VIEWER --> MGMT & MINING & BOS
    LICHT -- 布局同步 --> MGMT
    LOGSIMFE --> LOGSIM[logsim-platform 后端<br/>工作区外]
    KNNFE --> KNN
    KNN -. /api/internal/semantic/recall 契约预留 .-> MINING
```

## 2. MQ 契约（RocketMQ，topic 为 test 环境值，生产由 Nacos 覆盖）

| topic | tag | 生产方 | 消费方 | 消息体/语义 |
|---|---|---|---|---|
| adc_dm_data_lake_event_* | trigger-upload-completed | adc-data-collection | adc-data-management | 触发数据上传完成（ossPath=bos://…），入湖起点 |
| adc_dm_data_lake_event_* | clip-standardize-callback | adc-data-management | adc-data-mining（ClipCreatedConsumer）、adc-data-collection | clip 标准化完成（outputs.clip_no）；mining 据此登记 tagger 缺口 |
| adc_pipeline_* | clip-tagger-callback | pipeline-platform（SYSTEM_ITEM_RESULT_NOTIFY，事务 outbox+24h 至少一次投递） | adc-data-mining（PipelineCallbackConsumer） | pipeline_item_finished：instance_code/inputs.clip_no/inputs.taggers[]/outputs.results[]，与 mining PipelineCallbackMessage 逐字段对齐 |
| adc-data-mining-task-* | task-execute | adc-data-mining | adc-data-mining（自产自销） | MiningTaskMessage：taskId/roundNo/cursor/batchNo/triggerType，链式分页 |
| job-status-follow | — | adc-data-management | （datajob 状态跟随） | 见 management 06 文档 |
| Kafka 7 topic（serviceId 54/55/56/57↔4/5/6） | — | 车端 | adc-data-collection | 车端事件/配置通道，见 collection 06 文档 |

## 3. Feign / HTTP 契约

### 3.1 服务间（Nacos 服务发现）

| 调用方 → 被调方 | 契约 | 证据位置 |
|---|---|---|
| mining → pipeline-platform | PipelineRunRemoteClient.startPipelineRunByParameters；备选 RestClient POST {gw}/pipeline/api/v1/pipelines/{id}/runs/parameters；回执 data.instanceCode=pipe_run_+yyyyMMddHHmmssSSS=mining pipeline_run_id；两 run 入口免平台 Token 靠网关 | mining HttpPipelinePlatformClient；platform client 模块 |
| collection → mining | adc-data-mining-api jar：TagResultApi（写 DC_MANUAL/DC_HISTORY_MANUAL 来源 CLIP 标签，重匹配先删后写）+ TagTreeApi | collection 知识库 06；mining A/api/tag/ |
| management → mining/pipeline-platform/portal/logsim/adc-gw | 多个 Feign 客户端（含 SimPreheatFeignClient→logsim-platform） | management 知识库 06 |
| 各服务 → portal | 7 个 CommonApi（OAuth2Token/Permission/Tenant/DictData/ApiErrorLog 等），@FeignClient(name="adc-portal") | portal 知识库 04；adc-framework-common jar |
| portal → IDaaS | 出站 Feign（idaas.api-url） | portal 知识库 06 |
| knn-search → portal | token 核验 RPC | knn-search 知识库 06 |
| mining → knn-search | /api/internal/semantic/recall 契约在 knn-search 侧预留（mining 当前快照未见调用代码，时间口径与 DtRangeResolver 对齐） | knn-search 知识库 04 |
| 外部 → management | 入站 RPC /rpc-api/data/clip/list-by-ping-codes | management 知识库 04 |
| 外部 → mining | /rpc-api/mining/tag-result/*、/rpc-api/mining/tag-tree/*（免鉴权）；HTTP 回调 /admin-api/mining/taggerClip/callBack | mining 知识库 04 |

### 3.2 前端 → 后端（经网关 adc-gw / adc-open）

| 前端 | 消费的后端与接口域 |
|---|---|
| adc-portal-admin | mining /admin-api/mining/**（tag 全家族/clips/miningTask/tagger）；management /admin-api/data/**；collection /admin-api/collection/**；portal /admin-api/system\|infra/**；标注 V1 /dl/**、V2 /data-label/**；open /open/**、tc /tc/**、logsim /logsim/**、pipeline /pipeline/** |
| adc-open-frontend | portal /admin-api/open/{app,api,service-group,authorization}/**（26 端点，实现于 portal system-server controller/open/）；adc-open 网关 /web/*（3 公开端点）+ /open/** 签名转发；collection /open/rpc-api/collection/tagging-station/*（11 端点→TagStationApiImpl）。**勘误：不消费 mining/management** |
| clip-viewer | management viz /admin-api/data/viz/clips/{versions,profiles,index,member,members,sign-members,topics,topic-frame(s),sign-topics,sign-file}、/clips/{tree,file,download-zip,archive/sync}、/label/*、/sts/token、/admin/tag-tree/*；mining /mining/clips/tagSummary/byFullGroupKey、/mining/tag-modify/{submit,page,confirm,confirm/batch}、/mining/tag-tree/published；collection /collection/tagging/plan/*；portal /system/auth/refresh-token；data-label /data-label/batch-clip/page；BOS 直连为主数据通道 |
| lichtblick | management /admin-api/data/visual/layout/*（DATA_VISUAL_API_URL 布局同步）；与 portal-admin 共享门户登录 token（localStorage+父域 cookie） |
| logsim-platform-frontend | logsim-platform 服务 /logsim 前缀约 150 端点（sim/scenario/onnx-replay/hbm-replay/eval/runtime/algo/dicts/preheat/storage/dashboard）；management /data/dataset/page；portal /system/dict-data/simple-list、/system/user/page |
| knn-search-fe | knn-search /api/search/{text,clip,image,compare}、/api/search/history、/api/media/frame、/api/config/{storages,datasources,embedding-models,reranker-models,indexes,strategies} CRUD+test，共 35 端点 |

## 4. 共享存储契约

### 4.1 PG（逻辑归属）

| 表 | 写入方 | 读取方 |
|---|---|---|
| dm_clip / dm_artifact / dm_clip_frame | **adc-data-management** | mining（只读）、clip-viewer 经 viz |
| system_social_user / system_social_user_bind | **adc-portal** | mining（钉钉通知取 openid，DINGTALK=20） |
| infra_tag_* / mining_task* / tagger_* | adc-data-mining | mining；结果经 RPC 供 collection 等写入 |
| dm_trigger_data | collection 链路 | management 只读 |

### 4.2 SelectDB 数仓（外部 ETL 产出，只读）

- mining：8 视图（dws.v_tag_result_frame/v_tag_result_retrieval/v_tag_code_stat_clip_di、dwd.v_dwd_clip_tag_date、ads.ads_dm_clip_artifact/ads_dm_dataset_item/ads_tag_progress_da/v_tag_code_entity_type）。
- knn-search：与 mining **同库不同表**（帧/Clip 宽表）。
- clip_id 列装 clip_no，与 PG 同值无需转换。

### 4.3 Redis

- portal 与 adc-open（工作区外）共享 `open:auth/app/tenant` 键：adc-open 读写、portal 只 DEL。
- mining 自用：标签树快照/钉钉 token/调度锁/攒批窗口锁/错误通知计数器（见 mining 06）。

### 4.4 BOS 文件契约（算法链）

| 路径/桶 | 生产方 | 消费方 |
|---|---|---|
| collect 数据（采集分发） | 采集链路 | lane-tag-2d（下载→BEV→切 clip） |
| clips_200x100 / 全图 JSON / GT_HDMAP_V3/V4 | lane-tag-2d | gt_push_prehandle（lane_bev_2d 组件） |
| gt_push_info/{check,parse,delivery_report} | gt_push_prehandle | 产线质检/交付（gt_web_8769、send_label_api_4_pingcode 在工作区外） |
| 标准化产物/标注清单 | management | knn-search 灌库脚本（抽帧→VLM→向量） |
| clip 产物（mcap/ebag 等） | management | clip-viewer/lichtblick 直连播放（签名 URL/STS） |

## 5. 其他确证关系

- **pipeline-platform known-pipelines**：mining 本地静态配置，平台 GET /api/v1/pipelines 为权威，人工同步。
- **lichtblick ↔ clip-viewer**：设计移植参考（objectTaxonomy/colors/markerHelpers/obstacleConverters 配色/分类/几何/坐标系），非运行时依赖。
- **gt_push_prehandle ↔ pipeline-platform**：PipelineComponent 协议 + Ray 执行；由 mining tagger 派发间接触发；与 lane-tag-2d 无直接代码耦合（BOS 文件契约）。
- **wujie 微前端**：adc-portal-admin 为宿主，嵌入 open-frontend 管理后台/clip-viewer/lichtblick/logsim-fe/knn-search-fe。
- **工作区外依赖**：adc-open 网关、adc-gw 网关、logsim-platform 后端、data-label 标注服务（V1/V2）、数仓 ETL、IDaaS、模型服务（经 NLB）、Milvus（knn-search infra compose 部署）。

## 6. 已发现的跨项目风险（详见各项目 07 文档）

- mining/collection 等 dev/test/online yaml 中 Nacos AK/SK 环境变量缺省值硬编码真实密钥 → 建议轮换+纯环境变量注入。
- open-frontend .env 明文开放平台凭证；clip-viewer nginx root 与 Dockerfile COPY 目标不一致。
- management BOS webhook 前缀 /admin-api/data/bos 与安全配置遗留 data-lake 不匹配。
- gt_push_prehandle 2 处组件 CLI --output bug 及 stub 包同步隐患。