# GT 真值标注可视化 · 开发计划（v1 · 基于设计 v17 冻结基线）

> 状态：**已审批通过（2026-11-30，含关键帧自适应补强）**。M0 就绪；开发启动需用户明确指令。
> 设计基线：[gt-annotation-design.md](./gt-annotation-design.md)（v17 冻结，§0 拍板决策勿再询问）。
> 代码根：`cloud_viewer/src`（下文相对路径均以此为根；行号为编写本计划时实测锚点，实施时以当时源码为准）。
> 校验数据：`/Users/deepway/Downloads/error_cache/ground_truth`（60 关键帧 / 300 帧 / 1526 框）。
> 本文档不重复设计结论，只回答「怎么落地」：流程、模块边界、文件级任务、回归保护、质量规范、验收、风险。

---

## 新会话启动入口（Bootstrap · 任何新对话先读这里）

> 本计划与 [gt-annotation-design.md](./gt-annotation-design.md)（v17 冻结）是**完整持久化基线**——新对话无需旧上下文，读这两份文档即可恢复全部记忆（设计决策、代码锚点、里程碑、回归保护、验收标准均在文档内）。

**恢复步骤**：
1. 读本文件（开发计划）+ [gt-annotation-design.md](./gt-annotation-design.md)（设计基线，§0 拍板决策勿再询问）。
2. 项目记忆 `project_memory.md` 已记录本特性状态（搜索「GT 真值标注」）。
3. 按 §4 里程碑顺序执行；当前进度见下方「进度快照」。

**进度快照（2026-11-30）**：设计 v17 冻结 ✅ → 开发计划审批 ✅（含关键帧自适应补强）→ **M0 未开始**。下一步 = M0（zustand 引入 + store 架构 + 逐 slice 迁移）。

**新对话开场话术（复制即用）**：
> 继续 GT 真值标注可视化开发。先读 studio/docs/gt-annotation-design.md（v17 冻结）和 studio/docs/gt-annotation-dev-plan.md（已审批），从 M0 开始编码。遵守计划 §2 流程与 §5 回归保护，每里程碑边界等我确认。

**协作红线**：用户明确批准前不写代码；协议「证据→分析→用户拍板→固化」；零改动模块（§5.1）git diff 必须为空；每里程碑过回归门禁（§2.3）+ 用户确认。

**关键锚点速查**（实施时先 Read 确认，行号为编写时实测）：
- usePlayback.ts：FRAME_INTERVAL L28 / 跳过循环 L154-159 / MAX_SKIPS_PER_TICK=50
- ViewerPage/index.tsx：workspace IIFE L1224-1307 / isFramePlayable L516 / frozenLidarUrlsRef L756
- PointCloudEngine.ts：requestRender L286 / dispose L688-706（无 forceContextLoss，M3 补）
- MultiPointCloudViewer.tsx：init/dispose L97-116（零改动）
- annotationBosApi.ts：bosRequest L188 / STS 无 LIST 权限 L201-203（§9.1）
- api.ts：fetchTree L550 / buildFileUrl L562（支持本地+bos:）

---

## 0. 阅读指南

| 章节 | 内容 | 读者关注点 |
|---|---|---|
| §1 | 总体原则 | 四条硬要求如何转成工程约束 |
| §2 | 开发流程 | 分支/里程碑/回归门禁/评审/检查点 |
| §3 | 模块化架构 | 目录、依赖规则、store slice 字段表、新模块 TS 接口 |
| §4 | 里程碑任务分解 M0–M5 | 每里程碑：创建/修改文件 + 签名 + 关键逻辑 + 验收 |
| §5 | 现有功能保护 | 零改动清单、小扩展清单、回归清单、M0 逐 slice 安全 |
| §6 | 企业级质量规范 | TS/ESLint/命名/错误处理/dispose 纪律/提交规范 |
| §7 | 测试与验收 | 单测策略、性能/context/内存量化验收 |
| §8 | 风险与回滚 | 风险表 + git checkpoint + 回滚策略 |
| §9 | 实施澄清 | 代码实证对设计措辞的 4 处修正（含证据） |
| §10 | 审批清单 | 用户拍板项 |

---

## 1. 总体原则（四条硬要求 → 工程约束）

| 用户硬要求 | 工程约束（可验证） |
|---|---|
| ① 完整 | M0–M5 覆盖设计 §9 全部里程碑；每个里程碑有文件级任务 + 验收 + 回归；无「 TBD 」遗留 |
| ② 企业级代码质量 | TS strict（已开启）零 `any` 逃逸；ESLint 零 error；纯逻辑模块单测覆盖；边界错误处理统一范式；dispose 纪律强制（§6） |
| ③ 模块化设计 | 单向依赖（§3.2）；GT 功能全部收敛在 `pages/GtAnnotationPage/` + `store/gt` slice；新模块单一职责；共享几何/材质所有权明确（设计 D4） |
| ④ 现有功能不受影响 | 零改动清单（§5.1）物理隔离；小扩展向后兼容（§5.2）；每里程碑过 §3.2 回归门禁；M0 逐 slice 可回滚（§5.4） |

**核心不变量（贯穿所有里程碑，违反即返工）**：
1. **框点同帧零错位**：GT 模式纯关键帧 2Hz 播放，点云逐关键帧重载（不继承 `frozenLidarUrlsRef` 播放冻结）。
2. **单一事实源**：zustand store 是共享态唯一来源；行为引擎（usePlayback/useFramePlayer/useAnnotation）读写 store，**禁止 useState 镜像桥接**（双事实源反模式）。
3. **壳层常驻**：ViewerPage 为 layout element 零 remount；CameraStage 留壳层（非 Outlet child）保 video 恒等；左栏/帧条不卸载。
4. **context 预算**：普通 ≤1 / GT = 2；全 dispose 补 `forceContextLoss`；峰值 2 不累积。
5. **静止 0 rAF**：GT 主视图用 PointCloudEngine 按需 `requestRender`，禁用 AnnotationCanvas 连续循环；无交互 1s 后 rAF=0。

---

## 2. 开发流程

### 2.1 分支与检查点策略

- **主干**：`main`（或当前主分支）保持随时可发布。
- **里程碑分支**：每里程碑一条 `feat/gt-m{N}-{slug}`（如 `feat/gt-m0-store`、`feat/gt-m1-route-data`）。里程碑内按任务原子提交。
- **检查点标签**：每里程碑验收通过 + 用户确认后打 `gt-m{N}-done` tag（回滚锚点，§8）。
- **合并门禁**：里程碑分支 → 主干前必须通过 §2.3 回归门禁；M0 因触及现有架构，合并前需用户明确确认（§5.4 逐 slice 验收）。
- **禁止**：跨里程碑混合提交；在零改动模块（§5.1）上做任何修改；未过回归门禁合并。

### 2.2 增量里程碑节奏（协议：证据 → 分析 → 用户拍板 → 固化）

```
M0 状态架构迁移 ──► M1 路由+数据层+坐标终验 ──► M2 主视图框 ──► M3 三视图+生命周期 ──► M4 六路2D+失败处理 ──► M5 播放联调+性能验收
   (zustand)          (router+loader)            (GtBoxLayer)      (scissor+dispose)       (gtBoxEdges+F1-F4)      (稀疏可播+量化)
```

- 每里程碑边界 = 用户审批点：展示「本里程碑改动清单 + 回归结果 + 验收证据」，用户确认后进入下一里程碑。
- M1 含**坐标系目视终验**（设计 R1）：ground_truth clip 关键帧叠盒，高 roll 样本（3.69°）验证旋转序；偏差 → 挂 `GtFrameTransform` 兜底钩子，**不静默改约定**。
- M5 是收敛里程碑：性能/失败/context/内存全部量化验收通过后宣布开发收敛。

### 2.3 回归门禁（每里程碑合并前必过）

| 门禁 | 命令/手段 | 通过标准 |
|---|---|---|
| 类型检查 | `npm run build`（含 `tsc -b`） | 零 error |
| Lint | `npm run lint` | 零 error（warning 不新增） |
| 单元测试 | `npm run test`（M0 引入 vitest 后，§7.1） | 全绿；纯逻辑模块覆盖达标 |
| 功能回归 | §5.3 路由回归清单 + §5.4 M0 逐 slice 清单（手动 + DevTools） | 逐项勾选 |
| 现有四视图 | quick/grid/main/point 手动冒烟（播放/seek/切相机/切 clip/标注） | 行为与迁移前一致 |
| context 计数 | DevTools WebGL context 计数（M3 起） | 普通 ≤1 / GT=2 / 往返不累积 |

### 2.4 评审与提交规范

- **原子提交**：一个提交 = 一个可回归的最小变更；message 格式 `feat(gt-m{N}): <模块> <动作>` / `refactor(gt-m0): <slice> 迁移 store` / `fix(gt-m{N}): <问题>`。
- **自评审清单**（每提交前）：① 是否触及零改动模块？② 是否引入双事实源？③ dispose 是否配对 forceContextLoss？④ 边界错误是否走统一范式？⑤ 新增 any/eslint-disable 是否有注释 justification？
- **用户评审点**：里程碑边界（§2.2）+ M0 合并前 + M1 坐标终验 + M5 收敛。

### 2.5 完成定义（DoD，每里程碑）

1. 文件级任务全部完成（§4 对应小节）。
2. 回归门禁全过（§2.3）。
3. 里程碑验收证据留存（截图/DevTools 计数/单测报告，记入提交或里程碑小结）。
4. 零改动模块 git diff 为空（§5.1）。
5. 用户确认。

---

## 3. 模块化架构

### 3.1 目录结构（新增 ★ / 修改 ✎ / 零改动 ○）

