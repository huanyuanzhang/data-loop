# 06 — 数据加载流与请求治理（clip-viewer / cloud_viewer）

> 路径约定见 [AGENT.md](AGENT.md)。主题：五类数据通道、缓存层级、并发闸门、请求拦截器、错误处理与竞态防护。

## 1. 数据加载通道总览

```mermaid
flowchart TB
    IDX[POST /clips/index<br/>DatasetIndex + 成员句柄] --> ROUTE{数据源/开关分流<br/>fetchMemberBytesBySource}
    ROUTE -->|label 源| LD[labelDirect：/label/sign-members<br/>整对象 GET 并发池6<br/>4K 原图解码降采样]
    ROUTE -->|clip + VITE_BOS_DIRECT_MEMBERS + bos:/| BD[bosDirect：/clips/sign-members<br/>同tar相邻帧归并≤256KB间隙<br/>Range GET 206 + 403重签]
    ROUTE -->|本地 / 开关关| PX[后端代理：POST /clips/members<br/>BIMG 打包 WebP 150p/480p<br/>GET /clips/member 单帧]
    BD --> GATE[bosGate 闸门 6总/3预取<br/>gt > current > prefetch]
    LD --> GATE
    TOPIC[topic 数据] --> TR{VITE_BOS_DIRECT_TOPICS?}
    TR -->|是| BTR[BosTopicReader：/clips/sign-topics<br/>整 parquet 2~10MB 下载<br/>hyparquet+fzstd 解析<br/>bigint 索引最近邻二分]
    TR -->|否| TA[topicApi：/clips/topic-frame(s)<br/>后端逐帧代理]
    BTR --> TFC[TopicFrameCache LRU50/路 + 单飞]
    TA --> TFC
    VIDEO[相机视频] --> CV[manifest/frame_map 经 /clips/file<br/>sign-file 预签名 → video src 原生 Range]
    PCD[点云 PCD] --> BD
    PCD --> LD
    GTJSON[GT JSON] --> GTL[本地 /clips/file<br/>BOS bosRequest GET(STS)<br/>external 强制代理]
```

### 1.1 图片/点云字节（三通道同构失败语义）

- **后端代理**（`S/services/api.ts`）：fetchMemberBytes POST /clips/members（refs≤50；raw=false 按 height 压 WebP，缺省 150p，播放/格子 480p）→ parseBimgFrames 零拷贝切片；失败帧 length=0 → null。单帧 buildMemberUrl GET /clips/member（seek 降级、原图 raw）。
- **BOS 直连**（`S/services/bosDirect.ts` fetchMemberBytesDirect L132）：signMembers 一次拿全部帧 {tarKey,signedUrl,start,end} → 按 tar 分组 → 帧按 start 排序 → 间隙 ≤ MAX_MERGE_GAP(256KB) 归并成段 → 各 tar 段并发 Range GET（`bytes=start-end`，接受 206）→ 客户端按偏移切片分发（视图无拷贝）。段失败 → 段内全帧 0 长度（追帧循环标记跳过）+ console.warn（CORS 未配置时 "Failed to fetch" 是播放卡死头号嫌疑）。
- **label 直连**（`S/services/labelDirect.ts`）：独立对象无字节区间，整对象 GET（无 Range 头 → 无预检，CORS 只需来源+GET）；runPool 并发 6；4K 原图**解码侧必须 resizeHeight 降采样**（否则单帧位图 ~33MB 撑爆内存，fetchMembersBySource 对直连字节按 height 降采样）；失败帧 0 长度 + toastOnce（10s 去重）；**严禁回退 Java 代理**（/label/members ~300MB 单批 OOM 已禁用）。
- 解码：decodeFramesToBitmaps → createImageBitmap（失败帧跳过 console.warn）。

### 1.2 topic（parquet 直连 vs 逐帧代理）

