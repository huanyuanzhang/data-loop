# 主应用 GI 改造覆盖审计

更新日期：2026-10-27。

**当前结论：完成了已识别页面的多批改造，但未完成全部本地路由的逐页视觉验收。** 原“遗漏已补齐”的说法只针对当时已识别项，随后真实页面反馈仍发现菜单箭头、按钮对齐、留白、表格高度和 dataset 组合组件遗漏，不能作为全量完成证明。

## 2026-10-27 当前 Mac 窗口触发范围修正

- 用户指出当前 Mac 页面未生效。直接观察当前 `/data/clip`（未覆盖浏览器视口）：实际 CSS 视口为 1512×806，旧条件「宽度 ≤1280px 或高度 ≤800px」均不命中。此前仅用 1366×768 / 1024×768 预览，遗漏了用户当前窗口，上一批的 1512×806 不折叠结论不符合本次需求。
- `DataTablePage/useResponsiveFilters.ts` 和 Clip 统计媒体查询同步改为宽度 ≤1536px 或高度 ≤900px；筛选栅格仍维持原有 4/5/3/2 列，不混淆紧凑模式与栅格断点。skill、AGENTS 和主题文档已同步，并要求优先观察用户当前 CSS 视口。
- `DataTablePage` 观察前置统计面板的尺寸变化，统计区收紧改变表格面板顶部后重新计算剩余高度，避免底部留下旧高度造成的空白。
- 当前真实页面 1512×806：统计面板 169 → 76px，筛选区 189 → 101px，筛选收起后两行；按钮为「展开筛选、查询、重置」。最终表格区域 369px，面板底部 790px、分页底部 773px，均在当前视口内。截图 `output/ui-alignment/clip-compact-current-mac.png`。未更改浏览器尺寸、未提交查询或业务数据；源码差异空白检查通过，未运行测试、UI 契约检查、构建或类型检查，其他路由未逐页验收。

## 2026-10-27 Clip 统计紧凑布局与公共筛选折叠（初版，触发范围已由上方修正）

- `/data/clip` → `data/clip/index.vue` → `ContentWrap` 统计卡、`DataTablePage` 筛选/原生表格/分页；本地主应用页面。宽度 ≤1280px 或高度 ≤800px 时统计四卡改为矮卡，减少内外留白、图标和数字尺寸，隐藏的统计说明可悬停查看；≤1024px 去掉图标，≤640px 两列排列。移除 Clip 列表工具栏的重复 padding 和分隔线。
- 公共入口 `src/components/DataTablePage/index.vue` + `useResponsiveFilters.ts`：同一小屏条件下，单个标准 inline 表单超过两行时自动收起后续字段；按实际列数和字段跨度计算，末两列预留给操作区。公共按钮插在查询之前（DOM 与键盘顺序一致），不放表格工具栏。隐藏字段保持挂载，展开/收起不触发请求。可选 `active-filter-count` 由业务模型提供；`responsive-filters=false` 关闭。保留此前工作区的 `auto-height` / `content-height` 改动。
- 本轮真实页面观察：`/data/clip` 在 1366×768、1024×768 下收起时均为两行；1366×768 最终统计面板约 76px、筛选区约 101px、表格区域约 331px。展开后全部 12 个字段可见，按钮顺序为收起筛选、查询、重置。临时填写业务来源 ID 后收起，输入值仍在 DOM 中且显示已选 1 项；已清空临时输入，未提交查询或业务写操作。1512×806 下不显示折叠按钮。
- 规范同步至 `portal-table` skill、`AGENTS.md` 和 `gi-theme.md`。源码差异空白检查通过；未新增或运行自动化测试，未运行 UI 契约检查、构建或全量类型检查。其他使用公共组件的列表、多选/日期范围交互、全部字段重置、暗色、页签切换与移动端未逐项浏览器验收，不能称为所有列表已完成视觉验收。

## 2026-10-23 同类图表与配色回归排查

按用户要求扩大检查范围。以本地 `origin/release` 为基线，对主应用源码搜索 ECharts、CSS 渐变/环形、SVG/Canvas、进度条、伪元素与浮层，并比较变更；没有仅按图表库名称限定范围。外部 Wujie/iframe 内部不在本次范围。

新增发现并修复：

- `DatasetLabelDistribution` 的 ENUM 横条，以及 NUMBER 直方图普通/悬停/选中渐变，两端被机械替换成同一主色；恢复原始双色端点（原 `--primary` 为 #1677ff），逐值登记例外。外层卡片、筛选和请求不变。
- 标签工作台 `VersionFlow` 的三帧 `pulse-ring` 全被替换为 `box-shadow: none`；恢复脉冲扩散，继续使用公共主色。未到达节点恢复中性图标、清晰连接线，阶段说明恢复中性色，保留当前/完成态主色。
- 公共 `JsonCodeBlock`、Trigger 规则/配置版本中的 JSON 区域、采集车 CLIP 报文把代码正文映射成了禁用色并改为浅色背景；接回已存在的 `--app-code-bg/text`。`JsonVersionDiff` 还把差异行从柔和深色变成实心红/绿；将原始代码对比色板集中登记在主题入口并恢复引用。

| 路由 / 入口 | 实际组件链 | 本次检查状态 | 未覆盖项 |
| --- | --- | --- | --- |
| `/dataset?view=detail&id=69` | `data/dataset/index` → `DatasetDetailView` → `DatasetDetailOverview` → `DatasetLabelDistribution` | 真实页面读取到 1 条 Clip、52 个标签键、0 次命中；横条计算渐变从同色主色恢复为 rgb(22,119,255) → rgb(105,177,255) | 当前样本柱宽为 0，不能证明非零横条和 NUMBER 柱形的视觉效果；未模拟数据 |
| 动态菜单组件 `label/workbench/index` | `index` → `VersionFlow` | 源码发现与修复；当前账号标签管理菜单未提供工作台入口 | 未完成真实页面动画与明暗观察 |
| `/trigger/config/management` | `config-management/index` → 内嵌 `version-management/index` → `JsonCodeBlock` / `JsonVersionDiff` | 已从真实列表进入现有配置版本详情；配色修复完成源码复核 | 后续浏览器页签持续发生路由切换，未完成稳定的 JSON 视觉复核与差异态观察 |
| 动态菜单组件 `trigger/rule-management/index` | `index` → `RuleVersionDetail` / `JsonCodeBlock` | 共享代码正文配色源码修复 | 详情/编辑/放大未逐项观察 |
| 动态菜单组件 `label/collect_tag/clip/index` | `clip/index` → `ClipDetailDrawer` → `.clip-msg` / highlight.js | 源码确认 vs2015 高亮与浅底不匹配，恢复代码底色 | 未打开真实 CLIP 报文抽屉 |
| Trigger 事件/上传任务/配置发布 | `EventDetailPanel` / `TaskDetailPanel` / `ReleaseWizard` / `ReleaseDetailView` → `JsonCodeBlock` | 共享组件引用追踪与源码修复 | 各入口未逐页浏览器观察 |
| 数据搜索、数据检索 | 两处 `DataSearchPage` 的环形、条形与时间分布 | 源码复核；CSS 环形全仓仅这两处，圆心已在上一轮修复 | 本轮未重做明暗与窄屏视觉检查 |
| 补扫详情、打标结果、Trigger 上传/发布/车辆信息、密码强度 | `BackfillDetailView`、`labeling-result/index`、`upload-task/index`、`release-management/index`、`vehicle-info/index`、`InputPassword` | 源码对比未发现进度比例、状态映射或遮罩被同类改坏；置信度的 `:color` 修正保留 | 未做真实页面视觉验收 |
| 首页与 Redis | `Home/Index` / `Index2` → `echarts-data`；`infra/redis/index` → `Echart` | 源码复核上轮恢复；公共 Echart、共享配置和 ECharts 插件相对基线无差异，Redis 脚本已恢复 | 本轮未打开这些真实页面 |

检查：`pnpm check:ui` 当前 570 个文件、415 个样式块、0 条违规；`git diff --check` 通过。没有新增自动化测试，未运行构建、全量类型检查；本次不是全站逐页验收。未提交业务数据，未修改后端菜单或配置。

## 2026-10-23 补齐质量状态分布环形图

用户指出上一轮漏掉了“质量状态分布”。它是 CSS conic-gradient 环形图，上一轮只查 ECharts 引用的范围不完整。实际链路：`/data-mining/search` → `data/mining/search/index.vue` → `components/DataSearchPage.vue`；本地 `data/retrieve/index.vue` → `components/DataSearchPage.vue` 也有相同实现（实际 URL 由动态菜单提供）。

- 两处恢复 `origin/release` 中通过/问题/不通过/未知的原始色值，以及环形图数值、总量标签、图例字号和内部间距。图表配色与字号例外按文件和值登记；保留页面外层 UI。
- 根因：公共主题的 fill-quaternary 是透明色，原圆心 `::after` 无法挡住下方的扇区。圆心改为容器实色底叠加 fill-quaternary，恢复清晰的环形与可读圆心，并适配公共主题。
- 修改前真实页面 `/data-mining/search`：315 条，总量通过 284（90.2%）、未知 31（9.8%）；圆心实际背景 rgba(0,0,0,.02)，呈现实心饼图。修改后同一路由真实页面确认恢复为 110px 环形、72px 不透明圆心，数值 18px、总量标签 10px，统计仍为 315/284/31。截图：`output/ui-alignment/quality-donut-restored.jpg`。
- 数据检索同款图只做源码对比；未切换暗色或窄屏、未运行测试、UI 契约检查、构建与类型检查。本轮观察仅覆盖数据搜索中的这张图。

## 2026-10-23 恢复 ECharts 原始配置

用户要求撤回 UI 改造中对 ECharts 图表的修改。以本地 `origin/release`（`4ef0d726e`，已合入当前分支）为恢复基线，仅恢复图表内部配置和公共 Echart 渲染逻辑，保留页面卡片、字体与布局等 UI 改动。