```
src/
├── App.tsx                                  ✎ M1：MainLayout 下沉，改 RouterProvider；鉴权/parseEntrySource 留 App 层
├── main.tsx                                 ○（入口不动）
├── store/                                   ★ M0：状态架构
│   ├── viewerStore.ts                       ★ createViewerStore 工厂 + 7 slice 类型 + actions
│   ├── ViewerStoreProvider.tsx              ★ 每实例 store + Context Provider + useViewerStore hook
│   └── slices/                              ★ 逐 slice 定义（state+actions 同置）
│       ├── dataSlice.ts                     ★ source/datasetIndex/clipRoot/version/profile/versions/profiles/treeRoots/customCalib
│       ├── frameClockSlice.ts               ★ currentFrameIndex/totalFrames/isPlaying/isWaiting/speed + play/pause/toggle/seek
│       ├── cameraSlice.ts                   ★ selectedCameraId/quickCameraIds/currentFrames/projections/cameraVideo + selectCamera
│       ├── pointCloudSlice.ts               ★ lidarUrls/selectedLidarIds/colorMode/totalPoints + toggleLidar
│       ├── annotationSlice.ts               ★ annotationEnabled/lines/perceptionTracks + handlers
│       ├── gtSlice.ts                       ★ M1：selectedId/gtDomain{kfIndices,version}/gtObjects/显隐开关
│       └── uiSlice.ts                       ★ viewMode/focusMode/forceRightCollapsed/header*/selectedFile/treeRefreshing
├── hooks/
│   ├── usePlayback.ts                       ✎ M0 行为引擎化（读写 store）；✎ M5 加 frameInterval 入参
│   ├── useFramePlayer.ts                    ○ 零改动（图像缓存，GT 复用）
│   ├── useAnnotation.ts                     ✎ M0 行为引擎化（读写 store）
│   ├── useCurrentFrames.ts                  ○（输出由 ViewerPage 写入 store.camera）
│   ├── useCameraVideo.ts                    ○（同上）
│   ├── useFusionProjection.ts               ○（同上）
│   └── useGtFrame.ts                        ★ M1（设计目录在 GtAnnotationPage/hooks/，见下）
├── engine/
│   ├── PointCloudEngine.ts                  ✎ M3：dispose 补 forceContextLoss（D1-A）
│   ├── Points.ts                            ✎ M5：IData 类型放宽 number[]|Float32Array（§9.2，向后兼容）
│   ├── PointsMaterial.ts                    ○（boxInfo/setUniforms 原样复用）
│   └── PCDLoader.ts                         ○（parse 原样复用）
├── components/
│   ├── MultiPointCloudViewer.tsx            ○ 零改动（普通模式点云）
│   └── ui/Toast.tsx                         ○（showToast/ToastHost 复用）
├── utils/
│   ├── projection.ts                        ○ 零改动（projectPolylineToCamera 复用；gtBoxEdges 新建不在此）
│   └── canvasDraw.ts                        ✎ M4：drawAnnotationPolylines 逐线颜色小扩展（向后兼容）
├── pages/
│   ├── ViewerPage/
│   │   ├── index.tsx                        ✎ M0 store 化 + 抽 NormalWorkspace；✎ M1 改 layout element（壳层+Outlet）
│   │   ├── layout/ViewerLayout.tsx          ✎ M1：加 forceRightCollapsed prop（仅右栏强制收起）
│   │   ├── components/
│   │   │   ├── views/
│   │   │   │   ├── NormalWorkspace.tsx      ★ M0：workspace IIFE 抽出，selector 读 store，props≈0
│   │   │   │   ├── QuickAnnotateView/index.tsx  ✎ M0：16 props → selector
│   │   │   │   ├── PointView.tsx            ✎ M0：26 props → selector
│   │   │   │   ├── CameraStage.tsx          ✎ M0：17 props → selector（留壳层）
│   │   │   │   └── QuickAnnotateView/AnnotationCanvas.tsx  ✎ M3：cleanup 补 forceContextLoss
│   │   │   ├── sidebar/DataSidebar.tsx      ✎ M1：加 labelsPanel/showLabelsTab 注入
│   │   │   ├── sidebar/FileTree.tsx         ✎ M1：ResourceTab 扩 'labels'
│   │   │   ├── media/CameraCell.tsx         ✎ M4：annotationColors 逐线颜色小扩展
│   │   │   ├── PlaybackBar.tsx              ✎ M5：GT 序数域 tooltip 双帧号
│   │   │   ├── timeline/TimelineBar.tsx     ✎ M5：GT 帧号文本/2Hz/倍速感知
│   │   │   └── toolbar/ViewTabs.tsx         ✎ M1：GT 态隐藏 + 「GT 标注」入口按钮
│   │   └── ...（其余 ○）
│   └── GtAnnotationPage/                    ★ M1–M4：GT 中央视图组件族（设计 §3 目录）
│       ├── index.tsx                        ★ GtAnnotationView：布局 + 选中/显隐编排 + 主引擎生命周期宿主
│       ├── gt/
│       │   ├── gtTypes.ts                   ★ GT JSON TS 镜像类型
│       │   ├── GtFrameLoader.ts             ★ 目录发现 + 逐帧 JSON LRU(20) + ±2 预取 + 版本号 ref + 失败处理
│       │   ├── GtPcdLoader.ts               ★ M5：PCD URL 推导 + 解析数据 LRU(5) + ±2 预取 + 竞态防护
│       │   ├── GtFrameAligner.ts            ★ ts→帧精确对齐 + kfIndices + 序数↔真实索引映射
│       │   ├── GtBoxLayer.ts                ★ M2：框渲染/标签/拾取/增量 diff
│       │   └── gtBoxEdges.ts                ★ M4：全旋转 12 棱边 + 16 段细分（projection.ts 零改动）
│       ├── components/
│       │   ├── GtMainView.tsx               ★ M2：主 3D 引擎宿主（PointCloudEngine 按需 + PCD 加载 + GtBoxLayer 挂载）
│       │   ├── GtThreeViewPanel.tsx         ★ M3：scissor 单 renderer 三视口 + auto-fit + type1 剔除
│       │   ├── GtCameraGrid.tsx             ★ M4：六路单行横滚 + 2D 框叠画
│       │   ├── GtObjectList.tsx             ★ M2：对象列表（注入左栏 Labels tab）
│       │   ├── GtPropertyCard.tsx           ★ M2：选中对象属性卡
│       │   └── GtToolbar.tsx                ★ M1：title 条（版本选择/显隐开关/对象计数/返回）
│       └── hooks/useGtFrame.ts              ★ M1：当前关键帧 GT 供给 + 序数↔索引映射
└── services/
    ├── api.ts                               ○（fetchTree/buildFileUrl/buildMemberUrlBySource 复用）
    ├── annotationBosApi.ts                  ○（bosRequest GET 复用；无 LIST，§9.1）
    └── bosDirect.ts                         ○（fetchMemberBufferDirect 复用）
```

> **计划级细化说明**：设计 §3 目录未单列 `GtMainView.tsx` 与 `store/slices/*`。本计划按「模块化」硬要求补充：① `GtMainView` 独立承载主引擎生命周期（设计 D2），与三视图/相机带解耦；② store 按 slice 分文件（设计 §3.4「state+actions 同置」），避免单文件膨胀。二者均在设计意图内，不改变任何拍板结论。

### 3.2 模块边界与依赖规则（单向，违反即返工）

```
App ─► RouterProvider ─► ViewerShell(MainLayout+ViewerPage) ─► Outlet ─► {NormalWorkspace, GtAnnotationView}
                              │ 壳层：DataSidebar / FrameToolbar / TimelineBar / CameraStage
                              ▼
                         viewerStore（唯一事实源）
                              ▲ selector 读 / actions 写
   行为引擎：usePlayback / useFramePlayer / useAnnotation（ViewerPage 内实例化，读写 store）
   GT 数据层：GtFrameLoader / GtPcdLoader / GtFrameAligner（纯 TS 类，无 React 依赖，可单测）
   GT 渲染层：GtBoxLayer / GtThreeViewPanel / gtBoxEdges（依赖 engine + three，不依赖 store 内部）
```

**依赖规则**：
1. **GT 数据层（gt/*.ts 纯类）禁止 import React/store**：入参注入（source/datasetIndex/clipRoot），出参回调/返回值。可独立单测。
2. **GT 渲染层（GtBoxLayer/GtThreeViewPanel）禁止直接读 store**：由组件（GtMainView/GtAnnotationView）selector 取态后以参数传入。渲染层只认 three/engine。
3. **组件禁止 props  drilling 共享态**：共享态一律 selector 读 store；props 仅用于「纯展示配置」与「稳定引擎句柄」（§3.3）。
4. **零改动模块（§5.1）禁止被 GT 代码 import 后修改**：只读复用其导出。
5. **utils/projection.ts 零改动**：gtBoxEdges 新建在 `gt/gtBoxEdges.ts`，type-only import `AnnotationPoint`。
6. **services 零新增端点**：GT 读取复用 fetchTree/buildFileUrl/bosRequest（§9.1）。

### 3.3 状态架构（zustand v5，设计 v15/M2 拍板 B）

**库**：新增 `zustand@^5`（React 19 兼容；当前 package.json 未装，§9.4）。

**每实例 store + Provider（否决模块单例）**：
```ts
// store/viewerStore.ts
import { createStore } from 'zustand/vanilla'
export type ViewerStore = ReturnType<typeof createViewerStore>
export function createViewerStore(): ViewerStore { /* 7 slice 合并 */ }

