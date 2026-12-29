# 04 — API 清单（adc-data-collection）

> 路径约定见 [AGENT.md](AGENT.md)。框架对 `**.controller.admin.**` 包自动加 `/admin-api` 前缀（`J/controller/admin/tagging/TagPanelController.java` 类注释明确），类上 @RequestMapping 只写业务路径。
> RPC 契约须自带全路径：`/rpc-api/collection/**`（`A/enums/ApiConstants.java`，RPC_PREFIX=RpcConstants.RPC_API_PREFIX+"/collection"）。
> 管理端共 10 Controller / 70 端点；RPC 1 契约 / 11 端点。响应统一 `CommonResult<T>`。

## 1. 健康检查（DataCollectionController）

`J/controller/admin/DataCollectionController.java`，@RequestMapping(ApiConstants.PREFIX="/data/collection")：

| 方法 | 路径（含框架前缀） | 说明 |
|---|---|---|
| GET | `/admin-api/data/collection/health` | 健康检查，返回 {application, status:UP}。**README.md 写的 `/data/collection/health` 未含框架前缀，以实际映射为准** |

SecurityConfiguration 对 `/data/collection/**` 与 `/rpc-api/collection/**` permitAll（`J/framework/security/config/SecurityConfiguration.java`）。

## 2. Trigger 管理端（TriggerController，40 端点）

`J/controller/admin/trigger/TriggerController.java`，前缀 `/admin-api/collection/trigger`。委派 TriggerConfigService / TriggerReleaseService / TriggerEventService / TriggerUploadService / TriggerKafkaUpstreamServiceImpl / TriggerVehicleSoftwareVersionService。

### 2.1 规则定义与版本（7）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/defs` | 查询 Trigger 规则列表（TriggerDefPageReqVO） |
| POST | `/defs` | 创建规则（TriggerDefReqVO，TriggerDefSchemaValidator draft-07 校验） |
| PUT | `/defs/{id}` | 更新规则 |
| DELETE | `/defs/{id}` | 删除规则（软删） |
| POST | `/defs/versions` | 创建规则版本（TriggerDefVersionReqVO） |
| PUT | `/defs/versions/{id}` | 更新规则版本 |
| GET | `/defs/versions` | 分页查询规则版本 |

### 2.2 配置与版本（10）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/configs` | 查询配置列表 |
| POST | `/configs` | 创建配置（车型+软件版本组合唯一） |
| PUT | `/configs/{id}` | 更新配置 |
| DELETE | `/configs/{id}` | 删除配置 |
| POST | `/configs/copy` | 复制配置（基于源配置创建新车型/软件版本配置，TriggerConfigCopyReqVO） |
| POST | `/configs/versions` | 创建配置版本（triggerRefs 引用规则版本快照组装 configJson） |
| POST | `/configs/versions/import` | JSON 导入配置版本（自动补建缺失规则定义） |
| PUT | `/configs/versions/{id}` | 更新配置版本（重建 triggers 段+checksum） |
| GET | `/configs/versions` | 分页查询配置版本 |
| POST | `/configs/versions/rollback` | 回滚配置版本（以目标版本内容新建 DRAFT 新版本） |

### 2.3 发布与下发（11）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/vehicles/software-versions` | 查询车辆软件版本列表（心跳提取去重） |
| POST | `/configs/versions/gray-release` | 灰度发布（新建批次，TriggerReleaseReqVO：vehicleIds/failurePauseThreshold/retryStrategy/effectiveTime/grayTag） |
| POST | `/configs/versions/formal-release` | 正式发布（同批次灰度→正式，TriggerFormalReleaseReqVO：deliveryScope=VEHICLE_TYPE 时按车型纳管+excludedVehicleIds） |
| GET | `/configs/deliveries` | 查询单车下发记录（configId/vehicleId/vehicleType/deliveryStatus） |
| GET | `/configs/releases` | 分页查询发布批次 |
| POST | `/configs/releases/{releaseBatch}/pause` | 手动暂停批次（TriggerReleasePauseReqVO） |
| POST | `/configs/releases/{releaseBatch}/finish` | 手动结束批次（TriggerReleaseFinishReqVO） |
| POST | `/configs/releases/{releaseBatch}/rollback` | 回滚批次（按每车发布时快照的回滚配置再下发，TriggerReleaseRollbackReqVO） |
| GET | `/configs/releases/{releaseBatch}/rollback/deliveries` | 查询回滚阶段下发记录 |
| GET | `/configs/releases/{releaseBatch}/stage-summary` | 灰度/正式阶段车辆状态汇总（TriggerReleaseStageSummaryRespVO） |
| GET | `/configs/releases/{releaseBatch}/deliveries` | 分页查询批次下发记录 |