| 入口 / 路由 | 实际组件链 | 本次源码处理 | 检查边界 |
| --- | --- | --- | --- |
| 动态菜单组件 `infra/redis/index`（URL 由后端菜单提供） | `infra/redis/index.vue` → `Echart/src/Echart.vue` | 恢复整个原始脚本，包括仪表盘分段/指针/刻度/数值与饼图图例配色；外层卡片保留新 UI | 仅源码对比，未打开真实页面 |
| 动态菜单组件 `Home/Index` / `Home/Index2`（当前 `/` 静态路由重定向至 `/data/slice`） | `Home/Index.vue` / `Index2.vue` → `Home/echarts-data.ts` → 公共 `Echart` | 恢复共享配置中的词云普通/强调配色；公共 Echart 撤回新增的递归 CSS 变量解析及主色依赖，保留原有 darkMode 行为 | 词云配置未被两个首页模板引用；没有新增展示入口 |

原始图表颜色在 `scripts/ui-exceptions.json` 按文件、规则和值登记；详细规范明确图表内部配置保留业务原值。下方 2026-10-20 关于公共 Echart 解析主题变量的记录是历史状态，已由本次恢复替代。

本次未运行测试、UI 契约检查、构建或类型检查（用户未要求验证），未做浏览器视觉验收，也未检查外部 Wujie / iframe 内部图表。源码恢复不代表真实页面视觉验收完成。

## 2026-10-20 本轮规则沉淀总览（两个仓库）

把本次对话中有效的约定分别落到 skill、规则和检查，按职责拆分，不重复堆在一个文件里。

### adc-portal-admin

| 位置 | 内容 |
| --- | --- |
| `.agents/skills/portal-ui/SKILL.md` | 通用页面：主题 token、外壳、字体渲染、弹窗、路由追踪、验收口径 |
| `.agents/skills/portal-table/SKILL.md` | 列表页：`DataTablePage` 结构、4/5/3/2 栅格、范围占两列、`portal-filter-actions` 贴末列、`#toolbar .table-actions` 与 `#actions` 的归属、表头边界、高度/分页、特殊工作区、跨文件子组件筛选、`:has()` 兼容性 |
| `AGENTS.md` | 入口索引（何时读哪个 skill）+ 不可省略的硬约束摘要 |
| `docs/features/layout-system/gi-theme.md` | 数值与文案规范（4/5/3/2、8px、24px、按钮归属表） |
| `scripts/check-ui.mjs` + `scripts/ui-exceptions.json` | 可执行约束：筛选按钮位置、查询 primary、重置默认、`#actions` 不放表格操作；例外按文件/规则/值/原因登记 |
| `.claude/skills/project-feature-implementation`、`project-code-review` | 脚手架模板与评审清单同步为 `DataTablePage` + `table-actions` + 栅格自适应，移除 `ContentWrap + !w-240px` 旧写法 |

### frontend-starter

| 位置 | 内容 |
| --- | --- |
| `.agents/skills/table-page/SKILL.md` | React/antd 侧：`.query-form` 4/5/3/2 栅格、`.query-form__actions` 贴末列、`toolbar` 与 `actions` 归属、子组件筛选、`:has()` 兼容性、静态检查边界 |
| `AGENTS.md` | skill 表登记 `table-page` 的职责；硬性规定增加筛选区与按钮归属 |
| `docs/layout.md` | 筛选与操作区布局值 |
| `src/styles/global.css` | 栅格与按钮定位的实际实现（`.data-panel__filter .query-form`、`:has(.ant-picker-range)`、`.query-form__actions`） |
| `src/examples/pages/RecordsPage.tsx` | 可复制的样例（查询/重置 `<Space className="query-form__actions">`） |

### 未沉淀/不沉淀

- 一次性页面修复的细节留在本审计记录，不写进 skill。
- 历史批次里“独占末行”的描述保留在对应日期条目中，代表当时实现；最新行为以 4/5/3/2 与“贴末列”为准。
- starter 没有与 portal 对等的静态检查（只有 tsc/ESLint/Stylelint），栅格与按钮归属需人工评审，已在 `table-page` skill 中注明。

## 2026-10-20 `/labeling-result` 改为标准筛选表单

用户要求 `label/labeling-result` 也用 `#filter` 的标准表单，即使目录/标签数据来自远程。

- 原结构：`#filter` 里是自建 `div.search-row` + 固定宽度字段（200–240px）+ `div.search-actions`，日期范围被全局样式锁死 220px，绕过公共栅格。
- 改法：
  - 换成 `<el-form :inline="true" label-width="88px" @submit.prevent>`，每个控件包 `el-form-item` 并补中文标签（目录 / 标签 / 标签值 / 实体类型 / 实体 ID / 来源 / 创建时间）；
  - 目录树仍用 `el-tree-select` 懒加载远程数据，标签联动逻辑不变；ENUM 与 NUMBER 两种「标签值」控件保留，NUMBER 的比较符+数值组合继续用 `.field-tag-value--number` 容器；
  - 查询/重置改为 `<el-form-item class="portal-filter-actions">`，查询 primary、重置默认，贴末列；
  - 删除 `.search-row`、`.search-field`、`.search-actions`、字段固定宽度、日期范围 220px（scoped 与非 scoped 两处）等失效样式；时间范围由 `:has(.el-date-editor--datetimerange)` 占两列。
- 同步移除 `scripts/ui-exceptions.json` 中该页 `filter-button-placement` 的例外（已合规）。
- 检查：`check:ui` 569 文件 / 414 样式块 / 0 违规；SFC 编译通过；`eslint --fix` 0 error；`pnpm build:test` 通过，日志 `output/ui-alignment/labeling-filter-build.log`。
- 未覆盖：未登录真实页面确认懒加载目录树、NUMBER 组合控件与新栅格的换行表现。

## 2026-10-20 其余特殊筛选页栅格对齐与例外清单

用户追问“其他页面改了吗”。做了一次全量扫描：所有 `DataTablePage` 的 `#filter` 里，标准 inline 表单已自动继承公共栅格；仍有自建筛选布局的页面逐个处理或登记为例外。

- 本轮对齐：
  - `data/retrieve/components/DataSearchPage.vue`（数据检索）：`.metadata-filter-grid` 固定 3 列改为 4/5/3/2，日期控件纳入 `flex: 1`；筛选操作行本就只有查询/重置。
  - `label/collect_tag/*`（打标计划/记录/访问码/台账，共 4 页共用 `collect-tag.scss`）：`.ds-filter-grid` 固定 3 列改为 4/5/3/2；`.ds-filter-btns` 仍是网格内的右对齐单元。
  - `data-label/clip`（Clip 台账）：`.clip-query-fields` 固定 4 列、`.clip-query-times` 固定 3 列，均改为 4/5/3/2。
- 保留为例外（结构本身不是标准筛选表单）：
  - `label/labeling-result`：已改为标准筛选表单（见前面 `/labeling-result` 批次），不再属于例外。
  - `data/mining/task`：列表把状态/关键字筛选放在 `#toolbar` 的紧凑 filter-bar（含总数），是工具栏式筛选，不是 `#filter`。
  - `data/dataset/components/clipFilter`：数据集创建流程内的 Clip 筛选，属于向导步骤，不是列表页筛选。
- 检查：`check:ui` 569 文件 / 415 样式块 / 0 违规；改动的 SFC 编译通过；`pnpm build:test` 通过，日志 `output/ui-alignment/other-pages-build.log`。
- 未覆盖：未登录真实页面逐页确认 4/5 列下各业务字段（多选、长占位符、时间范围）的换行与截断。

## 2026-10-20 `/dataset` 列表筛选对齐公共栅格

用户要求 dataset 页也按新规则处理。

- `data/dataset/components/DatasetListFilter.vue` 原来是自建 `.filter-grid`（固定 3 列）+ `.filter-footer`（关键字 + 右对齐查询按钮），没有走公共栅格。
- 改法：表单加 `:inline="true"` 交给 `DataTablePage` 栅格（默认 4 列 / ≥1920px 5 列 / ≤1280px 3 列 / ≤1024px 2 列）；删除 `.filter-grid`、`.filter-footer`、`.query-actions` 三个自建容器；关键字项作为普通字段占两列（≤1024px 回到一列）；查询/重置改为 `<el-form-item class="portal-filter-actions">`，查询 primary、重置默认，贴末列。
- 同一页面（`DatasetListView`）的「新建数据集」已在 `#toolbar .table-actions`，本次只清理了多余空行。
- 另一个 dataset 页 `label/dataset`（`/data-labeling/task/dataset`）在上一批已改为 `#toolbar .table-actions` + `portal-filter-actions`，本轮自动继承新的 4/5/3/2 栅格。
- 检查：`check:ui` 569 文件 / 415 样式块 / 0 违规；SFC 编译通过；`eslint --fix` 0 error；`pnpm build:test` 通过，日志 `output/ui-alignment/dataset-filter-build2.log`。
- 未覆盖：未登录真实页面观察 4 列下长占位符与关键字项的实际换行（该页依赖数据集列表接口）。

## 2026-10-20 `/data-mining/search` 特殊检索页对齐

用户指出该路由没有跟上筛选与按钮规则。核对后：该页在 `0aefa980b` 批次改过配色/状态，但未参与后续栅格与按钮归属调整。

- 该页是特殊工作区（统计卡 + 采集时间快捷项 + 条件下拉 + 条件 chip + 分布面板 + Clip 结果表），不套 `DataTablePage` 的 `#filter`，保留业务结构。
- 对齐内容：
  - `.metadata-filter-grid` 由固定 3 列改为与公共栅格一致（默认 4 列、≥1920px 5 列、≤1280px 3 列、≤1024px 2 列），字段控件 `flex: 1` 撑满单元格；
  - 筛选操作行只留「查询（primary）/重置（默认）」；
  - 「存为挖掘任务」从筛选操作行移到结果面板头部右侧（与「查询执行信息」同组）。
- 未改：统计卡、时间快捷项、条件构建器、分布面板、结果表工具栏的圈选条均按业务保留。
- 检查：`check:ui` 569 文件 / 415 样式块 / 0 违规；SFC 编译通过；`eslint --fix` 0 error；`pnpm build:test` 通过，日志 `output/ui-alignment/mining-search-build.log`。
- 未覆盖：未登录真实页面观察该页栅格与按钮位置（该页依赖检索接口数据）。

## 2026-10-20 规则落地：skill、共享组件、静态检查

用户追问规则是否只写在文档里。本轮补齐到四个位置：

