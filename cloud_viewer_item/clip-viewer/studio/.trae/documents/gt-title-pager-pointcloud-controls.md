# GT title 条优化（优化1 布局 + 优化2 点云着色/雷达选择 · 含深度评估）

## Context

上一阶段「播放条 UI 优化」已实施验收、**尚未提交**（等用户确认，本阶段不混提）。本阶段两项：

- **优化1**：① GT 页中间模块 title 条调大一点点；② 右侧 Pager 移到「GT 标注」文字右侧（左组），中间加竖线（样式同现有 `.gt-title-sep`）；沉浸按钮位置不变（右组尾）。
- **优化2**：GT title 条加「点云相机选择」+「着色下拉」，参考主页面点云模块。**用户已拍板**：
  - 「点云相机选择」= 主页面点云模块 title 下的**雷达选择多选下拉**（勾选显示哪几路 lidar 点云）；
  - 实现方式 = **抽共享组件**（主页面 PointCloudHeader 两个下拉抽出，主页面与 GT 共用，同上一阶段复用 Pager 范式）。

## 最终布局（GtToolbar 单行）

```
[←返回] GT标注 │ [←][ k/N ][→]        [标注版本▾][高度着色▾][雷达▾][GT框][标签][全部2D] │ [⛶沉浸]
└─ 左组：返回 + 标题 + 竖线 + Pager     └─ 右组（margin-left:auto）：下拉聚拢 → 显隐开关 → 竖线 → 沉浸
```

- 左组竖线复用 `.gt-title-sep`（1×16px）；Pager 组件本体与紧凑 CSS（`.gt-title .pager/.frame/.btn.small`）不变，仅换位置。
- 右组保留原有竖线在沉浸左侧（原「开关组 │ Pager+沉浸」→ Pager 移走后竖线仍分隔开关组与沉浸）。
- title 调大：`.gt-title { font-size: 14px; padding: 8px 14px }`（基类 `.panel-title` 13px/7px，global.css L1955-1968）→ 标题文字 13→14px、条高 +2px，作用域限定 GT，不影响其他面板。
- 新下拉紧凑化（`.gt-title` 作用域覆盖，主页面不受影响）：trigger 字号 12px/500 对齐版本 select；雷达 trigger 取消主页面 `min-width:150px`（global.css L2297-2300）改自然宽度，防 title 溢出。

## 优化2 深度评估（用户重点关注）

### 开发难度：低-中（核心结论：引擎接线几乎现成）

| 控件 | 现状 | 需新增 |
|---|---|---|
| 雷达多选 | **GT 引擎路径已完全接线**：GtMainView Effect 2 订阅 `selectedLidarIds`（L62），逐 lidar 复用 Points / updateData / 移除释放 / ±2 预取（L186-240）。今天只是 GT 没有 UI 触发它 | 仅 UI：下拉调 `store.toggleLidar`（与主页面同一 action，pointCloudSlice L42-51）。**零新引擎逻辑** |
| 着色单选 | GtMainView 初始化写死 HEIGHT（L75），**未订阅 colorMode** | 窄 selector + 3 行 effect 调 `engine.setColorMode`（现成公开方法 PointCloudEngine L293-296；范式同 MultiPointCloudViewer Effect 3 L195-197） |
| UI 本体 | PointCloudHeader 内两个下拉各自包含（open state + ref + 外部点击监听），纯 props 无 context 依赖（PointCloudPanel L126-302） | 机械抽成两个共享组件 |

着色安全性已核实：`PointsMaterial.setUniforms` 按键合并（L381+），`setColorMode` 只改 colorMode uniform，**不触碰 boxInfo** → GT 选中框内点染色（applyFilterUniform）不受影响；高度/强度范围逐帧加载时已更新（GtMainView L222-223），切着色无需重算。

### 影响范围

