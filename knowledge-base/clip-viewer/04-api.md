# 04 — 路由与 API 全清单（clip-viewer / cloud_viewer）

> 路径约定见 [AGENT.md](AGENT.md)。前端无服务端路由，「路由」= HashRouter 视图路由 + URL 入口参数；API 全部为消费端。
> 网关 base：`VITE_API_BASE`（test=`https://adc-gw-test.deepway-inc.com`，prod=`https://adc-gw.deepway-inc.com`，prod_s=`https://adc-gw-s.deepway-inc.com`，dev 空串走 vite 代理）。
> 鉴权：所有 `/admin-api` 请求由 `S/main.tsx` fetch 补丁注入 `Authorization: Bearer` + `tenant-id`；viz 前缀后端类级 @PermitAll + tenant ignore-urls（网关白名单仍要求 tenant-id 头）。

## 1. 前端路由清单（`S/App.tsx` createHashRouter）

| 路由 | element | 说明 |
|---|---|---|
| （pathless layout） | `ViewerShell`（MainLayout + ViewerPage，`S/pages/ViewerPage/index.tsx` L116） | 常驻壳层，跨路由零 remount；CameraStage 留壳层 display:none 切换 |
| `#/`（index） | `NormalWorkspaceRoute`（`S/pages/ViewerPage/components/views/NormalWorkspace.tsx`） | viewMode：quick（快速标注，默认）/ grid（九宫格）/ main（主画面视频/大图）/ point（点云） |
| `#/gt` | `GtAnnotationView`（`S/pages/GtAnnotationPage/index.tsx`） | GT 真值标注；右栏强制收起；播放 2Hz 关键帧域 |

URL search 入口参数（parseEntrySource，`S/App.tsx` L40）：

| 参数组合 | 入口 | 行为 |
|---|---|---|
| `?src=label&raw=<clip_raw_data.json 预签名URL>` | label 数据源 | fetchLabelIndex；成员 bos:/ 路径直取；无版本/profile |
| `?src=standard&raw=bos:/bucket/.../clip_xxx` | 标准 clip | 预填 rootPath + 自动 handleScan；队列预置单条 |
| `?src=dataset&dataset_no=&dataset_version=[&dataset_id=][&usage_type=][&added_only=]` | Dataset | 游标分页拉 clips；dataset_id 供版本下拉；usage_type=ANNOTATION 才显示状态开关；added_only 缺省 true=增量 |
| `frame_sid=<帧timestamp纳秒>`（可选） | 帧定位 | 索引加载后按时间戳匹配跳帧，未命中回退首帧 + toast |
| 无参数 | 默认手动流程 | 左栏输入 PingCode ID / 数据路径 |

## 2. API 客户端层清单（`S/services/`，16 个顶层模块 + topicData 子层）

