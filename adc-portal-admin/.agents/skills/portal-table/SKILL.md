---
name: portal-table
description: Build or review ADC portal list pages built on DataTablePage — filter grid, query/reset action row, table toolbar actions, table borders/resizing, height and pagination. Use whenever a task touches a list, table, filter bar or table toolbar; load it together with portal-ui.
---

# 主应用列表与表格页

本 skill 只负责列表页：`DataTablePage` 的插件结构、筛选栅格、操作按钮归属、表格与分页。主题变量、字体、外壳、弹窗等通用规则看 `portal-ui`；数值细节以 `docs/features/layout-system/gi-theme.md` 为准。

## 页面结构

- 一个列表页只用一个 `DataTablePage`，标题、筛选、工具栏、表体、分页同框。组合子组件只输出自己的内容，不要再包 `ContentWrap`，分页也不能独立成卡片。
- 插槽：`#actions`（页面级入口）、`#filter`（筛选表单）、`#toolbar`（表格操作，内容用 `<div class="table-actions">`）、默认插槽（表体）、`#pagination`。
- 默认插槽的 `tableHeight` 是 `100%`，普通 `el-table` 直接使用；虚拟表格用数字 `tablePixelHeight`。中间包装层必须有确定高度，禁止默认 280px、一次性视口测量或强制刷新修补高度。页面级列表的表体至少保留 5 行（`getTableContentHeight(5)`，可用 `min-rows` 调整）；窗口不够时由 `DataTablePage` 抬高面板、外层滚动，不能把表体压到一行以下。视口高度 ≤560px 时公共组件会收紧面板、筛选、工具栏和分页的纵向留白，优先保证首屏可见 5 行。`auto-height` / `content-height` 工作台模式不受此限制。
- 未传 `title` 时组件用当前路由菜单标题补位（弹窗内嵌与 `embedded` 不补）。页面有独立业务名称时显式传 `title`。

## 筛选区

- 栅格由 `DataTablePage` 统一提供：默认 4 列，视口 ≥1920px 为 5 列，≤1280px 为 3 列，≤1024px 为 2 列，间距 12px / 24px。
- 控件统一撑满单元格，业务页的 `!w-240px`、`!w-200px` 等固定宽度会被公共样式覆盖；需要额外宽度的字段加 `grid-column: span 2`。
- 标签宽度必须容纳最长标签。Element 标签 `padding: 0 12px 0 0` 且 `box-sizing: border-box`，宽度减去 12px 才是文字可用宽度；14px 汉字在当前字体栈实测约 14.28px/字，`label-width="68px"` 只剩 56px、只够 3 个汉字，4 个汉字（「用户名称」「创建时间」）会折行并把最后一个字挤到第二行。筛选表单 `label-width` 不小于 `88px`，更长标签按 `字数 × 14.3 + 12` 估算后加大（例：「切片数据(CLIP)」用 120px）。不要用 `white-space: nowrap` 把溢出藏起来，也不要改用顶部标签绕过。
- 日期范围类（`daterange` / `datetimerange` / `monthrange`）自动占两列，业务页无需加类。
- 小屏适配统一由 `DataTablePage` / `useResponsiveFilters.ts` 负责，业务页不要各写折叠逻辑。视口宽度 ≤1536px 或高度 ≤900px 时，标准筛选超过两行则默认收起后续字段；计算当前栅格列数与日期等字段跨度，并为操作区预留两列，收起后字段和操作区合计不超过两行。未超过两行、大屏不显示折叠按钮。必须观察用户当前窗口的实际 CSS 视口（如 Mac 1512×806），不能只用模拟小视口证明适配生效。
- 公共「展开筛选 / 收起筛选」按钮必须在查询按钮之前，视觉和键盘顺序一致；由组件自动插入 `.portal-filter-actions`，不要放表格工具栏或在业务页重复添加。它是筛选区的结构控制，业务操作仍只放查询/重置；有折叠按钮时操作区占末两列。
- 收起只隐藏表单项，不卸载、不清空、不触发查询；保留 `resetFields`、URL 和请求行为。可传 `active-filter-count` 显示业务模型计算的已选条件数（不计分页/排序，范围和多选各算一项）；公共组件不从控件 DOM 猜测业务值。
- 自动折叠支持 `#filter` 内单个 `el-form :inline="true"`（包括组合子组件）及其直接 `el-form-item`，末项须为 `.portal-filter-actions`。多表单、自定义布局不自动折叠；确需例外可传 `:responsive-filters="false"`，说明业务原因。窗口宽高变化、异步字段与页签激活后重新计算。
- 筛选操作行只放「查询/搜索/确认」（`type="primary"`）与「重置」（默认按钮），必须写成 `<el-form-item class="portal-filter-actions">`。它固定贴最后一个栅格列：末行有空位时与字段同行，行满时自动另起一行落在行尾。
- 禁止给筛选表单写内联 `display:flex; justify-content: space-between`，禁止用自建 `div` 代替 `portal-filter-actions`；内层 div 会收缩宽度，按钮会停在左侧。
- 保留已有筛选字段、字典、查询/重置逻辑与服务端分页/URL 状态，不要为了排版更换接口或改客户端分页。

