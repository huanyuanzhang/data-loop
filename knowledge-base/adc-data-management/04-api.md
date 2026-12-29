# 04 — API 清单（adc-data-management）

> 路径约定见 [AGENT.md](AGENT.md)。行号为勘探快照，定位以类名/方法名为准。

## 1. 前缀约定

- `controller/admin/**`：框架约定加 `/admin-api` 前缀 → 实际路径 `/admin-api/data/**`（各 Controller `@RequestMapping("/data/...")`）。
- `controller/rpc/**`：`ApiConstants.PREFIX = /rpc-api/data`（`A/enums/ApiConstants.java`），SecurityConfiguration 整体 permitAll（内网免鉴权）。
- 鉴权注解：`@PermitAll`（免登录）、`@PreAuthorize("@ss.hasRole('super_admin')")`（超管）、`@TenantIgnore`（免租户校验，租户由业务键解析）。
- 响应统一 `CommonResult<T>`；分页 `PageResult<T>`。

## 2. BOS 事件 webhook（`J/controller/admin/bos/BosEventController.java`，前缀 `/admin-api/data/bos`）

全部 `@PermitAll + @TenantIgnore`，请求体 `BosEventNotificationReqVO`（百度云 BOS 推送事件格式）。

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | /event | 旧接口临时保留（todo 后续删除），转 handleSliceNotification |
| POST | /event/slice | 切片数据事件 → handleSliceNotification(L23) |
| POST | /event/raw | 原始数据事件 → handleRawNotification(L52) |
| POST | /event/raw/collect | 数采原始数据（dataSource=collect） |
| POST | /event/raw/test | 测试车原始数据（dataSource=test） |

> ⚠️ 勘探发现：`SecurityConfiguration.java` L36 放行的 `/admin-api/data-lake/bos/**` 是**遗留前缀，与实际控制器 `/data/bos` 不匹配**；实际免鉴权由方法级 `@PermitAll` 生效。改安全配置时勿被误导。

## 3. Clip（`J/controller/admin/clip/ClipDataController.java`，`/admin-api/data/clip`）

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | /statistics | 登录 | 统计卡片（总数/今日新增 Redis 计数/标准化率/质检/生命周期） |
| GET | /page | 登录 | 分页列表 |
| POST | /page | 登录 | 分页（sourceRefIds/cutSourceIds 多选，避免 URL 超长） |
| POST | /label-status/delete-key | @PermitAll+@TenantIgnore | 批量删 labelStatus 指定 taskType 键 |
| POST | /gt/revoke | 登录（super_admin 注解被注释） | 撤销 GT 交付：白名单 taskType + 产物 DEPRECATED + 删 label 键 |
| POST | /export-search | 登录 | 挖掘页条件游标分批导出 clip 清单（仅非标签条件） |
| POST | /list-by-source-refs | @PermitAll+@TenantIgnore | 按 PingCode ID 批量查 clip（≤1000） |
| GET | /artifacts | 登录 | 产物清单（按类型分组） |
| GET | /bag-file-refs | 登录 | 关联 BagFile 列表 |
| POST | /annotation/callback | @PermitAll（tenant ignore-urls） | 标注回传（批量），见 05 流 3 |

### ClipFrameController（`/admin-api/data/clip-frame`）

| POST | /backfill | 登录 | 手动帧索引刷数（提交即返回，后台全量覆盖重刷；**不加 @TenantIgnore**，写库按 clip 自身租户） |

## 4. 数据集（`J/controller/admin/dataset/`，三个 Controller 共用 `/admin-api/data/dataset`）