- `S/services/topicData/TopicFrameCache.ts`：cacheKey=`clipRoot::version::topicPath` → FrameLruCache（50 帧/路，Map 插入序 LRU）；inflight Promise 单飞（同帧并发只发一次）；getBatch 批量预取；has/hasOrMissing 供播放门控**零网络**查询；clearClip 切 clip 清空。
- `BosTopicReader.ts`（直连，阶段 2 改造）：ensureIndexes 批量签名（signTopics POST /clips/sign-topics）→ 各路整文件并发下载（fetchParquetWithResign 403 重签）→ parseParquet（hyparquet parquetReadObjects + fzstd decompress）→ TopicIndex{frameIds:bigint[] 升序, matchedIds, payloads}；**语义严格对齐后端** TopicParquetReader.buildIndex：非数字 frame_id/空 payload 跳过、同 frame_id 取最后一行、精确匹配优先、未中双向最近邻（|diff| 小者，相等取 floor，nearestIndex L83）；索引 LRU 总权重 100MB（对齐后端 Caffeine MAX_WEIGHT_BYTES）+ inflight 单飞；对象不存在 → EMPTY_INDEX 整路 missing。改造动机：逐帧代理对低频 topic 精确匹配不中返回 null 曾导致 strict-wait 死锁。
- 预取策略（useFramePlayer 头注释）：双重预取——索引加载后第 0 帧（触发后端 parquet 全量缓存）+ 起播时 30 帧；**同一路串行**（避免并发触发多次 parquet 全量加载），不同路并行；句柄模式从 frames[i].topics 取精确 frameId（collectTopicHandleFrameIds），旧后端兜底帧时间戳最近邻。

### 1.3 视频与 GT

- 视频：manifest/frame_map 走 GET /clips/file（小 JSON）；视频字节 sign-file 预签名直连 BOS，`<video>` 原生 Range 流式（不经 JS 内存）；本地源 /clips/file URL 渲染层 Blob 降级。
- GT JSON：GtFrameLoader 三通道（本地代理 / BOS STS bosRequest / external 强制代理跨桶）；PCD 走 GtPcdLoader（URL 推导镜像 useFusionProjection：label→fetchLabelBufferDirect / BOS 直连→fetchMemberBufferDirect / 其余→buildMemberUrlBySource）。
- 原图高清：useOriginalCameraTars 经 /clips/file 读 clip manifest/aligned index JSON，把 viewer 预览句柄替换回原始 tar 句柄（焦点大图 raw 原图场景）。

## 2. 缓存层级表（全部内存态，切 clip 清理）

| 缓存 | 位置 | 键 → 值 | 容量/TTL | 失效时机 |
|---|---|---|---|---|
| signedUrlCache（成员） | bosDirect.ts | tarKey → {url,expireAt} | expireSeconds−5min 余量 | clearSignedUrlCache（切 clip/版本） |
| signedUrlCache（label） | labelDirect.ts | bos:/路径 → {url,expireAt} | 同上 | clearLabelSignedUrlCache（source 变化 effect 首行） |
| signedUrlCache（视频） | cameraVideoApi.ts | clipRoot::path → {url,expireAt} | expireSeconds−60s | TTL 自然过期 |
| credCache（STS） | annotationBosApi.ts | clipRoot → {cred,expireAt} | expiration−5min | 403/401 invalidateCredentials |
| manifestCache | cameraVideoApi.ts | clipRoot → ViewerManifest | 常驻（失败不缓存） | 页面生命周期 |
| frameMapCache / readyCache | useCameraVideo.ts | clipRoot::path / clipRoot::cam::frames指纹 | readyCache 含签名 TTL（本地 Infinity） | frames 指纹变化自动失效 |
| CameraCache.frames | useFramePlayer.ts | cameraId → Map<frameIndex,ImageBitmap> | 主 300 / 次 100（LRU，淘汰即 close） | 切 clip/version/索引全清；切相机不清；seek resetSecondaryPlaybackMulti(true) |
| TopicFrameCache | TopicFrameCache.ts | clipRoot::version::topicPath → LRU | 50 帧/路（4 路≈2MB） | clearClip |
| BosTopicReader.indexCache | BosTopicReader.ts | 同上 | 总权重 100MB LRU + inflight 单飞 | clearClip |
| GT JSON LRU | GtFrameLoader.ts | type/version 命名空间 | 80 帧 + ±2 预取 | switchVersion 清 + epoch bump |
| pageCache/cursorStack | useDatasetClipPager.ts | 页码 → DatasetClipPage | 已访问页 | 查询条件切换重置 |
| 计划页/详情缓存 | WorkbenchPanel/useTaggingPlanPager | 页码/planId | 已访问 | 刷新清缓存回第 1 页 |
| 标签树 | WorkbenchPanel tagTreeFetchedRef | 会话级一次 | — | 「已打标签」刷新重拉 |

