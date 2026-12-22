# Debug: video-stuck-loading

## 症状
主画面（main view）中心视频区一直"加载中"，视频不起播。BOS clip 含 camera_video 数据。
前一处修复（MainVideoDisplay 超时 effect 增加 `!rect` 守卫）未生效。

## 复现
1. 打开 http://localhost:5182
2. 左侧数据源 BOS，输入 `bos:/adc-data-process-prod/clips/l4/20260907/E2507_2808/clip_E2507_2808_20260907_20260907161926733_20260907161956733`
3. 获取版本/Profile（label_10hz，300 帧）→ 视图切到「主画面」
4. 中心视频区卡加载

## 环境
- macOS / 前端 vite dev :5182（代理 → adc-gw-test 测试网关）/ VITE_BOS_DIRECT_MEMBERS=true
- 后端 sign-file/clips/file 经 curl 实测均 200 快速（manifest 0.29s、frame_map ~1s、sign-file 0.2s）

## 证据收集
- DEBUG_EVIDENCE_DIR: `/tmp/trae-debug-video-stuck-loading`
- Debug Server: `http://127.0.0.1:7777/event`（health ok，probe ok）
- NDJSON: `/tmp/trae-debug-video-stuck-loading/trae-debug-log-video-stuck-loading.ndjson`
- 查询: `curl -s http://127.0.0.1:7777/logs`
- 插桩文件: `cloud_viewer/src/hooks/useCameraVideo.ts`、`cloud_viewer/src/pages/ViewerPage/components/MainVideoDisplay.tsx`（均 `#region debug-point` 包裹，runId=pre）

## 假设（待证据判定）
- A: 探测层未到 ready（useCameraVideo 卡 loading/idle/failedRef）→ videoReady=false → MainVideoDisplay 不挂载。观测点 A:probe-entry/manifest/sign/ready。
- B: 渲染层容器宽/高=0 持续（布局塌缩）→ computeRect earlyReturn → rect=null → video 不挂载。观测点 B:computeRect containerW/H。
- C: video 已挂载但媒体加载失败（CORS/解码/Range/网络）→ phase 卡 loading→error。观测点 C:loadeddata/error。
- D: pts 表与所选 profile 帧不匹配 → buildPtsTable null → unavailable。观测点 D:pts（fmFrames vs indexFrames、firstAnchor vs firstIndexTs）。
- E: videoReady/expected 门控失配 → overlay 未渲染或 active=false。观测点 E:expected/render。

## 进度
- progress_status: D-confirmed-narrowing（卡住态已复现，D 确认；正在定位具体失败校验/帧）

## 卡住态证据（runId=pre，ts≈1795655936842）
- front_wide：fmFrames=299 / indexFrames=299 / ptsLen=0，firstAnchor===firstIndexTs=1785835355988056000 → buildPtsTable 循环内某帧校验失败（非长度/首帧问题）。
- 随后 status=unavailable、expected=false（manifestHasVideo=true）。
- 对照健康 clip：300 帧、firstAnchor=1788772466799974000，全过。
- 新增插桩：cameraVideoApi.ts buildPtsTable 四个 return null 分支（D:fail-schema/len/anchor/pts，记录 i+字段值）；useCameraVideo D:pts 补 clipRoot/cameraId/fmRel。tsc 通过。
- 待用户切一次相机（切走再切回 front_wide）触发重校验，读 /logs 取失败帧明细。

## 根因确认（D CONFIRMED，失败帧明细 runId=pre ts≈1795656124088）
- clipRoot: bos:/adc-data-process-prod/clips/l4/20260804/E1801_3731/clip_E1801_3731_20260804_20260804172236000_20260804172306000
- front_wide 失败 i=0：status="missing"（anchor_index/anchor_frame_id 均对齐，pts=0）；front_long 失败 i=8：status="missing"（pts=899734>prev=699845）。
- 唯一失败校验 = `e.status !== 'available'`。非锚点错位、非 pts 非单调。
- 真实数据离线分析（/tmp/.../data/fm_*.json + manifest.json）：
  - manifest frame_count=299 / available_frame_count=298 / missing_frame_count=1。
  - missing 条目 camera_frame_id=null、camera_timestamp_ns=null（源相机帧采集缺失），但 video_frame_index 有效（0..298 唯一==anchor_index）、pts 严格单调、duration≈100ms。
  - 结论：missing=源帧缺失但视频时间轴完整、该时间槽有真实视频帧可 seek。校验过严，非数据损坏。
