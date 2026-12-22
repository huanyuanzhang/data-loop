# 空格键全局播放/暂停 实施计划

## 一、背景与目标

- 需求：用户按 **空格** 即可控制视频播放/暂停，不必先点中播放按钮。
- 现状核实（确认用户说法）：播放按钮是原生 `<button>`（TimelinePlayButton.tsx:56-65），浏览器默认「按钮聚焦时按空格→触发点击」；全项目**无任何全局空格监听**。所以确实只有播放按钮聚焦时空格才生效——这是浏览器原生行为，非项目代码，且任何聚焦按钮都会响应空格（触发它自己的点击）。
- 目标：空格在**所有视图（quick/main/grid/point）× 普通/沉浸两种模式**下都能播放/暂停。
- 单一真相源：`playback.isPlaying`（usePlayback.ts）；视频经 useVideoSync.ts 被动跟随。统一调用 `handleTogglePlay`（index.tsx:621-642）即可一致驱动帧引擎+视频，且它内部已自带「标注锁/起播中」守卫。

### 架构决策：全局监听为何合适（边界精准而非过度，用户已确认）

针对「全局空格监听是否合适、边界是否太过」的深度分析，结论：**在本应用全局监听安全且务实，守卫链是精准最小集而非过度堆砌**。依据（代码核实）：

1. 本应用禁止文档滚动（global.css:58 `overflow: hidden /* 单页应用，禁止滚动 */`）→「全局空格抢页面滚动」的最大顾虑不存在；preventDefault 不破坏任何现有滚动。
2. 全 src 仅 2 处 tabIndex（倍速 listbox -1、FrameTimeModal 滚动 div 0 且在 dialog 内）→ 可聚焦元素极少，多数点击后焦点留 body；body 焦点时空格现在本来就什么都不做，改成播放不剥夺任何现有行为。
3. 当前空格真实原生行为只有 4 类：聚焦 button→click、聚焦 input→打字/勾选、倍速下拉→开合/提交、FrameTimeModal 滚动 div→滚动。下文 5 层守卫恰好一一对应这 4 类冲突 + 系统快捷键/长按/IME 卫生项，无一条多余。
4. 已有 Q/E 全局热键先例（useClipSwitchHotkeys.ts），架构一致。

备选「局部·播放器表面监听」（挂 .viz-workspace + tabIndex，边界由 DOM 范围天然收窄、守卫缩到 4 层）已评估：边界更天然，但需管理播放器焦点、加载后立刻按空格不生效、有布局侵入。用户权衡后选定**保持全局监听**。

## 二、防误触设计：从场景推导规则（边界方案 A，用户已选定）

核心原则：**保留控件原生语义**。空格在按钮/输入框等控件上有原生含义（激活/打字/勾选），全局监听必须豁免这些控件，只在「中性表面」才播放。这样既防误触，又天然避免「全局切换 + 原生 button keyup click」的双切换抵消，还保住无障碍。

### 2.1 不该播放的场景 → 守卫规则

| 场景 | 用户真实意图 | 守卫规则 |
|------|-------------|---------|
| 焦点在按钮/链接/summary/ARIA widget 上 | 激活该控件 | 目标命中交互元素选择器 → 豁免（保留原生空格激活） |
| 焦点在文本框/textarea/select/contentEditable | 打字/选词 | 同上豁免（空格归输入） |
| 焦点在 checkbox/radio/color/file 等 input | 勾选/打开 | 同上豁免（空格有原生语义） |
| 弹窗/下拉开着（确认框、倍速 listbox、文件预览） | 操作浮层 | 存在 role=dialog/alertdialog/listbox/menu → 豁免（不含 role=alert，Toast 不阻塞） |
| Cmd+Space / Ctrl+Space / Alt+Shift+Space | 系统/输入法快捷键 | 带任何修饰键 → 豁免，绝不劫持 |
| 按住空格不放 | 手搭键盘 | e.repeat → 豁免，一次按下只切换一次 |
| 中文输入法组合中 | 拼音选词 | isComposing / keyCode 229 → 豁免 |

### 2.2 该播放的场景（容易误杀的，重点保护）

| 场景 | 为什么该播放 | 设计要点 |
|------|-------------|---------|
| 焦点在画面/视频/点云/空白中性区 | 无其他语义，即播放意图 | 视频容器/video/canvas、CameraStage tile、AnnotationCanvas 均无 tabIndex/role，点击后焦点留 body → 守卫全过即播放 |
| 焦点在播放按钮自身 | 原生空格 click 已切换 | 全局豁免该按钮（守卫④），只让原生 keyup click 触发**一次**，无双切换 |
| 拖完帧滑块后按空格 | range 无空格原生语义 | input[type=range] 视为中性（与 Q/E 排除 range 同理）→ 允许播放 |
| 倍速下拉触发器/列表聚焦 | 操作倍速 | 触发器是 button（守卫④豁免）、打开后 ul[role=listbox]（守卫④+⑤豁免），其容器 onKeyDown 照常开合/提交，零冲突 |

