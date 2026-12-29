# 08 — 领域术语表（adc-data-management）

> 路径约定见 [AGENT.md](AGENT.md)。术语按域分组，释义以代码实现为准。

## clip 与产物

| 术语 | 释义 |
|---|---|
| **clip** | 一段自动驾驶采集数据片段（通常几十秒），业务键 `clip_no`；PG `dm_clip`，本服务写、mining 只读 |
| **切分（segment）** | 从 slice/raw 数据按事件/时间切出 clip 的流水线过程；回调 tag `clip-segment-callback` |
| **artifact（产物）** | clip 的文件产物，`dm_artifact`；类型 clip.raw_segment（原始段）/ clip.mcap / clip.calib（标定）/ gt（真值） |
| **产物替换** | 新版本产物落库时旧 AVAILABLE→EXPIRED，血缘 DERIVED_FROM/VERSION_OF 记录派生关系（replaceArtifactWithLineage） |
| **标准化（standardize）** | pipeline-platform 流水线把 clip 处理成对齐帧数据；成功后 clip=STANDARDIZED，回写 standardizationVersion/Fingerprint |
| **标准化指纹（fingerprint）** | 标准化产物内容指纹，用于判断版本/路径是否变化（未变跳过替换） |
| **相机有损（camera lossy）** | 标准化后的旁路增强流水线：相机图片有损压缩（clip-camera-lossy-pipeline-id），失败不兜底 |
| **帧索引（frame index）** | `dm_clip_frame.frame_ids`（jsonb 数组），来源 `aligned/label_10hz/index.json` 的 frames[].frame_id；一 clip 一行覆盖 |
| **10hz / label_10hz** | 标注对齐帧率（10Hz）目录约定 |
| **离线 clip（offline）** | 标准化回调到达时本服务未建档的 clip，回调侧补注册（registerOfflineClip/registerOfflineRawSegment） |
| **质检（quality）** | clip 质量状态 PASS/WARNING/FAIL；通过率分母=已有质检结果数 |
| **生命周期（lifecycle）** | ACTIVE/ARCHIVED/DEPRECATED |

## 标注与 GT

| 术语 | 释义 |
|---|---|
| **GT（Ground Truth）** | 标注真值数据；artifactType=gt，带 gtVersion/gtPath |
| **标注回传（annotation callback）** | 标注平台批量回传 clip 标注状态；accepted 需 gtVersion+gtPath；labelStatus jsonb_set 原子合并 |
| **labelStatus** | `dm_clip.label_status` jsonb：taskType → {status, gtVersion, gtPath…}；删键=撤销交付 |
| **taskType** | 标注任务类型；GT 数据集按 taskType 全局唯一（跨租户） |
| **GT 撤销（revoke）** | 白名单 taskType 内：GT 产物置 DEPRECATED + labelStatus 删键 |
| **skipCopy** | GT 已在目标位置时 MQ 消息标记，消费侧只登记不拷贝 |
| **送标（ANNOTATION）** | 数据集来源类型之一：送标注平台标注的数据集（唯一支持删除的类型） |

## 数据集

