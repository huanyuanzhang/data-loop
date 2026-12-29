# 08 — 术语表（clip-viewer / cloud_viewer）

> 路径约定见 [AGENT.md](AGENT.md)。每条术语带代码锚点（文件+函数/常量），可跳转验证。

## 数据域

| 术语 | 含义 | 代码锚点 |
|---|---|---|
| clip | 一段自动驾驶采集数据片段；业务编号 clipNo（如 clip_E2521_1042_…） | `S/types/index.ts` ClipBySourceRefInfo |
| clipRoot | clip 根路径：`bos:/bucket/key`（BOS）或本地绝对路径；`bos://` 归一化为 `bos:/` | `S/hooks/useClipQueue.ts` normalizeClipRoot(L30) |
| version（标准化版本） | clip_standardization 下版本目录；latest.json 指向 isLatest | `S/services/api.ts` fetchVersions；types VersionInfo |
| profile（对齐方案） | 多传感器时间对齐方案（frameCount/mainSensorChannel）；默认选 label_10hz | ViewerPage profile effect(L293)；types ProfileInfo |
| viewer 目录 | clip_root 下与 clip_standardization 同级的预览产物目录（二次压缩，无版本层级）；viewer_manifest.json + camera/<名>/data.tar + index.parquet | 后端 adc-data-management `adc-data-management/adc-data-management-server/src/main/java/com/deepway/adc/data/management/service/viz/ViewerLayout.java`（目录约定常量类，**非 UI 布局**） |
| 成员句柄（member ref） | `tar相对路径#frameId`；frames[].images/pointClouds/topics 的值 | `S/services/api.ts` splitMemberRef(L107) |
| topic 对齐句柄 | frames[i].topics[通道]=`parquet路径#frameId`，与同帧图片/点云天然对齐；缺失=该帧该路无数据（门控放行） | `S/types/index.ts` FrameInfo.topics；ViewerPage isTopicHandlesReady(L603) |
| BIMG | 批量成员二进制协议 [magic"BIMG"][frame_count][length表][字节]；失败帧 length=0 | `S/services/api.ts` parseBimgFrames(L70) |
| frame_id / timestamp | 帧纳秒时间戳字符串（超出 Number 安全整数，一律字符串；topic 索引用 bigint） | types FrameInfo.timestamp；BosTopicReader TopicIndex.frameIds |
| frame_sid | 入口 URL 帧定位参数（帧 timestamp 纳秒），索引就绪后消费一次 | `S/App.tsx` parseEntrySource；ViewerPage pendingSeekSidRef(L176) |
| topic / 通道 | clip 内 ROS 消息流（parquet 存储 payload_json）；默认 5 路：em/obstacles、em/predictionleadervehicle、em/lanes、localization/output、hmi/vehicle_config | `S/services/topicData/types.ts` DEFAULT_TOPIC_CHANNELS(L41) |
| payload_json | topic 单帧消息体 JSON；前端按通道断言类型（EmObstacle 等） | topicData/types.ts TopicFrame.payload |
| label 数据源 | 外部平台跳转的标注数据（clip_raw_data.json 预签名 URL）；成员为独立 bos:/ 对象，天然直连、严禁回退代理 | types LabelDataSource；`S/services/labelDirect.ts` 头注释 |
| BOS | 百度云对象存储；直连通道=预签名 URL/STS 凭证，Java 不经手字节流 | `S/services/bosDirect.ts`、annotationBosApi.ts |
| 预签名 URL（sign-members/sign-topics/sign-file） | 后端签发的限时直连 URL；成员含字节区间(start,end)，视频/label 为整对象 | bosDirect.signMembers(L66)；cameraVideoApi.signVideoFile(L224) |
| STS 凭证 | clip 目录临时上传凭证（ACL 限定 allowedPrefix，1h）；BCE v1 签名直传 | annotationBosApi.getCredentials(L55)/signedFetch(L127) |
| BCE v1 签名 | 百度云签名规范：bce-auth-v1/AK/timestamp/1800 + HMAC-SHA256 两级；签名头 host+x-bce-security-token | annotationBosApi L139-159 |
| calibOverride（自定义标定） | 上传标定 JSON 覆盖索引用标定；仅当前 clip 内存态，失败自动回退默认重载 | dataSlice.CustomCalib；ViewerPage 索引 effect(L345-401) |
| Dataset / addedOnly / 游标 | 数据集版本圈选的 clip 集合；addedOnly=true 版本增量/false 全量并集；cursor=上批末条 itemId | `S/hooks/useDatasetClipPager.ts`；api.fetchDatasetClips(L264) |
| PingCode | 问题单编号（sourceRefId）；批量换 clip（≤1000，前端过滤 STANDARDIZED） | api.fetchClipsBySourceRefs(L155) |
| 可送标/不可送标 | Dataset 条目状态 AVAILABLE/UNAVAILABLE（usageType=ANNOTATION 才显示开关） | types DATASET_STATUS_LABEL(L210)；useDatasetItemStatus |