## 操作按钮归属

| 区域 | 放什么 | 位置 |
| --- | --- | --- |
| `#filter` 的 `.portal-filter-actions` | 查询/搜索/确认（primary）、重置（默认） | 筛选字段之后，贴末列 |
| `#toolbar` 的 `.table-actions` | 新建行、导入、导出、上传、批量删除、批量配置、展开/折叠、刷新、每页条数 | 表格右上方，整行右对齐 |
| `#actions` | 与表格数据无关的页面级入口，例如「新建发布」进入整页向导 | 面板头部右侧，与标题同一行 |

- 列表操作按钮不要放页面右上角；`#actions` 只留给整页流程，且需要能说明理由。
- 工具栏容器用 `<div class="table-actions">`，右对齐、8px 间距由 `DataTablePage` 提供，不要在业务页重复写 flex。

## 特殊工作区与自定义筛选

- 统计卡 + 条件构建器这类特殊检索页可以不套 `DataTablePage` 的 `#filter`，但筛选字段仍按 4/5/3/2 栅格排布，查询/重置仍是 primary + 默认并靠右，额外操作（存为挖掘任务等）不得留在筛选行。
- 表格只是页面一部分的工作台/检索页（如 `data-mining/search`）不强制整屏列表：`DataTablePage` 传 `auto-height` 和 `content-height`，用 `@/components/DataTablePage/contentHeight` 的 `getTableContentHeight(rows)` 按行数换算（默认 20 行）固定表体区域，表格用 `height="100%"`；不要用 `max-height`，否则表格会随结果条数收缩。弹窗、抽屉内表格仍用 `max-height`。仍保留 `border`、分页和工具栏归属规则。
- 筛选拆成子组件时（如 `DatasetListFilter`），子组件内部也必须渲染 `el-form :inline="true"` 与 `el-form-item.portal-filter-actions`，才能继承公共栅格；否则要自己写同样的 4/5/3/2 与贴末列规则。
- `scripts/check-ui.mjs` 只扫描当前文件的模板 AST：父页用 `<XxxFilter />` 时，子组件里的按钮不会被 `filter-button-placement` 捕获，必须人工核对。
- 日期范围占两列依赖 `:has()`，要求 Chrome 105+ / Safari 15.4+ / Firefox 121+；旧浏览器只影响范围字段（退回一列），其余对齐不受影响。

## 表格

- 普通 `el-table` 开启 `border` 并保留列默认 `resizable`；表头竖线是列宽拖动边界，只允许隐藏表体竖线，不能覆盖全部 `.el-table__cell` 去掉表头边界。
- 表头 14px/22px/600，正文 14px/22px；单元格内边距 8px；长编号省略并提供全文提示；操作列固定右侧。
- 状态用 `DictTag` 或 `portal-status-chip`；不要把文字色直接用作标签实色背景。
- 分页总数在左，24px 页码在右；保留服务端分页、总数与既有 URL/游标行为。

## 检查

- `pnpm check:ui` 会校验：`#filter` 内按钮必须位于 `.portal-filter-actions`、查询/搜索必须 primary、重置不能 primary、`#actions` 不应出现表格数据类按钮（`filter-button-placement`、`filter-search-primary`、`filter-reset-default`、`actions-table-button`）；inline `el-form` 的静态 `label-width` 必须放得下最长静态标签（`filter-label-width`，按汉字 14.3px / ASCII 7.8px / 空格 4px + 12px 右内边距估算，`:label` 动态标签与 `label-width="0"` 不在检查范围）。
- 例外必须在 `scripts/ui-exceptions.json` 精确登记文件、规则、值和原因，不能按目录跳过。
- 通过静态检查不等于视觉验收：仍需在真实页面确认筛选换行、末行空位时按钮位置、长数据、分页、页签切走再返回、暗色与容器尺寸变化。
- 涉及公共小屏折叠时，观察两行以内无按钮、超过两行的展开/收起、范围字段跨度、按钮位于查询之前、收起保留值及全部字段重置。覆盖结论注明实际路由与视口，不把组件默认接入等同于逐页验收。