1. GT title 条：布局重组 + 2 新控件（本需求主体）。
2. GT 主 3D：着色响应（新 effect）。**三视图与主 3D 共享同一引擎材质**（gtMainBridge，D4）→ 切着色三视图点云同步变色，属预期一致行为（非 bug，验收时确认）。
3. 主页面 PointCloudHeader：机械重构（行为/样式不变），需浏览器回归。
4. 跨路由状态：store 共享（ViewerShell pathless 常驻，App.tsx L144-152），着色/雷达选择 GT↔普通态互通（雷达今天已如此），返回普通态保留选择。
5. 壳层联动（既有设计，非新增）：ViewerPage 的 useLidarUrls/直连 effect 也订阅 selectedLidarIds（L818-879），GT 切雷达会同步刷新普通视图 PCD URL 清单——无害，保证返回普通态数据新鲜。

### bug 风险点与对策

| 风险 | 等级 | 对策 |
|---|---|---|
| 主页面 header 抽取回归 | 低 | 逐行机械搬移（state/handler/JSX 原样），props 签名不变 → PointView 零改动；浏览器回归两下拉全交互 |
| 着色 effect 挂载时序 | 低 | effect 声明置于 Effect 1（建引擎）之后：mount 先建引擎再应用 store 值，覆盖「普通态已选强度再进 GT」场景 |
| title 条溢出（.panel-title 子项 nowrap+不收缩） | 中 | 雷达 trigger 去 150px min-width（GT 作用域）；1280/1440 宽度浏览器实测 |
| 雷达全不选 | 低 | GtMainView 已处理空集（清 Points + 重置 fit，L201-205），与主页面行为一致（主页面亦允许全不选） |
| 播放中切雷达/着色 | 低 | GT loader 逐帧重载不冻结（M5-8 设计）；着色纯 uniform 与播放零耦合；壳层冻结逻辑不动 |
| 下拉菜单遮挡 | 低 | 复用 .side-select-menu（z-50 absolute，向下浮出进入卡内），无新样式 |

### 改动量：中-小（约 6 文件，净增 ~100 行，无 store/引擎/ViewerPage 改动）

## 改动清单（代码根 cloud_viewer/src）

1. **新建 `components/PointCloudDropdowns.tsx`**（~150 行，全部搬移自 PointCloudPanel，非新逻辑）：
   - `ColorModeDropdown({ colorMode, onChange })`：单选下拉（CheckCircle2 图标），JSX 搬自 L198-240 交互分支；`COLOR_MODE_OPTIONS`/`COLOR_MODE_LABEL` 随迁（单一事实源）。
   - `LidarSelectDropdown({ lidars, selectedLidarIds, onToggle })`：多选下拉（SquareCheck/Square，勾选不关菜单），收起文案「首路 +N」派生逻辑搬自 L178-188，JSX 搬自 L251-300（不含前导「·」）。
   - 各自保留 open state + ref + document mousedown 外部关闭 + useCallback 函数式 setState（原范式）。
2. **`pages/ViewerPage/components/pointcloud/PointCloudPanel.tsx`**（~-105/+15，机械重构）：PointCloudHeader 删两下拉的 state/ref/effect/handler/内联 JSX，换用共享组件；保留 hasData 门控、interactiveColor 静态文字兜底、「·」分隔、图例、标注开关、ClipSourceMeta、statusSwitch；从共享文件 import COLOR_MODE_LABEL。props 签名不变。
3. **`pages/GtAnnotationPage/components/GtToolbar.tsx`**（核心，~+30/-10）：
   - 左组：GtBackButton + 「GT 标注」span + `.gt-title-sep` + Pager（从右组移入，回调仍经 engines.gtPlayback）。
   - 右组：版本 select + `ColorModeDropdown`（恒可交互）+ `LidarSelectDropdown`（lidars.length>0 才渲染，镜像主页面）+ 3 显隐 toggle + sep + FocusModeButton。
   - 新窄 selector：`colorMode`/`setColorMode`/`selectedLidarIds`/`toggleLidar`/`datasetIndex`（lidars 渲染期派生 `datasetIndex?.lidars ?? []`，同 PointView L83 范式）。
