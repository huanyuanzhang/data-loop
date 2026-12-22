# ADC Portal 主应用开发约定

本仓库是 Vue 3 + Element Plus 的门户主应用。视觉规范完整保存在本仓库 `docs/features/layout-system/gi-theme.md`；外部模板仅作为视觉及交互参考，使用本项目组件实现；不要拷贝 React/Ant Design 实现、演示数据或重写现有业务请求。

## 页面样式任务入口

新增、修改或审查主应用页面、列表、筛选、弹窗、布局和主题时，先读：

1. `.agents/skills/portal-ui/SKILL.md`：主题、外壳、弹窗等通用实施与覆盖检查流程。
2. 任务涉及列表、筛选、表格、工具栏或分页时，加读 `.agents/skills/portal-table/SKILL.md`（栅格、按钮归属、表头边界、高度与检查规则）。
3. 任务涉及下拉、多选、筛选控件时，加读 `.agents/skills/portal-select/SKILL.md`（多选复选框与全选/反选）。
4. `docs/features/layout-system/gi-theme.md`：主题与组件规范的唯一详细定义。
5. `docs/features/layout-system/gi-theme-audit.md`：检查记录及已知验证边界，不能把历史构建结果当作当前改动的验证。

## 必须遵守

- 先追踪实际路由组件及其组合组件。`index.vue` 可能只是壳；必须继续查到真正渲染筛选、表格、分页、详情、弹窗的组件。
- 标准列表使用 `DataTablePage`，标题、筛选、工具栏、表格、分页同框。子组件不要再次包 `ContentWrap`，分页不要独立成卡片。
- 普通页使用 `ContentWrap`；树形、图表、编辑器和工作台按业务结构适配公共主题，不机械套分页列表。表格只作为页面一部分的工作台/检索页（如 `data-mining/search`）不强制整屏列表模式：`DataTablePage` 传 `auto-height` 和 `content-height`（用 `getTableContentHeight(rows)` 按行数换算）固定表体区域，表格用 `height="100%"`；不要给这类独立表格加 `max-height`，否则会随结果条数收缩。弹窗、抽屉内的表格仍按自身约束使用 `max-height`。
- 主题只用公共 `--app-*` 语义变量（含 UnoCSS 和脚本样式）。入口为 `src/config/theme.ts`、`src/styles/theme.scss`、`src/styles/semantic.scss`、`src/styles/var.css`；不要在业务页重新定义明暗主题或固定白底。
- 下拉：模板里的 `<el-select>` 已由 `src/components/Select/index.vue` 全局接管（`build/vite/index.ts` 的 `AppSelectResolver`），
  多选自动带每项复选框与「全选/反选/清空」，页面无需 import 或改写。禁止再手写 `#header` 全选，
  也不要用 `el-tree-select`、平铺 `el-checkbox-group` 或 `el-transfer` 替代多选下拉；业务页不要覆盖复选框/工具条样式。
  见 `.agents/skills/portal-select/SKILL.md`。
- 表格高度：普通表格使用容器 `100%` 高度；需要数字的虚拟表格使用 `tablePixelHeight`。不要以默认 280px、一次性窗口测量或强制刷新掩盖高度问题。
- 表头保留竖向分隔线和列宽拖动。普通 Element 列表开启 `border`、保留默认 `resizable`；表体可只留横线，不能一并隐藏表头边界或只画装饰线。
- 筛选字段用 `DataTablePage` 统一栅格：默认 4 列、视口 ≥1920px 5 列、≤1280px 3 列、≤1024px 2 列，控件撑满单元格，日期范围类占两列。筛选操作区只放「查询/搜索/确认」（primary）与「重置」（默认），必须用 `<el-form-item class="portal-filter-actions">`，它会贴末列：末行有空位就同行，行满就另起一行落行尾。已使用左侧标签的紧凑页面不要擅自改成顶部标签；避免负 margin 抵消 padding、重复内外留白。
  标签宽度必须容纳最长标签：Element 标签右侧有 12px 内边距，14px 汉字实测约 14.28px/字，`label-width="68px"` 只够 3 个汉字，4 个汉字会折行掉字。筛选表单的 `label-width` 不小于 88px（4 个汉字），更长标签按需加大，不要靠折行或截断凑合。
- 小屏（宽度 ≤1536px 或高度 ≤900px）筛选超过两行时，由 `DataTablePage` 公共组件自动折叠，按钮在查询之前，操作区占末两列；业务页不要重复实现。收起保留字段挂载和值，查询/重置行为不变，接入范围及例外见 `portal-table` skill。
- 与表格数据相关的操作（新建行、导入、导出、批量删除/配置、展开折叠、刷新）放 `#toolbar` 的 `<div class="table-actions">`（表格右上方）；只有不操作表格的页面级入口才用 `#actions`。不要把列表操作按钮放页面右上角。
- 弹窗使用 `Dialog` / `AppDialog`；正文内滚、页脚可见、提交中禁止关闭。保留现有属性、插槽、接口与业务行为。
- Wujie / iframe 内部页面不属于本次主应用样式范围；可以修改宿主容器。`data-label`、`label` 和 `dataset` 的本地 Vue 组件不能按目录名称当成子应用排除。确认类型要看路由与 `src/micro-apps.ts`。
- 菜单、字典、权限、请求层沿用项目现有来源；样式任务不授权修改后端配置或提交业务数据。
- 构建样式：保留 Vite `css.preprocessorOptions.scss.charset: false`，避免 Sass 编码声明在 CSS Modules 移除 `:export` 后残留无分号的 `@charset`，破坏合并产物并导致 UnoCSS 规则丢失。不要用关闭压缩或逐页补样式掩盖此问题。排查开发正常、构建丢样式时，核对目标环境产物中实际使用的工具类、主题变量及 CSS 结构；构建成功不能证明样式完整。

## 必须使用的设计值

正文/表格 14px/22px，页面标题 20px/28px/600，说明 13px/1.5、secondary 色，表头字重 600。基础圆角 4px，页面圆角 12px，列表 padding 16px，普通页 20px 24px 24px；表格单元格 8px，分页高 24px。侧栏 240/72px、顶栏 48px、页签 45px，菜单全宽零间隙零圆角、右侧 3px 选中线。主色 `#165dff`、链接 `#1677ff`，其他明暗和派生色见项目文档，禁止自行混色代替默认色阶。

静态约束：`pnpm check:ui`（或 `node scripts/check-ui.mjs`）；`pnpm check` 当前执行同一 UI 契约检查。禁止用固定色/数字字号 UnoCSS 类绕开语义变量。新增业务例外必须在 `scripts/ui-exceptions.json` 精确登记文件、规则、值和原因。检查能力与边界见详细规范，不得以通过检查代替视觉验收。

文字渲染沿用浏览器默认 `auto`，禁止强制 `-webkit-font-smoothing: antialiased` 或 `-moz-osx-font-smoothing: grayscale`。字体对比必须检查当前可见内容的实际字体及渲染设置，不靠加粗补偿细淡。

## 交付口径

区分源码检查、真实页面观察、模拟数据检查、构建和类型检查。未执行的检查如实注明；只在用户要求测试或验证时添加或运行测试。浏览器不可用时说明具体限制。

不要用组件数量、颜色替换数量或构建成功证明“所有页面已统一”。覆盖结论必须列明具体路由、实际组件、检查状态及未覆盖部分。局部修复不能表述为全量验收完成。