### 2.3 判定流程（守卫链，按成本从低到高短路）

1. 物理键是空格吗？（e.code==='Space'，免疫布局）否 → 结束
2. 带修饰键吗？是 → 结束（绝不劫持系统快捷键）
3. 长按重复 / IME 组合中？是 → 结束
4. 目标是交互元素（含 ARIA widget / contentEditable，range 除外）？是 → 结束（保留原生语义）
5. 有打开的弹窗/下拉？是 → 结束
6. **全部通过 = 中性表面上的播放意图** → preventDefault（防页面滚动）+ 执行播放动作

## 三、行为规格

- 动作完全镜像播放按钮 handleClick（TimelinePlayButton.tsx:46-53）：结束态（未播放且停末帧）→ 重播回第一帧（不自动起播）；其余 → handleTogglePlay（播放/暂停）。
- 只监听 keydown、不碰 keyup：原生 button 的 Space keyup→click 不受影响，无二次切换。
- 无需额外 busy/disabled 守卫：播放按钮恒不禁用（buffering={false}），handleTogglePlay 自带标注锁与 isStarting 自守卫，与按钮完全等价；标注锁定态空格静默无效（与按钮一致）。
- 反馈：**不发 Toast**（播放状态视觉上自明：画面动/按钮图标翻转），区别于切 clip 需确认。
- 可发现性：播放按钮 title 追加「（Space）」；沉浸胶囊追加「Space 播放/暂停」hint（与 Q/E 互补）。

## 四、代码改动（4 处，业务零侵入）

1. **新增 `cloud_viewer/src/hooks/useSpacePlayHotkeys.ts`**：镜像 useClipSwitchHotkeys.ts 结构。window keydown 挂载一次；ref 桥接用**无依赖 useEffect 同步**（规避 react-hooks/refs，勿渲染期写 ref）。封装第二节守卫链 + `isInteractive`（`t.isContentEditable || t.closest(SELECTOR)`，SELECTOR 覆盖 button/a[href]/input/select/textarea/summary/[contenteditable]/ARIA widget roles；input[type=range] 提前返回 false）+ 动作 `e.preventDefault(); ctxRef.current.onAction()`。
2. **`pages/ViewerPage/index.tsx`**：L1160 handleReplay 之后新增 `handleSpacePlay = useCallback(() => { if (!playback.isPlaying && timelineEnded) handleReplay(); else handleTogglePlay() }, [playback.isPlaying, timelineEnded, handleReplay, handleTogglePlay])`，并 `useSpacePlayHotkeys({ onAction: handleSpacePlay })`（hook 无条件调用，顺序稳定）。其余零改动。
3. **`components/timeline/TimelinePlayButton.tsx`**（L45/61-62）：拆 label 与 title——`aria-label={label}` 保持干净，`title={buffering ? label : `${label}（Space）`}`。
4. **`components/toolbar/FocusToolbar.tsx`**（L55 后）：追加 `<span className="focus-toolbar-hint"><kbd>Space</kbd> 播放/暂停</span>`。**CSS 无需改动**：global.css L766-773 .focus-toolbar-hint 自带 border-left 分隔线，pill inline-flex gap:5px，自然形成「工具栏 | Q/E 切换 Clip | Space 播放/暂停」（顺带把 L765 注释补上 Space）。

复用而非新建：handleTogglePlay/handleReplay/timelineEnded（index.tsx）、showToast 不需要、守卫范式与 ref 桥接先例（useClipSwitchHotkeys.ts）。

## 五、验证

- 命令：`npx tsc -b`、`npm run lint`（新代码零告警）、`npm run dev`（build = tsc -b && vite build）。
- 手动清单（该播放/不该播放/回归 三组）：
  - 该播放：四视图 × 普通/沉浸，点画面后空格播放/暂停且页面不滚动；拖完帧滑块按空格播放；聚焦播放按钮空格只切换一次；末帧空格回第一帧。
  - 不该播放：聚焦最大化/其他按钮空格激活该按钮而非播放；各输入框打字、checkbox 勾选不受影响；倍速下拉空格开合/提交正常；弹窗/下拉开着空格屏蔽；Cmd+Space 正常；长按只切换一次；标注锁定态空格静默无效。
  - 回归：Q/E 切 clip、WASD 相机、方向键标注、Esc 退沉浸、←/→ 按钮、倍速菜单均不受影响；hover 播放按钮 title 与沉浸 pill 提示正确。