| 术语 | 释义 |
|---|---|
| **数据集（dataset）** | clip 集合的业务容器，`dm_dataset`；来源 MANUAL（人工）/MINING（挖掘）/GT/ANNOTATION |
| **版本（version）** | 数据集的不可变快照单元；BUILDING（草稿可编辑）→RELEASED（冻结+资产）→DEPRECATED |
| **条目（item）** | 版本内一行=一个 clip（itemNo=clipNo），`dm_dataset_item`；payload jsonb 携带扩展信息 |
| **pt** | 条目分区日期字段（yyyyMMdd），发布时仅填空不覆盖 |
| **挖掘轮次（round / miningRound）** | adc-data-mining 挖掘任务的执行轮次；MINING 数据集版本绑定轮次，CAST INTEGER 单调更新 |
| **导入任务（import job）** | 从 mining 分页拉 clip 入版本的异步任务；PENDING/QUEUED/RUNNING/SUCCESS/FAILED；心跳 600s 超时恢复；同数据集串行（QUEUED 晋升） |
| **资产（asset）** | 发布时生成的三对象：manifest.json（schema dataset-manifest/v1）/ items.parquet（Avro+SNAPPY）/ statistics.json；路径 datasets/{datasetNo}/{versionNo}/ |
| **manifest** | 版本清单文件，含 checksum/条目统计；跨云同步与预热的前置校验对象 |
| **冻结（freeze）/ 归档（archive）** | 数据集 ACTIVE→LOCKED（只读）→ARCHIVED |
| **血缘（lineage）** | dm_dataset_lineage / dm_artifact_lineage：版本/产物间派生关系（无 tenant_id） |
| **预热（preheat）** | 仿真（SIMULATION）数据集发布后调 logsim-platform 预加载数据；NOT_PREHEATED/NOT_REQUIRED/PENDING/RUNNING/SUCCEEDED/PARTIAL/FAILED/CANCELLED；FAILED/CANCELLED 可重触发 |
| **useType / usageType** | 版本使用类型 / 数据集用途（REPLAY 回放、SIMULATION 仿真等）；REPLAY+SIMULATION 条目预热置 NOT_REQUIRED |
| **副本（replica）** | 版本在某目标云的可用状态，`dm_dataset_version_replica`；AVAILABLE/NOT_AVAILABLE；副本矩阵=行版本×列目标 |
| **跨云同步（dataset sync）** | 版本资产+clip 数据从 BOS 复制到目标云（OSS/S3）；任务 SCANNING→COPYING→终态；明细行 PENDING→SUCCEEDED/SKIPPED/FAILED/CANCELLED |
| **_SYNC_SUCCESS** | 目标桶版本目录下的收敛标记文件（schema dataset-sync/v1）；isValid 逐字段校验+clip_count==itemCount；fastPath 免重拷 |
| **without-record** | 流水线节点一内网接口：判定哪些 clip 在目标云无成功记录（跨任务复用），游标单批 ≤5000 |
| **attempt** | 同步任务/明细的重试代数；回调归属校验拦截旧代消息 |
| **force retry** | 强制重同步：先删目标 _SYNC_SUCCESS，全部明细重置+replica 置 NOT_AVAILABLE 整体重跑 |
| **标签分布（tag dist）** | 数据集详情页标签统计，透传阿里云 API 网关外部接口（TagDistFeignClient） |

## 入湖三域

| 术语 | 释义 |
|---|---|
| **入湖** | 采集数据上传对象存储后登记进数据湖的过程：BOS 事件 webhook → MQ → raw/slice/trigger |
| **raw data（原始数据）** | 一次采集记录（yaml 描述或 ebag 目录），`dm_raw_data`；dataSource=collect（数采）/test（测试车） |
| **bag file** | raw 下的单个 bag 文件，`dm_bag_file`；clip 通过 dm_clip_bag_file_ref 关联纳秒区间 |
| **ebag** | 事件触发包格式；master/slave 双设备配对后切 clip |
| **master/slave 配对** | 主从设备 raw 数据按时间容差 3s/覆盖比例 5%/宽限 7 天配对（Redis 队列+每日 DB 兜底） |
| **slice data（切片数据）** | 边缘切片作业产出的文件，`dm_slice_data`；解压（unzip）后触发切 clip 与 mcap 转换 |
| **trigger data（触发数据）** | 事件触发包登记，`dm_trigger_data`；uploaded_ebag Redis 集合攒批 → ebag 合并流水线 |
| **alg 模块** | 切片 moduleName 之一（算法包），有临时批量触发接口与包大小告警（5GB） |
| **qc** | 切片质检状态/报告路径（qcStatus/qcReportPath） |

## viz 可视化