## 播放域

| 术语 | 含义 | 代码锚点 |
|---|---|---|
| 主时钟 | usePlayback rAF 帧指针（currentFrameIndex）；视频/小图都是从属渲染器 | `S/hooks/usePlayback.ts`；useVideoSync 头注释 |
| 主相机/次相机 | PRIMARY_CAMERA_IDS={front_wide,front_long}（LRU300/批7/起播50）；其余次相机（LRU100/合并追帧） | `S/hooks/useFramePlayer.ts` L44-66 |
| 起播门槛/缓冲 | 主 50 帧连续就绪（MAIN_PLAY_BUFFER）；次相机起播阻塞加载 30 帧（SECONDARY_START_FRAMES） | useFramePlayer 常量区 |
| 水位线续传 | 播放中缓存剩余连续就绪 <4 帧自动补拉下一批（LOW_WATERLINE） | useFramePlayer L66 |
| 合并追帧 | startSecondaryPlaybackMulti：一个 POST 含所有次相机下一批；generation 作废令牌 | useFramePlayer FramePlayer 接口(L166) |
| strictWait（严格等待） | 有活跃次相机或 GT 页：下一帧未就绪停播 isWaiting，resumeReady（连续 10 帧就绪或到末尾）才恢复 | ViewerPage usePlayback 调用(L662-699)；usePlayback L184-201 |
| 软等待/停滞 | 非严格模式未就绪最多等 150ms 强推（接受偶发黑屏）；连续 3 次 onStall | usePlayback SOFT_WAIT_TIMEOUT/STALL_COUNT_THRESHOLD |
| 失败哨兵 | failedFrames 永久标记（下载失败/超时/GT 损坏），播放直接跳过 | useFramePlayer CameraCache.failedFrames；GtFrameLoader failedFrames |
| 视频模式（R8） | main 视图且相机 expected 有视频（含加载中）：小图冻结、预取暂停、门控放宽；确认缺失才降级 canvas | ViewerPage videoModeActive(L466)；useCameraVideo |
| pts 表 | frame_map.json 微秒 pts → 秒 Float64Array，与帧号一一对应；五重校验不过降级 | cameraVideoApi.buildPtsTable(L161) |
| manifest / frame_map | viewer_manifest.json（相机视频可用性，schema clip-viewer-camera/v1）/ frame_map.json（逐帧 anchor+pts，clip-viewer-frame-map/v1） | cameraVideoApi ViewerManifest/FrameMap |
| 漂移检查 | 视频播放中 250ms 周期比对 currentTime 与 pts[frameIndex]，>150ms 才校正（300ms 写冷却防回跳） | `S/hooks/useVideoSync.ts` L17-22 |
| 播放冻结 | 播放中点云 URL/格子图不追帧（冻结 ref），停止/seek 后防抖 600ms 刷新 | `S/hooks/useLidarUrls.ts`；useCurrentFrames UPDATE_DEBOUNCE_MS |
| bosGate / 优先级 | BOS 直连并发闸门（6 总/3 预取）；gt>current>prefetch，当前帧保留专用槽防饿死 | `S/services/bosGate.ts` acquireBosSlot(L94) |
| 单飞（inflight） | 同键并发请求只发一次，其余等同一 Promise | TopicFrameCache.inflight；BosTopicReader.inflight |
| epoch / generation | 版本切换/追帧作废令牌：递增后陈旧在途结果丢弃 | GtFrameLoader.epoch(L125)；useFramePlayer secondaryStateRef.generation |

## 标注与标签域

