# 08 — 术语表（adc-data-collection）

> 路径约定见 [AGENT.md](AGENT.md)。每条术语附代码锚点，便于跳转验证。

## 车端触发采集（trigger 域）

| 术语 | 含义 | 代码锚点 |
|---|---|---|
| **Trigger / 触发规则** | 车端数据采集的触发条件定义（如急刹、接管），业务键 triggerId | `J/dal/dataobject/trigger/TriggerDefDO.java`；结构校验 `R/schema/trigger-def.schema.json` + `J/service/trigger/TriggerDefSchemaValidator.java` |
| **规则版本（def_version）** | 触发规则的一次快照：conditions/dataCollection/uploadPolicy/logConfig/topicGroups/region/schedule（JSONB）；draft/active/deprecated | `J/dal/dataobject/trigger/TriggerDefVersionDO.java` |
| **配置（config）** | 面向某车型+软件版本的规则集合载体；组合唯一 | `J/dal/dataobject/trigger/TriggerConfigDO.java`；`TriggerConfigService.validateConfigVehicleTypeUnique` |
| **配置版本（config_version）** | 配置内容快照 configJson + **checksum（sha256:{hex}）**；triggers 段按规则版本组装，不直接序列化实体 | `TriggerConfigService.buildConfigJson`(L498)/`buildTriggerItems`(L521)/`syncChecksumFromStored`(L906) |
| **checksum 一致性** | checksum 基于 DB 存储 configJson 的序列化串计算，与下发车端的 full_config 字符串**共用同一序列化方法**，车端可直接验签 | `TriggerConfigService.writeConfigJson`(L894)；`TriggerReleaseService.publishConfigPush`(L900) |
| **发布批次（releaseBatch）** | 一次灰度/正式/回滚发布的载体，`{configId}-v{version}-{yyyyMMddHHmmss}`；快照软件版本要求，各阶段共用 | `J/dal/dataobject/trigger/TriggerConfigReleaseDO.java`；`TriggerReleaseService.defaultReleaseBatch`(L975) |
| **灰度发布（gray）** | 指定车辆列表先行下发验证；失败暂停阈值/重试策略/生效时间独立配置 | `TriggerReleaseService.grayReleaseConfigVersion`(L113) |
| **正式发布（formal）** | 同批次灰度→正式；deliveryScope=VEHICLE_TYPE 时按车型纳管全部车辆（排除黑名单） | `TriggerReleaseService.formalReleaseConfigVersion`(L174)/`resolveVehicleIdsByType`(L443) |
| **回滚（rollback）** | 按每车发布时快照的 rollbackConfigId/Version 再下发；**一次性、不重试、不暂停、立即生效**；须先结束发布 | `TriggerReleaseService.rollbackConfigRelease`(L282)；快照写入 `prepareStageDeliveries`(L831) |
| **单车下发记录（delivery）** | deliveryId=`{batch}-{phase}-{vin}`；同批次同阶段同车一条；21 态状态机（含 retry_pending/retrying） | `J/dal/dataobject/trigger/TriggerConfigDeliveryDO.java`；`J/enums/trigger/TriggerConfigDeliveryStatus.java` |
| **串行推进** | 同批次同阶段同一时刻只允许一辆车 in-flight；ACK/超时/重试后推进下一辆 | `TriggerReleaseService.advanceNextConfigDelivery`(L1144)/`doAdvanceNextConfigDelivery`(L1164) |
| **必达（guarantee）** | 每分钟兜底：每车最新 delivery 为 TIMEOUT 且在线+版本匹配→重发（retryCount 归零，保持超时终态不回退发布中）；FAILED 不重试 | `TriggerReleaseService.guaranteeUnsuccessfulDeliveries`(L672)/`doGuaranteeSend`(L755)；`TriggerConfigDeliveryJob`(cron 每分钟) |
| **车辆离线跳过** | 离线/软件版本不匹配车辆置本阶段 TIMEOUT+「车辆离线，跳过下发，待上线后自动补发」；**该文案关键词被必达清理逻辑依赖不可改** | `TriggerReleaseService`(L84 注释)；`cleanupOlderOfflineSkippedDeliveries`(L729) |
| **触发事件（event）** | 车端命中规则后上报的一次采集事件，eventId 车端生成；9 态状态机；**merged 为事件级终态** | `J/dal/dataobject/trigger/TriggerEventDO.java`；`J/enums/trigger/TriggerEventStatus.java`；`TriggerEventService.reportEvent`(L105) |
| **VIN vs 车编号** | vehicleId=VIN（17 位车架号，Kafka 信封/心跳/任务用）；reportedVehicleId=车编号（如 E2521_2287，入湖消息/管理展示用） | `TriggerCommonUtils.isValidVin`(L93)；`TriggerEventDO`(L42/L50 注释) |
| **引用事件（refEventIds）** | 事件间文件复用关系；同 filePath 跨事件状态联动（排除同事件其他 task，防旧任务迟到回执覆盖新任务） | `TriggerUploadService.syncFileStatusToRelatedTasks`(L1528)/`syncRefEventFileStates`(L1482) |
| **上传规则引擎** | 云端上传决策：引擎（车型 JSONB+版本范围+周期+defaults）→规则（triggerId 引用+ovr 四段覆盖 sensors/limit/sch/ext，mode=global/custom）；**三段漏斗匹配，多命中取 ID 最小** | `J/service/trigger/UploadRuleEnginePolicyService.matchPolicy`(L99)；`J/dal/dataobject/trigger/UploadRuleEngineDO.java`/`UploadRuleEngineRuleDO.java` |
| **策略快照** | 事件上报时匹配一次，生效策略随事件落库（uploadRuleEngineId+uploadRulePolicy）；建任务/补偿/重传**读快照不重新匹配** | `TriggerEventService.doReportEvent`(L160-163)；`TriggerUploadService.decideUpload`(L854) |
| **默认策略** | 未命中引擎：只回传必要数据源 NECESSARY_SENSORS=[vehicle_body, front_camera]，次数大小不限 | `UploadRuleEnginePolicyService.systemDefaultPolicy`(L323)/L63 |
| **传感器白名单过滤** | **仅 .ebag 文件参与**：文件名含 lidar→lidar；含 camera→按传感器名；其余→vehicle_body；非 ebag 直接保留 | `TriggerUploadService.retainFilesBySensors`(L964) |
| **配额（quota）** | 引擎+trigger+周期（day/week/month）维度计数/大小上限；超限动作 REJECT（跳过回传）/DEGRADE（降级必要文件）；and/or 组合；**upsert 与建任务同事务，每小时对账** | `UploadRuleEnginePolicyService.checkQuota`(L369)/`increaseUsage`(L400)/`reconcileQuotaUsage`(L519)；`J/dal/dataobject/trigger/UploadRuleQuotaUsageDO.java` |
| **上传任务（task）** | taskId=`task-{eventId}-{seq:04d}`；**多次重传落同一 taskId**（历史新建模式兼容，取 id 最大最新）；7 态 | `TriggerUploadService.doCreateUploadTask`(L143)/`findUploadTaskByEventId`(L821)；`J/enums/trigger/TriggerTaskStatus.java` |
| **STS 凭证** | 百度 BOS 临时上传凭证：ACL 限定 `bucket/{prefix}*`，权限 PutObject/AbortMultipartUpload/ListParts/CompleteMultipartUpload，7200s；**secret/session_token 不落库**，sts_meta_json 只存元数据 | `J/util/BosUtil.getSessionToken`(L229)；`TriggerUploadService.requestTriggerStsCredentials`(L1680)/L1922 注释 |
| **上传前缀** | `{root}/L4/{yyyyMMdd}/{vin}/{eventId}/`，root 默认 back_data/trigger_data，bucket 默认 adc-data-back-test | `TriggerUploadService.buildTriggerUploadPrefix`(L1757)；`J/framework/bos/config/BosProperties.java` |
| **车端直传** | 车端拿 STS 直接写 BOS，文件不经过本服务；状态经 Kafka serviceId=56 回执 | `TriggerUploadService.updateSingleUploadStatus`(L446)/`updateAllUploadStatus`(L473) |
| **失败优先** | 任一文件 FAILED→任务立即 FAILED（不等其余终态）；全 SKIPPED 不聚合（事件保持 REJECTED_UPLOAD） | `TriggerUploadService.completeTaskIfAllFilesFinished`(L1228) |
| **过期恢复两入口** | EXPIRED 任务只能由车端 auth ack（→UPLOADING）或重签 STS（→AUTHORIZED）恢复；repair 不回退 | `TriggerUploadService.handleUploadAuthAck`(L1788)/`applyRefreshedStsMeta`(L1952)/`repairUploadTaskStatus`(L1141) |
| **下发次数限制** | upload/files 每任务 Redis 原子计数最多下发 3 次（TTL 7 天）；车端拉取默认 5 任务上限 20 | `TriggerUploadService.handleUploadFilesRequest`(L1848)/`tryIncrementDeliverCount`(L1969) |
| **数据入湖** | 任务 COMPLETED 后发 RocketMQ trigger-upload-completed（ossPath=bos://bucket/key）；**task 级原子：缺 oss_key 整体暂缓；成功才标记 dataLakeSent** | `TriggerUploadService.sendUploadCompletedMessage`(L1600)；`J/mq/producer/DataLakeEventProducer.java` |
| **合并完成（MERGED）** | adc-data-management 合并处理落 dm_trigger_data（同库共享表，只读）；本服务 60s 轮询 countByEventId>0→CAS 置 MERGED | `J/job/trigger/TriggerUploadTaskJob.markDataMergedScheduled`(L253)；`J/dal/postgresql/trigger/TriggerDataMapper.java` |
| **BOS 反查补偿** | 车端已传但回执丢失：按 prefix+fileName listObjects 精确匹配补 COMPLETED/etag/size | `TriggerUploadService.compensateUploadedFilesFromBos`(L494)/`findBosObject`(L755) |
| **事件历史（history）** | append-only 全生命周期留痕，21 个语义化方法，level=info/success/warning/error | `J/service/trigger/TriggerEventHistoryService.java`；`J/dal/dataobject/trigger/TriggerEventHistoryDO.java` |
| **心跳（heartbeat）** | 一车一行 upsert；app_version 字符串解析为模块→版本 JSONB；双域控资源指标；**在离线以服务端 receiveTime 为基准，16s 无心跳离线** | `TriggerKafkaUpstreamServiceImpl.upsertVehicleHeartbeat`(L198)/`resolveSoftwareVersions`(L345)；`J/job/trigger/TriggerVehicleHeartbeatJob.java`(L24) |
| **在离线日志** | 切换事件写 logger VEHICLE_HEARTBEAT_STATUS_LOG→独立文件 vehicle-heartbeat-status.log（纯 JSON）→SLS 采集；查询走 GetLogs | `J/service/trigger/TriggerVehicleHeartbeatLogService.java`；`R/logback-spring.xml`(L30-41/L68)；`TriggerVehicleSlsQueryService.java` |
| **PingCode 工单** | critical/high 事件自动建单（策略 allowsCreatePingcode+sync-enabled）；**创建时不指定责任人**；MERGED 后按 owner-triggers 配置+Redis 成员反向缓存分配（条件更新 isNull 防重） | `TriggerEventService.ensurePingCodeIssue`(L417)/`assignPingCodeAssignee`(L492)/`resolvePingCodeAssigneeId`(L716)；`J/framework/pingcode/` |
| **驾驶员语音匹配** | 每 2min 拉近 1 天未匹配事件±30s 窗口语音记录（batch100），结果写事件 audioRecordsJson，地址回写 PingCode 自定义属性 | `J/service/trigger/DriverAudioMatchService.java`；`J/job/trigger/TriggerDriverAudioJob.java`；`J/framework/driveraudio/` |
| **磁盘告警** | 每 5min 扫心跳磁盘超阈值→钉钉 webhook（@车辆负责人），同车冷却 3600s；默认关闭 | `J/service/trigger/TriggerDiskAlertService.java`；`J/framework/dingtalk/DingTalkRobotService.java`；TriggerProperties.DiskAlert |
| **上行/下行协议** | 上行 serviceId 54(配置)/55(事件)/56(上传)/57(心跳)；下行 4(config)/5(event)/6(upload)+subFunc；信封 source=TRIGGER、body 为 JSON 字符串 | `J/service/trigger/TriggerKafkaUpstreamServiceImpl.dispatchTriggerKafkaUpstream`(L141)；`J/service/trigger/TriggerDownlinkPublisher.java` |