- **Skill 拆分**：列表页规则从 `portal-ui` 拆到独立的 `.agents/skills/portal-table/SKILL.md`（页面结构、筛选栅格 3/4/2 列、范围占两列、按钮归属、表头边界、高度与分页、检查规则）；`portal-ui` 只保留主题、外壳、弹窗等通用规则，并在入口表里指向 `portal-table`。`AGENTS.md` 的“页面样式任务入口”改为按任务类型分别读两个 skill，`HANDOFF.md` 同步。
- **工作区规则**：`AGENTS.md` 的“必须遵守”替换为同一套栅格与按钮归属描述，明确“不要把列表操作按钮放页面右上角”。
- **其他 skill**：`.claude/skills/project-feature-implementation/SKILL.md` 的“关键规则”原本教两个 `ContentWrap` + `!w-240px` 固定宽度，已改为单个 `DataTablePage` + `#toolbar .table-actions`，固定宽度改为栅格自适应。
- **共享组件（依赖）**：`DataTablePage` 提供 `.data-panel__filter` 栅格、`:has()` 范围占两列、`.portal-filter-actions` 贴末列、`.data-panel__toolbar :deep(.table-actions)` 右对齐、未传 `title` 时用路由菜单标题补位；`trigger/styles/_query-form.scss` 改为复用公共栅格。
- **静态检查**：`scripts/check-ui.mjs` 新增四条规则——
  - `filter-button-placement`：`DataTablePage` 的 `#filter` 内按钮必须位于 `.portal-filter-actions`；
  - `filter-search-primary`：查询/搜索/确认必须是 `type="primary"`；
  - `filter-reset-default`：重置不能是 primary；
  - `actions-table-button`：`#actions` 不应出现新建/导入/导出/批量/上传类表格操作。
  例外精确登记在 `scripts/ui-exceptions.json`：`data-label/clip`（自定义筛选容器，按钮已右对齐且搜索为 primary）、`trigger/release-management`、`trigger/rule-engine`（整页向导/编辑器入口）。
- 配套迁移：`data/tagger-backfill` 的「新建补扫作业」从 `#actions` 挪到 `#toolbar`（与任务 ID 直达输入同一工具栏），使 `#actions` 只剩两条真正的页面级流程。
- 结果：`check:ui` 569 文件 / 415 样式块 / 0 违规；`node --check scripts/check-ui.mjs` 通过；`pnpm build:test` 通过，日志 `output/ui-alignment/rules-build.log`。
- 未覆盖：新检查只做模板 AST 结构判断，不校验视觉对齐；`:has()` 与栅格表现仍需真实页面验收。

## 2026-10-20 筛选区栅格化（3/4/2 列、范围占两列、操作贴行尾）

用户反馈筛选字段“对不齐”，提出按屏宽 3/4 列、范围控件占两列、操作按钮贴行尾。

- `DataTablePage` 的 `.data-panel__filter` 由 flex 换行改为 grid：
  - 默认 4 列；`@media (min-width: 1920px)` 5 列；`@media (max-width: 1280px)` 3 列；`@media (max-width: 1024px)` 2 列；间距仍为 12px / 24px。
  - 单元格内控件统一 `width: 100% !important`，覆盖业务页的 `!w-240px` 等固定宽度；`el-form-item` 撑满单元格，列起点对齐。
  - 日期范围类（`el-date-editor--daterange` / `--datetimerange` / `--monthrange`）通过 `:has()` 占两列。
  - `.portal-filter-actions` 改为 `grid-column: -2 / -1`：末行有空位时与字段同行、贴行尾；行满时自动另起一行并落在行尾。
- `trigger/styles/_query-form.scss` 移除自带的 4 列 grid 与 `actions: 1 / -1`，改为复用公共栅格（保留标签宽度与 `__item--wide` 两列规则）。
- 浏览器实测（独立栅格样例页，非业务页面）：1512px 宽 4 列、列起点 33/401/769/1137，操作区与最后一行同行且右缘 1481（面板右缘 1498）；1920px 宽 5 列，操作区落在第 5 列（x=1537）；1280px 宽 3 列；1024px 宽 2 列。
- 检查：`check:ui` 569 文件 / 415 样式块 / 0 违规；SFC 编译通过；`pnpm build:test` 通过，日志 `output/ui-alignment/filter-grid-build.log`。
- 限制：`:has()` 依赖 Chrome 105+ / Safari 15.4+ / Firefox 121+，旧浏览器下范围字段退回一列；未登录真实业务页面验证实际字段组合与弹窗内筛选。

## 2026-10-20 `/data-labeling/task/list` 筛选与操作区归位

用户指出该页「搜索 / 重置 / 新建送标任务」位置不对，跑到了 filter 里面。

- 现象：`label/task/index.vue` 从未迁移，结构是「`ContentWrap` 里放筛选表单 + 两个独立 `DataTablePage`（任务维度 / Clip 维度）」。表单用内联 `justify-content: space-between`，搜索/重置/新建送标任务三个按钮和字段挤在同一个筛选卡片里，搜索还不是 primary。
- 修复：合并为一个 `DataTablePage`：字段进 `#filter`，搜索（primary）/重置放进 `.portal-filter-actions` 独占末行右对齐；「新建送标任务」进 `#toolbar` 的 `.table-actions`（表格右上方）；两张表改为同一默认插槽内的 `v-if / v-else`，分页按维度切换；删除外层 `ContentWrap` 与内联布局。
- 实测限制：Playwright 会话处于关闭状态，本轮未做真实页面截图；结构、编译与构建已校验。
- 检查：`check:ui` 569 文件 / 418 样式块 / 0 违规；该 SFC 编译通过；`eslint` 0 error；`pnpm build:test` 通过，日志 `output/ui-alignment/task-list-build.log`。

## 2026-10-20 表格相关操作统一移到表格右上方

用户指出数据标注（`data-labeling`）里大量页面把按钮放在页面右上角不合适：与表格相关的按钮应放表格右上方，而不是页面右上方。

- 规则调整（`gi-theme.md`）：`#toolbar` 承接与表格数据相关的操作（新建行、导入、导出、上传、批量删除、批量配置、展开/折叠、刷新、每页条数），内容用 `<div class="table-actions">` 包裹，由 `DataTablePage` 公共样式整行右对齐；`#actions` 只保留与表格数据无关的页面级入口（如「新建发布」向导）。
- 组件：`DataTablePage` 的 `.data-panel__toolbar` 增加 `:deep(.table-actions)` 样式（flex、右对齐、8px 间距、清除按钮左边距）。
- 迁移：55 个列表页把 `#actions` 中的按钮移到 `#toolbar`，涉及 data-label 5 页、label 4 页、data/dataset、system 19 页、infra 17 页、openPlatformAdmin 3 页、trigger 2 页等；`#actions` 仅保留 `trigger/release-management`（新建发布向导）、`trigger/rule-engine`（新建引擎进入编辑器）、`data/tagger-backfill`（补扫作业有标题且表格工具栏已有就近输入）。
- 效果：`/data-labeling/requirement`、`/data-labeling/taskManage/task`、`/data-labeling/task/dataset` 等页面不再有孤立的页面右上角按钮，操作按钮位于筛选区下方、表格右上角，页面头部不再出现（这些页面本来没有标题）。
- 检查：`check:ui` 569 文件 / 418 样式块 / 0 违规；57 个改动 SFC 编译通过；`eslint --fix` 0 error；`pnpm build:test` 通过，日志 `output/ui-alignment/table-actions-build.log`。
- 未覆盖：Playwright 会话仍处于关闭状态，本轮未做真实页面截图与高度实测；工具栏新增一行会使表格可视高度减少约 48px。

## 2026-10-20 列表页头部标题补位

用户反馈 `/data-labeling/requirement` 的「新建需求」在右上角、左侧一片白，很难看。根因是上一轮把额外按钮迁进 `#actions` 后，`DataTablePage` 没有 `title`，头部只剩右侧按钮。

- `DataTablePage` 增加标题补位：未传 `title`、存在 `#actions`、且不在弹窗内（`embedded` 或 `.el-dialog` 后代）时，取 `route.meta.title` 并用 `t()` 解析，作为头部标题；`title` 显式传入时行为不变。
- 影响 45 个只有操作按钮、没有标题的列表页（data-label 5、label 4、infra 17、system 19 等），头部变成「菜单标题 + 右侧操作」；弹窗内嵌列表不受影响。
- 规则同步写入 `gi-theme.md`：未传 `title` 时会用路由菜单标题补位。
- 检查：`check:ui` 569 文件 / 418 样式块 / 0 违规；`eslint` 该文件 0 error（既有的 `vue/html-indent` warning 属改造前遗留）；SFC 编译通过；`pnpm build:test` 通过，日志 `output/ui-alignment/header-title-build2.log`。
- 未覆盖：Playwright 会话已关闭，未重新登录截图；标题取的是路由 `meta.title`（后端菜单名），未在真实菜单下逐页确认文案。

## 2026-10-20 恢复被压缩掉的页面提示

用户反馈改造过程中“一部分提示被改没了”。逐页比对 `0aefa980b` 与当前模板文本后，确认两处真正丢失的信息：

- `/tag/manager/tagger-pending-event`：原来的信息条（隔离事件成因 + 重放后重置 WAITING、刷新等待窗口、由重处理调度器再次驱动、链路幂等）在改为 `DataTablePage description` 时只保留了前半句，调度语义整段丢失。已恢复为面板上方的 `el-alert type="info"` 完整文案，`description` 退回为「隔离事件（QUARANTINED）需人工研判后授权重放；共 N 条」。
- `/tag/manager/backfill-task` 的「Gap 对账导入」页签：原 `el-alert type="warning"` 被改写成 `ContentWrap description`，丢掉了「清理无主多余行需显式勾选；当前为数仓 T+1 候选清单的人工导入入口」这句。已恢复 warning 信息条（title + description 原文），`ContentWrap` 只留标题。
- 其余页面逐项核对后提示仍在：`BackfillDetailView` 的结束原因 / COMPLETED_WITH_ERRORS 告警、`TaggerDetailView` 的覆盖率与流水线/标签绑定提示、`DatasetCreateStep*` 与两个状态弹窗的 `ds-alert`、`trigger/rule-engine` 的规则冲突告警、系统页 `doc-alert` 均未丢失。
- 检查：`check:ui` 569 文件 / 418 样式块 / 0 违规；两个文件 `eslint --fix` 0 error；SFC 编译通过；`pnpm build:test` 通过，日志 `output/ui-alignment/restore-hints-build.log`。
- 未覆盖：本轮 Playwright 会话已关闭，未重新登录做真实页面截图，恢复后的位置与高度仅做源码与构建校验；如需按页确认请指定路由。

