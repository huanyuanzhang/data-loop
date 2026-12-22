# 主画面视频播放 设计文档

> 状态：待审批 ｜ 范围：主画面模块中间大图 ｜ 结论先行：**帧对齐可精确做到；流式播放可做到（与贴 BOS 链接同体验）；倍速可做到**。

---

## 1. 需求理解

| # | 需求 | 理解 |
|---|------|------|
| R1 | 中间大图换视频 | 主画面 = 中间大图 + 右侧 8 小图。**只替换中间大图**为视频播放，8 小图渲染方式不变 |
| R2 | 数据源 | 图片：`clipRoot/viewer/camera`；视频：`clipRoot/viewer/camera_video/<摄像头>/video.mp4`，每摄像头一路 |
| R3 | 降级 | 有 camera_video → 视频；无 → 保持现有 canvas 绘制。降级粒度：**按摄像头**（某路无视频只降级该路） |
| R4 | 摄像头联动 | 点击摄像头切换 → 中间视频同步切到对应摄像头的视频，且停留在当前帧 |
| R5 | 帧对齐（风险点） | 视频画面必须与现有帧时间轴（帧号/时间戳）对应，seek、播放、投影不错位 |
| R6 | 倍速（增强） | 视频支持倍速，时间轴/帧号随动同速 |
| R7 | 流式体验 | 用户明确要求：像直接把 BOS 链接贴进浏览器一样——**立即起播、seek 快**，不接受先下载整段再播 |
| R8 | 小图不同步播放 | **视频模式下 8 路小图不参与逐帧同步播放**（视频为主，倍速时小图图片链路跟不上）：播放中冻结在起播帧，暂停/seek 后刷新到当前帧。由此播放门控不再等待小图缓存，高倍速播放不卡顿 |

不变项：快速标注/九宫格/点云三模块、小图渲染组件、投影计算、标注链路。canvas 降级模式下行为与现状完全一致（含小图同步播放与门控）。

## 2. 现状分析（关键事实，均已读码核实）

