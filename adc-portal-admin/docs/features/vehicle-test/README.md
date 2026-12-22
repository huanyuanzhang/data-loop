---
status: in_progress
owner: 待定
source_paths:
  - src/api/tc
  - src/views/vehicle-test
related_tasks: []
last_updated: 2026-11-10
---

# 测试平台（测试用例库 / 测试计划 / 数采计划 / 出车记录）

> 产品思考见 [design.md](design.md)　|　技术实现与开发计划见 [impl.md](impl.md)　|　原始输入见 [origininput/](origininput/)

## 概述

把实车测试从线下 Excel + 零散工具搬到线上：以「测试用例」为主线，用「测试计划」组织一次出车要跑的用例，用「数采计划」组织一次出车要采的数据需求，用「出车记录」把车、计划、日期对上。

本期范围是四个列表/管理页，**不含**车端测试工具（放大版、悬浮版）。状态：`draft`，尚未开发。

## 页面与组件（规划落点）

| 视图 | 路由 | 入口组件 | 布局 |
| --- | --- | --- | --- |
| 测试用例库 | `/vehicle-test/case-library` | `src/views/vehicle-test/case-library/index.vue` | 自绘面板：左侧用例集树 + 右侧表格（树形工作台，不套 `DataTablePage`） |
| 测试计划 | `/vehicle-test/test-plan` | `src/views/vehicle-test/test-plan/index.vue` | `DataTablePage` |
| 数采计划 | `/vehicle-test/data-plan` | `src/views/vehicle-test/data-plan/index.vue` | `DataTablePage` |
| 出车记录 | `/vehicle-test/trip-record` | `src/views/vehicle-test/trip-record/index.vue` | `DataTablePage`（只读） |

菜单（测试环境 2026-11-06 创建）：目录 `测试平台` 6155；菜单 6156 测试用例库 / 6157 测试计划 / 6158 数采计划 / 6159 出车记录；按钮权限 6160–6179（含导入 6178 / 导出 6179）。

路由由后端菜单树驱动，不需要改 `src/router`；菜单与按钮权限通过 `menu-management` skill 的 `menu-cli.ts` 创建。

## 接口

服务前缀：`/admin-api/tc`（前端 `request` 的 base_url 已含 `/admin-api`，api 模块里写 `/tc/...`）。统一 `CommonResult` + `PageResult{ total, list }`。

| 分组 | 接口 | 前端函数（规划） | 用途 |
| --- | --- | --- | --- |
| 用例集 | `GET /tc/sets/tree?keyword&pageNo&pageSize` | `getCaseSetTree` | 用例集 → 类别 → 用例整棵树；关键字命中集整棵返回 |
| 用例集 | `GET /tc/sets/structure` | `getCaseSetStructure` | 仅目录骨架（不含用例） |
| 用例集 | `POST /tc/sets` / `PUT /tc/sets/{id}` / `DELETE /tc/sets/{id}` | `createCaseSet` / `updateCaseSet` / `deleteCaseSet` | 用例集增改删；名称全局唯一 |
| 类别 | `POST /tc/categories` / `PUT /tc/categories/{id}` / `DELETE /tc/categories/{id}` | `createCategory` / `updateCategory` / `deleteCategory` | 层级类别增改删，最多两级 |
| 用例 | `GET /tc/cases?keyword&setId&categoryId&enabled&pageNo&pageSize` | `getCasePage` | 用例分页 |
| 用例 | `GET /tc/cases/{id}` | `getCase` | 用例详情 |
| 用例 | `POST /tc/cases` / `PATCH /tc/cases/{id}` / `DELETE /tc/cases/{id}` | `createCase` / `updateCase` / `deleteCase` | 用例增改删 |
| 用例 | `POST /tc/cases/batch/move` | `moveCases` | 批量移动（目标类别/用例集） |
| 用例 | `POST /tc/cases/batch/enabled` | `setCasesEnabled` | 批量启用/停用 |
| 用例 | `POST /tc/cases/batch/link` | `linkCasesToPlan` | 批量关联到测试计划，返回 `{ added, existing }` |
| 用例 | `DELETE /tc/cases/batch`（body 为 id 数组） | `deleteCases` | 批量删除，返回 `{ deleted, rejected[] }`，`clipCount>0` 会被拒绝 |
| 导入 | `POST /tc/imports`（multipart，字段 `file`） | `parseCaseImportFile` | 上传 Excel 解析：识别表头行/列角色，回传压缩后行网格，不做层级归类 |
| 导入 | `POST /tc/imports/classify` | `classifyCaseImport` | 按用户选定映射归类出层级树（预览不写库，含文件内/集内/库内判重标记） |
| 导入 | `POST /tc/imports/confirm` | `confirmCaseImport` | 确认导入：提交映射 + 数据行，后端归类后落库并回成功/跳过明细 |
| 导出 | `POST /tc/cases/export` | `exportCases` | 三模式：`caseIds` > `setIds` > 全量；回行网格 JSON，前端生成 xlsx |
| 测试计划 | `GET /tc/test-plans` / `POST /tc/test-plans` / `GET /tc/test-plans/{planNo}` / `PATCH /tc/test-plans/{planNo}` / `DELETE /tc/test-plans/{planNo}` | `getTestPlanPage` 等 | 计划 CRUD；`PATCH` 的 `caseIds` 为 `null` 不改、`[]` 清空、非空重算 |
| 数采计划 | `GET /tc/data-plans` / `POST /tc/data-plans` / `GET /tc/data-plans/{planNo}` / `PATCH /tc/data-plans/{planNo}` / `DELETE /tc/data-plans/{planNo}` | `getDataPlanPage` 等 | 计划 CRUD；`demandIds` 至少 1 个 |
| 出车记录 | `GET /tc/trip-records?keyword&planNo&recordType&pageNo&pageSize` | `getTripRecordPage` | 只读列表；`recordType` = `TEST` / `DATA_COLLECT` |