## 2026-10-20 筛选与操作区规则化：额外按钮入 `#actions`、查询统一 primary

用户要求把“额外按钮放表单右上方”写成规则与样例，并指出当前筛选区存在两种排列（有的与字段同行、有的独占一行），且搜索/确认按钮没有 primary 颜色。

- 规则与样例：`docs/features/layout-system/gi-theme.md`「页面、表格与筛选」一节重写示例，明确三类区域：
  - `#actions`：所有非查询/重置的页面操作（新建、导入、导出、上传、批量配置、批量删除、展开/折叠、刷新缓存），放面板头部右侧；
  - 筛选操作行 `.portal-filter-actions`：只放「查询/搜索/确认」（primary）与「重置」（默认），独占末行右对齐；
  - `#toolbar`：仅放表格自身工具（每页条数、刷新、已选 N 条操作条）。
  - 同时写明禁止在 `el-form` 上写内联 `justify-content: space-between`、禁止把按钮塞进自建 div 靠 `justify-content` 摆放（内层 div 收缩后按钮会停在左侧）。
- 代码迁移：
  - 42 个页面把「查询/搜索/重置」之外的所有按钮从筛选操作行迁到 `#actions`（infra 17、system 17、trigger 4、label 4）；筛选行只剩查询与重置。
  - 42 个页面的搜索按钮补 `type="primary"`（此前多为白色默认按钮）。
  - `label/dataset`、`label/provider`、`label/project`、`label/delivery` 四个页面同时拆掉字段包裹层与内联 `space-between`，改用 `portal-filter-actions`；「新建数据集 / 新建供应商 / 新建项目 / 导入 CSV」进 `#actions`。
  - `infra/dataSourceConfig` 原先只有「新增 / 批量删除」，迁移后筛选为空，已删除空 `#filter` 插槽。
- 实测（`localhost:5175`，真实数据，1280×720）：
  - `/system/user`：头部 45px 放「新增/导入/导出/批量删除」，筛选行只剩「搜索（primary）/重置」，重置右缘距面板 17px，四个头部按钮单行不换行；无横向溢出。
  - `/system/menu`：头部「新增/展开折叠/刷新菜单缓存」；`/system/dict`：头部「新增/导出/批量删除」；两页筛选行均为「搜索 primary + 重置」且右对齐。
  - `/data-labeling/task/dataset`：头部「新建数据集」，筛选行「搜索 primary + 重置」右对齐。
  - 所有抽查页 `scrollWidth == clientWidth`。
- 检查：`check:ui` 569 文件 / 418 样式块 / 0 违规（样式块减少来自删除内联 style）；`eslint --fix` 后 0 error；92 个改动 SFC 编译通过；`pnpm build:test` 通过，日志 `output/ui-alignment/filter-actions-build.log`。
- 未覆盖：`system/dept`、`infra/codegen`、`infra/dataSourceConfig`、`trigger/release-management` 等页在当前账号前端路由下返回 404（后端菜单未挂载），只做了源码与编译检查；390px 窄屏头部按钮换行、暗色主题未复检。
- 保留差异：`data-label/clip` 使用自定义筛选容器（`.clip-query-actions`），已是独占末行右对齐且搜索为 primary，未强制改为 `portal-filter-actions`；`label/labeling-result` 已在后续批次改为标准表单。

## 2026-10-20 `/data-labeling/taskManage` 筛选操作区右对齐、主按钮与额外操作归位

用户指出 `/data-labeling/taskManage/batch` 的搜索、重置没有靠右；搜索应为 primary；「批量配置供应商」也不在右侧，并强调这类额外按钮应放在表单右上方。

- 现象一：`data-label/batch/index.vue` 的筛选表单自己写了内联 `display:flex; justify-content: space-between; align-items:center`，左侧字段又包了一层 `div`。`DataTablePage` 给 `.el-form--inline` 设了 `flex-wrap: wrap`，字段换行后按钮组掉到下一行行首，`space-between` 无处生效；搜索按钮也没有 `type="primary"`。
- 现象二：`#toolbar` 里的「批量配置供应商」同样包在 `div style="display:flex; justify-content:flex-end"` 内且未设宽度，收缩后按钮停在左侧（实测左边距 273px、距右侧 859px）。
- 修复：筛选区去掉内联布局与字段包裹层，操作按钮改用公共 `<el-form-item class="portal-filter-actions">`（独占末行、右对齐、8px 间距）；搜索按钮加 `type="primary"`；「批量配置供应商」移入 `#actions`（面板头部右侧，即表单上方右侧），删除空的 `#toolbar`。
- 同批统一四个结构相同的页面：`data-label/task`、`project`、`provider`、`requirement`。它们的「新建任务 / 新建项目 / 新建供应商 / 新建需求」同样属于额外操作，已从筛选操作行移入 `#actions`，筛选区只保留搜索与重置。
- 实测（`localhost:5175`，真实数据，1280×720）：
  - `/data-labeling/taskManage/batch`：面板头部 45px 只放「批量配置供应商」，右缘距面板右缘 17px；筛选区紧跟其后，搜索 primary `#165dff`、重置默认按钮，操作行右对齐；无 `#toolbar`，无横向溢出。
  - `/data-labeling/taskManage/task`：「新建任务」在头部右缘 1247px；筛选区只剩搜索（primary）与重置，右缘同为 1247px，与头部按钮对齐。
- 未验证：`data-label/project`、`provider`、`requirement` 在当前前端路由中没有独立入口（`/data-labeling` 由微应用接管，本地只显式挂了 `taskManage`、`taskManage/batch`、`taskManage/clip`），只做了源码与编译检查，未做真实页面观察。
- 结构说明：这五个页面本身没有面板标题（改造前也没有），因此头部只显示右侧操作按钮；若需要标题，可从路由 meta 补「批次列表 / 任务列表」等文案。
- 检查：`check:ui` 569 文件 / 441 样式块 / 0 违规；5 个文件 `eslint --fix` 后 0 error；SFC 编译 5/5 通过；`pnpm build:test` 通过，日志 `output/ui-alignment/data-label-actions-build.log`。

## 2026-10-20 `/data/slice` 页头层级与批量按钮归位

用户两次指出切片数据列表的位置问题：标题应在上方；「加入已勾选」及后续按钮不该在筛选区上面，而应在表格上方；按钮样式也要调整。

- 现象：`data/slice/index.vue` 没有使用 `DataTablePage` 的 `title`，而是在 `#toolbar` 里自建 `div.flex.justify-between` 放 `h2` 与三个 `size="small"` 按钮。该内层 div 未设 `w-full`，`justify-between` 在收缩宽度内失效，按钮实际紧贴标题左侧；标题同时落在筛选区下方。
- 结构调整：标题改由 `DataTablePage title="切片数据列表"` 渲染（面板头部，20px/600，位于筛选区上方）；三个批量按钮移入 `#toolbar`（筛选区与表格之间），新增 `.slice-table-actions` 让整行右对齐；删除自建块与 `h2`。
- 样式调整：按钮不再用 `size="small"`（24px），恢复默认 32px，与同页筛选区「查询/重置」同尺寸；只保留「加入已勾选」为 primary，「一键加入筛选结果」为默认按钮，「查看抽屉箱」为 `plain`，去掉同一行两个主色按钮的重量冲突；按钮间距改为 `gap: var(--app-space-8)` 并清掉 `.el-button + .el-button` 的左外边距，徽标改用 `.drawer-badge`（4px 左距、垂直居中）替代行内 `ml-4px`。
- 实测（`localhost:5175`，真实数据，1280×720）：面板头部 41px 只放标题；筛选区 321px；工具栏 48px（上 12 / 下 4 内边距 + 32px 按钮），按钮底缘距表格 4px，右缘距面板右缘 17px；三个按钮单行不换行，无横向溢出。暗色下默认按钮为 `#141414` 底 / `#424242` 边框，与筛选区按钮一致。
- 同批顺带修正同类结构：`data/raw/index.vue`、`data/trigger/index.vue` 同样把 `h2` 写在 `#toolbar` 且没有 `title`，已改为 `DataTablePage title="原始数据列表"` / `title="Trigger数据列表"`，并删除只剩标题的空工具栏。浏览器复核两页标题均进入面板头部，筛选区紧随其后。
- 检查：`check:ui` 569 文件 / 477 样式块 / 0 违规；三个文件 `eslint` 0 error；SFC 编译通过；`pnpm build:test` 通过，日志 `output/ui-alignment/slice-toolbar-build.log`。
- 未覆盖：390px 窄屏下按钮换行、抽屉箱与批量加入的写操作流程、`/data/clip`（其工具栏是「Clip 列表 + 总数」统计行，结构不同，未改动）。

## 2026-10-20 采集打标模块日期控件边框统一

用户指出 `/tag/collection/record` 筛选区两个日期选择器边框明显比同排输入框深，其他表单也有类似情况。