| 术语 | 释义 |
|---|---|
| **viz / cloud_viewer / clip-viewer** | 前端可视化项目；后端 viz 接口全 @PermitAll（无登录态直调） |
| **viewer layout** | clip 根下 `viewer/` 目录约定：viewer_manifest.json、data.tar、index.parquet、payload.tar、payload.zst.tar；相机 viewer/camera/<name>/data.tar |
| **member（成员）** | TAR 包内单个文件（图片/PCD 等）；句柄=tarKey+偏移+长度 |
| **BIMG** | 批量成员字节的打包格式（BimgPacker） |
| **预签名（sign）** | 后端只返回 BOS 签名 URL+字节区间，浏览器直连 BOS 取数（不经手字节流）；默认 60min |
| **topic** | ROS/mcap 消息通道；topic parquet 存帧 payload_json；TopicFrameCache（Caffeine）缓存 |
| **profile（对齐 profile）** | 标准化版本下的帧对齐方案（含 primary） |
| **Foxglove** | 外部可视化工具；mcap 转换完成后生成 Foxglove URL 回贴 PingCode |
| **mcap** | ROS 消息录制格式；mcap-convert 流水线产出 viz 数据（dm_viz_data） |
| **STS** | BOS 临时上传凭证（viz 前端上传用） |
| **RT 治理** | viz 索引响应时间优化计划（.trae/documents/viz-index-rt-optimization.md，**未实现**） |

## datajob 边缘作业

| 术语 | 释义 |
|---|---|
| **datajob 域** | 复刻 autodrive-data-platform 的边缘切片作业系统（J/service/datajob/） |
| **req job（请求作业）** | 一次切片请求，`data_job_req`；按数据位置拆成多个 data_job |
| **data job** | 下发到具体位置（Cloud/Edge）的执行单元，`data_job` |
| **data_raw_index** | 边缘原始数据索引（车/日期/位置/路径），分发依据 |
| **data_scene_index** | 切片场景结果索引（scene 状态 INIT→SLICE→Uploading→SUCCESS/FAIL） |
| **edge agent** | 边缘端代理，WebSocket `/ws/v1/data-slice-agent` 长连接；edge_agent 表记录 connNode/sessionId |
| **location（Cloud/Edge）** | 数据所在位置类型；Edge 走 WS 下发，Cloud 走云端流水线 |
| **job-status-follow** | 延迟 MQ 状态跟进 topic（RocketMqSender 延迟级别 SEC_1..HOUR_2） |
| **rt_task_events** | PingCode 问题事件表：webhook 落库 → 自动切片 → 数据地址回绑 |
| **PingCode** | 外部项目管理平台（工作项/bug）；tui/trigger 创建来源工作项定时同步 |
| **自动切片（auto-slice）** | PingCode 问题 → rt_task_events → 下发边缘切片任务 → 结果回贴 |

## 基础设施

| 术语 | 释义 |
|---|---|
| **BOS** | 百度对象存储（主存储）；路径归一 `bos:/` 单斜杠 |
| **OSS / S3** | 阿里云/AWS 对象存储（跨云同步目标）；ObjectStorageUtilFactory 按 scheme 路由 |
| **pipeline-platform** | 公司流水线平台；本服务经 PipelineService.start 发起 run，MQ 接收回调 |
| **入湖 topic** | adc_dm_data_lake_event_*（单 topic 多 tag，mining 共消费） |
| **TenantBaseDO** | 框架多租户基类（tenant_id+审计+逻辑删）；ignore-tables 6 张表豁免 |
| **l2 / l4 租户** | DataLakeTenantResolver 按 bucket+path 判定的租户（l2=2，l4/默认=1） |
| **StoragePathInterceptor** | MyBatis 拦截器：@NormalizeStoragePath 字段写库前路径归一 |
| **casXxx / xxxGuarded** | Mapper 条件 UPDATE 的 CAS 命名约定（影响行数判定成败） |
| **self 注入** | 注入自身代理调用 @Transactional/@Async 方法，规避同类自调用 AOP 失效 |
| **@RunOnEveryNode** | 定时任务豁免全局锁注解（每节点执行，WS 会话亲和场景） |
| **看门狗（lease=-1）** | Redisson 锁自动续期模式（版本发布/同步任务/帧刷数） |
| **Nacos** | 注册中心+配置中心；adc-data-management-{profile}.yaml 远端配置 |
| **adc-gw** | 公司网关；viz 标签树透传目标（Bearer token） |
| **logsim-platform** | 仿真平台；数据集预热 Feign 目标 |