# Q/E 键盘切换 Clip 实施计划

## 一、背景与目标

- 痛点：点击最大化（沉浸模式）后左栏隐藏，clip 切换按钮（ClipSwitchBar ←/→）不可见，无法切换数据集。
- 目标：Q = 上一个 clip，E = 下一个 clip。**普通模式与沉浸模式都生效**（已确认）。
- 核心难题：如何区分「按 Q/E 想切 clip」与「按 Q/E 在做别的事」？

## 二、防误触设计：从场景推导规则

思路：穷举用户按 Q/E 的所有场景，标明「该不该切」，每条「不该切」的场景对应一条守卫规则。规则不是拍脑袋加的，而是场景的否定面。

### 2.1 不该切的场景 → 守卫规则

| 场景 | 用户真实意图 | 守卫规则 |
|------|-------------|---------|
| 在路径框/打标表单/批量弹窗/帧跳转框里打字（含中文拼音） | 输入字符 | 事件目标是「文本输入上下文」→ 不切 |
| 按 Cmd+Q、Ctrl+E 等组合键 | 系统/浏览器快捷键 | 带任何修饰键（ctrl/meta/alt/shift）→ 不切 |
| 按住 Q/E 不放 | 可能只是手搭在键盘上 | 键盘自动重复（e.repeat）→ 不切，一次按下只切一次 |
| 中文输入法组合中 | 拼音选词 | isComposing / keyCode 229 → 不切 |
| 弹窗/下拉打开时（确认框、clip 下拉、文件预览等） | 操作弹窗 | 存在打开的浮层（role=dialog/listbox/menu）→ 不切 |
| 数据扫描/加载中 | 等待当前 clip | busy（与 ←/→ 按钮 disabled 同条件）→ 不切，避免请求竞态 |
| 草稿确认弹窗已挂起 | 处理确认 | pendingTarget 非空 → 不切，不叠加弹窗 |

### 2.2 该切的场景（容易误杀的，重点保护）

| 场景 | 为什么该切 | 设计要点 |
|------|-----------|---------|
| 焦点在画面/普通按钮上裸按 Q/E | 无其他语义，即切换意图 | 守卫全过即动作 |
| 拖完帧滑块后按 E | 滑块是 `input type=range`，**不是打字上下文** | 文本上下文判定排除 range/checkbox/radio 等非文本控件；若一刀切拦截所有 INPUT 会误杀此场景 |
| 沉浸态左栏隐藏输入框被 Tab 聚焦 | 输入框不可见，用户不可能在打字 | 文本上下文还需「可见」才拦截（中心点 elementFromPoint 命中判定，能识别祖先裁剪） |
| Toast 提示存在时 | Toast 是反馈不是交互浮层 | 浮层判定**不含 role=alert**，否则切一次后永远切不了 |

### 2.3 判定流程（守卫链，按成本从低到高短路）

1. 物理键是 Q/E 吗？（e.code=KeyQ/KeyE，免疫 CapsLock/大小写）否 → 结束
2. 带修饰键吗？是 → 结束（绝不劫持系统快捷键）
3. 长按重复 / IME 组合中？是 → 结束
4. 加载中 / 确认挂起？是 → 结束
5. 目标是「可见的文本输入上下文」？是 → 结束（字符归输入框）
6. 有打开的弹窗/下拉？是 → 结束
7. **全部通过 = 确认切换意图** → preventDefault + 执行切换 + 反馈

## 三、行为规格

- 顺序与范围：队列顺序（与下拉列表一致）；Q=currentIndex-1，E=+1；**不循环**，首/末位短提示「已是第一个/最后一个 Clip」。
- 切换执行：复用 `useClipQueue.requestSwitch`（越界自动忽略；有未保存草稿/进行中打标任务 → 走现有确认弹窗，不新造逻辑）。
- 反馈：成功切换 → 短 Toast「已切换：name（i/n）」1.8s；若将弹草稿确认则不发「已切换」（调用前用 hasEditingDrafts 预判）。
- 加载期按键被忽略，与按钮 disabled 语义一致，顺带规避 handleScan 无 abort 的竞态。
- 可发现性：普通模式 ←/→ 按钮 title 追加 (Q)/(E)；沉浸模式顶部胶囊追加「Q/E 切换 Clip」（沉浸态左栏隐藏，两处互补）。Dataset「上一页/下一页」是页级翻页，**不加**提示。

## 四、代码改动（4 处，业务零侵入）

1. **新增 `cloud_viewer/src/hooks/useClipSwitchHotkeys.ts`**：独立 hook 封装第二、三节的判定流程与动作。window keydown 挂载一次；用「渲染期写 ref + 空依赖监听」读最新状态（项目先例 usePlayback.ts L82-96），避免高频重订阅。
2. **`pages/ViewerPage/index.tsx`**：在 datasetPager 定义后（~L974）调用一次，传入 `busy: scanning || loading || datasetPager.loading`（与 L1047 按钮一致）、queue/currentIndex/pendingTarget/requestSwitch（均来自 clipQueue）、hasEditingDrafts（L926）。其余零改动。
3. **`components/clipbar/ClipSwitchBar.tsx`**：L118/L146 两个 title 文案追加 (Q)/(E)。
4. **`components/toolbar/FocusToolbar.tsx` + `styles/global.css`（L739 附近）**：pill 追加 kbd 提示 span 与配套小样式。

复用而非新建：requestSwitch（useClipQueue.ts L247-261）、showToast（ui/Toast.tsx L59，自带去重）、表单守卫先例（AnnotationCanvas.tsx L260-274）。

## 五、验证

- 命令：`npx tsc -b`、`npm run lint`、`npm run dev`（build = tsc -b && vite build）。
- 手动清单（按「该切/不该切/回归」三组）：
  - 该切：普通/沉浸裸按 Q/E 切换+Toast；拖完帧滑块按 E 切换；首/末边界短提示；Esc 退出沉浸后仍可用。
  - 不该切：各输入框打字、number 框输 `1e3`、中文 IME 组合中；长按只切一次；loading 连按无效；弹窗/下拉开着无效；Cmd+Q 正常退出；有草稿弹确认且无「已切换」Toast。
  - 回归：WASD 相机、方向键标注、Esc 退出沉浸、←/→ 按钮、Dataset 翻页均不受影响；hover 按钮 title 与沉浸 pill 提示正确。