// store/ViewerStoreProvider.tsx
const StoreContext = createContext<ViewerStore | null>(null)
export function ViewerStoreProvider({ children }: { children: ReactNode }) {
  const storeRef = useRef<ViewerStore>()
  if (!storeRef.current) storeRef.current = createViewerStore()
  return <StoreContext.Provider value={storeRef.current}>{children}</StoreContext.Provider>
}
export function useViewerStore<T>(selector: (s: ViewerState) => T): T {
  const store = useContext(StoreContext)
  if (!store) throw new Error('useViewerStore must be used within ViewerStoreProvider')
  return useStore(store, selector)   // zustand v5 useStore(store, selector)
}
// 多字段订阅用 useShallow：useViewerStore(useShallow(s => ({ a: s.x, b: s.y })))
```
- Provider 包裹 ViewerPage 内容（ViewerPage 为 layout element 常驻 → store 实例与页面同生命周期；切 clip 由 data slice reset action 重置，天然隔离）。
- **行为引擎句柄**（framePlayer/annotation API/playback controller）：作为 store **非响应式槽位**（`store.engines`，稳定引用，不触发重渲染），组件经 `useViewerStore(s => s.engines.framePlayer)` 取句柄做 imperative 调用；**响应式输出**（isPlaying/currentFrames/projections 等）写入响应式 slice。区分「态」与「引擎句柄」，不构成双事实源。
- **ReactNode props 消除**：现 `statusSwitch?: ReactNode` 等改为 store 存数据（itemStatus/canToggle），消费组件本地渲染 `<ClipStatusCheckbox>`（避免 store 存 ReactNode 反模式）。

**7 slice 字段表（state + actions 同置；映射自 ViewerPage 现有 useState）**：

| slice | state 字段（来源锚点） | actions |
|---|---|---|
| `data` | source, datasetIndex, clipRoot(rootPath), version(selectedVersion), profile(selectedProfile), versions, profiles, treeRoots, customCalib, scanning, loading（ViewerPage L100-180,315-409） | setSource/loadIndex/resetData/setVersions/setProfiles/setTree/setCustomCalib |
| `frameClock` | currentFrameIndex, totalFrames(派生), isPlaying, isWaiting, speed(playbackSpeed)（L186,592-621） | play/pause/toggle/seek/setSpeed（委托 usePlayback 引擎） |
| `camera` | selectedCameraId, quickCameraIds, currentFrames, projections, cameraVideo, availableCameraIds/visibleCameras(派生)（L172,413-484,688-743） | selectCamera/addQuickCamera/removeQuickCamera/setCurrentFrames/setProjections |
| `pointCloud` | lidarUrls(syncLidarUrls/directLidarUrls), selectedLidarIds, colorMode(pcColorMode), totalPoints(pcTotalPoints)（L176-184,756-820） | toggleLidar/setColorMode/setTotalPoints/setLidarUrls |
| `annotation` | annotationEnabled, annotationLines, perceptionTracks（L189-194,855） | toggleAnnotation/setLines/lineComplete/lineRemove/lineMove（委托 useAnnotation 引擎） |
| `gt` | selectedId, gtDomain{kfIndices,version}, gtObjects(当前帧), showBoxes/showLabels/showAll2d, gtStatus(empty/loading/error/ready)（M1 新增） | selectObject/setDomain/setObjects/toggleShow/setStatus |
| `ui` | viewMode, focusMode, forceRightCollapsed, projectionEnabled, header{clipNo,clipRoot,pingCode}, selectedFile, treeNonce, treeRefreshing, itemStatus（L196-213,1202-1221） | setViewMode/toggleFocus/setForceRightCollapsed/toggleProjection/setHeader/selectFile/refreshTree |

> 常量（PC_POINT_SIZE=2 / PROJECTION_OPACITY=0.82 / FUSION_OPACITY=82）直接 import，不入 store（设计 §3.4）。
> `frozenLidarUrlsRef`/`pendingSeekSidRef`/`playbackLockedRef` 等纯行为 ref 留引擎内部，不入 store（GT 不继承冻结逻辑）。

### 3.4 新模块关键 TS 接口（签名级，实施细化）

```ts
// gt/gtTypes.ts —— GT JSON 镜像（设计 §1.2，attributes 全 int 0/1）
export interface GtBox { xyz_m: [number,number,number]; lwh_m: [number,number,number]; ypr_deg: [number,number,number] }
export interface GtObject3d { sensor_name: string; box: GtBox; truncation: number; occluded: number; class_score: number; confidence_score: number }
export interface GtAttributes { heading_direction: number; is_door_open: number; is_same_lane: number; is_moving: number; leader_car?: number; is_police_vehicle?: number; is_municipal_vehicle?: number; [k: string]: number | string | undefined }
export interface GtObject { version: number; objects_2d: unknown[]; objects_3d: GtObject3d[]; tracking_info: { version: string; id: string }; class_name: GtClassName; attributes: GtAttributes }
export type GtClassName = 'car' | 'trailer' | 'freight_hauler' | 'light_truck'
export interface GtFrameFile { version: string; annotation_version: string; objects: GtObject[] }

// gt/GtFrameAligner.ts —— 纯函数，可单测
export interface GtDomain { kfIndices: number[]; tsToIndex: Map<string, number>; indexToOrdinal: Map<number, number> }
export function alignGtDomain(fileNames: string[], frames: FrameInfo[]): GtDomain
// 文件名 {序号:06d}_{tsNs}.json → 序号==0-based 索引（交叉校验）+ tsNs==frames[].timestamp 精确匹配（主）
export function nearestKeyframe(domain: GtDomain, realIndex: number): number  // 进入/切版本吸附；等距（偶数间隔）确定性取较早索引，不依赖间隔奇偶
export function ordinalToReal(domain: GtDomain, k: number): number
export function realToOrdinal(domain: GtDomain, realIndex: number): number

// gt/GtFrameLoader.ts —— 纯类，入参注入，无 React
export interface GtLoaderDeps { clipRoot: string; source: DataSource; treeRoots: TreeNode[] }
export type GtDirStatus = { kind: 'ready'; versions: string[] } | { kind: 'empty' } | { kind: 'error'; retryable: true }
export class GtFrameLoader {
  constructor(deps: GtLoaderDeps)
  discoverVersions(): Promise<GtDirStatus>          // 复用 treeRoots 遍历 gt/three_d_fusion/{date}/（§9.1）；F1 区分 empty/error
  loadFrame(version: string, realIndex: number): Promise<GtObject[]>  // F2 网络重试1/损坏0；F4 逐帧 try/catch；失败→failedFrames+[]
  prefetch(version: string, centerOrdinal: number): void              // ±2 关键帧窗口
  switchVersion(version: string): void             // JSON LRU 清空 + 版本号 ref bump（设计 §4.8）
  readonly failedFrames: Set<number>               // 镜像 useFramePlayer 哨兵；切版本/切 clip 清空
  dispose(): void                                  // 取消在途 + 清 LRU
}
// LRU 容量 20（设计 M6）；缓存键 = version+realIndex；存 GtObject[]（解析后）

// gt/GtPcdLoader.ts —— M5，纯类（设计 v12/M5）
export interface ParsedPcd { position: Float32Array; intensity: Float32Array }
export class GtPcdLoader {
  constructor(deps: { source: DataSource; datasetIndex: DatasetIndex })
  load(realIndex: number, lidarIds: string[]): Promise<Map<string, ParsedPcd>>  // URL 推导 buildMemberUrlBySource / 直连 fetchMemberBufferDirect
  prefetch(centerOrdinal: number, kfIndices: number[], lidarIds: string[]): void // ±2 窗口
  dispose(): void
}
// LRU 容量=窗口5；存解析后 Float32Array（命中零解析）；PCDLoader.parse→number[]→Float32Array 转换一次；版本号 ref/cancelled 竞态防护

// gt/gtBoxEdges.ts —— M4，纯函数（projection.ts 零改动）
export function gtBoxEdges(box: GtBox, segments?: number): AnnotationPoint[][]
// 中心锚定 xyz_m + R=Rz(yaw)·Ry(pitch)·Rx(roll)（Euler ZYX）；12 棱边拓扑同 draftBoxEdges；默认 segments=16；车/相机空间细分后投影

// gt/GtBoxLayer.ts —— M2，渲染层（不读 store）
export class GtBoxLayer {
  constructor(engine: PointCloudEngine, opts: { colorTable: Record<GtClassName, string> })
  updateFrame(objects: GtObject[], selectedId: string | null): void  // tracking id diff：新增建/消失 dispose/存续改 transform
  pick(raycaster: THREE.Raycaster): string | null                    // 共享单位几何 pickMesh 局部 scale=(lwh+0.3)/lwh；parent 链 userData.gtId
  setSelected(id: string | null): void                               // 高亮材质 + boxInfo.type=0 染色
  dispose(): void                                                    // 共享几何不 dispose（所有权归引擎，D4）；逐框 Group/标签纹理 dispose
}

