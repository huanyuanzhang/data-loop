# 前端知识库：cloud_viewer（Clip Studio）

> 路径：`studio/cloud_viewer` ｜ 定位：点云 + 多路相机图像的数据回放查看器（感知数据可视化工具）
> 后端：`cloud_viewer_backend`（端口 3210），Vite 代理 `/api` 转发 ｜ 前端端口：5182

## 1. 技术栈

| 项 | 内容 |
|---|---|
| 框架 | React 19.2 + TypeScript 6.0（strict） |
| 构建 | Vite 8 + rolldown，React Compiler 已启用（`@rolldown/plugin-babel` + `babel-plugin-react-compiler`） |
| 渲染 | three.js 0.185（点云 WebGL）+ Canvas 2D（图像/投影叠加） |
| 样式 | Tailwind CSS v4（`@tailwindcss/vite`）+ 自定义 `global.css`（clip-viewer 风格语义 class）+ theme.css（HSL 变量） |
| 路由 | 无（`react-router-dom` 已装未用；App 直接渲染 ViewerPage） |
| 状态 | 无全局库，全部 useState 集中在 `ViewerPage/index.tsx` 顶层，props 下发 |
| UI 库 | shadcn/radix 组件已生成但**全部未使用**；lucide-react 图标在用 |

别名：`@` → `./src`。ESLint 扁平配置，全项目仅 4 处 eslint-disable（均有注释理由）。

## 2. 架构总览

```
main.tsx (StrictMode)
└─ App → MainLayout (h-screen 壳)
   └─ ViewerPage (状态中枢, 15+ useState)
      ├─ useThumbnails ──► api.fetchMemberBytes (BIMG 二进制) ──► 后端
      ├─ useFramePlayer (多相机分区 LRU 缓存: 主 300/其他 100, 批 7/6)
      ├─ usePlayback (rAF 10fps, isFrameReady 门控 + 软等待超时)
      └─ ViewerLayout (插槽骨架, 左栏可拖拽 220-560px)
         ├─ NavBar（品牌 + 连接状态 + 标定徽章）
         ├─ DataSidebar (PathSection / DatasetSection / StatsCards)
         ├─ FrameToolbar (复合组件: Pager + Slot[PlaybackBar] + Meta + ProjectToggle)
         │    └─ PlaybackBar (TickRuler×2 + PlayButton, 鱼眼高斯放大刻度)
         ├─ MediaWorkspace
         │    ├─ ProjectionHero (透明度滑块[未生效]) → MainDisplay
         │    │    Canvas: setupCanvas + drawBitmapCentered
         │    │    ← framePlayer.getFrame (ImageBitmap) / loadFrame (降级原图)
         │    └─ CameraGrid (CameraCell × N, 首帧缩略图, 150p WebP blob URL)
         └─ PointCloudPanel → MultiPointCloudViewer → PointCloudEngine (Three.js)
```

## 3. 点云引擎（src/engine/，移植自 Xtreme1 pc-render）

| 文件 | 职责 | 要点 |
|---|---|---|
| `PCDLoader.ts` | PCD 解析 | 支持 ascii / binary / binary_compressed（内置 LZF 解压）；返回扁平数组 `{position, color, intensity}`；intensity 归一化到 0-255 |
| `PointCloudEngine.ts` | Three.js 场景管理 | PerspectiveCamera 50° + OrbitControls（damping 0.1）；**Z 轴向上**（`camera.up.set(0,0,1)`）；按需渲染（`requestRender` 队列一帧，`cancelAnimationFrame` 防抖）；`fitCameraToPoints` 斜上方视角自适应；`computeCombinedBoundingBox` 合并多路点云；`updateHeightRange` 用于 HEIGHT 着色覆盖；`addObject/removeObject/selectObject` 标注扩展空壳（TODO）；`dispose` 完整释放（geometry/material/renderer/controls/ResizeObserver） |
| `Points.ts` | 点云对象 | 继承 `THREE.Points`；预置 position/color/intensity 三 attribute；`updateData` 首次 `setAttribute` 重建、后续 `attr.copy + needsUpdate` 复用 buffer；`POINTS_CHANGE` 事件；`loadUrl` 包装 `PCDLoader.load` |
| `PointsMaterial.ts` | 自定义 `RawShaderMaterial` | 手写 GLSL；`ColorModeEnum`：HEIGHT(0) / PURE(1) / RGB(2) / VELOCITY(3)；按 `hasRGB/hasIntensity/hasVelocity` 动态编译 `#define FLAG_*`；高度过滤通过 `gl_Position = vec4(2.0)` 移出裁剪空间实现丢弃；colorTable[64] LUT |
| `colorTable.ts` | 颜色 LUT | 三段绿→黄→红（`[0x00ff00, 0xffff00, 0xff0000]`）；**Lut.addColorMap 必须传十六进制数字非字符串**（否则静默变黑） |

