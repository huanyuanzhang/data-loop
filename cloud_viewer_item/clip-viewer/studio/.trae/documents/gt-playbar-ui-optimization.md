# GT 标注页播放条 UI 优化（优化1 + 优化2 · 修订版）

## Context

GT 标注页中央三块：头部 FrameToolbar（返回 + Pager + 沉浸）、中间展示区（顶部 GtToolbar title 条）、底部帧播放条（TimelineBar 内嵌 PlaybackBar 鱼眼尺 + 「标签帧」条）。用户要求：

- **优化1**：底部「标签帧条」（`.tag-track-wrap`，marker 早已注释、实际为空）隐藏但**代码保留**；播放条区域整体降高。适用所有模式。
- **优化2**：GT 态去掉头部 FrameToolbar 整行，其功能搬进 GtToolbar title 条；删掉 title 右侧「对象 xx」「关键帧 k/N」两个计数。底部播放条保留不动。

**用户修正（必须遵守）**：title 右侧**不要新造播放控制组**（播放/暂停钮、倍速下拉一律不加），换成**当前头部现有 Pager 的原样效果**：`[←] [加粗数字 k / N] [→]`（FrameToolbar.Pager，showPlay=false 无播放钮，数字=序数+1/关键帧总数）。沉浸按钮**保留，放 Pager 右侧**（用户已拍板）。

## 最终布局（GtToolbar 单行）

```
[← 返回] GT 标注              [标注版本▾][GT框✓][标签✓][全部2D✓] │ [←][ k / N ][→] [⛶沉浸]
└─ 左缘导航                   └─ 原有视图控制（margin-left:auto）  └─ 现有 Pager 原样 + 沉浸
```

- Pager 复用 `FrameToolbar.Pager` 组件本体（←/→ 文本箭头钮 + `.frame` 大字 b/小字 span），行为与当前头部逐像素一致：首/末序数禁用对应方向，±1=序数±1（真实±5）。
- 不放帧号以外的文本（底部条已有「关键帧 k/N · 帧 n」双帧号）；不加播放/暂停/倍速。
- 沉浸态：头部整块隐藏后，退出靠 title 条沉浸按钮或 Esc（现有 window 监听），无死角。

## 改动清单（代码根 cloud_viewer/src）

### 优化1（2 处 CSS，JSX 零改动）
1. `styles/global.css`
   - `.tag-track-wrap`（~L1064）加 `display:none`（TimelineBar.tsx L263-279 JSX 代码保留）。
   - `.timeline`（L979）`height:112px → 64px`（内容 = 36px plain 尺 + 18px padding + 2px 边框 ≈ 56px，左栏 playbox 36px 圆钮 + 两行文本放得下）。

### 优化2
2. `store/viewerStore.ts`：`ViewerEngines`（L33-40）加可选槽位 `gtPlayback?: { togglePlay: () => void; seekOrdinal: (ordinal: number) => void } | null`（非响应式引擎句柄，符合既有 engines 范式）。
3. `pages/ViewerPage/index.tsx`：
   - `registerEngines`（L968 附近）追加 `gtPlayback: { togglePlay: handleTogglePlay, seekOrdinal: handleGtSeek }`。
   - `frameToolbar` 组装（L1170-1213）：GT 分支改返回 `null`（删 GT 子树 GtBackButton+Pager；普通分支原样保留）。
4. `pages/ViewerPage/layout/ViewerLayout.tsx`（L177-181）：toolbar 块条件渲染 `{frameToolbar != null && (…)}`，GT 传 null 时整块（含沉浸态 FocusToolbar 空胶囊）不渲染、不留空白。
5. `pages/GtAnnotationPage/components/GtToolbar.tsx`（核心）：
   - 删 `objectCount/ordinal/kfTotal` 三 props 及两个 `.gt-count` span（L91-94）。
   - 左缘加 `FrameToolbar.GtBackButton`（import 复用），onClick = `useNavigate('/')`（已核实 handleExitGt 仅 navigate）。
   - 右组尾追加：`FrameToolbar.Pager`（currentFrame=序数、totalFrames=kfIndices.length、isPlaying、onTogglePlay/onSeek 经 `useViewerEngines().gtPlayback`）+ `FrameToolbar.FocusModeButton`（active/onToggle 读 store.ui.focusMode/toggleFocus），开关组与 Pager 间插 `.gt-title-sep` 分隔线。
   - 序数/总数由 selector 派生：`gtDomain.kfIndices` + `currentFrameIndex` → `ordinal = kfIndices.indexOf(currentFrameIndex)`（与 VP L1155 同式，Math.max(0,…)）、`total = kfIndices.length`；domain 未就绪时 Pager totalFrames=0 自然禁用。
   - **播放/步进必须经 engines.gtPlayback 复用 VP 包装回调**（已核实 frameClock.toggle/seek 绕过次相机编排 startSecondaryPlaybackMulti、播放锁、末帧重播；Pager 的 onTogglePlay 虽 showPlay=false 不渲染仍按契约传真实回调）。
6. `pages/GtAnnotationPage/index.tsx`（L47-54）：GtToolbar 只传 `versions/version/onSwitchVersion`。
7. `styles/annotation.css`：删 `.gt-count`（L2639-2645）；新增 `.gt-title-sep`（1×16px 分隔线）；`.gt-title` 作用域内紧凑化 Pager（`.gt-title .pager .btn.small` 高 20px 对齐 `.gt-toggle`、`.frame` 字号微调），**不影响普通头部 .pager**。

**不动**：FrameToolbar 组件本体（GtBackButton/Pager/FocusModeButton 保留复用）；TimelineBar/PlaybackBar 结构与 GT 序数域喂数；SpeedDropdown 不导出不搬移；普通模式头部 toolbar；零改动清单模块。

## 风险与对策

- **播放语义**：经 engines.gtPlayback 复用 VP 回调，与底部播放条行为逐帧一致（含次相机/播放锁）。
- **普通模式回归**：engines 仅加可选字段、VL 条件渲染对非 null 无影响、Pager 紧凑 CSS 限定 `.gt-title` 作用域；`.timeline` 降高与标签帧隐藏全局生效（需求适用所有模式，标签帧当前为空无功能损失）。
- **步进边界**：Pager 自带 canPrev/canNext 禁用；domain=null 时 totalFrames=0 全禁用。

## 验证

1. 门禁（cwd=cloud_viewer）：`npm run build`、`npm run lint`（基线 131 零新增）、`npm run test`（107 全绿）。
2. 浏览器（dev localhost:5182 已常驻勿重启，headless CDP 9224 范式）：
   - 普通态：底部条 64px、标签帧不可见、头部 toolbar 与四视图行为不变。
   - GT 态：头部整行消失；title 条 = 返回 + 版本/开关 + [←][k/N][→] + 沉浸；两个计数消失；无播放/暂停/倍速钮；展示区高度增加。
   - 功能：Pager ←/→ 序数 ±1（真实 ±5）且暂停、首末禁用；数字与底部条「关键帧 k/N」同步；返回回普通视图保留帧索引；沉浸进出（按钮 + Esc）正常。
   - 加侧相机后 GT 播放六路帧供给正常（次相机编排回归）。
3. 原子提交 `feat(gt): 播放条 UI 优化（隐藏标签帧条降高 + GT 头部 Pager/返回/沉浸并入 title 条）`，等用户确认后提交。