// hooks/useGtFrame.ts —— M1，组件层供给
export function useGtFrame(): { objects: GtObject[]; domain: GtDomain | null; ordinal: number; status: GtDirStatus }
// selector 读 store.gt + store.frameClock + store.data；GtFrameLoader 实例 ref；当前关键帧供给 + 序数映射
```

---

## 4. 里程碑任务分解

> 每里程碑格式：目标 → 文件级任务（创建★/修改✎ + 签名/关键逻辑）→ 验收 → 回归 → checkpoint。
> 行号为编写时锚点；实施时先 Read 确认再改。

### M0 · 状态架构迁移（zustand，设计 v15/M2）

**目标**：引入 zustand v5，共享态干净迁移 store（唯一事实源），usePlayback/useFramePlayer/useAnnotation 退化行为引擎，NormalWorkspace 抽出，props 骤减。**本里程碑不加路由、不加 GT 功能**——纯架构迁移，行为零变化。

**任务**：

| # | 文件 | 动作 | 关键逻辑 |
|---|---|---|---|
| M0-1 | package.json | ✎ | 加 `zustand@^5`；加 vitest devDep + `test` script（§7.1，M0 一并引入测试基建） |
| M0-2 | store/viewerStore.ts + slices/* | ★ | createViewerStore 工厂；7 slice state+actions（§3.3 字段表）；engines 非响应式槽位 |
| M0-3 | store/ViewerStoreProvider.tsx | ★ | useRef(createStore) + Context + useViewerStore(selector) + useShallow |
| M0-4 | hooks/usePlayback.ts | ✎ | isPlaying/isWaiting useState → 写 store.frameClock；入参 totalFrames/currentFrameIndex/speed 改读 store（或保留入参由 ViewerPage 从 store 取）；rAF/nextFrameRef/累加器本地 ref 保留；**FRAME_INTERVAL=100 与所有门控逻辑逐行不变**（M5 才参数化） |
| M0-5 | hooks/useAnnotation.ts | ✎ | drafts/active/sel 等共享态 → store.annotation；纯内部 ref（gtSeqRef/notifyRef 等）保留；AnnotationApi 句柄注册 store.engines |
| M0-6 | hooks/useFramePlayer.ts | ○ | **零改动**；FramePlayer 句柄注册 store.engines；响应式输出（currentFrames）由 ViewerPage 写 store.camera |
| M0-7 | pages/ViewerPage/index.tsx | ✎ | 共享 useState → store（逐 slice，§5.4 顺序）；ViewerStoreProvider 包裹；useCurrentFrames/useFusionProjection/useCameraVideo 输出写 store.camera；workspace IIFE 抽 NormalWorkspace；statusSwitch ReactNode → 数据 selector |
| M0-8 | components/views/NormalWorkspace.tsx | ★ | 承接 workspace IIFE（L1224-1307）quick/point 分支；selector 读 store；props≈0 |
| M0-9 | QuickAnnotateView/index.tsx | ✎ | 16 props（L46-79）→ selector；onSeek/onTogglePlay → store.frameClock actions；framePlayer/annotation → store.engines |
| M0-10 | PointView.tsx | ✎ | 26 props（L31-84）→ selector；urls/colorMode/selectedLidarIds → store.pointCloud；frames/projections → store.camera |
| M0-11 | CameraStage.tsx | ✎ | 17 props（L69-98）→ selector；留壳层（M1 路由后仍在 ViewerPage） |
| M0-12 | DataSidebar/WorkbenchPanel/TimelineBar/PlaybackBar/FrameToolbar | ✎ | 共享态 props → selector（DataSidebar 24 props 中 versions/profiles/treeRoots 等 → store.data/ui；纯回调保留或转 actions） |

**M0 关键约束**：
- useFramePlayer **物理零改动**（§5.1）；其句柄经 store.engines 暴露，不改内部。
- 迁移逐 slice 顺序：`frameClock+data` → `camera` → `pointCloud` → `annotation` → `ui`（gt slice M1 才填）。每 slice 迁移后跑 §5.4 对应回归。
- **禁止桥接**：不得「hook 仍持 useState + useEffect 镜像进 store」。共享态一次性迁入，hook 直接读写 store。
- 派生数据（visibleCameras/activeCameraIds/coreCameraIds 等 useMemo）迁移为 store 派生 selector 或保留 ViewerPage useMemo 写 store——以「消费者 selector 窄订阅」为准，避免每帧全量重渲染。

**验收**：
- [ ] `npm run build` / `npm run lint` / `npm run test` 全过。
- [ ] 四视图（quick/grid/main/point）行为与迁移前一致：播放/暂停/seek/倍速/切相机/切 lidar/切 clip/标注折线/沉浸/投影。
- [ ] React DevTools：帧时钟每帧变仅帧订阅者重渲染；点云/标注/相机互不串扰（selector 粒度）。
- [ ] 切 clip → store reset，无残留态。
- [ ] 无双重事实源（grep 确认共享态无 useState 镜像）。
- [ ] 零改动模块 git diff 为空。

**回归**：§5.3 路由清单中「播放状态/帧域」「四视图」「Space/Q/E/Esc」「左栏 Tab」项（此时无路由，按现有单页验证）+ §5.4 逐 slice 清单。
**checkpoint**：`gt-m0-done`（用户确认后）。

### M1 · 路由骨架 + GT 数据层 + 坐标系目视终验

**目标**：createHashRouter + pathless layout route + Outlet（设计 A2）；CameraStage 留壳层；GT 目录发现/对齐/加载层；坐标终验。

**任务**：

| # | 文件 | 动作 | 关键逻辑 |
|---|---|---|---|
| M1-1 | App.tsx | ✎ | MainLayout 下沉 ViewerShell；App 保留鉴权门禁（UnauthenticatedView）+ parseEntrySource + RouterProvider；`createHashRouter([{ element:<ViewerShell/>, children:[{index:true,element:<NormalWorkspace/>},{path:'gt',element:<GtAnnotationView/>}] }])`；entrySource 传 ViewerShell |
| M1-2 | ViewerShell（ViewerPage 内或新组件） | ★ | MainLayout > ViewerPage(entrySource)；ViewerPage 为 layout element 常驻 |
| M1-3 | ViewerPage/index.tsx | ✎ | workspace 区 = CameraStage wrapper（常驻，display 控制）+ `<Outlet/>`；CameraStage display = `isGt \|\| viewMode∈{quick,point}` ? none : contents（isGt 由 useLocation/useMatches 派生）；NormalWorkspace 移为 index child |
| M1-4 | layout/ViewerLayout.tsx | ✎ | 加 `forceRightCollapsed?: boolean`（类比 focusMode 但仅右栏，L112-113 旁）；GT 路由激活置位 → 右栏 width→0 保持挂载 |
| M1-5 | toolbar/ViewTabs.tsx + FrameToolbar | ✎ | 普通态 ViewTabs 旁加「GT 标注」入口 → navigate('/gt')；GT 态隐藏 ViewTabs + 返回按钮 + Pager（关键帧域） |
| M1-6 | sidebar/FileTree.tsx | ✎ | `ResourceTab = 'files' \| 'topic' \| 'labels'`（L11）；RESOURCE_TAB_OPTIONS 加 labels；tab='labels' 渲染 labelsPanel |
| M1-7 | sidebar/DataSidebar.tsx | ✎ | 加 `labelsPanel?: ReactNode` / `showLabelsTab?: boolean`；GT 态第二 tab→Labels；刷新分发 labels→重拉当前帧 GT（类比 topicRefreshKey L151-154） |
| M1-8 | gt/gtTypes.ts | ★ | §3.4 签名；attributes int 0/1 |
| M1-9 | gt/GtFrameAligner.ts | ★ | alignGtDomain（tsNs 精确匹配主 + 序号交叉校验）；nearestKeyframe/ordinalToReal/realToOrdinal；**单测**（§7.1） |
| M1-10 | gt/GtFrameLoader.ts | ★ | discoverVersions（遍历 treeRoots gt/three_d_fusion/，§9.1；F1 empty/error 区分）；loadFrame（LRU20 + ±2 预取 + 版本号 ref/cancelled）；switchVersion（§4.8 选择性失效）；**单测** LRU/对齐/失败 |
| M1-11 | hooks/useGtFrame.ts | ★ | selector 读 store.gt/frameClock/data；GtFrameLoader ref；当前帧供给 + 序数映射 |
| M1-12 | store/slices/gtSlice.ts | ✎ | 填 gtDomain/selectedId/gtObjects/gtStatus/显隐开关 + actions |
| M1-13 | GtAnnotationPage/index.tsx + GtToolbar.tsx | ★ | GT 中央布局骨架（设计 §3.1 白卡范式）；title 条版本选择/显隐/计数/返回；空态横幅（F1：无数据 vs 可重试）；主 3D/三视图/相机带占位（M2-M4 填） |
| M1-14 | GtAnnotationPage/components/GtObjectList.tsx | ★ | 对象列表（#id+类别色点+类别名，点击=selectObject）；注入 DataSidebar labelsPanel |
| M1-15 | 坐标终验（临时叠盒） | ★ | ground_truth clip 关键帧叠盒目视；高 roll 样本验证 Euler(roll,pitch,yaw,'ZYX')；偏差→GtFrameTransform 兜底钩子（设计 R1） |

**M1 关键约束**：
- CameraStage **必须留壳层**（ViewerPage 渲染，非 Outlet child）——否则 `/`→`/gt` 卸载 child 连带卸载 CameraStage 破坏 video 恒等（设计 §3.4 成败关键）。
- wujie sync=true 沿用（B1）；后退语义 C1 接受；URL 可分享 `?src=...&raw=...#/gt`。
- GT 目录发现复用 treeRoots（已加载），**零新端点、零 STS LIST**（§9.1）。
- 进入 GT 暂停 + currentFrameIndex 吸附最近关键帧；退出保留索引（设计 §4.7）。

**验收**：
- [ ] §5.3 路由回归清单 8 项全过（冷启动/嵌入态/往返恒等/CameraStage 挂载/刷新恢复/无闪烁/鉴权/热键）。
- [ ] React DevTools：`/`↔`/gt` 往返 ViewerPage 实例恒等、CameraStage 不卸载、video 元素恒等。
- [ ] GT 目录发现：ground_truth clip 正确识别 20261125 版本 60 文件；无 gt/ 目录 clip 显「无 GT 标注数据」空态；LIST 失败显「加载失败+重试」。
- [ ] 坐标终验：叠盒与点云包裹一致；高 roll 样本旋转序正确（截图留存）。
- [ ] GtFrameAligner/GtFrameLoader 单测全绿。

**回归**：§5.3 全清单 + 四视图冒烟 + 左栏 Topics↔Labels 切换恢复。
**checkpoint**：`gt-m1-done`。

### M2 · 主视图 GT 框 + 标签 + 拾取 + 属性卡

**目标**：GtBoxLayer 共享单位几何渲染 + id 增量 diff + 放大拾取 + 类别色/标签；选中联动属性卡/对象列表；主 3D 引擎宿主。

**任务**：

| # | 文件 | 动作 | 关键逻辑 |
|---|---|---|---|
| M2-1 | gt/GtBoxLayer.ts | ★ | 共享单位立方体（±0.5）棱边/面/拾取几何（全局单例）；每框 Group scale=lwh / position=xyz / rotation=Euler(roll,pitch,yaw,'ZYX')；updateFrame 按 tracking id diff（照抄 EmObstaclesLayer.updateFrame L208-276 范式：Map<id,Group> 新增建/消失 dispose/存续改 transform）；**不画朝向箭头**（设计 v4） |
| M2-2 | GtBoxLayer 拾取 | ★ | pick Mesh 共享单位几何 + 局部 scale=((l+0.3)/l,(w+0.3)/w,(h+0.3)/h)（设计 v13/H2 绝对 0.15m 边距）；raycaster.intersectObjects(children,true) + parent 链 userData.gtId 最近命中；CLICK_DRAG_THRESHOLD=4px 区分拖拽/点击（范式 AnnotationCanvas L92）；hover 节流 rAF 改棱边色；click 选中/空击取消 |
| M2-3 | GtBoxLayer 标签 | ★ | Sprite `#id 类别中文`（car→轿车/trailer→挂车/freight_hauler→货运车/light_truck→轻卡）；纹理按文本缓存、按 id 复用（范式 makeLabelSprite L95 + labelSpritesRef Map L183）；距离/屏幕尺寸剔除；≤30 纹理 |
| M2-4 | GtBoxLayer 选中 | ★ | setSelected：高亮材质 + engine.material.setUniforms({boxInfo:{type:0,matrix:inverse(box.matrixWorld),min/max:±0.5,color}}) 主视图框内点染色；set→render→restore 同步串行（设计 §6 uniform 上传机制） |
| M2-5 | components/GtMainView.tsx | ★ | PointCloudEngine 宿主（mount 新建 / unmount dispose+forceContextLoss，设计 D2）；按需 requestRender（禁连续循环）；PCD 加载（M5 接 GtPcdLoader，M2 先用当前帧单帧 loadPCD）；GtBoxLayer 挂 engine.annotateGroup；ResizeObserver |
| M2-6 | components/GtPropertyCard.tsx | ★ | selector 读 store.gt.selectedId + gtObjects；class/id/occluded/truncation/class_score/confidence_score（实测有0）/全部 attributes 中文化（heading_direction 0/1/2/3→同向/反向/左横穿/右横穿）；无选中占位 |
| M2-7 | GtObjectList.tsx | ✎ | 接 store.gt.gtObjects + selectedId；选中行高亮；点击=selectObject |
| M2-8 | GtAnnotationPage/index.tsx | ✎ | 编排 GtMainView + GtPropertyCard + GtObjectList；selectedId 单一状态驱动（store.gt）；播放步 diff 后 selectedId 不在当前帧→清 selectedId（设计 v5 自动取消选中） |
| M2-9 | 类别色表 | ★ | car #4da3ff / trailer #ffb020 / freight_hauler #ff6b6b / light_truck #3ddc97（设计 §3.1）；选中提亮加粗；常量文件 gt/gtColors.ts |

