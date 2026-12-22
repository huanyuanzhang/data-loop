# Debug: lidar-video-overlay-missing

## 症状
主画面（main view）开启「Lidar投影」后：
- 右侧 8 路小图（rail CameraCell）能看到点云+图片融合 ✓
- 中间主视频（MainVideoDisplay 叠加层）无点云叠加 ✗
- 点击右侧已带点云的小图切换为中间大图后，中间大图仍无点云融合 ✗
期望：中间视频也显示 Lidar 投影，切相机后保持。

## 复现
1. 打开 http://localhost:5182，加载 BOS clip（同 video-stuck-loading 会话数据源）
2. 视图切到「主画面」，暂停态
3. 点击「Lidar投影」开关 → 观察小图有点云、中间视频无
4. 点击任一带点云小图 → 中间大图仍无点云

## 环境
- macOS / vite dev :5182 / VITE_BOS_DIRECT_MEMBERS=true
- 视频管线已正常（video-stuck-loading 会话 pts 修复已验证，视频可播放）

## 证据收集
- DEBUG_EVIDENCE_DIR: `/tmp/trae-debug-lidar-video-overlay-missing`
- Debug Server: `http://127.0.0.1:7777/event`（session=lidar-video-overlay-missing）
- NDJSON: `/tmp/trae-debug-lidar-video-overlay-missing/trae-debug-log-lidar-video-overlay-missing.ndjson`
- 查询: `curl -s http://127.0.0.1:7777/logs`
- 插桩文件: MainVideoDisplay.tsx（投影 effect 守卫）、useFusionProjection.ts（投影计算）、CameraCell.tsx（小图基线），均 `#region debug-point` 包裹，runId=pre

## 静态分析（两条路径差异）
- 小图/hero canvas 路径：CameraCell/MainDisplay → drawFrame → 仅需 projection+nativeWidth/Height，无视频几何守卫。
- 视频路径：MainVideoDisplay 投影 effect → 守卫 `!projection || !nativeWidth || !nativeHeight || !isGeometryLinear(geometry, nativeWidth, nativeHeight)` → 任一成立即 return（不绘制）。
- isGeometryLinear 要求：geometry 非空 + padding 全 0 + content_size==encoded_size + source_size==[nativeWidth,nativeHeight]。
- 本 clip 视频 geometry（前会话取证）：source_size=[3840,2160]，content=encoded=[1920,1080]，padding 0。
- camera.imageWidth/imageHeight 来自后端 /clips/index，静态无法确定值 → 需运行时取证。
- projection 坐标基准 = camera.imageWidth（utils/projection.ts L196）；hero 与 rail 共用同一 projections map（CameraStage L326/L351）。

## 假设（待证据判定）
- H1: 几何守卫失败——isGeometryLinear=false（source_size≠native 或 geometry 缺失）→ 视频投影被跳过。观测点：投影 effect 守卫各字段+判定结果。
- H2: 选中相机无投影结果——projections map 缺 selectedCamera 条目（enabled/cameras 问题）→ projection=null。观测点：useFusionProjection enabled/cameras/结果 keys + effect hasProjection。
- H3: nativeWidth/nativeHeight 缺失或 0。观测点：effect nativeWidth/Height。
- H4: rect/canvas 未就绪或 effect 未重跑 → 叠加 canvas 空。观测点：effect entry rect/canvas 尺寸/执行次数。
- H5: overlay 构建失败或绘制后不可见——buildProjectionOverlay 返回 null（count=0）或绘制分支未执行。观测点：overlayBuilt/drawn/count。

## 复现取证（用户复现，ts≈1795662881-900）
- P:guard（hero front_wide/front_long）：hasProjection=true, count=101165/16972,
  native=3840×2160, geometry source_size=[1920,1080], content=encoded=[960,540],
  padding 全 0, scale_x=scale_y=0.5 → **linear=false, skip=true**。
- P:draw 事件 0 条；C:cell-projection 各路 count>0（小图正常）→ 症状与 H1 完全吻合。
- H1 CONFIRMED；H2/H3/H4/H5 REJECTED（projection 存在、native 正常、rect/canvas 就绪、未进入 draw）。

## 根因
isGeometryLinear 要求 source_size 严格等于相机 native（3840×2160）；该 clip 视频由
1920×1080（native 的 0.5 均匀缩放）产出 → 守卫拒绝 → 视频叠加层不绘制。
小图路径无此守卫故正常。叠加层按 native 坐标构建并绘制到显示区，均匀缩放下本就对齐，
严格相等属过度限制。

## 修复（最小）
cameraVideoApi.ts isGeometryLinear：padding 0 + content==encoded 保留；source==native
放宽为 source 与 native 宽高比一致（均匀缩放，|rx-ry|<1e-3）；非均匀拉伸仍拒绝。

## post 验证（用户保持页面在线重切开关，ts≈1795663107）
- P:guard：linear=true, skip=false（pre：linear=false, skip=true）
- P:draw：overlayBuilt=true, count=48582（pre：draw 0 条）→ 视频叠加层恢复绘制
- 小图 C:cell-projection 各路 count 正常，无回归

## 清理
- MainVideoDisplay/CameraCell/useFusionProjection 全部 debug-point region（含 dbg-reporter helper）已移除，grep 零残留，tsc 通过
- Debug Server(:7777) 已停止
- 保留：isGeometryLinear 均匀缩放放宽修复、pts missing 修复、视频优先预取暂停、manifest 视频声明兜底

## 进度
- progress_status: verified-cleaned
- 已清理 video-stuck-loading 旧探针（useCameraVideo/cameraVideoApi/MainVideoDisplay），保留 pts missing 修复与 !rect 超时守卫。
- 新探针（runId=pre）：
  - P:entry/P:guard/P:draw @ MainVideoDisplay 投影 effect（H1/H3/H4/H5：rect/projection/native/geometry/linear/skip/overlayBuilt）
  - F:entry/F:no-input/F:result @ useFusionProjection（H2：enabled 时 cameraIds/结果 keys+counts）
  - C:cell-projection @ CameraCell（小图基线：cameraId/count/native）