## 打标与 CLIP 匹配（tagging 域）

| 术语 | 含义 | 代码锚点 |
|---|---|---|
| **打标计划（plan）** | 一次打标任务的范围定义：标签明细圈选+车辆白名单+日期区间；planNo=32 位 URL-safe 随机串**兼作共享链接令牌**；创建即进行中（无草稿态） | `J/service/tagging/TagPlanServiceImpl.createPlan`(L52)；`R/sql/tagging/dc_tag_schema.sql` |
| **计划明细（plan_item）** | 一行=打标台一个可点击按钮（tagCode+tagValue+目录路径快照）；更新计划**复活式覆盖**（软删后按唯一键复活）保证 id 稳定、记录溯源不断链 | `TagPlanServiceImpl.updatePlan`(L79)；`R/mapper/tagging/TagPlanItemMapper.xml`(reviveById) |
| **tag_tree_version 快照** | 计划创建/最后修改时的上线标签树版本；该计划记录写 mining 结果时的 tag_tree_version 来源（计划缺失回退 mining 当前版本） | `dc_tag_schema.sql`(dc_tag_plan 注释)；`ClipMatchEngine.resolvePlanVersion`(L246) |
| **访问码（accessCode）** | 8 位大写字母+数字，全表唯一，**独立于计划（一码可访问多计划）**；绑定 tagger+有效期；状态 1 生效/2 过期/3 停用 | `J/service/tagging/TagAccessCodeServiceImpl.java`(CODE_LENGTH=8/generateUniqueCode L102) |
| **stationToken / 会话** | 登录签发 UUID，Redis TTL 8h **滑动续期**；外网无平台登录态，安全=访问码+会话双层；经 adc-open 网关转发 | `J/dal/redis/tagging/TagStationSessionRedisDAO.java`；`A/api/tagging/TagStationApi.java` |
| **防爆破** | 同访问码连续失败≥5 次锁 15min（计数键自带 TTL），成功清零 | `J/dal/redis/tagging/TagLoginLockRedisDAO.java`；`TagStationServiceImpl.login`(L108) |
| **作业（task）** | 同计划+同车+同业务日唯一进行中：**同访问码复用（断线续打）/异码互斥（31131）**；状态 1 进行中/2 已提交/3 已作废 | `J/service/tagging/TagTaskServiceImpl.openTask`(L36) |
| **打点（start/stop）** | 进行中打点是**易失运行态**：Redis HSETNX `running:{taskId}` field=planItemId value=服务端起始毫秒；stop 原子取出删除；服务重启由前端离线重放兜底 | `J/dal/redis/tagging/TagRunningRedisDAO.java`；`TagStationServiceImpl.start`(L262)/`stop`(L283) |
| **服务端盖章** | 记录起止时间以服务端毫秒为准（客户端时刻仅存 client_ext 供偏差监控）；end≤start 修正为 start+1；**超 24h 截断**（与 DB CHECK 一致） | `TagStationServiceImpl.stop`(L283-310)；`dc_tag_schema.sql`(duration_ms CHECK) |
| **幂等（clientRequestId）** | stop/补录/删除 SETNX TTL 48h，重放返回 duplicate | `J/dal/redis/tagging/TagIdempotencyRedisDAO.java` |
| **忘关打点废弃** | submit 时仍在进行中的打点**直接废弃不落记录**（时长过长会匹配大量无用 CLIP），回传 discardedPlanItemIds 提醒前端 | `TagStationServiceImpl.submit`(L397) |
| **记录（record）** | 核心事实表：绝对毫秒左闭右开区间；状态 **1 待筛选(不参与匹配)/2 已筛选(参与匹配)/3 已作废**；input_mode 1 实时/2 补录；**状态变更不触发 CLIP 匹配** | `J/dal/dataobject/tagging/TagRecordDO.java`；`J/enums/tagging/TagRecordStatusEnum.java`/`TagRecordActEnum.java` |
| **筛选（batch-act）** | 运营批量 confirm(1→2)/withdraw(2→1)/invalidate(1,2→3)，≤500，CAS 只改允许源状态行 | `J/service/tagging/TagRecordServiceImpl.batchAct`(L66)；`R/mapper/tagging/TagRecordMapper.xml`(batchUpdateStatus) |
| **CLIP** | 标准化后的数据切片（通常 30s），全名格式 `clip_{车编号}_{yyyyMMdd}_{起始17位毫秒}_{结束17位毫秒}`；**车编号自带下划线，解析从尾部固定段位反推** | `J/service/tagging/support/ClipNoParser.parse`(L44) |
| **CLIP 台账（dc_tag_clip）** | 消息订阅落库的元数据台账（不存数据本体）；clip_id=item_key=消费幂等键=mining entity_id；match_status 1 待匹配/2 已匹配/3 无命中/4 失败 | `J/dal/dataobject/tagging/TagClipDO.java`；`TagClipServiceImpl.handleResolvedCallback`(L108) |
| **标准化回调** | clip_standardize 流水线 pipeline_item_finished 事件（RocketMQ 同入湖 topic，tag=clip-standardize-callback）；**item_key 权威，与 inputs/outputs.clip_no 三处交叉校验，冲突判永久错误丢弃** | `J/mq/consumer/ClipStandardizeCallbackConsumer.java`；`J/mq/message/tagging/ClipStandardizeCallbackMessage.java`；`TagClipServiceImpl.resolveClipNo`(L149) |
| **匹配引擎四步** | ①同车+已筛选+毫秒正重叠粗筛（半开区间，首尾相接不命中，允许跨零点）②逐条交集③按(tagCode,tagValue)分组合并覆盖段（**有空档拆多行绝不外扩**）④每段一行 | `J/service/tagging/support/ClipMatchEngine.match`(L76)/`intersect`(L127)/`mergeSegments`(L145)；`R/mapper/tagging/TagRecordMapper.xml`(selectMatchCandidates) |
| **主贡献记录** | 覆盖段内重叠时长最长的记录（并列取 id 最小，结果稳定可复现）；source_id=其 id，creator/updater=其打标人（保留人工归属） | `ClipMatchEngine.buildResultRow`(L180) |
| **source_ext** | 结果行扩展 JSON：primaryRecordId/段起止/totalOverlapMs/**coverageRatio(段长÷CLIP时长,4位小数)**/matchTrigger(CLIP_ARRIVED/MANUAL_REMATCH)/rematchReason/全量贡献 records | `J/service/dto/tagging/TagResultSourceExtDTO.java`；ClipMatchEngine |
| **DC_MANUAL / DC_HISTORY_MANUAL** | 本链路写入 mining 的两个来源：人工打标/历史导入打标（主记录 creator=history_import 时后者）；**责任边界：只删/写这两个来源，不碰 AI/挖掘来源** | `J/service/tagging/support/TagResultRpcManager.java`(OWNED_SOURCES L33)；`ClipMatchEngine.resolveSource`(L241) |
| **taggerKey 占位** | 本链路无 tagger 注册表打标器，tagger_key=source 编码占位 | `ClipMatchEngine.buildResultRow`(L226-228 注释) |
| **先删后写** | 匹配写入前 deleteByEntity（限定 source）再 createTagResult 批量；重投/重匹配幂等的基础 | `TagResultRpcManager.deleteByClip`(L70)/`writeResults`(L41)；`TagClipServiceImpl.matchAndWriteLocked`(L264) |
| **季度分区窗口** | mining infra_tag_result 按 create_time 分区；详情查询只查最近匹配时间所在季度（matchTime→receiveTime→createTime 锚点），保证单分区命中 | `TagClipServiceImpl.resolveResultPartitionRange`(L405) |
| **手动重匹配（rematch）** | ids≤200 去重，reason 缺省=`{操作人}重算`；逐条 clip 锁内重跑；BUSY→conflictCount，单条失败不阻断（部分成功语义） | `TagClipServiceImpl.rematch`(L199) |
| **批量匹配任务** | 异步 keyset 分页（upperId 快照+lastId 推进，每批 500）；workers 4 线程；**集群全局锁单任务**；进度 Redis TTL 7 天；**执行实例失联判 INTERRUPTED 不自动续跑**；条件按每批读取时判断非提交时快照 | `J/service/tagging/support/TagClipBatchTaskManager.java`(submit L64/execute L88/get L131)；`TagClipServiceImpl.runBatchMatch`(L312)；`J/enums/tagging/TagClipMatchPolicyEnum.java` |
| **匹配锁三错误** | 31180 BUSY（竞争失败）/31181 INTERRUPTED（中断）/31182 LOCK_UNAVAILABLE（锁服务异常）——**MQ 消费侧无条件重投**（可能尚未落台账） | `J/service/tagging/support/TagClipMatchLockManager.execute`(L24)；`ClipStandardizeCallbackConsumer.retryOrFail`(L54) |
| **面板（panel）** | 打标台按钮目录树：外网按本计划明细还原；管理端按车+日期**跨进行中计划合并去重**（(tagCode,tagValue) 保留首条），@PermitAll+@TenantIgnore | `TagStationServiceImpl.panel`(L221)；`J/service/tagging/TagPanelServiceImpl.getPanel`(L36) |
| **目录展开** | 记录页按 categoryCode 筛选→mining TagTreeApi 展开后代 tagCode 集合下推；**展开为空直接返回空页**（防空 IN 退化全表查询） | `J/service/tagging/support/TagTreeRpcManager.java`；`TagRecordServiceImpl.getRecordPage`(L44) |