**M2 关键约束**：
- 共享几何所有权归主引擎（D4）：GtBoxLayer.dispose 只 dispose 逐框 Group/标签纹理，**不 dispose 共享几何/材质**。
- 拾取「照抄 EmObstaclesLayer.pick」仅指射线遍历/parent 链段；几何构造不照抄（参考是逐框 BoxGeometry(l+0.3) + Group scale=1，本文共享单位几何 + scale=lwh + pickMesh 局部补偿，设计 v13）。
- 主视图选中染色 type=0 与三视图 type=1 互不串扰（M3）。

**验收**：
- [ ] ground_truth clip 关键帧 ~25 框正确渲染（位置/尺寸/旋转与点云包裹一致）。
- [ ] 点击框选中→属性卡/列表高亮/主视图框内点染色；空击取消；拖拽旋转不误选（4px 阈值）。
- [ ] 播放步 id diff：新增/消失/存续位姿更新正确；selectedId 消失自动取消选中。
- [ ] 拾取外扩恒 0.15m（轿车/货运车不同尺寸验证 pickScale）。
- [ ] 静止 0 rAF（无交互 1s 后）；GtBoxLayer 单测（diff/pick 补偿数学）。

**回归**：四视图冒烟 + 普通模式点云/标注不受影响（MultiPointCloudViewer 零改动）。
**checkpoint**：`gt-m2-done`。

### M3 · 三视图 + renderer 生命周期（设计 v16/M3）

**目标**：scissor 单 renderer 三视口 + auto-fit + type1 剔除；全 dispose 补 forceContextLoss；context 预算普通≤1/GT=2。

**任务**：

| # | 文件 | 动作 | 关键逻辑 |
|---|---|---|---|
| M3-1 | components/GtThreeViewPanel.tsx | ★ | 1 额外 WebGLRenderer + 单 canvas + 3 scissor 视口 + 3 OrthographicCamera；共享主引擎点云几何/材质；mount 即建 renderer（常驻，无选中隐藏不渲染，设计 D3）；unmount dispose+forceContextLoss |
| M3-2 | 三视图相机/fit | ★ | 相机位置=box.matrixWorld×轴偏移、up 经框矩阵变换、lookAt 框中心→顶/正(+x)/侧(+y) 沿框自身轴；8 角点变换相机空间→宽高比+padding 设 ortho 边界，far=投影深度；auto-fit 无用户 zoom；中性轴向标签 DOM 叠层（不语义车头） |
| M3-3 | 三视图框内点 | ★ | boxInfo={matrix:inverse(box.matrixWorld),min/max:±0.5,type:1} 只留框内点背景全黑；near=0/far=框深度 slab；整块 set 一次、渲染后 restore（与主视图 type=0 互不串扰）；零 CPU 提取 |
| M3-4 | 三视图渲染时机 | ★ | 纯按需（选中/帧/resize 才渲染）；选中存续每关键帧 re-fit；setViewport/setScissor 按 DPR 换算、autoClear=false 逐视口 clear |
| M3-5 | engine/PointCloudEngine.ts | ✎ | dispose（L688-706）末尾补 `this.renderer.forceContextLoss()`（D1-A，真归还 context） |
| M3-6 | QuickAnnotateView/AnnotationCanvas.tsx | ✎ | cleanup（L598-632）renderer.dispose 后补 forceContextLoss（D1-A） |
| M3-7 | GtMainView.tsx | ✎ | 卸载顺序：**先三视图后主引擎**（D4，避免主视图下一帧重传/出错）；共享几何/材质所有权归主引擎 |
| M3-8 | GtAnnotationPage/index.tsx | ✎ | 右栏通高布局：三视图(~350px)+属性卡(~350px)；无选中三视图占位「点击长方体查看三视图」 |

**M3 关键约束**：
- 三视图 renderer **常驻 GT mount**（否决懒创建——播放中消失自动取消选中会致懒创建频繁 lose/recreate context churn，设计 D3）。
- 共享材质 set/restore 安全性依据：three r185 每次 render 结束重置 _currentMaterialId=-1 → 下次 render 全量上传 uniform（设计 §6 实证），无需 needsUpdate。
- 全应用 context：普通 quick/point=1、grid/main=0；GT=2（主+三视图）；普通→GT React 先 cleanup（dispose+forceContextLoss）再 mount，峰值=2。

**验收**：
- [ ] 选中框→三视图顶/正/侧正确显示框内点（type1 剔除背景全黑）、框轴对齐、auto-fit 居中。
- [ ] DevTools WebGL context 计数：普通≤1 / GT=2 / 普通↔GT 往返不累积（forceContextLoss 生效）。
- [ ] 无选中→三视图隐藏不渲染（仍占 1 context）；播放中 selectedId 消失→三视图隐藏。
- [ ] 共享几何无 use-after-free（卸载先三视图后主引擎）。
- [ ] 主视图 type=0 染色与三视图 type=1 剔除互不串扰。

**回归**：§5.3 路由清单 + 普通模式 quick/point 视图 renderer 释放（切走 context 归还）+ 四视图冒烟。
**checkpoint**：`gt-m3-done`。

### M4 · 六路 2D 框 + 鱼眼细分 + 失败处理（设计 v6/v17）

**目标**：gtBoxEdges 全旋转 16 段细分 + 六路单行横滚 + 类别色/选中高亮；CameraCell 逐线颜色小扩展；GT 失败处理 F1–F4。

**任务**：

| # | 文件 | 动作 | 关键逻辑 |
|---|---|---|---|
| M4-1 | gt/gtBoxEdges.ts | ★ | 中心锚定 xyz_m + R=Rz(yaw)·Ry(pitch)·Rx(roll)（与 GtBoxLayer 同约定）；12 棱边拓扑同 draftBoxEdges；统一 16 段细分（车/相机空间细分后投影）；**不复用 draftBoxEdges**（底面+仅yaw，设计 v6）；type-only import AnnotationPoint；**单测**（旋转/细分/与3D一致性） |
| M4-2 | components/GtCameraGrid.tsx | ★ | 六路 flex 单行 overflow-x:auto（STRIP_CAMERA_IDS 六路）；格宽~290px(16:9) 带高~195px；复用 CameraCell；默认仅选中框 + 「全部 GT 2D 框」开关（store.gt.showAll2d） |
| M4-3 | utils/canvasDraw.ts | ✎ | drawAnnotationPolylines（L260）options 加 `colors?: string[]`（逐线色，向后兼容：缺省仍单色 #ff00ff L289）；绘制时 colors[i] ?? color |
| M4-4 | media/CameraCell.tsx | ✎ | 加 `annotationColors?: string[]` prop（向后兼容）；透传 drawAnnotationPolylines options.colors；annotationLines 投影链路（L264-269）不变 |
| M4-5 | GtCameraGrid 2D 叠画 | ★ | 逐框 gtBoxEdges→projectPolylineToCamera（复用，近平面0.3+Liang-Barsky）→CameraCell annotationLines+annotationColors（类别色/选中提亮加粗）；全部框~15k 投影/帧 ≪1ms |
| M4-6 | gt/GtFrameLoader.ts | ✎ | 帧级失败处理 F2/F4：loadFrame 网络错误重试1次/损坏0次；逐帧 try/catch→objects=[]+failedFrames 标记+warn；schema 边界防御（objects_3d/box/tracking_info 缺→跳过该对象）；abort 忽略（镜像 isAbortError） |
| M4-7 | 失败 surfacing F3 | ★ | 帧级失败聚合节流 toast「N 帧 GT 加载失败」（同帧不重复、切帧/切版本重置计数，避2Hz连弹）；目录级横幅（M1 F1）；复用 showToast/ToastHost |
| M4-8 | GtAnnotationPage/index.tsx | ✎ | 相机带垫主3D下方左半区；右栏通高不截短；2D 显隐开关联动 |

**M4 关键约束**：
- projection.ts **零改动**（projectPolylineToCamera 只读复用）；gtBoxEdges 新建。
- CameraCell/canvasDraw 小扩展**向后兼容**：普通模式不传 colors → 行为逐像素不变（§5.2）。
- failed 帧**绝不入 isFrameReady**（设计 §4.7 门控一致）；播放照常；点云缺失沿用上一帧/空场景。
- 六路全 PINHOLE rational（设计 v6 实测）；16 段最坏 ≤1.6px。

**验收**：
- [ ] 选中框六路 2D 线框正确（全旋转，与 3D 一致）；全部框模式类别色区分；选中提亮加粗。
- [ ] 六路单行横滚布局（同屏~4路，手动滚动）；格宽/带高符合设计。
- [ ] 普通模式 CameraCell 叠画逐像素不变（向后兼容回归）。
- [ ] 失败处理：无目录/0文件→空态横幅；首次LIST失败→重试横幅；单帧网络失败→重试1次+聚合toast；损坏JSON→0重试+空框+聚合toast；播放不阻塞。
- [ ] gtBoxEdges 单测全绿（旋转序/16段/与3D角点一致）。

