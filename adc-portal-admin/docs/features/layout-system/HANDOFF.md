# ADC Portal 视觉规范落地交接

交接日期：2026-10-20  
项目：`/Users/dell12/work/adc-portal-admin`

## 目标

继续把门户主应用按 GI 视觉规范落实到真实 Vue 3 / Element Plus 页面，并逐页验证实际布局。`/Users/dell12/work/frontend-starter` 是最初的视觉参考；目标项目现在有自己的规范和静态检查，后续开发不应依赖模板目录才能知道取值。不要移植 React / Ant Design 组件，也不要改写现有业务请求。

## 接手先读

1. 根目录 `AGENTS.md`：本仓库开发约束及当前用户补充的表格拖动、弹窗和路由范围要求。
2. `.agents/skills/portal-ui/SKILL.md`：页面定位、实施和验收流程；列表页另读 `.agents/skills/portal-table/SKILL.md`（筛选栅格、按钮归属、表格与分页）。
3. `docs/features/layout-system/gi-theme.md`：唯一详细视觉契约、变量和公共组件用法。
4. `docs/features/layout-system/gi-theme-audit.md`：各批次真实检查证据及边界，历史结果不能算当前结果。

## 已建立的实现和约束

- 主题入口：`src/config/theme.ts`、`src/styles/theme.scss`、`src/styles/semantic.scss`、`src/styles/var.css`、`src/store/modules/app.ts`。
- 页面公共容器：`ContentWrap`、`DataTablePage`、`Pagination`；弹窗：`Dialog`、`AppDialog`。
- `pnpm check:ui` / `pnpm check` 执行 `scripts/check-ui.mjs`；具体规则例外放 `scripts/ui-exceptions.json`。检查涵盖固定颜色、字号、圆角、UnoCSS 硬编码、旧变量、原生弹窗、脚本颜色、未知 token、字体平滑覆盖及部分普通表格缺少 `border` 的情况。静态扫描不等于视觉验收。
- 表格表头竖线是列宽拖动边界。标准 Element 表格开启 `border` 并保留默认 `resizable`；可以隐藏表体竖线，不能隐藏表头拖动边界。
- 字体清晰度要比对可见元素的实际平台字体及渲染设置。采用浏览器默认 `auto`，不能强制灰阶抗锯齿或通过全表加粗补偿。
- `/Users/dell12/work/frontend-starter` 已反馈并记录上述字体与表格边界迁移风险；本项目约束和具体值以仓库内文件为准。

## 最近修复：Tagger 管理

实际链路为动态菜单路由 → `src/views/data/tagger/index.vue` → `TaggerListView.vue` / `TaggerDetailView.vue`。这属于本地 Vue 页面。

- 列表标题、操作、筛选、表格和分页合并进单个 `DataTablePage`；移除旧分页包装；流水线长编号省略并可查看 tooltip。
- 详情标题接入 `ContentWrap`，详情中的普通表格开启 `border`。
- 桌面真实数据观察了 `/tag/manager/tagger` 列表、新建弹窗、“编队”详情和返回列表。列表有 8 条数据，详情有 2 条版本、1 条来源；只观察，没有提交业务写操作。
- 本批 UI 检查 568 个文件、492 个样式块、0 违规；三个相关 Vue 模板编译通过；test 构建通过，日志 `output/ui-alignment/tagger-build.log`。没有运行全量类型检查。
- 本次没有验收 Tagger 记录、回放详情、其他共享 `.tagger-page` 页面或移动布局。用户明确说本轮不需要验证手机模式；未来若改这些布局，仍按新的具体范围记录，不能把当前验证扩写成全量覆盖。

## 项目整体完成度与接下来做什么

主题、公共容器、规则文档和静态检查已落地，多个批次已修复数据集、开放平台 API、目录、个人中心和表格列宽等问题。真实浏览器覆盖仍是抽样；未完成全站逐路由验收。详细页面清单和历史边界在 `gi-theme-audit.md`。

建议接手 AI 按以下顺序继续：

1. 先运行 `git status --short` 和 `git diff --stat`，了解已有修改。当前工作区约有 340 个已修改或新增路径，包含多批未提交改造；不要 reset、checkout 整片目录或用 HEAD 覆盖当前内容。先把后续修改范围和已有未提交工作区分清楚。
2. 从覆盖审计表选择尚未真实观察的高使用页面。每个页面先从 URL 追踪到组合组件、表格、筛选、分页、弹窗和实际样式文件；菜单路由由后端动态生成，不能只靠静态路由表或 `index.vue` 判断。
3. 针对每个发现的问题先做局部修复，再记录精确路由、真实/模拟数据、组件链、浏览器观察、未覆盖操作。样式改动保留接口、权限、菜单、字典、URL 分页和现有写入行为。
4. 每批改动按需运行 `pnpm check:ui`、构建和浏览器观察，分别报告结果。类型检查历史上有 129 条诊断，但未建立可靠的完整基线；如需要宣称无新增类型错误，先建立可比基线。
5. 每批完成后更新 `gi-theme-audit.md`，日期和范围独立记录；只标记真实执行过的检查，不以静态扫描、组件数量或构建结果替代视觉验收。

## 验收底线

- 不声明“全站已统一”或“所有页面验收通过”，除非逐页范围和证据确实支持。
- 不因目录名排除本地 `dataset`、`label`、`data-label` 页面。只有实际 Wujie / iframe 内部页面排除主应用样式范围；宿主仍可检查。
- 不触发创建、编辑、删除、上下线、绑定等业务写入来验证视觉样式。
- 不把表头竖线当成装饰线删除；视觉基准要保留列宽拖动行为。
- 未执行的浏览器模式、暗色、页面、弹窗或交互明确写未覆盖。