### DatasetController

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | /no/preview | 登录 | 预览数据集编号 |
| POST | /create | 登录 | 创建数据集（MANUAL/MINING/GT/ANNOTATION） |
| POST | /gt/items/batchAdd | @PermitAll（ignore-urls） | GT 批量加条目：按 taskType 查找/自动创建 GT 数据集，storage_uri=exportPath |
| GET | /gt/getByTaskType | @PermitAll+@TenantIgnore | taskType 的 GT 数据集全局唯一，跨租户查询 |
| POST | /create/preview/overview | 登录 | 创建前全量校验总览 |
| POST | /create/preview/page | 登录 | 创建前当前页校验明细 |
| GET | /detail-statistics | 登录 | 最新版本 clip 数/总帧数/总时长（Redis 缓存） |
| GET | /tag-overview | 登录 | 标签总览（透传 TagDistFeignClient 阿里云 API 网关） |
| GET | /tag-key-details | 登录 | 标签 KEY 分布明细（透传） |
| POST | /sync | 登录 | 同步挖掘数据：新版本+全量拉取（roundNo 可选） |
| GET | /mining-latest-round | 登录 | 检查挖掘最新轮次（落后返回，对齐返回 null） |
| POST | /page | 登录 | 分页查询 |
| DELETE | /delete | **super_admin** | 逻辑删（仅 ANNOTATION 数据集） |
| GET | /get | 登录 | 详情 |
| GET | /clips | @PermitAll+@TenantIgnore | 按 datasetNo+versionNo 游标分页精简条目（itemId/itemNo/bosUrl） |
| POST | /by-mining-tasks | @PermitAll | 按挖掘任务 ID 批量查绑定数据集及最新轮次 |
| GET | /mining-task/unbound | 登录 | 未绑定数据集的已完成挖掘任务（≤1000） |
| GET | /join-candidates | 登录 | 可加入候选数据集（ACTIVE+人工/挖掘，含草稿） |
| POST | /usage/page | 登录 | 按用途分页（含已发布版本预热状态） |
| GET | /statistics | 登录 | 列表页顶部统计 |
| POST | /freeze | 登录 | ACTIVE→LOCKED |
| POST | /archive | 登录 | LOCKED→ARCHIVED |

### DatasetVersionController

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | /version/create | 创建 BUILDING 草稿（复用/新建） |
| GET | /versions | 按数据集 ID 列版本 |
| GET | /versions/by-mining-task | 按挖掘任务 ID 列版本 |
| GET | /version/get | 版本详情 |
| POST | /version/release | 发布（资产生成；SIMULATION 触发预热），见 05 流 4 |
| POST | /version/deprecate | 弃用版本 |
| POST | /version/update-description | 仅更新 description（不校验状态） |
| POST | /version/trigger-preheat | 重触发预热（仅 FAILED/CANCELLED） |
| GET | /version/diff | 版本条目差集对比 |
| GET | /lineage | 下游版本血缘 |

### DatasetItemController

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | /items/page | 按版本分页条目 |
| GET | /items/list | 按版本全量条目 |
| POST | /items/remove | 批量移除（仅 BUILDING） |
| POST | /items/batch-add-clips | 人工勾选 clipNos 加入（自动复用/创建草稿，可选加入即发布） |

## 5. 跨云同步（`J/controller/admin/dataset/sync/DatasetSyncController.java`，`/admin-api/data/dataset-sync`）

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | /dataset/{id}/replicas | 登录 | 副本矩阵（行=版本，列=目标） |
| POST | /sync/task | **super_admin** | 创建同步任务（幂等：同版本同目标活动任务返原任务） |
| GET | /sync/task/page | 登录 | 任务分页 |
| GET | /sync/task/{id} | 登录 | 任务详情（进度抽屉） |
| GET | /sync/task/{id}/clips | 登录 | Clip 明细分页 |
| POST | /sync/task/{id}/retry | **super_admin** | 重试（默认增量；force=true 删目标标记全量重跑） |
| POST | /sync/task/{id}/cancel | **super_admin** | 取消（PENDING→CANCELLED，成功保留） |
| POST | /internal/clips/without-record | @PermitAll+@TenantIgnore（ignore-urls） | 流水线节点一内网直调：未同步 clip 判定（单批 ≤5000） |

## 6. 入湖三域

### RawDataController（`/admin-api/data/raw`）
- GET /page：分页原始数据。
- POST /retry-clip：人工重试切 clip（仅 clip_failed 的 master，≤100 条）。