**回归**：§5.3 + 普通模式相机叠画 + 播放门控（failed 帧不阻塞）。
**checkpoint**：`gt-m4-done`。

### M5 · 关键帧播放联调 + 性能/失败/context 验收（设计 v7/v8/v12，收敛里程碑）

**目标**：稀疏可播机制 + 进入吸附/退出保留 + 双帧号/倍速/60格帧条 + 点云逐关键帧重载 + GtPcdLoader LRU；性能/内存/context/失败全部量化验收。

**任务**：

| # | 文件 | 动作 | 关键逻辑 |
|---|---|---|---|
| M5-1 | hooks/usePlayback.ts | ✎ | 加 `frameInterval` 入参（普通100/GT500）；interval=frameInterval/speed（L149 逻辑不变）；**其余逐行不变**（设计 §4.7 最小两处之一） |
| M5-2 | ViewerPage isFramePlayable | ✎ | GT 模式追加「是关键帧」谓词：isKeyframe(i) && 有图（L516-529）；复用现有跳过循环；**自适应守卫：跳过上限须 ≥ 派生最大关键帧间隔（kfIndices 相邻差最大值），防稀疏关键帧（间隔>50）被 MAX_SKIPS_PER_TICK=50 截断**（本 clip 间隔5≪50）；末帧后跳过尾部非关键帧→next≥totalFrames 自动停 |
| M5-3 | PlaybackBar.tsx | ✎ | GT 喂 **totalFrames=kfIndices.length（派生，本 clip=60，非写死）**/currentFrame=序数k；onSeek(k)→setCurrentFrameIndex(kfIndices[k])；tooltip（L106-112）GT 双帧号「关键帧k/N·帧n」（N=kfIndices.length）；鱼眼尺零结构改动 |
| M5-4 | timeline/TimelineBar.tsx | ✎ | 帧号文本（L236）GT 感知双帧号；FPS（L53 写死10）GT→**关键帧步率 Hz=1000/frameInterval（本 clip 2Hz，派生非写死）**；倍速档沿用[0.5,1,1.5,3]×基础步率；time-sub「关键帧k/N·帧n·{Hz}·倍速」 |
| M5-5 | 进入/退出 GT | ✎ | 进入暂停+吸附最近关键帧（nearestKeyframe）；退出保留索引（关键帧索引在普通300域合法）；±1步进=序数±1（真实±5） |
| M5-6 | gt/GtPcdLoader.ts | ★ | URL 推导（datasetIndex.frames[kf].pointClouds[id]→buildMemberUrlBySource / 直连 fetchMemberBufferDirect）；PCDLoader.parse→number[]→Float32Array 转换一次缓存；LRU 容量=窗口5；±2预取；版本号ref/cancelled；**单测** |
| M5-7 | engine/Points.ts | ✎ | IData 类型放宽 `position?: number[] \| Float32Array`（color/intensity 同）；Float32BufferAttribute 构造已接受 ArrayLike，运行时零行为变化（§9.2） |
| M5-8 | GtMainView.tsx | ✎ | 接 GtPcdLoader：逐关键帧重载点云（不继承 frozenLidarUrlsRef）；命中零解析直接 points.updateData(Float32Array)；缺失沿用上一帧/空场景；点云就绪不入播放门控 |
| M5-9 | GT 标注版本切换 | ✎ | GtToolbar 版本选择→§4.8 时序：①暂停 ②重LIST新域+kfIndices重算 ③currentFrame重吸附新域最近关键帧(不归零) ④selectedId清空 ⑤JSON LRU清空+版本号bump/PCD+相机LRU保留 ⑥GtBoxLayer全量重建(不做跨版本id diff)；LIST失败回退旧版本+toast |
| M5-10 | 性能/内存验收 | ★ | §7.2–7.4 量化验收（静止0rAF/2Hz帧步<50ms/内存增量~20MB/context峰值2/失败处理） |

**M5 关键约束**：
- 主时钟仍在**真实索引域**（totalFrames=300），稀疏可播 A（设计 v7）；帧条 UI 喂序数域（60格）；**否决稠密序数域 B**（双索引翻译层）。
- useFramePlayer **零改动**（相机下载解码全300帧不变，仅显示降频）；GT JSON 就绪**绝不加入 isFrameReady**。
- 点云逐关键帧重载（框点同帧零错位）；PCD LRU 容量=窗口5，>2步seek回退重载为接受行为（设计 M6）。
- 倍速 speedRef 即时生效不重启循环（usePlayback L94-96）。
- **关键帧域全派生（非写死）**：kfIndices 由 GtFrameAligner 从实际文件清单+时间戳对齐生成；帧条格数=kfIndices.length、序数映射/±1步进/±2预取/切版本重算均基于派生域。设计 §4.8 明示「totalFrames=新关键帧数（未必60）」。「60/间隔5/索引1..296」仅为校验 clip 实测值（单测 fixture），不进逻辑。
- **基础节拍 500ms 为固定观看步率（刻意设计，非缺陷）**：不随关键帧自然间隔自动变；不影响零错位（每步精确显示该关键帧点云+框）。Hz 标签=1000/frameInterval（步率，始终准确）。**保留增强**：如需自然率播放，派生 frameInterval=中位间隔×源帧周期(100ms)，不在本期默认。
- **两处自适应守卫**：① M5-2 跳过上限≥派生最大间隔（防间隔>50 截断）；② M1 nearestKeyframe 偶数间隔等距 tie-break（取较早索引）。

**验收（量化，设计 §8/§9）**：
- [ ] **静止0rAF**：无交互1s后 rAF 计数=0（DevTools Performance/rAF钩子；容忍 damping 尾迹）；GT 主视图无连续循环；播放中仅1个 usePlayback 时钟 rAF。
- [ ] **2Hz播放帧率**：每关键帧步（主视图+三视图+6路2D）渲染<50ms；播放无丢步；6Hz上限复测。
- [ ] **内存峰值**：手动记账（ImageBitmap数×640×360×4 + PCD parsed geometry bytes）+ heap辅助；**GT增量上限~20MB**（估算≈16MB，占相机基线<2%）；PCD项以实测 geometry bytes 校准；切clip/版本往返记账归零（无泄漏）。
- [ ] **context预算**：普通↔GT/切clip往返 WebGL context 峰值=2、不累积。
- [ ] **失败处理**：无目录/0文件/首次LIST失败/损坏JSON 各显正确空态/重试/聚合toast，播放不阻塞。
- [ ] **帧条**：N格均匀序数域（**N=kfIndices.length 派生，本 clip=60**）、双帧号、±1关键帧步进（序数±1）、倍速[0.5,1,1.5,3]×基础步率、进入吸附/退出保留。
- [ ] **自适应**：换不同关键帧数/间隔/位置的 GT（含间隔>50 稀疏、偶数间隔）→ 帧条格数/序数映射/步进/预取/吸附全部正确，播放不截断（§4 M5-2 守卫 + M1 tie-break）。
- [ ] **版本切换**：§4.8 六步时序正确（重吸附不归零/selectedId清空/选择性失效/全量重建）。

**回归**：§5.3 全清单 + 普通模式播放（100ms节拍/300帧域/倍速/门控逐行不变）+ 四视图冒烟 + 切clip/版本内存归零。
**checkpoint**：`gt-m5-done` → **宣布开发收敛**。

---

## 5. 现有功能保护（硬要求④）

### 5.1 零改动清单（物理隔离，git diff 必须为空）

| 模块 | 路径 | 理由 |
|---|---|---|
| 图像缓存播放器 | hooks/useFramePlayer.ts | GT 原样复用（分区LRU/BIMG批量/水位门控/failedFrames）；设计 v7/v8 明确零改动 |
| 多路点云组件 | components/MultiPointCloudViewer.tsx | 普通模式点云；GT 主视图自建引擎（D2），不经此组件 |
| 投影工具 | utils/projection.ts | projectPolylineToCamera/draftBoxEdges 只读复用；gtBoxEdges 新建在 gt/ |
| 点云材质 | engine/PointsMaterial.ts | boxInfo/setUniforms 原样复用（type0/type1 shader） |
| PCD 解析器 | engine/PCDLoader.ts | parse 原样复用（GtPcdLoader 调用） |
| 服务层 | services/api.ts、annotationBosApi.ts、bosDirect.ts | GT 读取复用现有导出，零新端点（§9.1） |
| 派生数据 hooks | useCurrentFrames/useCameraVideo/useFusionProjection | 输出由 ViewerPage 写 store，hook 内部不动 |
| Toast | components/ui/Toast.tsx | showToast/ToastHost 复用 |

> 例外说明：engine/PointCloudEngine.ts（M3 dispose 补 forceContextLoss）与 engine/Points.ts（M5 IData 类型放宽）**不在零改动清单**——前者是设计 D1-A 明确要求的生命周期修正，后者是向后兼容类型放宽（§9.2），二者均不改变普通模式运行时行为。

### 5.2 小扩展清单（向后兼容，普通模式行为逐像素/逐帧不变）

| 模块 | 扩展 | 兼容性保证 |
|---|---|---|
| utils/canvasDraw.ts | drawAnnotationPolylines options 加 `colors?: string[]` | 缺省仍单色 #ff00ff（L289）；普通模式不传 colors → 绘制逻辑不变 |
| media/CameraCell.tsx | 加 `annotationColors?: string[]` prop | 可选 prop，普通模式不传 → annotationLines 链路（L264-269）不变 |
| layout/ViewerLayout.tsx | 加 `forceRightCollapsed?: boolean` | 可选 prop，缺省 false → 现有 focusMode/宽度逻辑不变 |
| sidebar/FileTree.tsx | ResourceTab 扩 'labels' | 新增枚举值，'files'/'topic' 行为不变；普通模式不显 labels tab |
| sidebar/DataSidebar.tsx | 加 labelsPanel/showLabelsTab | 可选 prop，普通模式不传 → 现有 topicListPanel 机制不变 |
| hooks/usePlayback.ts | M5 加 frameInterval 入参 | 缺省 100 → 普通模式节拍逐行不变 |
| engine/Points.ts | IData 放宽 number[]\|Float32Array | 类型层放宽，Float32BufferAttribute 已接受 ArrayLike，运行时零变化 |