- 根因：`collect_tag` 的 `ds-*` 体系里，`ds-input` / `ds-select` 用 `1px solid var(--app-color-border)`，而 `el-date-picker` 被单独覆盖成 `box-shadow: 0 0 0 1px var(--app-color-black) inset`。注释写的是 `#d9d9d9 边框`，实际取的是纯黑 token（实测 `rgb(0,0,0)`，与其他输入框的 `rgb(229,230,235)` 相差极大）。同一段样式在 `collect-tag.scss`（筛选区）和 `CollectPlanCreateDialog.vue`（计划弹窗，`:deep` 副本）各写了一份，所以改动一处不影响另一处。
- 修复：在 `collect-tag.scss` 的 `.ds-detail` 作用域内收敛为一条公共规则（30px 高、`1px var(--app-color-border)` inset 边框、聚焦主色 + 12% 光晕），筛选区只保留 `flex/width` 布局；删除计划弹窗里的重复 `:deep` 覆盖。弹窗根节点带 `ds-detail`（`AppDialog` 透传 class），因此页面与弹窗共用同一条规则。
- 顺带修正：`AccessCodeCreateDialog` 的过期时间选择器此前是 Element 默认 32px 高、旁边 `ds-input` 是 30px，现统一为 30px。
- 影响路由与组件：`/tag/collection/record`（`record/index.vue`）、`/tag/collection/ledger`（`clip/index.vue`）、`/tag/collection/plan` 新建计划弹窗（`CollectPlanCreateDialog.vue`）、`/tag/collection/access_code` 生成/编辑访问码弹窗（`AccessCodeCreateDialog.vue`）。
- 真实页面实测（2026-10-20，`localhost:5175`，真实接口数据）：修复前日期控件 `box-shadow: rgb(0,0,0) 0 0 0 1px inset`、其他字段 `#e5e6eb`；修复后全部为 `rgb(229,230,235) 0 0 0 1px inset`，高度统一 30px。暗色下 token 为 `#424242`，日期控件与其他输入框一致（背景同为 `rgb(20,20,20)`）。聚焦态为 `#165dff` 1px + 12% 光晕。
- 检查：`check:ui` 569 文件 / 477 样式块 / 0 违规；`stylelint` 对 `collect-tag.scss` 0 问题，`CollectPlanCreateDialog.vue` 由改造前 97 条降到 94 条（均为既有 format 规则，未整文件重排）；两文件 `prettier --check` 在改造前后同样不通过（既有格式，未顺手格式化）；`pnpm build:test` 通过，日志 `output/ui-alignment/date-border-build.log`。
- 未覆盖：390px 窄屏、Firefox/Safari、日期弹层打开后的选中态、以及 `ds-*` 体系未迁移的其余页面（`plan/detail` 的静态展示区等）。

## 2026-10-20 版本管理、补扫作业、待处理事件三页对齐

用户指出 `/tag/manager/label/version`、`/tag/manager/backfill-task`、`/tag/manager/tagger-pending-event` 与期望样式不一致。按「统计卡保留 + 列表换表格」和「页头层级 / 容器留白 / 筛选栏 / 顶部说明区」四类问题处理。

- `label/version/index.vue`：移除自绘 `h1` 24px hero、自定义搜索栏、版本卡片列表和 `.page-bottom` 分页；改为一个 `ContentWrap` 承载 4 个统计卡（浅底 4px 卡片），下面一个 `DataTablePage`（标题「版本管理」+ 说明 + 标准筛选 + 带 `border` 的表格 + 公共 `Pagination`）。版本号改为链接打开标签树，状态使用 `portal-status-chip`，操作收敛为 `link` 按钮。同时删除 `fitHeight()` 一次性视口测量、注入 `section:has(> .version-page)` 全局样式的做法，改用 `DataTablePage` 自身高度。
- `tagger-backfill` 的 `BackfillListView`：移除面板外的自绘 `.page-heading`，页面标题/说明/「新建补扫作业」移入「作业列表」页签的 `DataTablePage`（`title` / `description` / `#actions`）；Gap 对账页签从「`el-alert` + 自绘 `.surface` 卡片」改为两个 `ContentWrap`（导入表单、结果摘要），说明文案进入 `description`；移除 `.tagger-page` 额外 24px 底部留白；`tagger.scss` 删除已无引用的 `.page-heading` 与 `.page-alert`。
- `tagger-pending-event` 的 `PendingEventListView`：移除面板上方超长 `el-alert`，说明收敛到 `DataTablePage` 的 `description`，页面从面板开始，不再有独立告警区占位。
- `tagger.scss` 删除已无引用的 `.page-alert`。
- 检查：`check:ui` 569 个文件、479 个样式块、0 条违规；3 个改动模板 SFC 编译通过；`eslint --fix` 后 0 error；`stylelint` 通过；`pnpm build:test` 通过，日志 `output/ui-alignment/tag-three-build.log`。未运行全量类型检查。
- 真实浏览器验收（2026-10-20，`localhost:5175`，admin 登录，真实接口数据；验证码通过接口求解后回填 token）：
  - `/tag/manager/backfill-task`：13 条作业；页签在内容区顶部，「作业列表」面板标题 20px/600、说明 13px、筛选/工具栏/表格/分页在同一面板；「Gap 对账导入」为单个 `ContentWrap`（454px）；固定列表头分隔线修复后为 `#e5e6eb`。
  - `/tag/manager/tagger-pending-event`：1 条隔离事件；面板标题 20px/600，说明承载原告警文案，无独立告警块，无横向溢出。
  - `/tag/manager/label/version`：11 条版本；统计卡面板 122px（4 张浅底卡），表格面板标题 20px/600，分页 24px；暗色下统计卡底 `rgba(255,255,255,0.04)`、文字 85% 白。
  - 三页在 1280 宽下 `scrollWidth == clientWidth`；表格单元格 14px/8px 内边距，表头 600 字重。
- 同批修复公共主题：Element 的 `.is-scrolling-left.el-table--border .el-table-fixed-column--left.is-last-column` 会把固定列表头分隔线覆盖成 `--el-table-border`（实测 `#f2f3f5`）。在 `theme.scss` 增加同等权重规则后，实测恢复为 `--app-color-border`（`#e5e6eb`），影响所有使用固定列的表格。
- 检查：`check:ui` 569 文件、477 样式块、0 违规；`stylelint`、`prettier --check` 通过；`pnpm build:test` 通过，日志 `output/ui-alignment/theme-fixed-build.log`。
- 未覆盖：390 窄屏、暗色下的补扫/待处理两页、Firefox/Safari、Gap 对账提交与任何写操作。
- 结构保留项：补扫作业仍用 `el-tabs` 组织「作业列表」与「Gap 对账导入」两个页面，页签本身放在内容区顶部；两个页签各自是标准面板（`DataTablePage` / `ContentWrap`），没有再把页头放在页签外。

## 2026-10-20 /tag 路由样式统一（Tagger 记录、补扫、待处理、详情）

用户指出 `/tag` 路由下仍有大量未统一样式。复核后确认问题不在“文件没改”，而在之前的检查只看了容器与 `border` 等结构点：

- 之前的自动检查只判断 `DataTablePage` / `ContentWrap` / `border` / `<el-pagination>` 是否存在，`check:ui` 又只校验颜色、字号、圆角等 token。Tagger 这一组页面全部通过这两类检查，但各自维护 `.page-heading`、`.table-header`、`.pagination-row`、`.surface`、`.back-button` 等私有版式，因此“源码检查通过”被误当成“样式已统一”。
- HANDOFF 里已明确 Tagger 记录、回放详情和共享 `.tagger-page` 页面“未验收”，本次把这些页面真正逐文件对照了 gi-theme。

本批修正：

- `TaggerRecordsView.vue`：页头从 `DataTablePage` 外移入 `title` / `description`；删除自绘 `.table-header` 工具栏；去掉 `.pagination-row` 包装；筛选内联宽度改为 `!w-*`。
- `BackfillListView.vue`：保留页签上方的页面级页头（标签页语义需要），统一为 20px/28px/600；工具栏去掉重复的「作业列表」标题；去掉 `.pagination-row`；内联宽度改为 `!w-*`。
- `PendingEventListView.vue`：由自绘 `.surface` + `.table-header` 面板改为 `DataTablePage`，标题/条数进 `title` / `description`，每页条数与刷新进 `#toolbar`，表格使用插槽高度。
- `TaggerRecordDetailView.vue`、`BackfillDetailView.vue`：详情头从 `.surface.detail-header` 改为 `ContentWrap` + `#header`，返回按钮改为 `el-button`，与 `TaggerDetailView` 保持一致；`TaggerDetailView` 的返回按钮同样改为 `el-button`。
- `tagger.scss`：页标题补 600 字重；`.meta-bar` 虚线改实线、字号改 13px、加粗值改 600；删除已无引用的 `.table-header`、`.table-header-tools`、`.pagination-row`、`.table-surface`、`.detail-header`、`.detail-title-row h2`、`.back-button`。
- 检查：`node scripts/check-ui.mjs` 569 个文件、480 个样式块、0 条违规；6 个改动模板 SFC 编译通过；`stylelint` 通过；`eslint` 0 error（存在既有 `html-indent` warning，本批未整体重排文件）；AST border 复查 139 个表格、0 缺失；`pnpm build:test` 通过，日志 `output/ui-alignment/tag-unify-build.log`。未运行全量类型检查。
- 未覆盖：没有浏览器观察，页头与 `ContentWrap` 内元信息条的实际间距、补扫页两个页签、待处理事件表格高度、暗色与窄屏均未验证。

仍未统一（同一 `/tag` 路由组，属另一套设计系统）：

- `/tag/collection/plan/detail`（`label/collect_tag/plan/detail.vue`）及 `collect_tag` 的抽屉/弹窗继续使用 `ds-*` 私有体系（自定义卡片头、`ds-back-btn`、`ds-btn`、`ds-tag`），与 `data/dataset` 共用 `collect-tag.scss`。此前已按「保留 `ds-*` 结构」的决定不动；若要统一，需要连同 dataset 新建/详情一起决定。

## 2026-10-20 表格 border 补齐与三个 Trigger 页眉

- 用 `@vue/compiler-sfc` AST 复查全仓 139 个 `el-table`（能正确处理属性值里的 `>`），补齐 10 个文件、12 处缺失的 `border`：`Profile/components/UserSocial.vue`、`data/tagger/components/TaggerRecordDetailView.vue`（2 处）、`data/tagger-backfill/components/BackfillDetailView.vue`、`data/tagger-pending-event/components/PendingEventListView.vue`、`label/catalog/components/TagTable.vue`、`label/collect_tag/components/ClipDetailDrawer.vue`、`label/workbench/components/OverviewTable.vue`、`openPlatformAdmin/authorization/index.vue`（2 处）、`openPlatformAdmin/groups/GroupApisDialog.vue`、`infra/codegen/ImportTable.vue`。复查后普通表格缺 `border` 数量为 0。
- 补齐 Trigger 剩余三个页面的页眉：`config-management`（配置管理）、`rule-management`（规则管理）、`event-center`（事件中心）分别使用 `DataTablePage` 的 `title` / `description`；「新建配置」「新增规则」从筛选操作行移到 `#actions`，筛选行只保留查询/重置。列设置等表格工具仍留在 `#toolbar`。
- 检查：`node scripts/check-ui.mjs` 569 个文件、492 个样式块、0 条违规；AST border 复查 139 个表格、0 缺失；13 个改动模板 SFC 编译通过；改动文件 `eslint` 通过；`pnpm build:test` 通过，日志 `output/ui-alignment/border-title-build.log`。未运行全量类型检查。
- 未覆盖：没有浏览器观察。`UserSocial` 原本 `:show-header="false"`，补 `border` 后的实际观感未确认；新建按钮从筛选行移到页头属于交互位置变化，未点击验证；暗色与窄屏未验。

