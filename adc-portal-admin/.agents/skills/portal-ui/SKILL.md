---
name: portal-ui
description: Implement or review general Vue and Element Plus page styling in the ADC portal main application — theme tokens, shell layout, typography, dialogs and content pages. Trace route composition to actual rendering components and distinguish local pages from embedded applications. List/table pages use the portal-table skill.
---

# 主应用 UI 实施

## 规范和实现入口

从仓库根目录读取 `docs/features/layout-system/gi-theme.md`，以该文档为详细规范；不要复制另一套数值到业务组件。

| 内容 | 项目实现 |
| --- | --- |
| 主色、状态色、宿主主题映射 | `src/config/theme.ts` |
| 明暗语义变量与公共组件外观 | `src/styles/theme.scss` |
| 字号、行高、间距、圆角语义 | `src/styles/semantic.scss` |
| 外壳尺寸和响应式留白 | `src/styles/var.css` |
| 运行时主题及缓存迁移 | `src/store/modules/app.ts` |
| 实际宿主外壳 | `src/layout/MicroLayout.vue` |
| 列表页（筛选栅格、表格、工具栏） | 见 `portal-table` skill；实现入口 `src/components/DataTablePage/index.vue` |
| 筛选与分页 URL | `src/hooks/web/useUrlTableState.ts`；已有 `useUrlQuery` 可继续复用 |
| 弹窗 | `src/components/Dialog/src/Dialog.vue`、`src/components/AppDialog/index.vue` |

## 自包含设计契约

不依赖外部模板路径。正文 14px/22px，页面标题 20px/28px/600，说明 13px/1.5、secondary 色，表头 14px/22px/600；圆角 4px、页面 12px，列表 padding 16px，普通页 20px 24px 24px，表格单元格 8px，分页 24px。顶栏 48px、页签 45px，菜单全宽零间隙零圆角、右侧 3px 选中线。完整明暗和状态派生值查项目 gi-theme.md 及 GI_STATE_PALETTES，不能用 Element 默认混色替代。

UnoCSS、CSS、内联和脚本样式统一消费 `--app-*`；不以 `bg-white`、`text-14px` 或脚本中的颜色字面量绕过约束。公共表单/表格主题也必须作用于传送到 body 的弹窗。业务几何尺寸与业务导出色板不能机械替换。

字体清晰度问题需核对浏览器实际字体与渲染设置。禁止强制 `-webkit-font-smoothing: antialiased` / `-moz-osx-font-smoothing: grayscale`，沿用浏览器默认 `auto`；macOS 下这些覆盖会使正文显得细淡。不能以统一加粗补偿，也不能只看 font-family 字符串就认定视觉一致。多页签缓存时只测量当前可见表格，隐藏 DOM 的平台字体列表可能为空。

## 先定位内容，再改样式

1. 从用户给出的 URL 查路由、后端菜单组件解析逻辑及 `src/micro-apps.ts`。不能只按目录名判定子应用。
2. 沿入口的 import 和组件使用继续追踪，直到实际筛选、表格、分页与弹窗；检查组合组件、外部 SCSS 和 composable。
3. 记录路由 → 路由壳 → 实际组件 → 样式文件。多视图页面分别记录列表、新建、详情；检查列表不能代表详情已完成。
4. UI 缺陷优先观察用户当前真实页面，记录现象与实际尺寸；区分真实数据、模拟数据和加载失败。浏览器不可用时继续源码定位，如实说明未完成视觉检查。

`/dataset` 曾因入口只是路由壳而漏掉 `DatasetListView`、`DatasetListFilter`、`DatasetTable`，不得以入口已改或部分配色已改判定整页完成。

## 实施规则

- 列表页（筛选、工具栏、表格、分页）的结构与按钮归属统一按 `portal-table` skill 执行；本 skill 只保留跨页面的通用规则。
- 普通页用 `ContentWrap` 表达页面区块；列表页只用 `DataTablePage`，子组件不要重复包卡片。
- 公共留白由容器负责。排查负 margin、零 margin 的业务覆盖、嵌套 padding、额外底边距，避免用负值修补另一层。
- Wujie/iframe 宿主高度必须从剩余内容区，经 Element Scrollbar 的微应用专用 view、AppView、MicroAppHost 传递到块级 wujie-app/iframe；不要只设置 min-height 或用子应用跨沙箱测量补偿断裂的百分比链。普通门户页面保留自然高度滚动；详情深链与菜单入口使用同一嵌入识别。
- 不要把文字色直接用作标签实色背景。使用 Element 实际支持的 prop，注意 `el-progress` 的颜色为 `color`。
- 字体、背景、边框、状态色和菜单态使用公共变量。业务编码色与产品装饰色分开判断，不能机械替换业务数据值。
- 普通页/特殊工作区沿用适合业务的结构。不要为了统计组件覆盖数强行修改布局。
- 弹窗保留原插槽及 before-close 行为，请求中关闭保护绑定真实 loading，取消按钮也禁用；只读详情无需虚构提交状态。

## 覆盖与交付

需要审查范围时，以具体页面为单位记录：

| 路由 | 实际渲染组件 | 样式/结构状态 | 观察或检查方式 | 未覆盖项 |
| --- | --- | --- | --- | --- |

源码检查不能标成真实浏览器验收；模拟空表不能证明长数据布局正确；构建不能证明视觉一致。没有逐页检查时，不写“所有页面已完成”。

用户要求验证时，先运行 `pnpm check:ui`（列表页相关规则见 `portal-table`）；例外按 `scripts/ui-exceptions.json` 的精确文件/规则/值/原因登记，不能宽泛跳过目录。围绕当前变更检查：容器尺寸变化、暗色/弹窗状态、页签切走再返回。无需给无关任务追加测试；未做的部分在交付说明中注明。

已知全量类型检查有历史报错。若执行检查，记录当前结果和基线差异，不能称为全量类型通过。更新覆盖记录时标注日期和本次检查范围，保留历史结果所属批次。