- 离线模拟放宽（接受 available+missing，保留 anchor/pts 校验）：front_wide/front_long 均 PASS len=299。

## 最小修复（已落地，tsc 通过）
- cameraVideoApi.ts buildPtsTable：`e.status !== 'available'` → `(e.status !== 'available' && e.status !== 'missing')`；同步更新 doc 注释。anchor/pts 校验保持严格。
- 插桩 runId 切 post，待用户切相机复现验证 ptsLen=299 + ready + loadeddata + visible。

## post 验证（runId=post ts≈1795656377xxx）——pts 修复生效，视频管线正常
- front_wide：D:pts ptsLen=299 ✓ → A:sign remote → A:ready hasGeometry=true → E:render ready/expected=true/hasVideoUrl=true。
- MainVideoDisplay：active=true、srcSet/rectSet=true、videoWillMount=true；B:computeRect containerW=855 earlyReturn=false videoMounted=true；C:loadeddata 1920×1080 ✓；phase=visible ✓；无 C:error。
- 结论：视频元素已挂载、媒体已加载、相位可见。探测/渲染/同步链路代码均无误（useVideoSync isPlaying&&!isWaiting&&active&&pts → play；videoModeActive=expected=true 门控放宽；CameraStage videoReady 挂载 z-[2] active=isMain）。

## "不能播" 真因 = 首帧黑屏（数据特性，非播放故障）
- 用户报"视频不能播"。现有探针未覆盖播放态，离线解析 MP4 取证（无 ffmpeg，解析 stsz/stss）：
  - front_wide video.mp4 stsz count=299；第 0 帧样本=1055 字节（stss 关键帧 1,11,21... 首项=1）；其余 298 帧 63KB–278KB（中位 82736）；全片仅第 0 帧 <2000 字节。
  - 1080p I 帧仅 1KB ⇒ 纯黑/纯色帧。证实第 0 帧源缺失（camera_frame_id=null、repeated_reference=false）→ 编码器填黑帧占位。
- viewer 默认暂停在 frame 0 → currentTime=pts[0]=0 → 显示黑帧；video 叠加层盖住 canvas，canvas 第 0 帧源图亦缺失 → 整片黑 → 被感知为"不能播"。
- 验证路径（不改码）：时间轴拖到中间帧（如 150，sample151 为关键帧）或按播放 → 应现真实画面。
- 性质：数据特性（首帧采集缺失），非代码 bug。可选增强（未做，遵用户禁改）：起播/进入主画面自动定位到首个 available 帧，跳过开头 missing 黑帧。
- 用户指令：仅分析、禁止修改代码 → 插桩与调试环境暂保留，不清理。

## 运行时证据（用户硬刷新后复现，238 事件，runId=pre）
- 容器几何：containerW=855.34, containerH=982.5（宽视口，非 0），computeRect earlyReturn=false（全部 8 次）。
- 探测链：manifest entryFound=true → pts fmFrames=300/indexFrames=300/ptsLen=300，firstAnchor===firstIndexTs（1788772466799974000）→ sign urlKind=remote → ready（front_wide / leftfront_wide 均 hasGeometry=true）。
- 媒体：loadeddata 每次相机切换均触发（960×540 / 960×768），无 C:error 事件。
- 渲染相位：每次切相机 loading→visible 耗时 16ms~1000ms（front_wide 320ms、leftfront_wide 660ms），随后长期稳定 visible。用户连续切换 9 路相机全部成功起显。

## 假设判定（本次健康运行）
- A 探测层卡死：REJECTED（ready 到达，sign/pts 全过）
- B 容器 0 宽：REJECTED（containerW=855，earlyReturn=false）
- C 媒体加载失败：REJECTED（loadeddata 触发，无 error，phase=visible）
- D pts 不匹配：REJECTED（300/300，首帧锚点一致）
- E 门控失配：REJECTED（active=true，rect set，phase=visible）

## 结论
本次复现视频正常起显，"卡加载"未复现。早前"容器 0 宽"诊断来自内置浏览器 ~417px 窄视口，非用户真实环境（用户容器 855px）。
需用户确认本次是否仍卡；若仍卡，需在卡住当下采集（当前日志为健康态）。

## 关键代码事实
- MainVideoDisplay 加载 spinner（L304）在 `{rect && ...}` 之外，phase==='loading' 即显示，与 rect 无关。
- computeRect 用 getBoundingClientRect，宽或高=0 即 earlyReturn（rect 保持 null）。
- 前修复使 rect=null 时不再 15s 降级 → 若容器持续 0 宽，spinner 反而永久化（待证据确认）。