## 3. bosGate 并发闸门（`S/services/bosGate.ts`）

- 背景：浏览器同 host ~6 连接；GT 小 JSON 与 MB 级 PCD tar + 相机共用 BOS host，大 tar 预取占满连接池 → GT 排队拿不到响应头 → 墙钟超时 → 永久失败哨兵 → 持续空框（排障记录 `studio/debug-bos-gt-load-fail.md`）。
- 参数：MAX_TOTAL=6、MAX_PREFETCH=3（为 current 保留 3 条专用槽）；优先级 **gt(0) > current(1) > prefetch(2)**，同类 FIFO，按秩分段插入队列。
- acquireBosSlot(priority, signal)：已 aborted 立即 reject AbortError；无排队且可放行 → 快路径零微任务授予；否则入队等待 dispatch；授予返回**幂等 release**（调用方 finally 释放，含 abort/异常路径）；等待期 abort → 出队+reject。
- 范围：仅直连 BOS 字节请求（rangeFetch/objectFetch/signedFetch/GtPcdLoader）；后端代理 host（sign-members/sts/token）**不入闸**。

## 4. 请求拦截器（`S/main.tsx` L36-83，唯一全局补丁）

```
window.fetch 补丁（仅 url 含 /admin-api）：
  请求侧：token = 嵌入态 getHostToken()（props.getAccessToken() 优先）| 独立态 getAccessTokenFromCookie()
          tenantId 同理；withAuth 注入 Authorization: Bearer / tenant-id（业务已带头不覆盖）
  嵌入态：直接放行（响应侧不处理，刷新归宿主，避免双端竞态）
  独立态：resp.status===401 || CommonResult.code===401（clone().json() 双判）
          → refreshSession()（portalCookie：rawFetch 不经补丁防递归；refreshPromise 并发单例；
             failedRefreshToken 同一失效令牌不重试；成功回写父域 Cookie）
          → 新 token 重放一次；失败 → notifyUnauthorized → subscribeAuthState → App 未登录兜底页
```

- Cookie 契约（与主应用 adc-portal-admin `adc-portal-admin/src/utils/auth.ts` 两端同步）：ACCESS_TOKEN/REFRESH_TOKEN/TENANT_ID，domain=.deepway-inc.com; path=/; secure; SameSite=Lax; TTL 7 天；localhost 降级 path=/ 无 domain。
- 刷新接口：POST {VITE_API_BASE}/admin-api/system/auth/refresh-token?refreshToken=（tenant-id 头；code=0/200 且 data 含 accessToken/refreshToken 才成功）；「无效的刷新令牌/刷新令牌已过期」→ 清会话 Cookie。
- 兜底页防无限重载：仅检测到**与失效快照不同的新凭证**才 reload（3s 轮询 + window focus 即检）。

## 5. 错误处理矩阵

