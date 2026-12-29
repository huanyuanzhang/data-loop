# 02 — 前端架构（clip-viewer / cloud_viewer）

> 路径约定见 [AGENT.md](AGENT.md)。五大子系统：渲染引擎、播放器、布局系统、请求层、状态管理；外加微前端运行态与 lichtblick 参考关系。

## 1. 总体架构

```mermaid
flowchart TB
    subgraph 运行态
        HOST[adc-portal-admin wujie 宿主<br/>props: token/tenantId/baseUrl]
        STANDALONE[独立运行 .deepway-inc.com 子域<br/>父域 Cookie ACCESS_TOKEN/REFRESH_TOKEN/TENANT_ID]
    end
    HOST --> APP
    STANDALONE --> APP
    subgraph APP[App 壳层 S/App.tsx]
        GATE[鉴权门禁 UnauthenticatedView]
        ROUTER[createHashRouter<br/>ViewerShell 常驻 layout route]
    end
    APP --> VP[ViewerPage 壳层编排 S/pages/ViewerPage/index.tsx]
    VP --> STORE[(每实例 Zustand store<br/>8 slices + engines 槽位)]
    VP --> HOOKS[行为引擎 hooks<br/>usePlayback / useFramePlayer / useAnnotation<br/>useCameraVideo / useGtFrame / useClipQueue]
    HOOKS --> STORE
    VP --> VIEWS[视图层<br/>CameraStage 常驻 / NormalWorkspace(quick·point)<br/>GtAnnotationPage / WorkbenchPanel / DataSidebar]
    VIEWS --> STORE
    HOOKS --> SVC[services 请求层<br/>api / bosDirect / labelDirect / topicData<br/>cameraVideoApi / tag*Api / annotationBosApi]
    SVC --> PATCH[main.tsx 全局 fetch 补丁<br/>注入 Authorization + tenant-id / 401 刷新重放]
    PATCH --> GW[adc-gw 网关 /admin-api/**]
    GW --> MGMT[adc-data-management viz 包<br/>索引/签名/文件树/STS]
    GW --> MINING[adc-data-mining<br/>标签摘要/修改/标签树]
    GW --> COLL[adc-data-collection<br/>打标计划]
    SVC -->|预签名 URL / STS 凭证| BOS[(百度云 BOS<br/>Range GET / 整对象 GET / PUT)]
    VIEWS --> ENGINE[Three.js 渲染引擎<br/>PointCloudEngine / TopicLayer / GtBoxLayer]
```

要点：**视图只订阅 store，行为引擎写 store；请求层无 axios，全部原生 fetch 经全局补丁**；字节流主通道是浏览器直连 BOS（Java 只发签名/索引，不经手字节）。

## 2. 渲染引擎（Three.js）

| 组件 | 路径 | 职责 |
|---|---|---|
| PointCloudEngine | `S/engine/PointCloudEngine.ts` | WebGLRenderer + PerspectiveCamera + OrbitControls；pointsGroup/annotateGroup 双挂载点；ResizeObserver 自适应；dispose 生命周期；标注折线用「圆柱段+顶点球」粗管渲染（THREE.Line linewidth 恒 1px 问题）；raycaster 画线拾取（阈值 1.0m）；EGO_DEFAULT_VIEW 默认视角（自车左后上方 3/4）。头注释明确参考 **Xtreme1** pc-render/PointCloud.ts 的 scene 管理思路并精简 |
| Points / PointsMaterial | `S/engine/Points.ts`、`S/engine/PointsMaterial.ts` | 自定义 ShaderMaterial 点渲染；ColorModeEnum（HEIGHT/强度等，`S/engine/colorTable.ts` 色表） |
| PCDLoader | `S/engine/PCDLoader.ts` | PCD 解析（含 zstd 压缩帧，fzstd 解压） |
| 点云面板 | `S/components/PointCloudViewer.tsx`、`MultiPointCloudViewer.tsx`、`S/pages/ViewerPage/components/pointcloud/PointCloudPanel.tsx` | 多 lidar 合并渲染、颜色模式下拉（`pointCloudColorModes.ts`） |
| 快速标注 Layer 体系 | `S/pages/ViewerPage/components/views/QuickAnnotateView/layers/` | TopicLayerRegistry（layerId→factory+meta，registerDefaultLayers）+ TopicLayerManager；instances/：EmObstaclesLayer（感知障碍物）、EmLanesLayer（车道线）、EgoModelLayer（自车模型）、PredictionLeadVehicleLayer（预测领航车）；transform.ts 坐标系（REP-103，scene=vehicle frame，变换恒等）；obstacleColors/obstacleSubTypes/colors 视觉体系 |
| GT 渲染 | `S/pages/GtAnnotationPage/gt/` | GtBoxLayer（3D 框+拾取+框内点染色）、GtRegionLayer（自车区域）、GtPcdLoader、gtFilterUniform（点云过滤 shader）、GtThreeViewPanel（三视图）、gtBoxEdges/gtProjectionHit（相机 2D 框投影/命中） |
| 投影融合 | `S/utils/projection.ts` + `S/hooks/useFusionProjection.ts` | 点云→相机像素投影（标定内外参），仅暂停态计算（防抖 600ms），播放自动关闭 |