### 5.3 路由回归测试清单（设计 §3.2，M1 起每里程碑必过）

- [ ] 独立态 `?src=...&raw=...#/gt` 冷启动 → GT 视图 + 入口帧跳转 frame_sid 生效
- [ ] 嵌入态宿主带 src/raw 进入 → parseEntrySource 正确（无嵌套 clip-viewer 污染）
- [ ] `/`↔`/gt` 往返 → ViewerPage 不卸载（DevTools 实例恒等）、播放缓存/当前帧/左栏状态零丢失
- [ ] GT 态 CameraStage 仍挂载（display:none）、tile video 元素恒等不重建
- [ ] 嵌入态 GT 路由下浏览器刷新 → syncUrlToIframe 恢复 #/gt + search 干净
- [ ] 嵌入态 navigate('/gt') → 宿主 URL 追加 clip-viewer query 但 WujieView 不重建（无闪烁）
- [ ] 鉴权失效 → UnauthenticatedView 覆盖 /gt
- [ ] Space/Q/E/Esc 在 GT 态行为与普通态一致

### 5.4 M0 逐 slice 迁移安全清单（每 slice 迁移后必过）

| slice | 迁移后回归项 |
|---|---|
| frameClock + data | 播放/暂停/seek/倍速/末帧停止/重播；切 clip/版本/profile 索引重载；入口 frame_sid 跳转；scanning/loading 态 |
| camera | 切相机（暂停+追帧重置）；grid/main/quick/point 相机清单；currentFrames 播放/暂停合并；投影融合开关；视频模式降级 |
| pointCloud | 切 lidar；colorMode；totalPoints；播放冻结（frozenLidarUrlsRef 普通模式仍生效）；BOS 直连 objectURL 竞态 |
| annotation | 标注开关；折线增删改；播放锁；感知 tracks；漏检态锁播放 |
| ui | viewMode 四视图切换；沉浸/Esc；左栏宽度/收起；statusSwitch（dataset 入口）；文件预览 modal；clip 切换确认弹窗 |

**M0 合并前额外门禁**：
- [ ] grep 确认共享态无「useState + useEffect 镜像 store」双事实源。
- [ ] React DevTools Profiler：帧时钟每帧变仅帧订阅者重渲染（点云/标注/相机不串扰）。
- [ ] 切 clip → store reset 无残留。
- [ ] 用户明确确认（M0 触及现有架构，风险最高）。

### 5.5 现有功能影响判定（设计 §3.2 落地核对）

| 现有功能 | 保护手段 |
|---|---|
| 四视图 quick/grid/main/point | NormalWorkspace 承接原 workspace IIFE，viewMode 内分支不变；`/` index child 原样 |
| CameraStage 常驻/video 恒等 | 留壳层（非 Outlet child）；display:none = isGt\|\|quick\|\|point；跨路由不卸载 |
| 入口参数 src/raw/frame_sid | HashRouter 只动 hash 不动 search；parseEntrySource 零改动；wujie 冷启动 sync 先还原 search |
| 播放状态/帧域 | usePlayback/useFramePlayer 页面级（store 实例与 ViewerPage 同生命周期）；路由不重置；GT 帧域由 isGt 驱动 |
| Space/Q/E/Esc 热键 | window 监听路由无关；GT 下空格控播放、Q/E 切 clip |
| 左栏 Tab | isGt 覆盖第二 tab 为 Labels；退出自动恢复 Topics |
| 鉴权兜底 | 门禁留 App 层（RouterProvider 之上），覆盖 /gt 与未来新路由 |
| wujie 头部隐藏/MainLayout 尺寸 | isInWujie 判断与路由正交；MainLayout 下沉 ViewerShell 逻辑不变 |

---

## 6. 企业级质量规范（硬要求②）

### 6.1 TypeScript

- 沿用现有 strict 配置（tsconfig.app.json：strict/noImplicitAny/strictNullChecks/noUnusedLocals/noUnusedParameters/verbatimModuleSyntax/erasableSyntaxOnly）。
- **零 `any` 逃逸**：新模块禁止 `any`；外部数据（GT JSON/PCD）边界用 `unknown` + 类型守卫收窄；确需断言处加注释 justification。
- 类型导入用 `import type`（verbatimModuleSyntax 已强制）。
- GT JSON 镜像类型（gtTypes.ts）与实测契约一致（attributes int 0/1，非 bool/string）。

### 6.2 ESLint

- 沿用现有 flat config（js recommended + tseslint recommended + react-hooks flat recommended + react-refresh vite）。
- 新代码零 error；`eslint-disable` 必须带理由注释（现有范式：`// eslint-disable-next-line react-hooks/exhaustive-deps` + 说明）。
- react-hooks 规则：行为引擎 ref 镜像范式（usePlayback onAdvanceRef 等）保留；selector 订阅避免依赖数组陷阱。

### 6.3 命名与模块纪律