**前端（React18 + TSX，cloud_viewer/）**
- 帧状态集中在 [ViewerPage/index.tsx](file:///Users/deepway/workshop/gitcode/cloud_viewer_item/clip-viewer/studio/cloud_viewer/src/pages/ViewerPage/index.tsx)：`currentFrameIndex` 是唯一帧指针，被小图、topic 门控、时间轴、投影共同消费。
- 播放驱动 [usePlayback.ts](file:///Users/deepway/workshop/gitcode/cloud_viewer_item/clip-viewer/studio/cloud_viewer/src/hooks/usePlayback.ts)：rAF + 时间累加器，帧间隔写死 100ms（10fps），含图片/topic 就绪门控（strict-wait）。
- 大图 [MainDisplay.tsx](file:///Users/deepway/workshop/gitcode/cloud_viewer_item/clip-viewer/studio/cloud_viewer/src/pages/ViewerPage/components/MainDisplay.tsx)：canvas 绘制，缓存→批量→单帧三级加载 + 投影叠加。
- 切相机/seek 均**先暂停**再改状态（L783-807）——视频切换天然发生在暂停态，无竞态。
- 全仓库无任何视频代码；倍速 UI 是死代码（PlaybackSection，未接线）；时间轴 [TimelineBar L98](file:///Users/deepway/workshop/gitcode/cloud_viewer_item/clip-viewer/studio/cloud_viewer/src/pages/ViewerPage/components/timeline/TimelineBar.tsx#L98) 写死 `· 1x`。

**数据链路（重要纠偏）**
- dev 代理 `/admin-api` → **Java 测试网关**（[vite.config.ts L38-42](file:///Users/deepway/workshop/gitcode/cloud_viewer_item/clip-viewer/studio/cloud_viewer/vite.config.ts#L38-L42)）；本仓库 Node 后端不在当前链路上。
- 物理文件接口 `/clips/file` 真实实现在 Java `VizFileTreeService`：**全量流式、不支持 HTTP Range** → 经它代理视频无法流式 seek。
- 已有 BOS 预签名直连先例：`/clips/sign-members`（tar 成员）、`/clips/sign-topics`（topic parquet），**无任意物理文件签名接口**。
- 前端相机 id 为短名（`front_long`），视频目录为长名（`front_long_camera`），映射规则：去 `_camera` 后缀。

## 3. 可行性分析（基于真实示例数据逐项验证）

示例：`/Users/deepway/Downloads/error_cache/clip_data/video`，9 路摄像头，300 帧 / 30s / 10fps。

### 3.1 帧对齐 —— ✅ 可精确对齐，依据显式映射表，零推算
每路视频附 `frame_map.json`（schema `clip-viewer-frame-map/v1`），逐帧给出：

```json
{ "video_frame_index": 0, "anchor_index": 0,
  "anchor_frame_id": "1794454701199720000",   // = 前端 datasetIndex.frames[0].timestamp
  "pts": 0, "duration": 100001,               // 微秒；末帧 pts=29900016
  "camera_frame_id": "...", "status": "available" }
```

已验证：`anchor_index == 前端帧号 i`（0..299）；`anchor_frame_id` 与前端索引 timestamp **逐行一致（300/300）**；pts 严格单调。
→ 定位公式 `video.currentTime = pts[i] / 1e6`，**误差为 0**。视频每秒 1 关键帧 + faststart，seek 解码代价 ≤1s（流式下按需取段，实际更快）。

### 3.2 流式播放 —— ✅ 可做到，原理与"贴 BOS 链接"完全相同
- 贴链接能立即播放，是因为 **BOS 对象存储原生支持 Range（206 分段）**，浏览器边下边播、seek 按需取段。
- 只要把 **BOS 预签名 URL 直接交给 `<video src>`**，浏览器直连 BOS 发 Range，即获得同样体验（媒体播放不需要 CORS）。
- 缺口：现有签名接口只签 tar 成员/topic，不签任意文件 → **Java 侧补一个极小的 `POST /clips/sign-file`**（复用 `BosUtil.generatePresignedDownloadUrl`，仿 getSignedTopics，约 40 行），返回 video.mp4 的预签名 URL。
- 本地数据源（无 BOS，如示例目录）：降级 **Blob 模式**（整段 fetch → objectURL，seek 全本地化），保证本地可测；生产 BOS 数据一律流式。

### 3.3 倍速 —— ✅ 可做到
`video.playbackRate = speed`（原生）+ usePlayback 帧间隔参数化 `100/speed` → 视频与时间轴/帧号同速。小图按 R8 冻结，不追速，**彻底消除"倍速时小图跟不上导致播放卡顿"的问题**。

### 3.4 时钟策略 —— 保留现有帧指针为主时钟，视频为从属渲染器
- 理由：`currentFrameIndex` 驱动时间轴/投影/标注全链路；若以 video 为主时钟需重构全部驱动，侵入大、风险高。
- 主时钟方案下视频只是"大图的新渲染器"：**seek/切相机/投影逻辑零改动**。
- **视频模式门控放宽**（R8 的直接收益）：播放推进不再检查小图图片缓存/topic 缓存（`isFrameReady` 恒真、关闭 strict-wait、不起次相机追帧），主时钟自由推进，视频连续播放不 stall；canvas 降级模式门控保持现状。
- 同步方式：起播权威定位 `currentTime=pts[index]` → `play()`；播放中每 250ms 检查漂移，**超过 150ms 才校正**（阈值 > 帧周期 100ms，避免逐帧追抖）；暂停/seek 精确定位。代价：±1 帧量化误差，观看无感。

## 4. 总体设计

```
┌─ 数据层 ────────────────────────────────────────────────┐
│ viewer_manifest.json ──→ 各相机视频可用性（一次请求）      │
│ frame_map.json ──→ buildPtsTable 校验 ──→ pts 表(秒)     │
│ video.mp4 ──→ bos: 签名URL直连流式 / 本地: Blob           │
└──────────────────────────────────────────────────────────┘
┌─ 控制层（现有，微改）────────────────────────────────────┐
│ usePlayback(主时钟, +speed参数) ──→ currentFrameIndex     │
│ 视频模式：门控放宽(不等小图) + 不起次相机追帧             │
│ 倍速 UI(TimelineBar) ──→ playbackSpeed ──→ 主时钟+视频    │
└──────────────────────────────────────────────────────────┘
┌─ 同步层（新增 useVideoSync）─────────────────────────────┐
│ 播放/暂停/恢复状态机 ← isPlaying/isWaiting                │
│ 暂停 seek 定位 ← frameIndex + pts                        │
│ 250ms 漂移校正(>150ms) / playbackRate                    │
└──────────────────────────────────────────────────────────┘
┌─ 渲染层 ────────────────────────────────────────────────┐
│ ready → MainVideoDisplay(<video> + 透明canvas投影叠加)    │
│ 否则 → MainDisplay(现有 canvas，原样保留 = 降级路径)      │
│ 8 小图：视频模式播放中冻结，暂停/seek 后刷新到当前帧      │
└──────────────────────────────────────────────────────────┘
```

降级链（任一环节失败自动回退 canvas，用户无感）：
`manifest 缺失 → 整体降级`；`frame_map 缺失/校验不过 → 该相机降级`；`视频加载失败/超时 → 该相机降级`；`加载中 → 先显示 canvas 不阻塞首屏`。

## 5. 详细设计

### 5.1 Java 后端（adc-data-management，唯一后端改动，需部署测试环境）
`POST /admin-api/data/viz/clips/sign-file`，req `{ clipRoot, path }` → resp `{ expireSeconds, url }`：
- 仅 bos: 数据源（本地抛 400，前端走 Blob）；path 限定 `viewer/` 前缀 + 防穿越校验；
- 复用 `BosUtil.generatePresignedDownloadUrl`（默认 60min 有效）；
- 仿 `getSignedTopics` 模式：Controller + Service 方法 + Req/Resp VO，约 40 行。

### 5.2 前端新增（cloud_viewer/src/）
| 模块 | 职责 | 关键设计 |
|------|------|----------|
| `services/cameraVideoApi.ts` | manifest/frame_map 读取、pts 表构建、视频签名 | `buildPtsTable(fm, frames)` 五重校验：帧数相等、逐项 anchor_frame_id===frames[i].timestamp、status=available、pts 单调、version 快筛；任一不过返回 null → 降级。URL 复用现有 `buildFileUrl` |
| `hooks/useCameraVideo.ts` | 可用性探测 + 按相机懒加载 | 输出 `{status, videoUrl, pts, geometry, failCamera}`；相机名映射去 `_camera` 后缀；pts 结果缓存（切回不重拉）；bos:→签名URL，本地→/clips/file URL；AbortController 竞态防护 |
| `hooks/useVideoSync.ts` | 视频↔主时钟同步 | ① 播放状态机：起播/恢复沿权威 resync+play；isWaiting（缓冲）→pause 冻结；暂停→pause+定位 ② 暂停态 frameIndex 变化→seekTo(pts[i]) ③ speed→playbackRate ④ 250ms drift checker：>150ms 才校正；seeking/readyState 不足/写后 300ms cooldown 跳过，防回跳 |
| `components/MainVideoDisplay.tsx` | 视频渲染 + 投影叠加 | `<video muted playsInline preload="auto">` 无 controls；contain 几何自管（复用 `computeContainTransform`），video 与叠加 canvas 同 rect 精确对齐；ResizeObserver 150ms 防抖；phase 状态机防闪帧（loadeddata 定位→seeked 后才显示）；error/15s 超时→onError 降级；本地 URL 走 Blob（切换即 revoke） |

### 5.3 前端修改（最小侵入）
| 文件 | 改动 |
|------|------|
| `hooks/usePlayback.ts` | 追加可选参 `speed=1` + ref 镜像；loop 内 `interval=100/speed`。变速不重启循环，门控零改动 |
| `ViewerPage/index.tsx` | 新增 playbackSpeed state；接入 useCameraVideo；派生 `videoModeActive = viewMode==='main' && cameraVideo.status==='ready'`，据此：① canvas prop 分支（ready→MainVideoDisplay，否则 MainDisplay 原样）② usePlayback 门控放宽：`isFrameReady` 恒真、strictWait 传 false ③ handleTogglePlay 跳过 startSecondaryPlaybackMulti（不起次相机追帧）④ 视图切换重启追帧 effect 跳过 ⑤ 小图帧源：`currentFrames = (isPlaying && !videoModeActive) ? playingFrames : mergedPausedFrames`（视频模式播放中走冻结的 pausedFrames，暂停后由 useCurrentFrames 现有防抖刷新到当前帧）⑥ TimelineBar 传 speed。**seek/切相机/投影回调不动** |
| `timeline/TimelineBar.tsx` | L98 写死 `· 1x` → 倍速选择器（0.5×/1×/1.5×/3×） |
| `utils/canvasDraw.ts` | `buildProjectionOverlay` 改 export（供视频叠加复用，drawFrame 不动） |

### 5.4 关键交互时序
- **切相机**：现有逻辑先暂停 → selectedCameraId 变 → useCameraVideo 换源 → 新视频 loadeddata 定位 pts[当前帧] → seeked 后显示（无闪帧、帧号保持）。
- **seek**：现有逻辑暂停 + 改帧号 → 同步层 `currentTime=pts[i]`（精确到帧）。
- **起播（视频模式）**：无次相机合并加载门槛，直接 playback.play() → 视频 resync+play，立即起播。
- **小图冻结/刷新**（R8）：播放中 8 小图冻结在起播帧（useCurrentFrames 现有 isPlaying 冻结语义）；暂停/seek 后现有 600ms 防抖拉取当前帧刷新。视频模式无 strict-wait，播放不因小图停顿。
- **倍速切换**：playbackRate 即时 + 主时钟 interval 经 ref 即时 + 一次 resync 吸收漂移；小图不追速，无卡顿。
- **签名过期**：video error → 重签一次并从 currentTime 恢复；仍失败降级 canvas。

### 5.5 投影叠加坐标
投影 buffer 由**相机原图内参**算出（imageWidth/Height=3840×2160），叠加层按 `drawW/nativeWidth` 线性折算到视频绘制区。已验证视频 geometry：scale 0.5、padding 全 0、content==encoded → 线性映射精确。若 geometry 出现裁剪/填充或自定义标定改变基准 → 跳过叠加（守卫校验）。

## 6. 边界与风险
| 场景 | 处理 |
|------|------|
| 无视频/manifest 缺失/frame_map 不匹配 | 自动降级 canvas（按相机粒度），不 toast 打扰 |
| 视频加载中 | 先渲染 canvas，ready 后切换，不阻塞首屏 |
| 高倍速（3×）播放 | 视频模式门控放宽 + 小图冻结，主时钟自由推进，视频连续不卡顿 |
| 视频模式播放中小图内容 | 冻结在起播帧（设计预期，R8）；暂停/seek 后刷新到当前帧 |
| 视频播放中切视图/降级 | videoModeActive 随视图/状态变化，门控与追帧自动恢复现状逻辑，小图恢复同步播放 |
| 末帧/重播 | 主时钟 stop→视频 pause+定位末帧；重播走现有 handleSeek(0) |
| 内存 | 同时仅一路视频；Blob 切换即 revoke；签名 URL 流式无整段内存 |
| label 入口/其他三视图 | 零影响（canvas prop 仅 main 分支消费） |
| Java sign-file 未部署 | bos: 签名失败 → 该相机降级 canvas，功能不崩；部署后自动生效 |

## 7. 验证方案
1. **本地端到端**（Blob 模式）：启用 vite 被注释的 8081 代理 + 本地 Java，clipRoot=示例目录。验证：视频播放/暂停帧与 canvas 帧一致/seek/切 9 路无闪帧/倍速 0.5~3× 视频与时间轴同速且播放不卡顿/投影叠加与 canvas 重合/**小图播放中冻结、暂停后刷新到当前帧**。
2. **BOS 流式**（sign-file 部署后）：用 manifest.clip_path 对应 bos clip。验证：立即起播、seek 快（Network 面板见 206 分段）、drift 稳态 <100ms。
3. **接口**：curl POST /clips/sign-file 返回签名 URL；浏览器直开该 URL 应立即播放（与用户手工贴链接等价）。
4. **回归**：无视频 clip、quick/grid/point 视图、标注链路不受影响。
5. **单测**：buildPtsTable 五重校验各构造反例断言返回 null。

## 8. 变更清单汇总
- **Java（adc-data-management）**：sign-file 接口（Controller/Service/VO，~40 行）+ 部署测试环境。
- **前端新增 4 文件**：cameraVideoApi.ts、useCameraVideo.ts、useVideoSync.ts、MainVideoDisplay.tsx。
- **前端修改 4 文件**：usePlayback.ts、ViewerPage/index.tsx、TimelineBar.tsx、canvasDraw.ts。
- **不动**：小图渲染组件/投影计算/seek/切相机/其他三视图/Node 后端；canvas 降级模式的门控与追帧保持现状。

> 审批通过后等待您的命令再开始实现。