## 4. Hooks（src/hooks/，4 个文件全部使用）

> 历史变更：`useSpritePreloader.ts` / `useImagePreloader.ts` / `usePointCloud.ts` / `usePointCloudCache.ts` 已删除（v2 重构后 sprite 方案被 ImageBitmap LRU 替代，点云加载下沉到 `MultiPointCloudViewer` 内部）。

| Hook | 状态 | 要点 |
|---|---|---|
| `useFramePlayer.ts` | **使用** | 多相机分区 LRU：`cameraId → CameraCache{frames, inflight, singleLoading}`。主相机（`front_wide`/`front_long`）LRU 300/批 7/起播门槛 50；其他相机 LRU 100/批 6/起播门槛 10。三条下载链 + 一条阻塞等待：`主相机预下载（0→300）` / `其他相机预热（当前帧→末尾）` / `水位线续传（连续就绪<4 帧时补拉）` / `ensureFrames（起播阻塞）`。**render 阶段同步清缓存**（关键时序设计）：`lastDataKeyRef` 检测 `clipRoot\|version` 变化，同步 `closeBitmap` 全部分区 + `generationRef++`（防黑屏）。单帧降级路径 `loadFrame` 走 `GET /v2/clips/member` 原图（**4K 原图，无 sharp 压缩**）。 |
| `usePlayback.ts` | 使用 | rAF + 时间累加器，10fps；**软等待门控** `SOFT_WAIT_TIMEOUT=150ms`（超时强制推进，**接受偶发黑屏**）；`STALL_COUNT_THRESHOLD=3` 触发 `onStall`（当前仅 console.warn，降帧率/暂停未实现）；`MAX_SKIPS_PER_TICK=50` 防死循环；`nextFrameRef` 内部计数绕开 React 批处理重入 |
| `useThumbnails.ts` | 使用 | 9 路相机首帧批量加载（150p WebP，详见 §6）；blob URL + `<img loading="lazy">`；`URL.revokeObjectURL` 严格管理生命周期；cancelled 标志竞态防护 |
| `useElementWidth.ts` | 使用 | RefCallback + ResizeObserver，PlaybackBar 自适应刻度 |

## 5. 页面结构（src/pages/ViewerPage/）

- **index.tsx（419 行，状态枢纽）**：路径 / 数据集列表 / 索引 / 选中相机 / 选中 lidar / 当前帧 六组状态。关键逻辑：
  - `handleScan` → 自动选 `latest` 版本与 primary profile；索引加载后自动选 `front_wide` 相机和第一个有点云的 lidar
  - **lidarUrls 播放冻结**（`frozenLidarUrlsRef.current`）：播放中 3D 面板不重载，节省 PCD 解码
  - 融合点云 `enabled: fusionEnabled && !isPlaying`：**当前 `fusionEnabled` 恒为 `false`**（融合功能关闭），`ProjectionHero` 的透明度滑块只是 UI 占位（详见 §12）
  - `handleSeek` / `handleSelectCamera` / `handleTogglePlay` 均先操作播放状态（pause 或 toggle）
  - useEffect 自动播（autoPlay）：加载完整索引后若 `isPlaying` 默认 false，手动点播放