## 2026-10-20 Trigger 路由页头与分页统一

Trigger 下 27 个文件已在「第一遍修改」提交中改过，本批只处理复核发现的偏差；未做真实浏览器验收。

- 页头统一：`release-management`、`upload-task`、`vehicle-info`、`rule-engine` 原先各自在 `#toolbar` 里自绘标题（16px/700、`<strong>` 默认字号、`.page-heading` 在面板外），现在统一使用 `DataTablePage` 的 `title` / `description` / `#actions`，并删除对应旧样式。发布列表说明文案改由组件 `description` 承载（13px/1.5 secondary）。
- 分页统一：`rule-engine` 规则列表、`vehicle-info` 在线历史（AppDialog 内）两处直接 `<el-pagination>` 换成公共 `Pagination`。`rule-engine` 去掉与分页总数重复的「共 N 条」；`vehicle-info` 的 `historyPageSize` 改为 `ref`，以支持切换每页条数，分页显示条件从「超过 10 条」改为「有历史记录」。
- 内联宽度：`rule-engine` 两处 `style="width: 280px"` 改为 `!w-280px`；`LimitEditor` 的 150px 移到 `rule-engine.scss` 的 `.limit-exceed`。`LimitEditor` 其余结构与逻辑未动。
- 更正一条此前的误判：`event-center/components/EventDetailPanel.vue` 的 fileTypes 表格本身已有 `border`，此前的行内正则因 `v-if` 表达式里的 `>` 截断而误报，本批没有改它。
- 检查：`node scripts/check-ui.mjs` 569 个文件、492 个样式块、0 条违规；5 个改动模板 SFC 编译通过；改动文件 `eslint`、`stylelint`、`git diff --check` 通过；`pnpm build:test` 通过，日志 `output/ui-alignment/trigger-build.log`。未运行全量类型检查。
- 未覆盖：没有浏览器观察，页头与筛选/表格的实际间距、分页在弹窗与表单内的观感、暗色与窄屏均未验证；也未验证切换每页条数后的下钻行为。
- 附：用 `@vue/compiler-sfc` AST 复查全仓 139 个 `el-table`，仍有 10 个文件、12 处缺 `border`，均不在 `DataTablePage` 内，属上一批「51 个表格补 border」范围之外：`Profile/components/UserSocial.vue`、`data/tagger/components/TaggerRecordDetailView.vue`（2 处）、`data/tagger-backfill/components/BackfillDetailView.vue`、`data/tagger-pending-event/components/PendingEventListView.vue`、`infra/codegen/ImportTable.vue`、`label/catalog/components/TagTable.vue`、`label/collect_tag/components/ClipDetailDrawer.vue`、`label/workbench/components/OverviewTable.vue`、`openPlatformAdmin/authorization/index.vue`（2 处）、`openPlatformAdmin/groups/GroupApisDialog.vue`。Trigger 内已无缺 border 的普通表格。

## 2026-10-20 数据集状态弹窗与创建流程分页

按「保留 `ds-*` 结构，只改弹窗和分页」的范围处理数据集，未把新建/详情迁到 `ContentWrap` / `DataTablePage`。

- `DatasetStatusModal`、`DatasetVersionStatusModal` 从手写 `div[role="dialog"]` 改为公共 `Dialog`：保留标题、数据集/版本副标题、状态 chip、状态流转提示和仿真用途的使用类型选择；取消/确认改用 `el-button` + `footer` 插槽，提交中通过 `:loading` 阻止关闭；对外 props 与 `close` / `confirm` 事件保持不变。
- 弹窗由 `Dialog` 传送到 body 后不再处于 `.ds-detail` 作用域，原嵌套样式会失效。新增 `dataset-status-dialog.scss`，按 `.ds-status-dialog` 根类定义 chip 和 info 提示样式；同时删除 `dataset-version.scss` 中已无引用的 `.ds-modal*`、`.ds-radio-*`、`.ds-alert` 旧块。
- `DatasetCreateStepValidate` 的 `el-pagination` 换成公共 `Pagination`，删除自绘 `.ds-page-bar`；用本地 ref + `watch` 同步父级 `pageNo`/`pageSize`，`@pagination` 换算回原有 `page-no-change` / `page-size-change` 事件，切每页条数仍回到第 1 页，且不会因两个事件重复请求。
- 数据集创建/详情的 `ds-*` 结构、布局、接口与 composables 未改动。
- 检查：`node scripts/check-ui.mjs` 569 个文件、495 个样式块、0 条违规；3 个改动模板 SFC 编译通过；改动文件 `eslint` 0 error（2 条既有 `html-indent` warning，位于未改动的表格行）、`stylelint` 通过、`prettier` 已应用；`pnpm build:test` 通过，日志 `output/ui-alignment/g2-build.log`。未运行全量类型检查。
- 未覆盖：没有浏览器观察，弹窗遮罩与层级、chip 间距、弹窗内使用类型单选、分页点击后的请求次数和页码回写都未实际验证；暗色与窄屏同样未验。
- `dataset-version.scss` 因执行 `prettier --write` 一并按项目格式展开了部分单行块，diff 含格式变化，不只是删除旧弹窗样式。

## 2026-10-20 地区管理、代码生成与 infra 示例批次

本批只处理源码尚未迁移的三组页面，执行方式为并行子代理（文件互斥）+ 独立复核，复核发现的问题已在本批修正。

- `/system/area`（`system/area/index.vue`）：两块独立 `ContentWrap` 合并为单个 `DataTablePage`，标题「地区管理」，`IP 查询` 放入 `#actions` 右对齐；删除外层写死 700px 容器，树形虚拟表格改用插槽数字 `tablePixelHeight`；接口为树形全量，未加分页。`getList` 自动加载、`expand-column-key`、`openForm` 行为不变。
- `/infra/codegen/edit/:tableId`（`codegen/EditTable.vue` 及 `BasicInfoForm`/`ColumInfoForm`/`GenerateInfoForm`）：`ContentWrap` 补标题与说明，保存/返回移入 header 插槽并删除 `float: right` 提交区；保留 tabs、校验、`submitForm`/`close`/`delView`。`ColumInfoForm` 表格开启 `border`，用固定高度包装层（`calc(100dvh - 340px)`，下限 320px）+ `height="100%"` 替换原来 `document.documentElement.scrollHeight - 350` 的一次性测量；另外两个子表单只补 16px 栅格间距和末项留白，字段、校验、暴露方法未变。
- demo03 `inner`/`normal` 子组件：两个内嵌子列表由 `ContentWrap` 改为普通 `el-table`（展开行内只是表格片段，不套面板，避免卡片套卡片与重复留白）；子表单去掉负 margin 和 `round`，编辑表格开启 `border`。这些表单是学生弹窗内的内嵌编辑器（props `studentId`、`expose validate/getData`），不改为独立 `Dialog`。
- 仍未迁移：数据集新建/详情 6 个组合组件（`DatasetCreateView`、`DatasetDetailHeader/Overview/Version`、`DatasetVersionTable`、`DatasetStatusModal`）及两个手写 `role="dialog"` 弹窗；按「保留 `ds-*` 结构，只改弹窗和分页」的方向留待下一批。

检查与边界：

- `node scripts/check-ui.mjs`：568 个文件、494 个样式块、0 条违规。
- 11 个改动模板用 `@vue/compiler-sfc` 单独编译通过（辅助脚本 `output/ui-alignment/check-sfc.mjs`，位于本地忽略目录）。
- 改动文件 `eslint`、`prettier --check`、`git diff --check` 通过；`pnpm build:test` 通过，日志 `output/ui-alignment/batch1-build.log`。未运行全量类型检查。
- 三组均未做真实浏览器观察：`/system/area` 登录页需滑动验证码，子代理未能进入；代码生成编辑页与 demo03 未启动开发服务。因此面板留白与表格实际高度、树形展开、展开行内子列表密度、明暗模式、窄屏和窗口缩放后的高度重测均未验证，不能据此宣称视觉验收完成。
- 未打开 IP 查询弹窗、未提交代码生成保存、未触发 demo03 任何写操作。
- 复核中确认 `DataTablePage` 的 `tablePixelHeight` 初值为 0，依赖挂载后测量；`/system/area` 与已迁移的 `system/menu/index.vue` 同构，首帧表现仍需浏览器确认。

## 2026-10-20 Tagger 管理列表与详情补齐

用户指出 `/tag/manager/tagger` 没有正确落实新规范。实际链路为后端动态菜单路由 → `src/views/data/tagger/index.vue` → `TaggerListView.vue` / `TaggerDetailView.vue`，是本地 Vue 页面，不是 Wujie 子应用。此前列表虽然嵌入 `DataTablePage`，页面标题和新建按钮还留在外层；分页沿用旧的 `.pagination-row`，产生多余分隔和底部留白；详情继续使用旧的独立卡片头。

- 列表标题、说明、新建操作、筛选、表格和分页现在由一个 `DataTablePage` 承载；移除旧分页包装，长流水线编号省略显示并保留 tooltip。保留现有请求、筛选、URL 恢复、详情跳转和写操作逻辑。
- 详情标题接入公共 `ContentWrap`，将返回、状态和现有操作置于标题操作区；详情分区继续保留，并使用公共页面底色。详情内普通表格启用原生 `border` 列宽拖动，主题为表头保留分隔线、隐藏表体竖线。
- 桌面真实页面观察：列表返回 8 条真实 Tagger；新建弹窗通过 `AppDialog` 展示，正文表单、固定页脚在视口内；进入“编队”详情看到 2 条版本及 1 条适用来源，返回列表可用。详情标题实际计算字号 20px；内嵌表格计算表头右边线 1px、表体右边线 0px。未触发创建、编辑、上线/下线、绑定、删除等写操作。
- `node scripts/check-ui.mjs`：568 个文件、492 个样式块、0 条违规；三个 Tagger Vue 模板单独编译通过；`git diff --check` 通过；当前 test 构建通过，日志 `output/ui-alignment/tagger-build.log`。未运行全量类型检查。
- 本轮验收范围为桌面真实页面的列表、创建弹窗、详情与返回入口；未逐一检查记录页、回放详情、其他共享 `.tagger-page` 页面及移动布局，不代表 Tagger 子系统或全站全部验收。