| 术语 | 含义 | 代码锚点 |
|---|---|---|
| GT（真值） | gt/{type}/{version}/{帧时间戳}.json 标注产物；类型如 three_d_fusion/autolabel_od/odd/leader_car | `S/pages/GtAnnotationPage/gt/GtFrameLoader.ts` discoverVersions(L150) |
| 关键帧域 / kfIndices | GT 有标注的帧索引升序清单；播放 2Hz 稀疏可播；序数域 k ↔ 真实索引翻译 | GtFrameAligner；gtSlice.GtDomainState；ViewerPage handleGtSeek(L1182) |
| 吸附（nearestKeyframe） | 进入 GT/切版本后当前帧吸附最近关键帧（等距取较早） | `S/hooks/useGtFrame.ts` 头注释 |
| objects3d / avm2d / lane2d | GT payload 判别联合三种：3D 框 / AVM BEV 线带+npz 标定 / 车道线米制折线；插件化解析渲染 | `S/pages/GtAnnotationPage/gt/gtPluginRegistry.ts` GtFramePayload(L30)/GtTypePlugin(L54) |
| miss / fp / hd | 漏检（拖拽画框）/ 误检（拾取感知框写排除集）/ 修改（改 heading/类型/尺寸写修正表） | `S/hooks/useAnnotation.ts` 头注释；types AnnotationKind |
| gid | 全局真值编号（GT-N），标注草稿/结果主键；计数器取本地/远端最大值 | types AnnotationDraft.gid；useAnnotation gtSeqRef |
| fz_quick_label | 快速标注任务类型编码（回传/撤销/归档目录名） | api.postAnnotationCallback(L194)；annotationGtArchive GT_ARCHIVE_DIR |
| 主文件 / 归档 v1 | fz_annotations.json（唯一事实源，读-改-写全量覆盖）→ v1/{帧时间戳}.json（派生可重建，幂等自愈） | annotationBosApi ANNOTATION_KEY(L19)；annotationGtArchive 头注释 |
| 孤儿清理 | 归档期望集外旧文件由后端全权限代删（前端 DELETE 受 CORS 限、STS 无 LIST） | annotationBosApi.bosSyncArchive(L223) |
| GT 产物登记/撤销 | annotation/callback（labelStatus=2+gtVersion+gtPath，平台 MQ 登记）/ gt/revoke（全部删空才撤销，AVAILABLE→DEPRECATED） | api L194/L225；useAnnotation notifyGtRevoke(L958) |
| 外部 GT 兜底 | 本地无 GT 时按白名单 projectCode（tan_3d/autolabel_od/three_d_fusion 精确匹配）从 data-label batch-clip 取 gtPath 跨桶代理 | `S/pages/GtAnnotationPage/gt/externalGt.ts` resolveExternalGt(L163)/PROJECT_WHITELIST(L30) |
| 打标计划 / chip | collection 计划圈选的标签明细；一条明细=一个面板按钮（chip），按 (categoryCode,tagCode) 拆折叠卡片 | `S/services/tagPanelApi.ts` toCards(L130) |
| 打标任务 / 起帧止帧 | chip 首点=起帧 running，再点=止帧 completed（起止自动交换）；chipKey=`tagCode::tagValue` 同键至多一个进行中 | `S/hooks/useTaggingTasks.ts` toggleChip(L81) |
| 打标草稿 | 任务完成/摘要反馈产生，仅前端内存；「保存草稿」批量入库（单事务整批回滚）；不可编辑只能删 | `S/hooks/useTagDrafts.ts` saveAll(L117) |
| 组键（groupKey） | 摘要行反馈键=tagCode\|level\|targetId\|tagValue\|resultSource；按组键+区间精确覆盖/删除草稿 | `S/services/clipTagSummaryApi.ts` summaryGroupKey(L79) |
| 标签摘要 / level | mining 按 clip 汇总的标签分组+连续帧区间；level CLIP/FRAME 为 UI 判定权威（levels 字段仅旧数据兼容） | clipTagSummaryApi ClipTagSummaryGroup |
| recordStatus / operationType | 打标记录状态 1 待确认/2 已生效/3 已撤销/4 已废弃；操作 1 新增/2 修改/3 删除 | `S/services/tagModifyApi.ts` L37-40 |
| 确认（confirm） | 待确认记录写回结果表置已生效；批量=逐条独立事务部分成功（successList/failureList） | tagModifyApi.confirmTagModifyBatch(L186)；WorkbenchPanel handleConfirmExecute(L640) |
| 打标守卫 | 进行中任务/未保存草稿 → 切 clip/返回/切计划拦截确认丢弃 | useTaggingTasks.TaggingGuardApi(L64)；ViewerPage tagGuard(L1010) |
| 排除集/修正表 | fp 提交写 excludedIds（感知渲染排除）；hd 提交写 headingFix（朝向修正） | annotationSlice；useAnnotation refreshResults(L1173-1182) |