### 2.4 事件与上传（12）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/events` | 查询事件（TriggerEventPageReqVO：vehicleIds/triggerIds/eventStatus/softwareVersion 等） |
| GET | `/events/{eventId}/detail` | 事件详情面板（TriggerEventDetailRespVO：文件类型聚合/配置摘要/PingCode/语音/历史） |
| POST | `/trigger-events/{eventId}/upload-task` | 重新上传（任务级：重发 PENDING/FAILED 文件，TriggerUploadTaskReqVO） |
| POST | `/trigger-events/{eventId}/resend-files` | 文件级重传（TriggerResendFilesReqVO：filePaths，SKIPPED 也重置下发） |
| POST | `/trigger-events/{eventId}/send-data-lake` | 手动数据入湖（当前已完成文件立即入湖） |
| GET | `/tasks` | 分页查询上传任务（TriggerUploadTaskPageReqVO，projectLevel 按 upload_prefix 内存过滤） |
| GET | `/files` | 分页查询上传文件（TriggerUploadFilePageReqVO，enrich dataType+BOS 预签名 downloadUrl） |
| POST | `/tasks/refresh-token-by-events` | 按事件维度批量重新上传（TriggerRefreshTokenByEventReqVO：eventIds 逗号分隔） |
| GET | `/vehicle` | 分页查询车辆心跳（TriggerVehicleHeartbeatPageReqVO，在线车优先排序） |
| GET | `/vehicle/stats` | 车辆统计（总数/在线/离线/异常=存在失败下发） |
| GET | `/vehicle/online-detail/{vin}` | 在线详情（当前状态+SLS 在离线切换会话，TriggerVehicleOnlineDetailRespVO） |
| GET | `/vehicle/vehicle-types` | 查询全量车型（心跳表 group by） |

注：另有 TriggerRefreshTokenReqVO/TriggerKafkaProduceReqVO/TriggerUploadAllStatusReqVO 等 VO 供 Kafka 上行链路复用，不全部暴露为 HTTP 端点；`/tasks/refresh-token`（按 taskIds）能力在 TriggerUploadService.refreshTokens(L588)，当前 Controller 仅暴露 by-events 入口。

## 3. 上传规则引擎（UploadRuleEngineController，6 端点）

`J/controller/admin/trigger/UploadRuleEngineController.java`，前缀 `/admin-api/collection/upload-rule-engine`，委派 UploadRuleEngineService：

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/page` | 分页查询引擎列表 |
| GET | `/get` | 引擎详情（id） |
| POST | `/create` | 创建引擎（字段必填由前端保证；保存时冲突硬阻断） |
| PUT | `/{id}` | 部分更新（不传=不修改；启用/停用只传 enabled） |
| DELETE | `/{id}` | 删除引擎 |
| GET | `/conflicts` | 冲突检测（车型与规则重叠且版本范围无法区分，UploadRuleEngineConflictRespVO） |

## 4. tagging 管理端（7 Controller，23 端点）

前缀均 `/admin-api/collection/tagging`。

### 4.1 打标计划（TagPlanController，6）

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/plan/create` | 创建计划（TagPlanSaveReqVO：items 圈选明细+vehicleScope+日期范围；planNo 自动生成） |
| PUT | `/plan/update` | 修改计划（复活式覆盖明细，plan_item_id 稳定） |
| PUT | `/plan/close/{id}` | 关闭计划 |
| PUT | `/plan/reset-link/{id}` | 重置共享链接（新 planNo 使旧 URL 失效） |
| GET | `/plan/page` | 分页查询计划 |
| GET | `/plan/detail/{id}` | 计划详情（含明细） |