- 纯类/纯函数模块（gt/*.ts）：PascalCase 类名 / camelCase 函数；无 React 依赖、无副作用 import。
- 组件：PascalCase .tsx；hook：use 前缀。
- store slice：`{domain}Slice.ts`，state+actions 同置；selector 命名 `select{Domain}{Field}`。
- 常量：UPPER_SNAKE（类别色表/PC_POINT_SIZE 等）；类别中文映射集中 gt/gtColors.ts。
- 单一职责：GtFrameLoader 只管 JSON 加载/缓存/失败；GtPcdLoader 只管 PCD；GtBoxLayer 只管渲染/拾取；不交叉。

### 6.4 边界错误处理（统一范式，设计 §4.9）

- **网络错误**：重试 1 次（F2）；仍败→failedFrames 哨兵 + 空框/上一帧，不阻塞播放。
- **损坏数据**：0 重试；逐帧 try/catch（F4）→objects=[]+标记+console.warn；schema 缺字段边界防御跳过该对象。
- **abort**：版本号 bump/卸载主动中断→忽略不计失败（镜像 isAbortError，范式 ViewerPage L389）。
- **surfacing**：帧级聚合节流 toast（F3）；目录级横幅（F1 区分 empty/error）；复用 showToast（同文案4s去重/同屏≤3）。
- **竞态防护**：版本号 ref + cancelled 标志（范式 GtFrameLoader/useFramePlayer/ViewerPage 索引 effect L334-408）。
- 禁止静默吞错：catch 必须 warn 或 surfacing；禁止空 catch。

### 6.5 dispose 纪律（强制，设计 D1-A/D4）

- **凡 WebGLRenderer.dispose 必配对 forceContextLoss**（PointCloudEngine/AnnotationCanvas/GtThreeView/GtMainView）。
- **共享几何/材质所有权归主引擎**（D4）：GtBoxLayer/三视图 dispose 不碰共享资源；卸载顺序先三视图后主引擎。
- 逐框 Group dispose：移除时 dispose 标签纹理/material（范式 EmObstaclesLayer.disposeObstacleGroup L540，Sprite 只 dispose material/map 不 dispose 共享 geometry）。
- ImageBitmap.close：相机缓存沿用 useFramePlayer 纪律（零改动）；GT 不新增 bitmap 所有权。
- LRU dispose：GtFrameLoader/GtPcdLoader dispose 取消在途 + 清缓存；切 clip/标准化版本全清，切 GT 标注版本选择性失效（§4.8）。
- rAF 清理：usePlayback cancelLoop（卸载/暂停）；GtMainView 按需 requestRender cancel 旧帧。

### 6.6 提交与文档

- 原子提交 + 规范 message（§2.4）；里程碑 checkpoint tag。
- 代码注释：只在逻辑不自明处加（沿用现有中文 JSDoc 范式）；不新增冗余注释/类型注解到未改动代码。
- 本计划与设计文档为基线；实施偏差需回写文档并经用户确认（协议：证据→分析→拍板→固化）。

---

## 7. 测试与验收

### 7.1 单元测试策略（M0 引入 vitest）

**现状**：项目无测试框架（package.json 无 vitest/jest，§9.3）。企业级质量要求纯逻辑模块可单测。

**引入**：`vitest` devDependency + `test` script（`vitest run`）+ 最小配置（复用 vite.config.ts alias，environment=node 用于纯逻辑；不引入 jsdom/testing-library，避免膨胀）。**不影响 app build**（vitest 独立运行）。

**必测模块（纯逻辑，无 React/three 渲染依赖）**：

| 模块 | 测试点 | 里程碑 |
|---|---|---|
| GtFrameAligner | tsNs 精确匹配/序号交叉校验/kfIndices 生成（任意数量/间隔/位置）/nearestKeyframe 吸附（**偶数间隔等距确定性取较早索引，不依赖间隔5奇数假设**）/序数↔真实映射/首尾未覆盖帧排除/稀疏间隔>50 | M1 |
| GtFrameLoader | LRU 容量20淘汰/±2预取窗口/版本号ref竞态/switchVersion选择性失效/failedFrames哨兵/F2网络重试1损坏0/F4逐帧隔离 | M1/M4 |
| GtPcdLoader | LRU容量5/±2预取/number[]→Float32Array转换/命中零解析/cancelled竞态 | M5 |
| gtBoxEdges | 全旋转Rz·Ry·Rx/12棱边拓扑/16段细分/与3D角点一致/中心锚定 | M4 |
| GtBoxLayer 拾取补偿 | pickScale=(lwh+0.3)/lwh 逐轴/世界尺寸=lwh+0.3/轿车vs货运车外扩恒0.15m | M2 |
| store slices | frameClock seek/play/pause 状态机/data reset/gt selectObject 消失自动清空/版本切换重吸附 | M0/M1 |
| usePlayback frameInterval | 普通100/GT500节拍/倍速interval=frameInterval/speed/稀疏跳过循环 | M5 |

**渲染/集成层**（three/WebGL/DOM）不做单测，走手动验收 + DevTools 量化（§7.2–7.4）。

**覆盖标准**：纯逻辑模块分支覆盖 ≥80%（vitest coverage 可选）；关键不变量（零错位/吸附/选择性失效/拾取补偿）必有用例。

### 7.2 性能验收（设计 §8，M5）

| 维度 | 手段 | 通过标准 |
|---|---|---|
| 静止0rAF | DevTools Performance / rAF 钩子计数 | 无交互1s后 rAF=0（容忍 damping 尾迹）；播放中仅1个时钟 rAF |
| 2Hz帧步渲染 | performance.mark/measure 每关键帧步 | 主视图+三视图+6路2D <50ms；无丢步；6Hz上限复测 |
| 2D投影成本 | 计数投影点 | 全部框~15k/帧 ≪1ms；仅选中~1.2k |
| GT框更新 | performance.measure | 25框 id diff ≪1ms |

### 7.3 context 验收（设计 v16/M3，M3 起）

- DevTools WebGL context 计数（或 `renderer.info` + 页面级 context 注册表）。
- 普通 quick/point=1、grid/main=0；GT=2。
- 普通↔GT / 切clip 往返峰值=2、**不累积**（forceContextLoss 生效，无 oldest-eviction）。

### 7.4 内存验收（设计 v8/v12/H1，M5）

- **手动记账为主**：ImageBitmap 数×640×360×4 + PCD parsed geometry bytes（Float32Array.byteLength 实测）+ 标签纹理≤2MB + 三视图 GPU 副本~1.6MB。
- **heap 辅助**：performance.memory.usedJSHeapSize（ImageBitmap 属外部/GPU 内存 heap 漏算，故仅辅助）。
- **GT 增量上限 ~20MB**（估算≈16MB：JSON 0.5MB + PCD 5帧 + 标签≤2MB + 三视图~1.6MB；占相机基线~900MB 的<2%）。
- PCD 项以 M5 实测 geometry bytes 校准（非文件尺寸代理）。
- 切 clip/标准化版本往返记账归零（无泄漏）；切 GT 标注版本选择性失效（JSON 清/PCD+相机留）。

### 7.5 失败处理验收（设计 v17/M4，M4/M5）

| 场景 | 期望 |
|---|---|
| 无 gt/ 目录 / 0 文件 | 空态横幅「该 clip 无 GT 标注数据」+ 返回（不可重试） |
| 首次进入 LIST 失败 | 「GT 目录加载失败」+ 重试按钮（不误报无数据） |
| 版本切换 LIST 失败 | 回退旧版本 + toast |
| 单帧 JSON 网络失败 | 自动重试1次；仍败→failedFrames+空框/上一帧+聚合toast；播放不阻塞 |
| JSON 损坏/schema 缺字段 | 0重试；逐帧try/catch→objects=[]+标记+warn+聚合toast；缺字段跳过该对象 |

---

## 8. 风险与回滚

### 8.1 风险表

| 风险 | 等级 | 缓解 | 触发应对 |
|---|---|---|---|
| R1 坐标/旋转序偏差 | 中 | M1 高 roll 样本目视终验（设计已实证 yaw/单位变换） | 挂 GtFrameTransform 兜底钩子，不静默改约定；回写设计经用户确认 |
| R2 M0 状态迁移破坏现有功能 | 高 | 逐 slice 渐进 + §5.4 回归 + 零改动清单 + 用户合并确认 | 单 slice 回滚（git revert 该 slice 提交）；里程碑分支隔离 |
| R3 BOS GT 目录发现 | 中 | 复用 fetchTree 后端代理（§9.1，零 STS LIST）；M1 实测 bos: clip | 若 tree 未含 gt/ 子树→评估后端 tree 递归深度；必要时 bosRequest GET 探测已知路径（不新增端点） |
| R4 context 累积/泄漏 | 中 | D1-A forceContextLoss 全覆盖 + D4 所有权 + §7.3 计数验收 | 定位未配对 dispose；卸载顺序修正 |
| R5 内存超预算 | 中 | PCD LRU 容量=窗口5 + 手动记账 + §7.4 | 以实测 geometry bytes 校准；超~20MB 则缩容/查泄漏 |
| R6 播放门控死锁 | 中 | GT/PCD 就绪绝不入 isFrameReady；failed 帧不阻塞 | 镜像 topic 门控兜底经验；strictWait 恢复门槛末尾放行 |
| R7 wujie sync 时序 | 低 | 沿用 sync=true（B1）+ §5.3 刷新回归 | 依赖 wujie 内部时序，回归测试兜底 |
| R8 2fps 顿挫 | 低 | 用户已确认接受（设计 R3） | 平滑预览（10fps+插值）为保留项，不在本期 |

### 8.2 git checkpoint 与回滚策略

- 每里程碑验收通过打 `gt-m{N}-done` tag（回滚锚点）。
- **里程碑内回滚**：原子提交 → `git revert <commit>`（单任务级）。
- **里程碑级回滚**：`git reset --hard gt-m{N-1}-done`（丢弃当前里程碑分支，主干不受影响）。
- **M0 特殊**：逐 slice 提交，单 slice 出问题 revert 该 slice，不必整里程碑回滚。
- 零改动模块任何里程碑 git diff 非空 → 立即停止、审查、回滚该改动。
- 主干始终可发布：里程碑分支未过门禁不合并。

### 8.3 保留项（不在本期，避免过度设计）

- 平滑预览（10fps+线性插值，ID重合率94%可行）。
- 自然率播放（frameInterval=中位关键帧间隔×源帧周期，替代固定 500ms 观看步率；本期默认固定步率）。
- 选中后自动滚到首个含框相机（需逐路可见性判定）。
- PCD LRU 放大容量改善远距 scrub。
- 自适应细分（像素阈值0.5px，更强畸变 clip）。
- 跨壳层往返耐久态提升 store（E1 接受重建）。
- 三视图手动 zoom/pan（升级 3 独立 renderer）。

---

## 9. 实施澄清（代码实证对设计措辞的修正）

> 以下 4 处为编写计划时核实源码发现的「设计措辞 vs 代码现实」差异，均给出证据与落地方案。**不改变任何拍板结论**，属实施层修正；若用户认为需回写设计文档，批准后执行。

### 9.1 BOS GT 目录发现：设计「STS LIST」→ 复用 fetchTree 后端代理

- **设计措辞**：§4.1「BOS 源 STS LIST `{clip_path}/gt/three_d_fusion/` 前缀」；§2「STS 整目录权限覆盖 gt/」。
- **代码实证**：[annotationBosApi.ts](../cloud_viewer/src/services/annotationBosApi.ts#L201-L203) 注释明示「STS 凭证无桶级 LIST 权限」；bosRequest 仅 GET/PUT/DELETE（L188）；列举走后端代理 bosSyncArchive（L208，但该端点会删除孤儿，**不可用于纯列举**）。
- **落地方案**：GT 目录发现复用 [fetchTree(clipRoot)](../cloud_viewer/src/services/api.ts#L550)（GET /clips/tree 后端代理，[buildFileUrl](../cloud_viewer/src/services/api.ts#L562) 注释证实支持「本地绝对路径 或 bos:/bucket/key」）。ViewerPage 已加载 treeRoots（L260-281），GtFrameLoader.discoverVersions 遍历 `gt/three_d_fusion/{date}/` 子树即得文件清单，**零额外请求、零新端点、零 Java 改动**。JSON 读取：本地→buildFileUrl；BOS→bosRequest GET（STS 直连，保留设计「STS 直连读取」意图）。
- **影响**：设计「后端零改动」结论成立；「STS LIST」措辞修正为「后端 tree 代理列举 + STS 直连读取」。M1 实测 bos: clip 验证 tree 含 gt/ 子树（R3）。

### 9.2 PCD 缓存 Float32Array：IData 类型放宽

- **设计措辞**：v12/M5「LRU 存解析后 {position,intensity} Float32Array（命中零解析直接 updateData）」。
- **代码实证**：[PCDLoader.parse](../cloud_viewer/src/engine/PCDLoader.ts#L97-L101) 返回 `{position:number[], color:number[], intensity:number[]}`（普通数组）；[Points.updateData](../cloud_viewer/src/engine/Points.ts#L13-L17) 入参 `IData{position?:number[]...}`；Float32 转换在 updateData 内（L57 `new Float32BufferAttribute(position,3)`）。
- **落地方案**：GtPcdLoader 解析后一次性 number[]→Float32Array 转换并缓存；命中直接喂 updateData。需将 IData 类型放宽为 `number[] | Float32Array`（Float32BufferAttribute 构造已接受 ArrayLike<number>，attr.copy 兼容 TypedArray，**运行时零行为变化**，普通模式 number[] 路径不变）。
- **影响**：Points.ts 类型层小改（非零改动模块）；向后兼容；满足设计「命中零解析」。

### 9.3 测试基建：项目无测试框架 → M0 引入 vitest

- **代码实证**：package.json 无 vitest/jest/testing-library；scripts 仅 dev/build/lint/preview。
- **落地方案**：M0 引入 vitest（devDep）+ test script + 最小配置（node environment，纯逻辑单测）；不引入 jsdom/testing-library（避免膨胀，渲染层走手动验收）。
- **影响**：新增 devDependency，不影响 app build；满足企业级质量「纯逻辑模块单测」。

### 9.4 zustand 未安装 → M0 新增

- **代码实证**：package.json dependencies 无 zustand（react-router-dom@7.18.2 已装未启用）。
- **落地方案**：M0 加 `zustand@^5`（React 19 兼容，设计 v15 指定 v5）。
- **影响**：新增 dependency；路由库已存在无需新增。

---

## 10. 审批清单（用户拍板项）

请用户审批以下事项，批准后进入 M0：

1. **总体计划**：§1–§8 的流程/架构/里程碑分解/回归保护/质量规范/验收/风险是否认可？
2. **实施澄清 §9**：4 处代码实证修正（BOS tree 代理列举 / IData Float32Array 放宽 / vitest 引入 / zustand 新增）是否认可？是否需回写设计文档？
3. **计划级细化 §3.1**：新增 GtMainView.tsx（主引擎生命周期独立）与 store/slices/* 分文件，是否认可？
4. **测试基建 §7.1**：M0 引入 vitest（纯逻辑单测，不引入 jsdom/testing-library），是否认可？
5. **里程碑审批节奏 §2.2**：每里程碑边界用户确认 + M0 合并前确认 + M1 坐标终验 + M5 收敛，是否认可？
6. **开发启动**：明确批准「进入 M0 编码」。

> 协议：证据 → 分析 → 用户拍板 → 固化。本计划获批后即为开发基线；实施偏差需回写并经用户确认。