4. **`pages/GtAnnotationPage/components/GtMainView.tsx`**（+6）：`colorMode` 窄 selector + Effect 1 之后新增 `useEffect(() => { engineRef.current?.setColorMode(colorMode) }, [colorMode])`；引擎初始化 HEIGHT 不动（mount effect 顺序覆盖）。
5. **`styles/annotation.css`**（+~12）：`.gt-title` 加 font-size 14px / padding 8px 14px；`.gt-title .pc-color-mode-trigger { font-size:12px; font-weight:500 }`；`.gt-title .pc-lidar-mode .pc-color-mode-trigger { min-width:0 }`。

**零改动清单**（diff 必须空）：store/slices/*、engine/*、MultiPointCloudViewer、GtPcdLoader、useLidarUrls、ViewerPage/index.tsx、ViewerLayout、FrameToolbar、TimelineBar、PointView、GtCameraGrid/GtThreeViewPanel/GtPropertyCard、global.css。

## 验证

1. 门禁（cwd=cloud_viewer）：`npm run build` ✅ / `npm run lint`（基线 131 零新增）/ `npm run test`（107 全绿）。
2. 浏览器（dev localhost:5182 常驻勿重启，headless CDP 9224 探针范式，等 gtStatus ready 再操作）：
   - **普通态回归**：点云模块 header 两下拉行为如前（单选回写/多选连续勾选不关菜单/外部点击关闭/悬停箭头/图例/标注开关）；四视图与头部 toolbar 不变。
   - **GT 布局**：title = [←返回] GT标注 │ [←][k/N][→] … [标注版本▾][着色▾][雷达▾][GT框][标签][全部2D] │ [沉浸]；标题 14px、条高 +2px；1280/1440 无溢出。
   - **着色**：GT 主 3D 高度↔强度即时切换；三视图同步；选中物体后切着色框内点染色保持；返回普通态着色选择保留。
   - **雷达**：勾选/取消 → 主 3D 当前帧增删对应点云；全不选空场景不崩、重勾恢复 + fitCamera；播放中切雷达帧供给正常；返回普通态选择保留。
   - **上一阶段功能回归**：Pager 序数步进/首末禁用、返回保留帧索引、沉浸按钮 + Esc。
3. 原子提交（**等用户确认**）：上一阶段播放条优化与本阶段分开提交，不混。本阶段拟 `feat(gt): title 条调大 + Pager 移左 + 点云着色/雷达选择控件（抽共享下拉）`。

## 验收结果（2026-12-01，headless CDP 9224 探针 /tmp/gt-accept-{lib,normal,gt}.mjs）

- **全部通过**：方案B 箭头常显（opacity 1 无需 hover / 展开 180°）；普通态两下拉回归；GT 布局 14px/8px 14px/39px、1280/1440 零溢出；着色即时切换 + 选中框染色保持；雷达增删/空场景/重勾 fit/播放中切换；Pager 步进/首末禁用；沉浸+Esc；返回保留帧/着色/雷达；门禁 build/lint 131/test 107 全绿。截图 /tmp/gt-accept-*.png。
- **修复（并入本阶段）**：GtToolbar render 期解构 `gtPlayback` 违反 store「调用时读最新句柄」契约 → GT 域加载后 Pager 点击 no-op（stale closure，上一阶段遗留写法）。改 `engines.gtPlayback?.xxx` 调用时读，复测通过。
- **范围外预存缺陷（未修，待用户决定）**：GT 选中后三视图纯黑。证据：canvas 尺寸正常 / WebGL2 context 存活（11 个无 lost）/ 点云在共享场景 / 选中·resize·切帧·onPointsReady 触发器均 firing → GtThreeViewPanel 渲染路径静默失败。零改动文件，GtMainView diff 仅 colorMode 接线（因果排除）。
- **提交状态**：用户决定暂不提交（自行复查页面/截图后再定）。拟 msg 追加「箭头常显」与 stale handle 修复说明。