## 3. 播放器（主时钟 + 多路缓存 + 视频从属）

```mermaid
flowchart LR
    PB[usePlayback 主时钟<br/>rAF 累加器 100ms/帧 GT 500ms] -->|onAdvance| FI[currentFrameIndex<br/>store.frameClock]
    FP[useFramePlayer 分区缓存<br/>主 LRU300 批7 起播50 水位4<br/>次 LRU100 合并追帧 领先50 恢复10] -->|isAllCamerasReady| GATE{isFrameReady<br/>图片+topic句柄+GT bridge}
    TC[TopicFrameCache<br/>LRU50/路 + 单飞] -->|hasOrMissing 零网络| GATE
    GATE -->|strictWait 未就绪| WAIT[isWaiting 停播<br/>resumeReady 连续10帧恢复]
    GATE -->|就绪| PB
    CV[useCameraVideo<br/>manifest→frame_map→pts→sign-file] --> VS[useVideoSync 从属同步<br/>权威resync + 250ms漂移检查>150ms校正]
    PB -->|videoModeActive R8| FREEZE[小图冻结/预取暂停<br/>门控放宽 ()=>true]
```

- **usePlayback**（`S/hooks/usePlayback.ts`）：时间累加器保证固定帧率；`nextFrameRef` 内部计数器防 React 批处理重复推进；回调全部 ref 镜像防循环重启；软等待 SOFT_WAIT_TIMEOUT=150ms 超时强推（接受偶发黑屏），连续 3 次触发 onStall；MAX_SKIPS_PER_TICK=50 防死循环（GT 自适应 ≥ 最大关键帧间隔+1）；倍速 speed 即时生效（interval/speed）。
- **useFramePlayer**（`S/hooks/useFramePlayer.ts`，1149 行）：cameraId→CameraCache{frames LRU Map, inflight Set, singleLoading Map, failedFrames Set}；主相机白名单 PRIMARY_CAMERA_IDS={front_wide, front_long}；预下载链 0→300 帧不阻塞首屏；次相机 startSecondaryPlaybackMulti **一个 POST 合并多路下一批**（批 7、480p）；generation 作废令牌防竞态；ensureFrames 兜底超时 10s；setPrefetchPaused 供视频模式/起播期暂停预取。
- **视频链路**：useCameraVideo（探测+懒加载+readyCache 含 frames 指纹）→ useVideoSync（`S/hooks/useVideoSync.ts`：起播权威 resync currentTime=pts[i]、暂停/seek 精确定位、speed→playbackRate、漂移检查 250ms 周期/150ms 阈值/300ms 写冷却）。
- **暂停态格子图**：useCurrentFrames（`S/hooks/useCurrentFrames.ts`，防抖 600ms、480p、逐相机保留最新位图并 close 旧图）；播放中 currentFrames 直接从 framePlayer 缓存同步构建（`S/pages/ViewerPage/index.tsx` playingFrames/mergedPausedFrames）。
- **点云 URL**：代理模式 useLidarUrls（播放冻结 ref）；直连模式 ViewerPage effect 异步签名→Range GET→objectURL（cancelled 防护 + revoke）。

## 4. 布局系统