| 场景 | 处理 | 锚点 |
|---|---|---|
| JSON 业务失败（code≠0 / !resp.ok） | throw Error(msg) → 调用方 toast | 各 service fetchCommon |
| 401（独立态） | 刷新重放一次；失败广播会话失效 | main.tsx / portalCookie |
| 403（BOS 签名过期） | 重签一次重试（成员段/label 对象/视频 resign/STS 清缓存） | bosDirect.fetchSegmentWithResign / labelDirect.fetchObjectWithResign / annotationBosApi.signedFetchWithRetry |
| AbortError（切源/切 clip/翻页主动中断） | 一律静默忽略 | isAbortError 各模块 |
| 单帧/段下载失败 | 0 长度失败语义 → failedFrames 永久哨兵，播放跳过；label 批量失败 toastOnce 去重 | bosDirect/labelDirect/useFramePlayer |
| GT JSON 超时 | 10s 超时 → 退避 500ms 重试 ≤2 次才永久哨兵（排队超时非真失败）；网络重试 1 次/损坏 0 次；F4 逐帧隔离 objects=[] | GtFrameLoader |
| 播放停滞 | 软等待 150ms 强推（接受偶发黑屏）；连续 3 次 onStall warn；strictWait 停播 isWaiting + resumeReady 恢复 | usePlayback |
| 索引加载失败 | toast；带 calibOverride 失败 → 清覆盖自动默认标定重载 | ViewerPage 索引 effect |
| 视频任一环节失败 | 该相机 unavailable 降级 canvas（不 toast 打扰）；expected 含加载中防退出视频模式自强化卡死 | useCameraVideo / ViewerPage videoModeActive |
| 归档/回传失败 | 仅 toast 不阻断（主文件已成功）；删除同步失败提示「刷新后将恢复」 | useAnnotation |
| 区域配置写失败 | toast 一次（模块级 flag 防刷屏） | regionSlice |
| zip 下载校验失败 | iframe 内 JSON 轮询读取（300ms×30）→ onError toast；跨域不可读视为已发起 | api.downloadZip |
| CORS 未配置 | console.warn "Failed to fetch"（直连失败头号嫌疑，诊断日志保留） | bosDirect/labelDirect |

## 6. 竞态防护模式（贯穿全项目）

| 模式 | 实例 |
|---|---|
| AbortController + cancelled 标志 | 索引 effect（切 source 中断旧请求防占用同域连接）、文件树、useCameraVideo 每轮 effect、useCurrentFrames |
| 请求序号 seq ref | useClipQueue.fetch、WorkbenchPanel tagRefreshSeqRef、useAnnotation refreshSeqRef（仅保留最后一次结果） |
| generation/epoch 作废令牌 | useFramePlayer 追帧器 generation、GtFrameLoader epoch（switchVersion/dispose 递增，陈旧在途丢弃） |
| Promise 单飞 inflight | TopicFrameCache、BosTopicReader、CameraCache.singleLoading |
| isActive 守卫 | useDatasetClipPager（队列被其他数据源接管后旧页响应作废） |
| 提交制状态 | datasetPager 版本/状态/增全切换（实际应用后才更新生效值，取消回滚） |
| 立即作废旧数据 | source 变化即 setDatasetIndex(null)（防旧句柄+新 source 时间窗闪烁） |
| 稳定空引用 | gtPluginRegistry EMPTY_*（防 zustand 每渲染新 [] 订阅死循环） |
| 派生防抖 | source 存 state 非 selector（deriveSource action 内重算）；useShallow 多字段订阅 |

## 7. 内存管理

- ImageBitmap：LRU 淘汰即 close（closeBitmap 幂等吞异常）；useCurrentFrames 逐相机替换时 close 旧图；mergedPausedFrames 不持有所有权（不 close）且过滤 width===0 已关闭位图防黑屏。
- objectURL：直连点云 effect cleanup 统一 revokeObjectURL；cancelled 时新建 URL 即时释放。
- 零拷贝：BIMG/Range 切片均为 ArrayBuffer 视图；label 4K 原图 createImageBitmap resizeHeight 降采样维持水位。
- 权重上限：topic 索引 100MB（UTF-16 字符近似，对齐后端口径）；GT JSON LRU 80；相机位图主 300×480p/次 100×480p。