数据需求不在 `/tc` 下，复用需求管理已有接口：`POST /data-label/requirement/page`（前端 `getRequirementPage`，见 `src/api/data-label/requirement`），传 `{ name?, pageNo, pageSize }` 远端搜索。

完整字段定义见 [impl-api.md](impl-api.md)；契约源头是 Apifox 项目 `8404841` 的 `adc-test` 目录（87834065）。

### 契约现状

| 事项 | 结论 |
| --- | --- |
| 数据需求查询 | 复用 `data-label/requirement/page`，不再新增 `/tc/demands`；前端把 `requirement.id` 转字符串写入 `demandIds` |
| 导入 / 导出 | 已接后端四个接口（`/tc/imports`、`/classify`、`/confirm`、`/tc/cases/export`），前端只做预览、映射选择与 xlsx 生成，识别/归类/判重/落库全在后端 |
| 用例「唯一 ID」 | 用例表格首列展示（`id`，2026-11-17 起），用于跟外部系统/日志对号；表单仍不展示 |
| 分页上限 | 后端限制 `pageSize ≤ 200`，前端树/候选列表统一用 200，超出会报「每页条数最大值为 200」 |
| 时间字段 | 后端 `date-time` 实际返回毫秒时间戳，列表与详情统一用 `dateFormatter` / `formatDate` 格式化 |
| `steps` / `expected` | 本期**必填**，按 Apifox 契约实现（`CaseSaveReqVO` 已标必填），前端做必填校验 |

## 关键交互（摘要）

- 用例库：左树定位（用例集/类别/用例），右侧表格按 `setId` / `categoryId` / `enabled` / `keyword` 过滤；顶部 Tab 为「全部 / 启用 / 停用」；批量移动、批量启停用、批量关联计划、批量删除；用例详情用抽屉，编辑用 `Dialog`。
- 测试计划：新建时用树形勾选选用例（一级/二级/用例三级，逐级全选、半选，每级显示 ID + 名称），生成后计划 ID 可复制；详情弹窗展示基本信息 + 用例清单（只读）。
- 数采计划：不选用例，改选数据需求（`el-select` 多选 + 远端搜索，显示需求 ID + 名称，值取 `String(requirement.id)`）；详情只读。
- 出车记录：一行一次出车（车辆 + 计划 + 日期），支持「有采集数据但未纳入计划」的记录，计划列展示类型标签（测试/数采）。

## 实现状态（2026-11-06）

已按 `in_progress` 交付：接口模块、四个页面、菜单与按钮权限全部落地。

| 项 | 结果 |
| --- | --- |
| 源码 | `src/api/tc/{set,category,case,testPlan,dataPlan,tripRecord}`，`src/views/vehicle-test/*`，`request.patch` 补充到请求层 |
| 构建 | `pnpm build:dev` 通过 |
| 静态检查 | `pnpm check:ui` 无新增违规（存量 14 条与本功能无关）；`eslint` 新文件 0 报错 |
| 类型检查 | `pnpm ts:check` 新文件 0 报错（存量历史错误未处理） |
| 真实页面 | 测试环境四页均可打开并出数；用例新建/删除、用例集管理、计划创建/编辑/删除已走通并清理测试数据 |
| 未验证 | 数采计划新建（测试环境需求列表为空，只验证了空态与校验）；导入/导出已实现但未连真机后端跑通（见下） |

### 导入 / 导出（2026-11-10 增量）

- 导入：用例库「导入」打开三步向导（上传文件 → 匹配属性字段 → 确认导入）。Sheet 级映射与归类懒加载，改映射即时重算；判重标记只渲染后端结论，前端不自行判重。
- 导出：下拉三档「全部用例 / 选中用例集 / 选中用例」，后端回 `{ fileName, sheets[] }` 行网格，前端用 `src/utils/xlsx.ts`（无第三方依赖）生成多 Sheet xlsx，布局与导入源表镜像、可回导入。
- 覆盖口径：源码检查、`pnpm check:ui`、`ts:check`、`pnpm build:dev` 已过；**真实页面与真实后端未验证**（本轮未拿到登录态与可用网关）。

## 文档路由

| 文档 | 内容 |
| --- | --- |
| [design.md](design.md) | 产品设计与概念模型、与原型的收敛、设计决策、开放问题 |
| [impl.md](impl.md) | 代码落点、组件拆分、分阶段开发计划、验收与风险 |
| [impl-api.md](impl-api.md) | 接口契约：TypeScript 类型、函数清单、写入语义 |
| [parity.md](parity.md) | 与原型的交互对照（按事件订阅逐项核对） |
| [origininput/20261106_testcase-library-v1.html](origininput/20261106_testcase-library-v1.html) | 原型（MVP v0.2） |
| [origininput/测试平台.md](origininput/测试平台.md) | 产品经理与 AI 的意图整理（153 条反馈提炼） |