- **三栏骨架** `S/pages/ViewerPage/layout/ViewerLayout.tsx`：左 DataSidebar（初始 358px，[220,560] 可拖 Resizer）+ 中 flex（FrameToolbar / workspace / TimelineBar 三段）+ 右 WorkbenchPanel（初始 350px，[280,620]）。PanelHandle 收起 / ExpandButton 展开（IDE 侧栏范式）；拖拽期禁用宽度过渡防拖影。
- **沉浸模式** focusMode（store.ui）：隐藏标题栏/左栏/右栏；Esc 仅退出（幂等，不与弹窗冲突）。GT 态 forceRightCollapsed：右栏宽度归零但保持挂载。
- **视图模式** viewMode（store.ui，默认 'quick'）：quick=快速标注（AnnotationCanvas+相机条+TopicListPanel）/ grid=九宫格 / main=主画面（视频或大图）/ point=点云。`ViewTabs.tsx` 切换。
- **CameraStage 常驻壳层**：grid/main 共用 tile，跨 viewMode/路由 display:none 不卸载（video 恒等）；Outlet 只切换 quick/point/GT 中央视图（`S/pages/ViewerPage/components/views/NormalWorkspace.tsx`）。
- **GT 页内布局**：左相机区/右 3D 区宽度可拖（25%~60%，双击复位），**不持久化**（`S/pages/GtAnnotationPage/index.tsx` L45-48 注释明确）。
- **⚠️ 无后端布局保存/恢复**：前端未消费 adc-data-management 的 `/admin-api/data/visual/layout`（UserLayoutConfigController）；面板宽度全部内存态。唯一持久化布局类配置是 **GT 自车区域**（regionSlice write-through localStorage，`S/services/gtRegionStorage.ts`）。后端 `ViewerLayout.java`（adc-data-management viz 包）是 **clip 目录约定常量类**（viewer/、viewer_manifest.json、data.tar、index.parquet、payload.tar、payload.zst.tar），与 UI 布局无关。

## 5. 请求层

- **全局 fetch 补丁**（`S/main.tsx` L36-83）：仅拦 `/admin-api`；请求侧注入 `Authorization: Bearer <token>` + `tenant-id`（业务已带头不覆盖）；嵌入态取 `getHostToken()/getHostTenantId()`（wujie props），独立态取父域 Cookie。独立态响应侧：HTTP 401 **或** CommonResult `code===401` 双判 → `refreshSession()`（并发单例）→ 重放一次；失败 → `notifyUnauthorized` → App 兜底页。嵌入态不做响应侧处理（刷新归宿主，避免双端竞态）。
- **会话刷新**（`S/micro/portalCookie.ts`）：POST `{VITE_API_BASE}/admin-api/system/auth/refresh-token?refreshToken=`；模块求值期捕获 rawFetch（ESM 导入先于补丁执行）杜绝递归；refreshPromise 单例 + failedRefreshToken 防重复尝试；成功回写父域 Cookie（domain=.deepway-inc.com; secure; SameSite=Lax，TTL 7 天）；服务端明确「无效的刷新令牌/刷新令牌已过期」→ 清 Cookie。
- **service 封装范式**：各模块自带 `fetchCommon<T>`（resp.ok && code===0 解包 data，否则 throw Error(msg)）；二进制端点（member/members/file）不走 CommonResult，用 resp.ok；URL 构建函数（buildMemberUrl/buildFileUrl）同步返回供 `<img>/<video>` 直接消费。
- **模块清单**（端点明细见 [04-api.md](04-api.md)）：api / bosDirect / bosGate / labelDirect / cameraVideoApi / topicData(topicApi+TopicFrameCache+BosTopicReader) / clipTagSummaryApi / tagModifyApi / tagPanelApi / tagTreeApi / annotationApi / annotationBosApi / annotationGtArchive / gtRegionStorage / openApi / perceptionApi / imageLoader。

## 6. 状态管理（Zustand 每实例 store）

- **工厂**：`S/store/viewerStore.ts` createViewerStore(entrySource) → `createStore<ViewerState>()` 合并 8 slice + engines 槽位。**engines 非响应式**：registerEngines Object.assign 原地更新，不调 set → 不触发重渲染；组件 useViewerEngines() 取稳定对象，imperative 调用时读最新句柄（无 stale closure）；响应式输出由 ViewerPage 桥接写入 slice（区分「态」与「引擎句柄」，不构成双事实源）。
- **Provider/绑定**：`S/store/ViewerStoreProvider.tsx`（useState 惰性创建，与 ViewerPage 同生命周期）；`S/store/useViewerStore.ts`（Context + useStore(selector)，多字段用 useShallow；组件文件只导出组件以满足 react-refresh 规则）。
- **8 slices**（字段明细见 [03-data-model.md](03-data-model.md)）：data（路径/版本/profile/索引/文件树/标定/source 派生）、frameClock（帧索引/播放态/倍速）、camera（选中相机/quick 相机条/帧位图/投影/视频）、pointCloud（lidar 选择/颜色模式/URL 清单）、annotation（点云画线 + useAnnotation 17 个共享态迁入）、gt（GT 域/payload/选中/显隐）、ui（viewMode/沉浸/投影开关/header）、region（GT 区域 localStorage write-through）。
- **关键约定**：source 存 state 而非派生 selector（deriveSource 纯函数在 action 内同步重算，防无限重渲染）；totalFrames 是派生 selector（selectTotalFrames）不落 state；annotationSlice setter 采用「值或函数式更新」镜像 useState 语义（hook 迁移零改动）；gtSlice 命名避让（gtVersions vs data.versions）。