- **components/MainDisplay.tsx（核心渲染）**：Canvas 2D 渲染主视图；`setupCanvas` 处理 DPR + `ctx.scale(dpr, dpr)`；**`drawBitmapCentered`**（utils/canvasDraw.ts）含「contain 黑边」适配；`drawTaskRef` 自增版本号防异步竞态；两个重绘 effect（frameIndex 变化 + resize 防抖 150ms）；未命中缓存时通过 `framePlayer.loadFrame` 走 `GET /v2/clips/member` 异步降级
- **components/PlaybackBar.tsx**：双层 TickRuler + 中间 PlayButton；`fisheye.ts` 纯函数库（高斯曲线放大 + 大刻度向播放按钮对齐）；`useElementWidth` 自适应刻度密度；DOM hit testing（非 SVG/Canvas）
- **components/media/**：
  - `MediaWorkspace.tsx`：左主区 + 右 CameraGrid，flex 1:0.65
  - `ProjectionHero.tsx`：大图容器 + 透明度滑块（**仅 UI，onChange 回调未接 MainDisplay**）
  - `CameraGrid.tsx`：3 列自适应（`repeat(auto-fill, minmax(0, 1fr))`）+ `content-visibility: auto` 渲染优化
  - `CameraCell.tsx`：4:3 卡片，hover 高亮，选中态描边
- **components/toolbar/FrameToolbar.tsx**：复合组件模式（Pager / Slider / Slot / Meta / ProjectToggle 属性挂载），全子组件 `memo` 包裹，Static JSX 提取
- **components/sidebar/**：DataSidebar 组合；DatasetSection 自定义下拉（点击外部关闭，非 Radix）
- **components/pointcloud/PointCloudPanel.tsx**：包装 `MultiPointCloudViewer` 注入 `urls: PointCloudItem[]`（id + url），从 `frozenLidarUrlsRef` 或 `lidarUrls` 读取
- **layout/**：ViewerLayout 插槽骨架（左栏 220-560px 可拖拽，媒体:点云 = 1.55:0.75 flex-grow，右栏拖拽预留但禁用）；Resizer 高频拖动用 ref 不重渲染
- **components/MultiPointCloudViewer.tsx**：多路点云查看器，5 个 effect 拆分（引擎初始化/PCD 加载/着色/点大小/重置视角）；`urlsKey` 序列化避免数组引用重渲染
- **components/PointCloudViewer.tsx**：单路查看器（**死代码**，被 Multi 取代）

## 6. 服务层（src/services/api.ts）

> v2 数据源架构（与后端 `/api/v2/clips/*` 对应）。旧 `/api/data/*` + sprite/batchImages/prefetch 接口已全部删除（`imageLoader.ts` 残留 28 行 HTMLImageElement 工具，无引用）。

| 函数 | 请求 | 说明 |
|---|---|---|
| `fetchVersions` | POST `/api/v2/clips/versions` | `{clipRoot}` → `{versions: VersionInfo[]}` |
| `fetchProfiles` | POST `/api/v2/clips/profiles` | `{clipRoot, version}` → `ProfilesResult{profiles[], primary}` |
| `fetchClipIndex` | POST `/api/v2/clips/index` | `{clipRoot, version, profile}` → `{index: DatasetIndex}` |
| `fetchMemberBytes` | GET `/api/v2/clips/member?clipRoot=&version=&tar=&frame=` | 单帧原图，**4K 原图无 sharp 压缩**（本地 raw 字节 / BOS Range GET），`Cache-Control: public, max-age=3600`；用于 `loadFrame` 降级路径 |
| `fetchMembers` | POST `/api/v2/clips/members` | 批量 `BIMG` 二进制；body `{clipRoot, version, refs: Array<{tar, frame}>}`（上限 50 帧）；response `application/octet-stream`；`Cache-Control: no-cache`（实时压缩） |
| `splitMemberRef` / `buildMemberUrl` | 工具 | `"tar#frame"` 拆分与 URL 拼装；`URLSearchParams` 一次编码 tar + frame |

**BIMG 协议**（前后端镜像，magic `0x42494d47` 大端）：
```
[4B magic 0x42494d47][4B frameCount][frameCount × 4B length][...bytes]
```
- 失败帧 `length=0`，槽位保留
- 帧数据为 150p WebP（`quality=75`）
- 协议注释强约束「改格式时必须同步两端」

## 7. 类型（src/types/index.ts，与后端镜像）

- `CameraInfo`：内参 fx/fy/cx/cy + `cameraModel`（PINHOLE / EQUIDISTANT）+ `distortion: number[]`（OpenCV 8 元素 [k1,k2,p1,p2,k3,k4,k5,k6]）+ 外参 `rotation{yaw,pitch,roll}` / `translation{x,y,z}`
- `LidarInfo`：id（如 `front_long`）+ 外参；`sensorKey` = `lidar_front_long`（与 aligned/index.json 的 channel 对应）
- `FrameInfo`：`images: Record<cameraId, "tar#frame">` + `pointClouds: Record<lidarId, "tar#frame">` + `complete: boolean`
- `DatasetIndex`：dataset / frameCount / cameras[] / lidars[] / frames[]
- `VersionInfo` / `ProfileInfo` / `ProfilesResult`：clip v2 元数据

**契约维护规则**：前后端 types/index.ts 手工镜像（后端在 `cloud_viewer_backend/src/types/index.ts`），字段变更必须同步两处。

## 8. 工具（src/utils/）

- **`projection.ts`（投影核心）**：`P_vehicle --R^T, -R^T·t--> P_camera --K+畸变--> (u,v)`。**PCD 已在车辆坐标系，lidar 外参不用**（接口参数保留兼容）。`buildRotationMatrix` ZYX 内旋 `R = Rz·Ry·Rx`。两种畸变：`distortPinhole`（OpenCV rational k1-k6+p1/p2，<6 系数降级无畸变）、`distortEquidistant`（Kannala-Brandt 鱼眼 k1-k4）。`projectAndColorize` 两阶段单遍算法：先变换+过滤+范围统计（Float64Array stride 8），再着色写 Float32Array（**stride 7: [u,v,depth,r,g,b,a]**）。当前**未使用**（融合关闭），但 `colorizePoint` 已被导出可独立用于 3D 视图
- **`colorize.ts`**：着色独立于投影；四模式 `depth | height | intensity | rgb`；intensity 用 JET 5 段插值；新增模式三步走（文件头注释）
- **`canvasDraw.ts`**：`setupCanvas`（DPR + 物理像素映射）、`drawBitmapCentered`（contain 黑边适配 + 等比缩放）、`imageToCanvas`

## 9. 状态管理与数据流

**播放数据流（当前实际链路）**：
```
[加载] useFramePlayer 初始化
  ↓
  datasetIndex 变化 → render 阶段同步 close 所有 bitmap + clear + generationRef++（关键时序）
  ↓
  5 条并行 effect 启动：
  1. 主相机预下载 0→300 帧（background）
  2. 切到非主相机：预热链（currentFrameIndexRef → 末尾）
  3. currentFrameIndex 变化：水位线检查 <4 帧就绪时续传
  4. 玩家 isPlaying=true：ensureFrames 阻塞等到主 50 / 其他 10 帧连续就绪
  5. seek 跳出缓存：loadFrame 走 GET /v2/clips/member 单帧降级（4K 原图）
  ↓
[播放] usePlayback rAF 10fps
  → 时间累加器 → isFrameReady(next) 门控
  ├─ 就绪 → nextFrameRef++ → onAdvance → setCurrentFrameIndex
  ├─ 未就绪 → 软等待 SOFT_WAIT_TIMEOUT=150ms
  └─ 超时 STALL_COUNT_THRESHOLD=3 次 → onStall（仅 console.warn）
  ↓
[渲染] frameIndex 变化 → useEffect → MainDisplay
  → framePlayer.getFrame(index) 同步读 ImageBitmap
  ├─ 命中 → setupCanvas + drawBitmapCentered
  └─ 未命中 → framePlayer.loadFrame → GET /v2/clips/member → .then 中再画（drawTaskRef 版本号防竞态）
  ↓
[并行] CameraGrid 9 路缩略图：<img loading="lazy"> + blob URL（首帧 150p WebP）
        PointCloudPanel：MultiPointCloudViewer，lidarUrls 播放时由 frozenLidarUrlsRef 冻结
```

**点云-图像联动（当前为关闭态）**：`fusionEnabled` 恒为 `false`，`ProjectionHero` 透明度滑块仅 UI 占位。3D 面板播放中冻结数据源，暂停时按需加载。**融合功能历史设计**（v1 实现过）已下线，待重新开启时需：`MainDisplay` 接 `projectAndColorize` 像素叠加 + `ProjectionHero.onOpacityChange` 接到 MainDisplay 透明度参数。

## 10. 样式体系

- `index.css` 导入顺序：`tailwindcss` → `tw-animate-css` → `theme.css` → `global.css`
- `theme.css`：浅色商务 SaaS 风格（品牌蓝 `#165dff`），媒体区深底 `#0b1220`。**关键坑**：`@theme inline` 映射必须包 `hsl()`，否则 popover 透明/border 变黑
- `global.css`（~1300 行）：clip-viewer 风格语义 class。**关键坑**：reset 必须放 `@layer base`，否则 unlayered 样式优先于 utilities 导致间距失效；`html` font-size 保持 16px（曾设 13px 导致 rem 类缩小 19%）
- 混合策略：布局/主题色 Tailwind 工具类，业务组件语义 class

## 11. 代码约定

- 每文件头部统一 JSDoc：职责编号列表 → 设计说明 → @module（执行极好，是最有价值的沉淀）
- `.agents/skills/` 三个规范库被实际遵循并**在注释中显式引用规则编号**：`5.5 rerender-dependencies`（urlsKey 序列化）、`5.6 rerender-memo`（组件 memo）、`5.7 rerender-functional-setstate`（函数式 setState）、`5.9 rerender-split-combined-hooks`（MultiPointCloudViewer 5 effect 拆分）、`2.3 bundle-dynamic-imports`（three.js 内部导入）、`7.6 rendering-combine-iterations`（projection.ts 单遍循环）
- 竞态防护统一模式：版本号 ref（`drawTaskRef` / `versionRef` / `generationRef`）+ `cancelled` 标志
- 资源释放纪律：`ImageBitmap.close()`、`AbortController.abort()`、Three.js dispose 链（geometry / material / renderer / controls / ResizeObserver）
- StrictMode 双执行适配：init+load 合并单 effect；相机切换清缓存放 **render 阶段**同步执行（异步 clear 会与后续 loadImage 竞争导致黑屏）
- React Compiler 启用：`useCallback` 仍然保留以兼容 linter / 显式说明依赖

## 12. 已知问题与技术债（后续优化候选项）

### 潜在 Bug
1. **PCDLoader binary 分支 intensity 偏移 bug**（[PCDLoader.ts#L354-L363](file:///Users/deepway/workshop/gitcode/cloud_viewer_item/clip-viewer/studio/cloud_viewer/src/engine/PCDLoader.ts#L354-L363)）：`iFieldIndex` 找到 `['i','intensity']` 的索引，但读取时硬编码 `row + offset.i`（`i` 字段）——当 PCD 字段名为 `intensity` 时 `offset.i === undefined`，`DataView.getFloat32(NaN)` 抛 RangeError。当前数据集字段名为 `i` 所以未触发；命名变化时即崩
2. **binary_compressed 分支不解析 intensity**（[PCDLoader.ts#L289-L332](file:///Users/deepway/workshop/gitcode/cloud_viewer_item/clip-viewer/studio/cloud_viewer/src/engine/PCDLoader.ts#L289-L332)）：压缩格式点云无 intensity，UI 显示回退到 depth
3. **透明度滑块无实际效果**（[ProjectionHero.tsx](file:///Users/deepway/workshop/gitcode/cloud_viewer_item/clip-viewer/studio/cloud_viewer/src/pages/ViewerPage/components/media/ProjectionHero.tsx)）：`onOpacityChange` 回调**未接到 MainDisplay**（`MainDisplay` 无 projectionOpacity prop），叠加 alpha 恒 255。`FUSION_OPACITY` 常量 82 写在组件内部但**没有任何地方使用**
4. **融合功能整体关闭**：`ViewerPage` 中 `fusionEnabled` 恒为 `false`，未提供 UI 切换入口（`FrameToolbar.ProjectToggle` 已实现但未接入）。`projectAndColorize` 是死代码路径
5. **handleStall 仅打日志**（[usePlayback.ts](file:///Users/deepway/workshop/gitcode/cloud_viewer_item/clip-viewer/studio/cloud_viewer/src/hooks/usePlayback.ts)）：`STALL_COUNT_THRESHOLD=3` 触发 `onStall` 仅 `console.warn`，降帧率 / 暂停 / 用户提示均未实现
6. **单帧降级路径 4K 原图**（[api.ts](file:///Users/deepway/workshop/gitcode/cloud_viewer_item/clip-viewer/studio/cloud_viewer/src/services/api.ts) `fetchMemberBytes` + [ClipController.ts#L80-L101](file:///Users/deepway/workshop/gitcode/cloud_viewer_item/clip-viewer/studio/cloud_viewer_backend/src/controllers/ClipController.ts#L80-L101) `getMember`）：seek 跳出批量缓存窗口时走 `GET /v2/clips/member` 返回**4K 原图**（无 sharp 压缩），单帧 5~10MB；与批量 150p WebP 30KB 相差 200~300 倍。连续拖动 seek 会瞬时下载多个大文件
7. PointCloudEngine 标注扩展空壳（`addObject/removeObject/selectObject` TODO）
8. 后端 [ClipController.ts#L25](file:///Users/deepway/workshop/gitcode/cloud_viewer_item/clip-viewer/studio/cloud_viewer_backend/src/controllers/ClipController.ts#L25) `MAX_MEMBER_REFS=50` 与前端批 7/批 6 不匹配：前端一批请求远低于后端上限，正常；反向后端单次并发压缩上限 4 + 前端批 7 会导致 3 帧排队（设计可接受）

### 死代码清单（grep 验证零引用）
- `components/PointCloudViewer.tsx`（单路查看器，被 Multi 取代）
- `services/imageLoader.ts`（28 行 `loadImage` 工具，HTMLImageElement 方案）
- `pages/ViewerPage/components/operation/` 整目录（9 文件，右侧操作面板规划，与现浅色主题不符，功能未接线）
- `components/ui/` 6 个 shadcn 组件（`button.tsx` / `card.tsx` / `input.tsx` / `label.tsx` / `popover.tsx` / `select.tsx`）
- `toolbar/FrameControl.tsx`（旧版 Pager）、`toolbar/ToolbarEmptyState.tsx`
- `react-router-dom` 依赖
- `check_proj.cjs`（硬编码 Windows 路径的临时脚本）
- `MainDisplay.tsx` 内的 `FUSION_OPACITY` 常量（无任何引用）

### 性能隐患
- 主图渲染使用 Canvas + ImageBitmap LRU 手动管理；缩略图使用 `<img>` + blob URL 浏览器管理——**双重渲染方案不一致**（详见 §9），新增功能（如主图旋转 / 裁剪 / 滤镜）需打通两套机制
- 软等待 150ms 强制推进：**可能造成偶发黑屏**（BIMG 解析 + `createImageBitmap` + LRU set 串行执行时超过 150ms 阈值）；与 `STALL_COUNT_THRESHOLD=3` 配合时更明显
- `fetchMembers` 末尾 `Promise.all(decodePromises)`：批量 7 帧并行 `createImageBitmap`，主线程阻塞（150p WebP 单帧 ≈ 1~3ms，7 帧并行 ≈ 7~20ms，**实际比之前估算小**）
- 双刻度尺 DOM hit testing 每次鼠标移动遍历所有子元素 `getBoundingClientRect`（无虚拟化）
- `useElementWidth` 改尺寸触发整个 TickRuler 重渲染
- ViewerPage index.tsx 15+ useState 集中管理，继续扩展时最先需要拆分（Context 或 zustand）
- 16 处 console 日志（多为调试残留），any 共 16 处全在 engine 层（Xtreme1 移植原样保留）
- 缺乏运行时观测（缓存命中率 / 批请求 P50 / 软等待超时次数 / 帧渲染耗时），线上问题只能靠 console 猜

### 真实视频化（待评估）
当前是「单帧播放」伪视频：每帧 1 次 HTTP + 1 次完整解码。真正的视频方案（MediaSource + fMP4 + `<video>`）需要前后端协同改造，详见 `docs/playback-optimization-design.md` 后续议题。

### 其他
- `README.md` 仍是 Vite 模板默认内容
- `.side-select` 遗留 CSS 类
- `useFramePlayer.ts` 第 175 行附近的 `getMemberRef` 注释与当前 `api.ts` 中 `fetchMemberBytes` 函数名不一致（历史遗留）