| 模块 | 导出函数（主要） | 消费端点 |
|---|---|---|
| `api.ts` | fetchVersions / fetchProfiles / fetchClipIndex / buildMemberUrl / fetchMemberBytes / fetchMembers / fetchMemberBytesBySource / fetchMembersBySource / buildMemberUrlBySource / fetchLabelIndex / fetchTree / buildFileUrl / downloadZip / fetchClipsBySourceRefs / postAnnotationCallback / revokeAnnotationGt / fetchDatasetClips / fetchDatasetVersions / updateDatasetItemStatus / fetchTagCategories / fetchTagsForCategory / splitMemberRef | viz clips/label + data/clip + data/dataset + viz admin 代理（见 §3） |
| `bosDirect.ts` | fetchMemberBytesDirect / fetchMemberBufferDirect / isBosClipRoot / clearSignedUrlCache | POST /clips/sign-members + BOS Range GET |
| `bosGate.ts` | acquireBosSlot（BosPriority='gt'\|'current'\|'prefetch'） | 无网络（并发闸门） |
| `labelDirect.ts` | signLabelMembers / fetchLabelMemberBytesDirect / fetchLabelBufferDirect / clearLabelSignedUrlCache | POST /label/sign-members + BOS 整对象 GET |
| `cameraVideoApi.ts` | fetchViewerManifest / fetchFrameMap / buildPtsTable / matchManifestCamera / peekManifestCamera / resolveViewerPath / isGeometryLinear / signVideoFile | GET /clips/file（manifest/frame_map）+ POST /clips/sign-file |
| `S/services/topicData/topicApi.ts` | fetchTopicList / fetchTopicFrame / fetchTopicFrames | POST /clips/topics、GET /clips/topic-frame、POST /clips/topic-frames |
| `S/services/topicData/TopicFrameCache.ts` | topicFrameCache.get / getBatch / has / hasOrMissing / clear / clearClip | 缓存路由（直连开关分流 BosTopicReader / topicApi） |
| `S/services/topicData/BosTopicReader.ts` | bosTopicReader.ensureIndexes / ensureIndex / getFrame / lookupNearest / isMissing | POST /clips/sign-topics + BOS 整 parquet GET + hyparquet 解析 |
| `clipTagSummaryApi.ts` | fetchClipTagSummary / summaryGroupKey | GET /admin-api/mining/clips/tagSummary/byFullGroupKey |
| `tagModifyApi.ts` | submitTagModifyBatch / fetchTagModifyPage / confirmTagModify / confirmTagModifyBatch（MOCK=false） | /admin-api/mining/tag-modify/* |
| `tagPanelApi.ts` | fetchTaggingPlans / fetchTaggingPlanDetail / toCards | /admin-api/collection/tagging/plan/* |
| `tagTreeApi.ts` | fetchPublishedTagTree / flattenTagTree / EMPTY_TAG_META | GET /admin-api/mining/tag-tree/published |
| `annotationApi.ts` | loadDrafts / saveDrafts | localStorage（本地/label 源；TODO 对接接口） |
| `annotationBosApi.ts` | loadBosAnnotations / saveBosAnnotations / deleteBosAnnotation / bosRequest / bosSyncArchive / isBosAnnotationSource | POST /sts/token + BOS BCE 签名 GET/PUT + POST /clips/archive/sync |
| `annotationGtArchive.ts` | rebuildArchiveFromMain / GT_ARCHIVE_DIR | bosRequest PUT（归档 {ts}.json）+ bosSyncArchive |
| `gtRegionStorage.ts` | loadRegions / saveRegions | localStorage |
| `openApi.ts` | buildOpenApiHeaders / openApiFetch | {VITE_OPEN_API_BASE}/open/**（HMAC-SHA256 签名；**当前 src 内无调用方，预留模块**） |
| `perceptionApi.ts` | fetchPerceptionTracks | 无网络（返回 []，demo 已移除；真实数据走 EmObstaclesLayer） |
| `imageLoader.ts` | loadImage | 任意图片 URL Promise 封装 |

## 3. 后端端点消费矩阵（★ = adc-data-management viz 包，已逐一确证）

### 3.1 ★ viz clips（VizClipController，`/admin-api/data/viz/clips`；后端锚点 `adc-data-management/adc-data-management-server/src/main/java/com/deepway/adc/data/management/controller/admin/viz/VizClipController.java`）

| 方法+路径 | 前端消费函数 | 用途 |
|---|---|---|
| POST /versions | api.fetchVersions | clip_standardization 版本列表（handleScan） |
| POST /profiles | api.fetchProfiles | 对齐 profile（含 primary；默认 label_10hz） |
| POST /index | api.fetchClipIndex | **完整索引**：{clipRoot,version,profile,topics白名单,calibOverride?} → DatasetIndex（标定+对齐帧+成员句柄+topics 句柄） |
| GET /member | api.buildMemberUrl | 单 TAR 成员字节（height 压 WebP；seek 降级/点云代理/原图） |
| POST /members | api.fetchMemberBytes | 批量成员 **BIMG** 打包（默认 150p，播放 480p，raw=true 原图；refs≤50 后端硬上限） |
| POST /sign-members | bosDirect.signMembers | **批量成员预签名**（tarKey+signedUrl+start/end 字节区间；同 tar 共享签名）→ 浏览器 Range GET 直连 BOS |
| POST /topics | topicApi.fetchTopicList | topic 通道清单（资源面板 Topic Tab） |
| GET /topic-frame | topicApi.fetchTopicFrame | 单帧 payload_json（frame_id 精确匹配，未中最近邻） |
| POST /topic-frames | topicApi.fetchTopicFrames | 批量多路×多帧（O(1) 请求，strict-wait 瓶颈优化） |
| POST /sign-topics | BosTopicReader.signTopics（private，经 ensureIndexes/ensureIndex 调用） | topic data.parquet 整文件预签名 → 浏览器下载解析 |
| POST /sign-file | cameraVideoApi.signVideoFile | **viewer/ 物理文件预签名（SignedFileVO {expireSeconds,url}）→ `<video src>` 流式播放**；防路径穿越 |

### 3.2 ★ viz 文件树/label/STS/admin 代理

| 方法+路径 | 后端 Controller | 前端消费函数 | 用途 |
|---|---|---|---|
| GET /clips/tree | VizFileTreeController | api.fetchTree | 物理文件树（左栏 FileTree；GT 目录发现复用；externalGt 跨桶取树） |
| GET /clips/file | VizFileTreeController | api.buildFileUrl | 单文件读取/下载（download=1；manifest/frame_map/calib/预览/GT JSON 本地与 external 代理；useOriginalCameraTars 读 clip manifest/aligned index） |
| POST /clips/download-zip | VizFileTreeController | api.downloadZip | 流式 zip（隐藏表单+iframe，浏览器原生下载流） |
| POST /clips/archive/sync | VizFileTreeController | annotationBosApi.bosSyncArchive | 归档孤儿清理（后端全权限 LIST+批量 DELETE；前端 CORS/STS 受限） |
| POST /label/index | VizLabelController | api.fetchLabelIndex | raw 预签名 URL → DatasetIndex（label 入口） |
| POST /label/sign-members | VizLabelController | labelDirect.signLabelMembers | label 成员整对象预签名（桶+前缀白名单，越权项 null） |
| POST /sts/token | VizStsController | annotationBosApi.getCredentials | clip 目录 STS 临时凭证（durationSeconds=3600，ACL 限定 allowedPrefix） |
| POST /admin/tag-tree/nodes | VizAdminController | api.fetchTagCategories | 标签分类（透传 adc-gw /admin-api/infra/tag-tree/*，Bearer 后端注入） |
| POST /admin/tag-tree/tags/page | VizAdminController | api.fetchTagsForCategory | 分类下标签分页 |

（VizLabelController 的 GET /member、POST /members 前端**已禁用消费**：/label/members 单批 ~300MB OOM 风险，label 一律直连，见 labelDirect.ts 头注释。）

### 3.3 adc-data-management 原生端点（非 viz）

| 方法+路径 | 前端消费函数 | 用途 |
|---|---|---|
| POST /admin-api/data/clip/list-by-source-refs | api.fetchClipsBySourceRefs | PingCode 批量→clip（≤1000；@PermitAll+@TenantIgnore；**前端过滤 STANDARDIZED**） |
| POST /admin-api/data/clip/annotation/callback | api.postAnnotationCallback | fz_quick_label 标注状态回传（labelStatus=2+gtVersion+gtPath；平台经 MQ 登记 GT 产物；幂等） |
| POST /admin-api/data/clip/gt/revoke | api.revokeAnnotationGt | GT 产物撤销（AVAILABLE→DEPRECATED；callback 逆操作；返回废弃条数） |
| GET /admin-api/data/dataset/clips | api.fetchDatasetClips | 数据集版本 clips 游标分页（datasetNo/versionNo/limit=15/cursor/addedOnly/status） |
| GET /admin-api/data/dataset/versions | api.fetchDatasetVersions | 版本下拉（datasetId） |
| POST /admin-api/data/dataset/items/update-status | api.updateDatasetItemStatus | 条目状态翻转（datasetId+clipId+status；返回受影响行数） |

### 3.4 adc-data-mining（`/admin-api/mining`）

| 方法+路径 | 前端消费函数 | 用途 |
|---|---|---|
| GET /clips/tagSummary/byFullGroupKey?clipNo= | clipTagSummaryApi.fetchClipTagSummary | 已打标签摘要（分组+连续帧区间；对应 mining ClipTagSummaryServiceImpl.getTagSummaryByFullGroupKey） |
| GET /tag-tree/published | tagTreeApi.fetchPublishedTagTree | 已发布标签树（@PermitAll+@TenantIgnore；反馈下拉 valueType/可选值） |
| POST /tag-modify/submit | tagModifyApi.submitTagModifyBatch | 草稿批量入库（单事务整批回滚） |
| GET /tag-modify/page | tagModifyApi.fetchTagModifyPage | 打标记录分页（clipNo/recordStatus/operationType/pageNo/pageSize=20） |
| POST /tag-modify/confirm?id= | tagModifyApi.confirmTagModify | 单条确认写回结果表 |
| POST /tag-modify/confirm/batch | tagModifyApi.confirmTagModifyBatch | 批量确认（逐条独立事务，successList/failureList） |

### 3.5 adc-data-collection（`/admin-api/collection`）

| 方法+路径 | 前端消费函数 | 用途 |
|---|---|---|
| GET /tagging/plan/page?planStatus=2&pageNo=&pageSize=20 | tagPanelApi.fetchTaggingPlans | 进行中打标计划分页 |
| GET /tagging/plan/detail/{id} | tagPanelApi.fetchTaggingPlanDetail | 计划详情 items[] → (categoryCode,tagCode) 折叠卡片 |

### 3.6 其他

| 方法+路径 | 前端消费函数 | 用途 |
|---|---|---|
| POST /admin-api/system/auth/refresh-token?refreshToken=（adc-portal） | portalCookie.refreshSession | 独立态会话静默续期（rawFetch 不经补丁；成功回写父域 Cookie） |
| POST /admin-api/data-label/batch-clip/page | externalGt.fetchBatchClipPage（`S/pages/GtAnnotationPage/gt/externalGt.ts` L109-111） | 外部 GT 兜底（固定 statuses=["REFLOWED"]、clipNos=[当前clipNo]；白名单 projectCode∈{tan_3d,autolabel_od,three_d_fusion} 精确匹配 + gtPath 非空才取数） |
| {VITE_OPEN_API_BASE}/open/**（开放平台） | openApi.openApiFetch | HMAC-SHA256 签名（X-App-Key/X-Timestamp/X-Nonce/X-Signature；预留，无调用方） |
| BOS 直连（非网关） | bosDirect.rangeFetch / labelDirect.objectFetch / annotationBosApi.signedFetch / BosTopicReader | Range GET bytes=start-end（206）/ 整对象 GET / BCE v1 签名 GET/PUT；403 重签一次 |

## 4. 遗留 Node 后端路由（`B/routes/index.ts`，前缀 /api；**当前前端不调用**）

| 路由 | Controller | 说明 |
|---|---|---|
| GET /api/health（+ /health） | MiscController.HealthController | 健康检查（bosConfigured/downloadDir） |
| POST /api/v2/clips/versions、/profiles、/index；GET /member；POST /members | ClipController | 与 Java viz 同构的早期实现（本地盘/BOS 代理，BIMG/WebP 压缩 sharp） |
| POST /api/v2/label/index；GET /member；POST /members | LabelController | label 早期代理 |
| GET /api/v2/clips/tree、/file | FileTreeController | 文件树/文件 |
| GET /api/inspect | InspectController | BOS 目录探测 |
| POST /api/download、GET /download/:taskId/status、POST /download/:taskId/cancel、GET /tasks、GET /datasets | DownloadController/MiscController | BOS 下载任务管理（DOWNLOAD_DIR） |
| POST /api/admin/tag-tree/nodes、/tags/page | AdminController | 标签树网关代理（ADMIN_API_TOKEN Bearer 注入） |
| /api/files/* | express.static | 已下载文件静态服务 |

前端 src 仅 `S/types/index.ts` 注释残留 /api/v2 历史路径；`S/services/annotationApi.ts` 注释中的「GET/POST /api/v2/annotations」为 TODO 设想，未实现。docker-compose 仍编排该后端（本地数据盘场景，见 07 文档）。

## 5. 响应与错误约定

- JSON 端点统一 `CommonResult{code,data,msg}`：`code===0` 成功；`!resp.ok || code!==0` → throw Error(msg)（各 service fetchCommon 同款）。
- 二进制端点（member/members/file/zip）返回真实 HTTP 状态码，前端 resp.ok 判断；BIMG 失败帧 length=0。
- 401 双判（HTTP 状态 / 业务 code）仅独立态处理：刷新重放一次；嵌入态交宿主。
- AbortSignal 贯穿所有查询函数（切 clip/profile/翻页中断旧请求防竞态）；AbortError 一律静默。