## 7. 与 lichtblick 的关系（代码可证：设计移植参考，非运行时依赖）

`F/package.json` 无 lichtblick/foxglove 依赖；关系是**视觉/坐标系/分类 taxonomy 的显式移植与对齐**，证据：

| 本项目文件 | 证据（注释原文摘录） |
|---|---|
| `S/pages/ViewerPage/components/views/QuickAnnotateView/layers/instances/obstacleColors.ts` | 「移植自 lichtblick `objectTaxonomy.ts` 的 em-v2 分支 + `colors.ts` EM_TYPE_COLORS」；`@see /Users/deepway/workshop/gitcode/lichtblick/packages/suite-base/src/messageConverters/objectTaxonomy.ts`；大类映射对齐 emV2TypeCategory/emV2SubTypeCategory |
| `S/pages/ViewerPage/components/views/QuickAnnotateView/layers/instances/colors.ts` | 速度渐变色带 995 色对齐 TRAJ_COLOR_BAR（markerHelpers.ts L494-L512）；SPEED_COLOR_MAX=28；速度/朝向箭头全部几何常量对齐（shaft/head 直径、长度、透明度）；makeArrow 圆柱+圆锥 RViz ARROW 规范 |
| `S/pages/ViewerPage/components/views/QuickAnnotateView/layers/instances/transform.ts` | 「坐标系约定（与 lichtblick 一致，遵循 ROS REP-103）」「scene 即 vehicle frame 后所有变换恒等」 |
| `S/pages/ViewerPage/components/views/QuickAnnotateView/layers/instances/obstacleSubTypes.ts` | 标签视觉对齐 lichtblick Legend 深色玻璃拟态（rgba(28,28,32,0.82)、border rgba(255,255,255,0.08)） |
| `S/pages/ViewerPage/components/views/QuickAnnotateView/layers/types.ts`、`S/pages/ViewerPage/components/views/QuickAnnotateView/layers/TopicLayerRegistry.ts` | namespace 分项显隐「对齐 lichtblick TopicMarkers 机制」 |
| `S/pages/GtAnnotationPage/components/GtViewOverlay.tsx`、`S/styles/annotation.css` | 「范式参考 lichtblick RendererOverlay（容器 pointer-events:none、按钮 auto）+ Legend 暗色玻璃浮卡」 |
| `S/services/topicData/types.ts` | TrailerDetectionLike / 整车总长 / position 语义「参考/对齐 lichtblick」 |
| `S/pages/ViewerPage/components/views/QuickAnnotateView/layers/instances/PredictionLeadVehicleLayer.ts` | 「照抄 lichtblick buildLeadDisplayGeometry（obstacleConverters.ts L564-L627）」 |

lichtblick 工程本体位于同仓库根 `/Users/deepway/self-test/data-loop/lichtblick`（Foxglove 系播放器）。本项目可视为其「web 轻量化移植」：复用视觉与数据语义，但渲染/播放/请求栈完全自建（Three.js + rAF 主时钟 + fetch）。

## 8. 微前端运行态（wujie）

- `S/micro/wujie.ts`：isInWujie()（window.__POWERED_BY_WUJIE__）；getHostProps()（$wujie.props：embedded/token/getAccessToken/refreshAccessToken/tenantId/visitTenantId/baseUrl，宿主 adc-portal-admin `getMicroAppProps()` 下发）；getHostToken 优先 getAccessToken()（快照 token 可能过期）。
- 嵌入态 UI 差异：NavBar 不渲染（宿主自带导航，`S/pages/ViewerPage/index.tsx` L1103）；凭证刷新归宿主。
- 独立态：`S/micro/portalCookie.ts` 读主应用登录写入的父域 Cookie（主应用 adc-portal-admin `adc-portal-admin/src/utils/auth.ts` setToken 同步写 ACCESS_TOKEN/REFRESH_TOKEN/TENANT_ID，两端常量需同步改动）；未登录兜底页「前往登录页」新标签打开 VITE_PORTAL_URL，轮询+回焦检测到**新**凭证（≠失效快照，防无限重载）后整页 reload。
- dev/部署 CORS：vite server.cors:true + nginx 全资源 `Access-Control-Allow-Origin *` + `Cross-Origin-Resource-Policy: cross-origin`（宿主跨域 fetch 入口 HTML 与静态资源，见 07 文档）。