### 4.2 访问码（TagAccessCodeController，4）

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/access-code/create` | 创建访问码（8 位大写字母+数字自动生成，碰撞重试；绑定 tagger+expireTime） |
| PUT | `/access-code/update` | 修改访问码 |
| PUT | `/access-code/disable/{id}` | 停用访问码 |
| GET | `/access-code/page` | 分页查询访问码 |

### 4.3 CLIP 台账（TagClipController，6）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/clip/page` | 分页查询台账（TagClipPageReqVO） |
| GET | `/clip/status-count` | 按过滤条件统计四状态数量（TagClipStatusCountRespVO） |
| GET | `/clip/detail/{id}` | 台账详情+标签结果（经 mining listByEntity，季度分区窗口） |
| POST | `/clip/rematch` | 手动重匹配（TagClipRematchReqVO：ids≤200+reason；返回 success/conflict/failed 计数） |
| POST | `/clip/batch-match` | **@PermitAll** 提交异步批量重匹配（TagClipRematchReqVO 条件；集群单任务互斥；进度保留 7 天不自动续跑） |
| GET | `/clip/batch-match-task` | **@PermitAll** 查询批量进度（taskId；owner 锁失联判 INTERRUPTED） |

### 4.4 打标面板（TagPanelController，1）

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/panel` | **@PermitAll + @TenantIgnore** 按 vehicleNo+bizDate(yyyyMMdd) 跨进行中计划合并去重返回面板（TagPanelReqVO/RespVO；无命中返回空面板 HTTP 200） |

### 4.5 记录/作业/车辆（9）

| 方法 | 路径 | 控制器 | 说明 |
|---|---|---|---|
| GET | `/record/page` | TagRecordController | 分页查询记录（categoryCode 经 mining TagTreeApi 展开下推；展开为空返回空页） |
| POST | `/record/batch-act` | TagRecordController | 批量确认/撤回/作废（TagRecordBatchActReqVO：action+ids≤500；返回实际改动行数） |
| GET | `/task/page` | TagTaskController | 分页查询作业 |
| PUT | `/task/invalidate/{id}` | TagTaskController | 作废作业 |
| POST | `/vehicle/create` | TagVehicleController | 新增车辆候选（TagVehicleSaveReqVO） |
| GET | `/vehicle/candidates` | TagVehicleController | 查询全部车辆候选 |

（record 2 + task 2 + vehicle 2 = 6，加 4.1~4.4 的 17 共 23。）

## 5. RPC 契约：外网打标台（TagStationApi，11 端点）

- 契约：`A/api/tagging/TagStationApi.java`（@FeignClient(name="adc-data-collection")），实现 `J/api/tagging/TagStationApiImpl.java`（继承接口映射不重复标注）。
- 前缀：`/rpc-api/collection/tagging-station`。**经 adc-open 网关按 path 转发暴露给外部打标人员**；访问控制=「访问码 + stationToken」双层，不走平台登录态；SecurityConfiguration permitAll + 租户 ignore-urls `/rpc-api/collection/**`。
- DTO：`A/api/tagging/dto/`（15 个）。

| 方法 | 路径 | 请求 | 响应 | 说明 |
|---|---|---|---|---|
| POST | `/login` | TagStationLoginReqDTO(accessCode,planNo) | TagStationLoginRespDTO(stationToken,planId/No/Name,tagger,vehicleScope,dateFrom/To) | 防爆破（5 次失败锁 15min）；会话 TTL 8h 滑动 |
| POST | `/open-task` | TagStationOpenTaskReqDTO(stationToken,vehicleNo) | TagStationOpenTaskRespDTO(taskId,taskName,vehicleNo,bizDate,tagger,recordCount,expireTime,runningItems) | 白名单+日期校验；同码复用/异码互斥 |
| GET | `/panel` | stationToken | TagStationPanelRespDTO(taskId,groups[categoryCode,categoryPath,buttons]) | 本计划面板 |
| GET | `/clock` | stationToken | TagStationClockRespDTO(serverTime) | 服务端时钟供前端校准偏移 |
| POST | `/start` | TagStationStartReqDTO(stationToken,planItemId) | TagStationStartRespDTO(planItemId,startMillis) | HSETNX 抢占，重复开始 31155 |
| POST | `/stop` | TagStationStopReqDTO(stationToken,planItemId,clientRequestId,clientEndMillis,clockOffsetMillis) | TagStationRecordRespDTO | 幂等 48h；服务端盖章；≤24h 截断 |
| POST | `/manual-record` | TagStationManualRecordReqDTO(stationToken,planItemId,startTime,endTime,clientRequestId) | TagStationRecordRespDTO | 补录；相同有效记录去重 |
| GET | `/record-list` | stationToken | List\<TagStationRecordRespDTO\> | 当前作业记录 |
| POST | `/delete-record` | TagStationDeleteRecordReqDTO(stationToken,recordId,clientRequestId) | Boolean | CONFIRMED 禁删；跨作业探测防护 |
| POST | `/submit` | TagStationSubmitReqDTO(stationToken,remark) | TagStationSubmitRespDTO(taskId,discardedCount,discardedPlanItemIds,recordCount,taskStatus) | 忘关打点废弃回传 |
| POST | `/logout` | stationToken | Boolean | 清打点态+删会话 |

## 6. 出站 Feign 契约（本服务作为消费方）

| 目标 | 接口 | 端点 | 用途 |
|---|---|---|---|
| **adc-data-mining** | `com.deepway.adc.datamini.api.tag.TagResultApi`（adc-data-mining-api jar，**版本显式钉 1.0-SNAPSHOT**，根 pom 注释：跨服务复用契约不能用 ${revision}） | POST `/rpc-api/mining/tag-result/create`、`/delete-by-entity`、`/list-by-entity` | 写/删/查 CLIP 标签结果（source=DC_MANUAL/DC_HISTORY_MANUAL）。封装：`J/service/tagging/support/TagResultRpcManager.java` |
| **adc-data-mining** | `TagTreeApi` | GET `/rpc-api/mining/tag-tree/list-descendant-tag-codes` | 目录展开 tagCode 集合。封装：`TagTreeRpcManager.java` |
| **PingCode** | `J/framework/pingcode/core/PingCodeFeignClient.java`（url=adc.pingcode.base-url，默认 https://pingcode.deepway.com/open） | POST `/v1/project/work_items`(createBug)、PATCH `/v1/project/work_items/{id}`(patchWorkItem)、GET `/v1/project/projects/{id}/members`、GET `/v1/project/work_item/properties`、GET `/v1/project/work_items`、GET `/v1/project/work_items/{id}/transition_histories` 等 | 工单创建/责任人分配/成员与车辆选项缓存刷新/语音地址回写 |
| **PingCode Auth** | `PingCodeAuthFeignClient.java` | GET `/v1/auth/token`（grant_type=client_credentials） | OAuth2 token，`PingCodeTokenManager` 缓存管理 |
| **驾驶员语音平台** | `J/framework/driveraudio/core/DriverAudioFeignClient.java`（url=adc.driver-audio.base-url） | GET `/inc/autodriver-data-platform/v1/driver-audio/record/page` | 分页拉语音记录做事件匹配 |
| **钉钉机器人** | `J/framework/dingtalk/DingTalkRobotFeignClient.java`（动态 URI） | POST webhook URL | 磁盘告警群通知（DingTalkRobotService.sendText，失败降级日志） |

Feign 扫描：`J/DataCollectionApplication.java` @EnableFeignClients({"com.deepway.adc.data.collection", **"com.deepway.adc.datamini.api"**})；OkHttp 客户端（application.yaml openfeign.okhttp.enabled=true）。

## 7. 鉴权与租户小结

- 管理端 `/admin-api/collection/**`：走平台 OAuth2 登录态（adc-portal 颁发 token，框架 Security 校验）；操作人经 TriggerOperatorResolver 解析。
- `/admin-api/collection/tagging/panel`、`/clip/batch-match*`：@PermitAll（面板供车机/外网查询；批量匹配供内部工具调用）。
- `/rpc-api/collection/tagging-station/**`：permitAll+免租户，安全由访问码+stationToken 承担（网关侧另有转发控制）。
- 租户：业务恒默认租户 1；Kafka 消费/定时任务由 `runWithDefaultTenant` / `ScheduledTaskLockAspect` 手动设置 TenantContextHolder。