### SliceDataController（`/admin-api/data/slice`）
- GET /page、POST /page：分页（POST 防 URL 超长）。
- GET /list：@PermitAll+@TenantIgnore 批量查询。
- GET /test：@PermitAll+@TenantIgnore 测试批量更新 PingCode 可视化链接。
- POST /trigger-clip-pipeline-for-alg：@PermitAll+@TenantIgnore 临时接口，按创建时间区间批量触发 alg 模块切片切分。
- POST /retry-clip：人工重试（仅 clip_failed，≤100 条）。

### TriggerDataController（`/admin-api/data/trigger`）
- GET /page：分页触发数据。

## 7. viz 可视化（`J/controller/admin/viz/`，全部类级 `@PermitAll`，tenant ignore-urls `/admin-api/data/viz/**`）

### VizClipController（`/admin-api/data/viz/clips`）

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | /versions | clip_standardization 下所有版本 |
| POST | /profiles | 某版本对齐 profile（含 primary） |
| POST | /index | 完整数据集索引（标定+对齐帧+member 句柄；topics 可选收集） |
| GET | /member | 单 TAR 成员字节（图片可按 height 压 WebP） |
| POST | /members | 批量成员字节 BIMG 打包（默认 150p WebP，raw=true 原图） |
| POST | /sign-members | 批量成员预签名（URL+字节区间，浏览器直连 BOS） |
| POST | /topics | 列 clip 所有 topic |
| POST | /sign-topics | topic parquet 整文件预签名 |
| POST | /sign-file | viewer/ 下物理文件预签名（视频流式播放；防路径穿越） |
| GET | /topic-frame | 按 frameId 读单帧 payload_json |
| POST | /topic-frames | 批量多路×多帧（严格同步播放） |

### VizFileTreeController（同前缀 `/admin-api/data/viz/clips`）
- GET /tree：物理文件树（本地递归/BOS 列举）。
- GET /list：指定前缀全部对象 key。
- POST /archive/sync：按期望集批量删孤儿对象。
- POST /download-zip：流式 zip 打包下载（内存与总量无关）。
- GET /file：单文件读取/下载（download=1 触发浏览器下载）。

### VizLabelController（`/admin-api/data/viz/label`）
- POST /index（raw→DatasetIndex）、GET /member、POST /members、POST /sign-members。

### VizStsController（`/admin-api/data/viz/sts`）
- POST /token：clip 目录 BOS 上传临时凭证（STS）。

### VizAdminController（`/admin-api/data/viz/admin/tag-tree`）
- POST /nodes、POST /tags/page：透传 adc-gw `/admin-api/infra/tag-tree/*`（VizAdminApiClient Bearer）。

## 8. 布局与自动切片

- UserLayoutConfigController（`/admin-api/data/visual/layout`）：POST /save、/update、/list（@PermitAll+@TenantIgnore）、/delete。
- AutoSliceController（`J/controller/admin/pingcode/AutoSliceController.java`，`/admin-api/data/auto-slice`，Security permitAll + tenant ignore-urls）：
  - POST /retry：按 PingCode 编号查更新/创建 rt_task_events 并下发切片任务。
  - POST /update-or-create：更新问题发生时间或复制源工作项新建。

## 9. RPC 入站（`J/controller/rpc/clip/ClipRpcController.java`，@TenantIgnore）

实现 `A/api/clip/ClipApi.java`：

| 方法 | 路径 | 约束 |
|---|---|---|
| POST | /rpc-api/data/clip/list-by-ping-codes | 请求 `ClipListByPingCodeReqDTO`（pingCodes ≤1000），返回 `List<ClipDTO>`；跨租户按 pingCode 查询 |

消费方：其他微服务经 `adc-data-management-api` jar Feign 调用。

## 10. PingCode webhook 入站

`A/request/PingCodeWebhookReq.java` → `RtTaskEventService.savePingCodeWebhook`(L1096)（`J/service/datajob/`）落 rt_task_events，驱动自动切片。具体 Controller 入口在 datajob 域（AutoSliceController 提供人工重试/更新入口）。

## 11. 错误码

`A/enums/ErrorCodeConstants.java`：段 `1_001_000`（通用）、`1_001_001`（clip）、`1_001_002`（数据集）、`1_001_003`（入湖）、`1_001_005`（同步）等。异常统一框架 GlobalExceptionHandler 转 CommonResult。