## 2026-10-20 恢复表头分隔线与列宽拖动

根据用户反馈修正上一批“移除竖向网格线”的范围：只移除表体竖线，表头边界必须保留。Element Plus 当前安装版本的原生列宽拖动依赖表格 `border` 和列默认 `resizable`；只恢复 CSS 线条不足以启用拖动。

- 公共样式恢复表头 1px `--app-color-border` 竖线，仅隐藏标准面板内 td 的竖线；保留原生拖动命中区域和辅助线。
- 为 51 个 DataTablePage 内缺失 border 的普通表格补齐配置；公共 schema `Table` 默认开启 border，并保留传入属性覆盖能力。此数量仅说明源码处理范围，不代表 51 页视觉验收。
- 新增 `table-resize-border` 静态约束。缺少 border 的临时样本被拒绝、补齐后通过；探针已删除。组合组件与虚拟表格按实际实现继续审查。
- 真实页面观察：`/data/raw?pageSize=10&sortField=recordingName&sortOrder=asc` → `data/raw/index.vue` → `DataTablePage` / 原生 el-table。首列表头边缘出现 `col-resize` 光标，实际拖动后宽度从 280px 变为 340px；表头边线计算值 1px、表体竖线 0px。未提交业务数据，未重验筛选/排序请求流程。
- 当前静态检查与 test 构建通过，日志 `output/ui-alignment/table-resize-build.log`。补齐配置的批量编辑曾插错属性位置，已逐个修正并编译 51 个模板后重新构建通过；最终开发页面无错误覆盖层。
- 未执行本批全量类型检查；其他路由的实际拖动、复杂分组表头、虚拟表格未逐项浏览器验收。

## 2026-10-20 表格字体细淡修正

用户反馈“表格里面的字体虚”。实际比较当前可见 `/dataset` 表格与视觉基准的可见查询列表，发现字体栈、字号和主要字重已经一致，但目标根样式仍强制 `-webkit-font-smoothing: antialiased` / `-moz-osx-font-smoothing: grayscale`，视觉基准为浏览器默认 `auto`。上一批遗漏了文字栅格化设置，不能仅凭 font-family 字符串判断视觉一致。

- 移除 `src/styles/var.css` 的全局强制平滑，以及头像上传提示、验证码组件残留的局部覆盖；不增加全表字重。
- 浏览器确认目标表格的 `-webkit-font-smoothing` 已从 `antialiased` 变为 `auto`；正文仍为 14px/22px/400，表头为 14px/22px/600。
- 使用 Chrome 的实际平台字体检查：两页中文正文均为 `PingFangSC-Regular`，中文表头均为 `PingFangSC-Semibold`。同一浏览器下缩放为 1、DPR 为 1；对比只取可见表格，排除 keep-alive 隐藏 DOM。
- `check:ui` 新增 `font-rendering-override`，包含原来跳过的主题 CSS 入口，防止再次强制灰阶平滑。当前检查为 568 个文件、491 个样式块、0 条违规；临时向主题入口注入强制平滑的负向检查确认会失败，探针已还原。
- 本次浏览器观察范围仅为真实数据集列表及视觉基准查询列表；没有重做全量路由验收、构建或类型检查。

## 2026-10-20 重新对照与实际修正

本批在已有未提交改造上继续修改。对照范围包括视觉基准的主题配置、公共 Page/DataTablePage/Modal、全局 CSS 和真实浏览器计算样式，未仅依赖迁移手册。项目后续开发只依赖本地 gi-theme.md、AGENTS、skill 和主题入口。

### 已修正的偏差

- 默认主题的主色/状态浅底、边框、hover、active 改为核对后的确定色阶；暗色主色由原来的 `#3c7eff` 改为实际 `#366edc`。占位色改为 `#c9cdd4`，填充色恢复透明度语义。
- 表头从 500 改为 600，正文 14px/22px、单元格横向 8px；列表说明恢复 secondary 色。标准表格移除竖向网格线；暗色固定表头增加实色底，防止底下列文字透出。
- 菜单恢复全宽零间隙、右侧 3px 选中线；页签区 40px 改为 45px；分页使用 24px 无实底页码、左侧总数，当前页细边框。
- 普通 ContentWrap 标题/说明/操作放入同一页眉，标题 20px/28px；内部卡片使用浅底、4px 圆角。公共表格/表单主题同时覆盖 body 下的弹窗和抽屉。
- 公共 inline 筛选统一 flex 换行与间距，清理表单上的旧负 margin；数据集关键字输入改为可收缩的 flex 字段。移除表体 180px 最小高度对窄屏分页的挤压，虚拟表格按实际容器高度测量。
- 窄屏顶栏保留租户、搜索、主题、配置、用户入口，收起次要全屏/密度/语言/消息按钮；修复右侧入口被挤出视口。
- 目录工作区去除旧装饰色条、全蓝字段标签和局部透明表头，统一面板形状、文字层级及公共分页；树形结构和现有请求/事件保留。
- 清理固定色、数字字号和圆角 UnoCSS 工具类，以及脚本样式中的固定色；Canvas 图表通过公共 Echart 在渲染时解析语义变量并随主题更新。装修器导出的业务色板逐值登记例外，不排除编辑器界面。

### 当前浏览器覆盖（真实登录与真实返回数据）

| 路由 | 实际组件 | 本批检查 | 未覆盖项 |
| --- | --- | --- | --- |
| `/dataset` | `data/dataset/index.vue` → `DatasetListView` / `DatasetListFilter` / `DatasetTable` → `DataTablePage` / `Pagination` | 桌面真实 61 条总数与当前页长编号；浅色/暗色及主色、状态浅底计算值；390×844 窄屏；API 页签切走后返回；表体内滚与分页留白 | 新建、详情、版本详情及后端写操作未重验 |
| `/open-platform-admin/apis` | `openPlatformAdmin/apis/index.vue` → `DataTablePage` / `Pagination`；`ApiForm` → `Dialog` | 真实 24 条总数；筛选换行、操作列、分页；390×844 窄屏；打开创建表单观察（不提交）；正文 scrollHeight 784px / clientHeight 450px，页脚在视口内 | 未执行提交，未模拟请求中关闭保护；其他开放平台路由未逐页重验 |
| `/tag/manager/label/catalog` | `label/catalog/index.vue` → `CategoryTree` / `CategoryDetail` / `TagTable` | 真实目录树及所选一级目录详情；修正后桌面面板、搜索、字段层级与菜单内部滚动 | 本批未展开到叶子标签表，TagTable 仅源码检查；目录/标签弹窗及写操作未验 |
| `/user/profile` | `Profile/Index.vue` → `ProfileUser` / `BasicInfo` | 真实普通页面、卡片、表单和外壳观察；未编辑字段或保存 | 其他页签、头像、保存流程未验；本页不是 ContentWrap 验收样本 |
| 其他本地路由及组合组件 | 共享主题、容器及静态扫描覆盖到的源码 | 公共样式生效范围与静态约束检查 | 未逐页做真实浏览器验收，不构成全量验收 |

窄屏最终实测 documentWidth=390；数据集面板 bottom=832、分页 bottom=819，表体 170.5px，分页保留 12px 内边距；API 窄屏分页也位于面板内。测试的尺寸覆盖、明暗外观已恢复至桌面浅色。

### 本批验证结果

- `node scripts/check-ui.mjs`：568 个源码文件、488 个样式块，0 条规则违规。`pnpm check:ui` / `pnpm check` 已接入同一入口。
- 临时负向探针确认 9 类错误会令检查以非零状态退出：旧变量引用、CSS 颜色、字号、圆角、UnoCSS 固定值、局部主题定义、未知 app token、原生弹窗、脚本颜色。探针文件已删除。
- 当前 test 构建通过。日志保存在本地忽略目录 `output/ui-alignment/build-test.log`。
- 当前全量类型检查失败：129 条诊断，日志 `output/ui-alignment/types.log`。其中目录树引用未定义 `handleScopeChange` 在 HEAD 中也存在。本批未建立完整类型基线，不能断言全部诊断均为历史问题；也不能写全量类型通过。
- 没有执行生产构建、后端写操作或外部 Wujie/iframe 内部联调。静态检查不判断全部间距、动态样式或视觉布局，不能替代逐路由观察。

## 2026-10-20 规则补齐与 dataset 修复

- 新增根目录 `AGENTS.md` 和 `.agents/skills/portal-ui/SKILL.md`，明确主题入口、组件规则和路由到实际渲染组件的追踪要求。
- `/dataset` 列表实际链路：`data/dataset/index.vue` → `DatasetListView.vue` → `DatasetListFilter.vue` / `DatasetTable.vue`。
- 已将列表的筛选、表格和分页合并为一个 DataTablePage，统一紧凑筛选和容器高度；真实登录页面已观察列表布局。
- dataset 新建、详情和版本详情未在这次修复中逐页重新视觉验收。
- 此轮当时仅有 AGENTS/skill 开发与审查指令；静态检查现状与能力边界以上方“重新对照”批次为准。不能把指令文件存在等同于强制校验通过。
- 以下数量是 2026-10-19 的历史源码快照；以下构建与类型结果也属于当时批次，不代表后续所有修改已重新验证。

## 范围

- 对照 `frontend-starter/APPLY-TO-PROJECT.md`，使用 Vue / Element Plus 实现统一规范。
- 包含本地 `data-label`、`label`、Trigger、开放平台、系统管理、基础设施、个人中心、登录页和业务组合组件。
- Wujie / iframe 外部子应用由用户维护。本地业务目录不因名称或 standalone 配置而排除。
- 后端权限菜单动态生成路由，本报告的源码覆盖不等同于特定账号菜单的真实业务验收。

## 2026-10-19 改造记录