## 通用/基础设施

| 术语 | 含义 | 代码锚点 |
|---|---|---|
| **默认租户** | 业务恒租户 1；Kafka 消费/定时任务手动设 TenantContextHolder | `J/enums/trigger/TriggerConstants.java`(DEFAULT_TENANT_ID)；`DataLakeProperties.defaultTenantId`；`J/job/aop/ScheduledTaskLockAspect.java`(L54) |
| **定时任务集群锁** | @Around 拦截所有 @Scheduled，Redisson `lock:scheduled:{类}#{方法}`，**wait=0 抢不到立即跳过**/lease=55s；@RunOnEveryNode 可豁免（当前未使用） | `J/job/aop/ScheduledTaskLockAspect.java`/`RunOnEveryNode.java` |
| **操作人解析** | 登录用户名→昵称→system/userId 兜底（查共享表 system_users）；外网=tagger；MQ/Job=system | `J/service/trigger/TriggerOperatorResolver.java` |
| **时间字段强制刷新** | trigger DO 纯 POJO，DataCollectionDBFieldHandler.updateFill 强制刷新 updateTime（框架默认仅 null 填充，select 后 update 会带旧值） | `J/framework/mybatis/handler/DataCollectionDBFieldHandler.java` |
| **JSONB TypeHandler** | Map/List/StringList/CategoryPath/LocalDateTime 等 6 个显式处理器；DO @TableField(typeHandler=…) 声明，不依赖包扫描 | `J/framework/mybatis/typehandler/`；`J/framework/mybatis/MybatisPlusConfiguration.java` |
| **框架路径前缀** | controller.admin 包自动加 /admin-api；RPC 契约自带 /rpc-api/collection 全路径 | `J/controller/admin/tagging/TagPanelController.java`(类注释)；`A/enums/ApiConstants.java` |
| **数据湖事件 topic** | adc_dm_data_lake_event_{env}：本服务生产 trigger-upload-completed、消费 clip-standardize-callback；slice/raw-data 四 tag 预留未用 | `J/framework/datalake/config/DataLakeProperties.java` |
| **共享表** | dm_trigger_data（data-management 维护，只读 countByEventId）；system_users（portal 用户，只读） | `J/dal/postgresql/trigger/TriggerDataMapper.java`；`J/dal/postgresql/system/SystemUserMapper.java` |
| **契约钉版** | adc-data-mining-api 显式 1.0-SNAPSHOT（跨服务契约不能用 ${revision}）；@EnableFeignClients 扫描 com.deepway.adc.datamini.api | 根 `pom.xml`(L35 注释)；`J/DataCollectionApplication.java` |