## 架构与运行态

| 术语 | 含义 | 代码锚点 |
|---|---|---|
| wujie / 嵌入态 | 微前端框架；宿主 adc-portal-admin 经 $wujie.props 下发 token/tenantId/baseUrl | `S/micro/wujie.ts` isInWujie(L38)/getHostProps(L43) |
| 独立态 / 父域 Cookie | 未被嵌入时读 .deepway-inc.com 父域 ACCESS_TOKEN/REFRESH_TOKEN/TENANT_ID（主应用登录写入） | `S/micro/portalCookie.ts` L21-24 |
| 会话刷新单例 | refreshPromise 并发单例 + failedRefreshToken 防重复；rawFetch 不经补丁防递归 | portalCookie.refreshSession(L104) |
| fetch 补丁 | main.tsx 全局 window.fetch 拦截 /admin-api：注入鉴权头 + 独立态 401 双判刷新重放 | `S/main.tsx` L36-83 |
| CommonResult | 后端统一响应 {code,data,msg}；code=0 成功；二进制端点除外 | api.fetchCommon(L50) |
| 每实例 store | createViewerStore 工厂 + Provider 惰性创建；否决模块单例，切 clip resetData 隔离 | `S/store/viewerStore.ts` L67；ViewerStoreProvider |
| engines 槽位 | 行为引擎句柄非响应式存放（Object.assign 原地更新不调 set）；态与句柄分离 | viewerStore ViewerEngines(L34)/registerEngines(L81) |
| slice | zustand 状态分片（data/frameClock/camera/pointCloud/annotation/gt/ui/region 共 8 个） | `S/store/slices/` |
| deriveSource | 数据源派生纯函数（action 内同步重算存 state，防 selector 新对象死循环） | dataSlice.deriveSource(L83) |
| 壳层常驻 / CameraStage | ViewerShell pathless layout route 跨路由零 remount；CameraStage display:none 切换保 video 恒等 | App.tsx L145-157；ViewerPage L1338-1357 |
| viewMode | quick（快速标注，默认）/grid（九宫格）/main（主画面）/point（点云） | uiSlice(L54)；ViewTabs |
| 沉浸模式（focusMode） | 隐藏标题栏/左栏/右栏最大化主视区；Esc 仅退出 | uiSlice；ViewerPage L226-232 |
| 桥接写入 | hook 响应式输出由 ViewerPage effect/useLayoutEffect 写 store（hook 零改动） | ViewerPage setCameraVideo/setCurrentFrames/setProjections/setLidarUrls |
| lichtblick | Foxglove 系播放器（同仓库根项目）；本项目视觉/坐标系/taxonomy 的移植参考源，**非依赖** | obstacleColors.ts @see 注释；02 文档 §7 证据表 |
| REP-103 / scene=vehicle frame | ROS 坐标约定（x 前 y 左 z 上）；快速标注场景即自车系，变换恒等 | layers/instances/transform.ts 头注释 |
| em-v2 | 感知障碍物类型编码体系（type/sub_type → 视觉大类色表，移植 lichtblick objectTaxonomy） | obstacleColors.ts emV2TypeCategory/emV2SubTypeCategory |
| Legend / RendererOverlay | lichtblick UI 范式：暗色玻璃浮卡 / 容器 pointer-events:none 按钮 auto | obstacleSubTypes.ts；GtViewOverlay.tsx；styles/annotation.css |
| Xtreme1 | 开源标注工具；点云引擎 scene 管理思路参考（精简标注/选择/2D/track 等） | `S/engine/PointCloudEngine.ts` L2 注释 |
| 开放平台签名 | /open 接口 HMAC-SHA256：appKey\nMETHOD\npathWithQuery\ntimestamp\nnonce\nMD5(body)；X-Signature Base64 | `S/services/openApi.ts` buildOpenApiHeaders(L71)（预留无调用方） |
| 1-based 显示帧号 | 标注/打标域帧号从 1 起；索引 0-based，frames[f-1].timestamp 换算 | ViewerPage getFrameTimestamp(L967)；useTagDrafts 头注释 |