| 范围 | 已处理内容 |
| --- | --- |
| 公共框架 | 主题变量、明暗模式、侧栏、顶栏、固定页签、搜索与窄屏导航 |
| 标准列表与内嵌列表 | 81 个视图文件使用 DataTablePage；筛选、工具栏、表格和分页位于同一面板，表体适配剩余高度 |
| URL 状态 | 68 个视图或组合逻辑文件接入 useUrlTableState；其余原始数据等保留原有 useUrlQuery；支持 ref 替换、返回恢复及重置 |
| Trigger | 列表、事件日期与 VIN 筛选恢复、规则引擎配色、状态展示及提交保护 |
| 开放平台 | API、应用、分组、授权列表；授权定位恢复；授予、移除与回滚等请求中的关闭保护 |
| 采集打标与打标器 | 列表和内嵌详情统一容器；移除强制暗色白底；独立主题映射到公共变量 |
| 数据检索与挖掘 | 真实组合组件统一面板和状态；恢复时间、排序、标签条件；保留服务端游标分页，不保存过期游标 |
| 标注任务、结果、场景与工作台 | 列表及详情适配，结果筛选显式查询，自定义工作区使用公共语义色 |
| 系统树形与数据源 | 部门、菜单虚拟表格和数据源统一面板，保留树形操作 |
| 登录与个人中心 | 登录卡片、主题入口、响应式个人中心、保存中保护 |
| 弹窗 | 业务视图原生 el-dialog 已替换为 AppDialog；长正文内滚，页脚可见，写请求绑定关闭保护；原生实现仅保留在两个公共弹窗组件内部 |
| 标签与样式 | 状态使用柔和胶囊；本地 CSS 固定配色映射为明暗语义变量；业务数据自身编码颜色按原业务保留 |

复杂树形、场景、工作台和编辑器保留业务结构，不强行变成分页表格。原有 infra 示例列表也接入公共容器，未引入新的演示业务数据。

## 2026-10-19 检查结果及边界

- test 与 prod 构建通过。
- 变更文件 ESLint 无错误；仍有既有格式警告。
- 全量类型检查仍有既有报错；按文件及 TS 错误码与改造前基线比较，没有新增诊断。
- 临时入口挂载真实主布局与事件中心、API 管理、打标计划、打标器、打标结果、数据检索、个人中心组件，检查明暗主题、面板高度和页面横向溢出；未发现运行时异常。
- 390px 窄屏检查事件中心与打标计划，文档宽度均保持 390px；表格内部保留横向滚动。
- 长表单弹窗检查正文滚动与固定页脚；模拟提交时取消按钮禁用、Esc 无法关闭。
- 前一轮已检查公共布局、URL 恢复/重置/后退与通用弹窗。临时入口、模拟数据及截图未作为业务代码保留。
- 页面检查使用本地模拟空数据；未执行真实登录后的全部权限菜单、生产数据、后端写操作及外部子应用联调。构建和源码覆盖不能替代这些业务验收。

## 2026-10-23 独立表格高度策略

用户反馈 `data-mining/search` 的 Clip 表在不同入口高度不一致：`max-height` 会随结果条数收缩，直接进入和从其他页返回时视觉高度不同。规则调整为：表格只是页面一部分时，用容器固定表体区域，表格 `height="100%"`；不使用 `max-height`。换算函数在 `src/components/DataTablePage/contentHeight.ts` 的 `getTableContentHeight(rows)`，默认 20 行。

- 已改：`data/mining/search`、`data/retrieve` 的 `DataSearchPage` 传 `auto-height` + `content-height`，20 行高度 861px。
- 页面级 `max-height` 迁移：`label/workbench/components/OverviewTable.vue` 550 → `height="550"`；`data/mining/task/index.vue` 命中 Clip 表 420 → `height="420"`。
- 保留 `max-height`：弹窗、抽屉和选择器内的表格仍按自身约束处理，包括 `ClipDetailDialog`、`ClipDetailDrawer`、切片详情抽屉、发布回滚/车辆选择器和导入表格弹窗。
- 其他页面级表格（`openPlatformAdmin/authorization`、`label/catalog/components/TagTable.vue` 等）目前是自然高度、未使用 `max-height`；需要限制行数时再按 helper 换算，不在本轮强制改造。
- frontend-starter 同步：`src/components/DataTablePage.tsx` 新增 `contentRows`，测量实际表头/行高后固定表体；换算函数在 `src/components/tableContentHeight.ts`；`AGENTS.md` 和 `table-page` skill 已记录规则。
- 浏览器实测：真实页面 25 条时表体 820/1023 内部滚动；3 条和 10 条时表格区域均保持 861px，分页位置稳定。`pnpm check:ui` 571 文件 / 415 样式块 / 0 违规，相关文件 ESLint 通过。
- frontend-starter 仅完成 `tsc -b`、ESLint 和 Prettier 检查；`contentRows` 尚未在 starter 浏览器中做视觉验收。
- 未覆盖：标签工作台入口当前未在当前账号菜单中，`OverviewTable` 的固定 550px 仅做源码修改；未实测暗色、窄屏和 keep-alive 长列表。


## 2026-10-28 微应用宿主高度链修复

- 用户真实页面：测试门户 `/logsim/sim/onnx-replay/tasks/single`。通过用户当前 Chrome/DevTools 观察，Wujie 包装层约 1337×403px，下方有大片空白；页面已加载真实任务，但百分比高度没有填满宿主剩余区域。仅在固定高度容器加载子应用的历史隔离验收未覆盖此结构。
- 实际链路：`MicroLayout` → `ElScrollbar` wrap/view → `AppView` → `MicroAppHost` → `WujieView` → `wujie-app`。原 Scrollbar view 无确定高度、MicroAppHost 仅 min-height、wujie-app 默认为 inline，导致子应用百分比高度链断开。
- 修改：只对已注册 micro/iframe 入口为 Scrollbar view 添加专用高度类；AppView、MicroAppHost、Wujie 包装层逐级传递 100% 高度，wujie-app 块级化并消除 iframe 行盒空隙。普通门户页保留自然高度滚动，main/standalone 本地页面不锁高。路由识别支持菜单 meta.query.appKey 和已注册基础路径，详情深链同样命中。
- 已执行：改动 TS/Vue 的 ESLint（0 error，AppView 保留 1 项已有模板变量遮蔽 warning）、Prettier、`pnpm check:ui`（573 files / 418 style blocks / 0 violations）、`pnpm build:test` 均通过；`git diff --check` 通过。未运行自动化测试或全量类型检查。
- 边界：本次真实浏览器观察的是修改前的已部署测试门户，修改后的门户尚未部署，不能声明线上修复已验收。需发布门户后在该入口检查分页、窗口缩放、页签往返，再覆盖其他 Wujie/iframe 入口；未修改后端菜单、鉴权或子应用业务。LogSim 中途尝试的未提交跨沙箱测量代码已撤除。

## 2026-11-05 筛选标签折行修复（system / infra / label 列表页）

用户反馈：`/system` 路由下所有列表页的筛选"好像没有改造过"，唯一可见的异常是标签会换行。

- 现象：`/system/user`、`/system/menu`、`/system/dict` 等页面的 4 字标签（「用户名称」「创建时间」「部门名称」）显示成"三字 + 第二行一个字"，第二行被 32px 行高裁切；2～3 字标签（「状态」「应用名」）正常，所以看起来只有 label 出问题。栅格、按钮归属、表格这些改造其实都已生效。
- 根因：这些页面沿用脚手架的 `label-width="68px"`。Element Plus 标签是 `box-sizing: border-box` + `padding: 0 12px 0 0`，68px 只剩 56px 文本宽；当前字体栈（`-apple-system` → PingFang SC）14px 汉字实测约 14.28px/字，4 个汉字需 57.1px，超出 0.6px 就折行。`data/raw`（120px）、`system/sms/template`（150px）这些较宽的页面不受影响，因此问题集中在仍为 68px 的页面。
- 实测（真实 `element-plus@2.13.7` CSS + `theme.scss` 字体栈 + `DataTablePage` 栅格规则，Chromium 1440/1280/1024 三个视口）：`label-width="68px"` 下 4 字标签 `Range.getClientRects()` 返回 2 行；改 `88px` 后 1 行，控件宽从 209px 变 189px，三个视口均无横向溢出。
- 修改：system 路由 18 个筛选表单 `label-width` 68 → 88px（含 `oauth2/client`，它只有 3 字标签，改宽是为了同路由筛选列一致）；全仓扫描发现同一根因，另修 infra 11 页（`apiAccessLog`、`apiErrorLog`、`codegen`、`config`、`demo01`、`demo02`、`demo03/erp`、`demo03/inner`、`demo03/normal`、`file`、`fileConfig`）68 → 88px；`label/dataset` 的最长标签「切片数据(CLIP)」需 114px，100 → 120px。共 30 个文件、每个 1 行。
- 未改：`infra/demo/demo03/*/components/Demo03CourseForm.vue` 的 `label-width="0px"` 是表格内嵌行编辑器（标签在表头列上），不属于筛选标签；`system/user/components/UserSelectDialogV2`（72px）、`system/oauth2/token`（90px）、`social/*`（120/130px）、`mail/*`（100/150px）按估算不折行，未动。
- 防回归：`scripts/check-ui.mjs` 新增 `filter-label-width` 规则，对 inline `el-form` 的静态 `label-width` 与静态 `el-form-item label` 按「汉字 14.3px / ASCII 7.8px / 空格 4px + 12px 右内边距」估算，放不下即报违规；规则名与估算口径写进 `portal-table` skill 和 `gi-theme.md`。用 `src/views/system/user` 临时回退到 `68px` 验证会报 `filter-label-width ... 至少 70px`，恢复后回到基线。
- 检查：`node scripts/check-ui.mjs` 581 文件 / 429 样式块 / 13 违规，与改动前同一批既有违规（`data/slice`、`TaggerDetailView`、`data-label/clip`、`PreheatErrorIcon`、`TagFilterDialog`），均不在本次文件；30 个改动文件 ESLint 0 error；这 30 个文件在 HEAD 时就未通过 `prettier --check`（既有格式），本次未顺手格式化，diff 保持每文件 1 行。
- 未覆盖：没有真实登录后的页面截图（本机没有可用凭据，登录需要验证码），视觉结论来自浏览器 DOM 测量而非应用内截图；暗色、≤1024px 折叠按钮交互、浏览器缩放、Windows 字体回退（YaHei 汉字为整数宽，68px 恰好贴边）都未实测，修复后仍需在真实页面按路由复核一遍。
