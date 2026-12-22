# Debug: video-image-fallback

## 症状
输入带 camera_video 的 BOS 地址，主画面却显示图片、走图片播放方式（预期：视频播放）。
用户已复现；该问题反复出现多次。

## 复现
1. http://localhost:5182 输入带 camera_video 的 BOS clip 地址
2. 切到「主画面」→ 中间显示图片而非视频，播放为图片方式

## 环境
- macOS / vite dev :5182 / VITE_BOS_DIRECT_MEMBERS=true
- 刚落地「视频优先」预取暂停修复（videoModeActive → setPrefetchPaused）

## 证据收集
- Debug Server 复用运行中实例 :7777（原 session=lidar-video-overlay-missing，按事件 sessionId 分文件）
- DEBUG_EVIDENCE_DIR: `/tmp/trae-debug-lidar-video-overlay-missing`
- 本会话 NDJSON: `/tmp/trae-debug-lidar-video-overlay-missing/trae-debug-log-video-image-fallback.ndjson`
- 查询: `curl -s http://127.0.0.1:7777/logs`
- 旧日志结论：10:28 的 P:* 事件来自 Lidar 会话（当时视频 ready 且 mounted）；本次 fallback 无新事件——旧探针都在 MainVideoDisplay 内，视频不可用时该组件不挂载 → 盲区。

## 假设（待证据判定）
- H1: 15s 加载超时降级——视频字节未及时到达（带宽竞争/在途大批次）→ LOAD_TIMEOUT → markFailed → expected=false → 图片模式。观测：V:timeout + V:mark-failed + V:mode expected=false。
- H2: buildPtsTable 校验拒绝（schema/长度/anchor/pts 单调）→ UNAVAILABLE（不置 failedRef）。观测：V:pts ptsNull=true + V:pts-reject reason + V:unavailable reason=pts-null。
- H3: manifest 无 entry / frame_map 拉取失败 / sign-file 失败 → UNAVAILABLE。观测：V:manifest hasEntry=false / V:sign ok=false / V:unavailable reason。
- H4: video 元素 error（BOS 403/404/CORS）→ 重签失败 → markFailed。观测：V:video-error code + V:mark-failed。
- H5: 视频 mounted 但 phase 卡 loading（字节慢），canvas 透出；expected=true 图片机应关闭。观测：V:mode expected=true + V:loadeddata 缺失 + 无 V:timeout。
- 判别键：V:entry failed=true → 曾走 markFailed（H1/H4）；failed=false + V:unavailable → H2/H3。

## 探针清单（runId=pre，#region debug-point 包裹）
- useCameraVideo.ts: __vdbg helper；V:entry / V:manifest / V:pts / V:sign / V:unavailable(no-entry|pts-null|sign-fail) / V:ready / V:mark-failed
- cameraVideoApi.ts: __ptsdbg helper；V:pts-reject(schema|length|anchor|pts)
- MainVideoDisplay.tsx: V:timeout / V:video-error / V:loadeddata / V:seeked（内联 fetch）
- ViewerPage/index.tsx: V:mode {viewMode, expected, status, videoModeActive, cameraId, paused}

## 证据与判定（runId=pre）
- V:entry ×3：cameraId=front_wide, cameraDir=front_wide_camera, failed=false, cacheHit=false → 排除「曾 markFailed」（H1/H4 路径未走过）。
- V:manifest ×3：hasManifest=true, cameraCount=9, hasEntry=true, **videoRel=null, fmRel=null** → 匹配到 entry 但无视频声明。
- V:unavailable ×3：reason=no-entry（实为 files 缺 video_mp4/video_frame_map）。
- 无 V:pts-reject / V:timeout / V:video-error / V:mark-failed 事件。
- 直接取证（后端 /clips/file，clip=clip_E2507_2808_20260811_20260811110010335_20260811110040335）：
  - viewer_manifest.json：schema=clip-viewer-camera/v1，generation=c815a2d9cd2d4d7e8e93501e72623bb9，created_at=2026-11-21；cameras[].files 仅 data_tar+index_parquet，**无 video_mp4/video_frame_map**。
  - viewer/camera_video/front_wide_camera/video.mp4 → HTTP 200（存在）。
  - viewer/camera_video/front_wide_camera/frame_map.json → HTTP 200，schema=clip-viewer-frame-map/v1，frames=300，anchor_frame_id 与索引首帧一致，geometry source=[3840,2160]/encoded=[1920,1080] → pts 校验可通过。
  - 注：签名 URL HEAD 返回 403 是签名仅覆盖 GET 所致，非文件缺失。

## 假设判定
- H1 超时降级：REJECTED（failed=false，无 timeout 事件）
- H2 pts 校验拒绝：REJECTED（未进入 pts 阶段，无 reject 事件）
- H3 manifest 声明缺失：CONFIRMED（entry 匹配但 files 无视频声明；文件实际存在于约定路径）
- H4 video 元素 error：REJECTED（无 video-error/mark-failed）
- H5 卡 loading：REJECTED（status 直接 unavailable，video 未挂载）

## 根因
 viewer 严格以 viewer_manifest.json 的 files.video_mp4/video_frame_map 声明为视频可用性依据；
 该 clip 的 manifest（旧管线 generation）未写入视频声明，而视频与 frame_map 实际已产出在
 viewer/camera_video/<cam>/ 约定路径 →  viewer 判 unavailable → 图片模式。
 「反复出现」= 凡旧管线 manifest 的 clip 均如此；新管线 manifest 有声明的 clip 视频正常。

## 修复方向（待用户选择）
- A（viewer 侧兜底，推荐）：manifest 无视频声明时，按约定路径探测 frame_map.json（fetchFrameMap 已带缓存+校验），命中则补全 videoRel/fmRel 走正常 pts/sign 链；manifest 有声明时行为不变。
- B（管线侧）：重生成/补写 manifest 视频声明（本仓库外）。

## 修复（方案 A，用户确认）
- useCameraVideo.ts：manifest 无 video_mp4/video_frame_map 声明时，探测约定路径
  `camera_video/<cameraDir>/frame_map.json`（fetchFrameMap 带 schema 校验），命中则补全
  videoRel/fmRel 并写入 frameMapCache，走正常 pts/sign 链；有声明时行为不变。
- geometry 取值改 `entry?.video?.geometry`（entry 可为 null）。

## pre / post 对比（同一 clip：clip_E2507_2808_20260811_...）
- pre：V:manifest videoRel=null/fmRel=null → V:unavailable(no-entry) → V:mode expected=false → 图片模式。
- post：V:manifest videoRel=null → V:fallback hit=true → V:pts ptsNull=false(300/300) → V:sign ok=true
  → V:ready → V:mode main expected=true videoModeActive=true。
- 浏览器验证（browser_use）：主画面 hero <video> src=回退路径签名 URL，readyState=4；
  播放态 currentTime 推进、帧计数推进 PASS；探针 cameraId 引用 bug 修正后暂停态首帧
  visibility:visible、控制台 0 error PASS。

## 清理
- 本会话全部 V:* 探针已移除（useCameraVideo/cameraVideoApi/MainVideoDisplay/ViewerPage），tsc 通过，grep 零残留。
- 保留：兜底修复、视频优先预取暂停修复、Lidar 会话探针与 Debug Server(:7777)（该会话仍待复现）。
- 插曲：插桩时 MainVideoDisplay 三处探针误引用未声明 cameraId，loadeddata 抛 ReferenceError 致暂停态视频 hidden；已修正并复验。

## 进度
- progress_status: verified-cleaned（修复验证通过，探针已清理）