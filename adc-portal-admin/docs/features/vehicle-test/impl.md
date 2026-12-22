# 测试平台 — 实现方案与开发计划

> 产品设计见 [design.md](design.md)　|　接口契约见 [impl-api.md](impl-api.md)　|　文档入口见 [README.md](README.md)

本文是**开发前**的实现方案：代码落点、组件拆分、分阶段计划和验收口径。当前状态 `draft`，尚未开始编码。

## 1. 落点总览

| 层 | 落点 | 说明 |
| --- | --- | --- |
| API | `src/api/tc/{set,category,case,testPlan,dataPlan,tripRecord}/index.ts` | 每个后端 Controller 一个文件，`import request from '@/config/axios'` |
| 页面 | `src/views/vehicle-test/{case-library,test-plan,data-plan,trip-record}/index.vue` | 路由由后端菜单树驱动 |
| 表单/弹窗 | 同目录 `XxxForm.vue` / `XxxDetail.vue` / `CasePickerTree.vue` | `Dialog` + `defineExpose({ open })` |
| 路由 | 不改 `src/router` | 远程菜单 + `import.meta.glob('../views/**/*.vue')` 解析 |
| 菜单 | `menu-management` skill（`menu-cli.ts`） | 目录 + 4 个菜单 + 按钮权限 |
| 复用依赖 | `src/api/data-label/requirement` | 数采计划的需求下拉，直接调用，不改该模块 |
| i18n | 不做 | 中文硬编码（当前项目约定） |

axios `base_url` 已含 `/admin-api`，api 模块里只写 `/tc/...`；拦截器已解包，业务函数直接拿到 `data`。

## 2. 接口契约

六个 Controller（`/tc/sets`、`/tc/categories`、`/tc/cases`、`/tc/test-plans`、`/tc/data-plans`、`/tc/trip-records`），完整 TypeScript 类型、函数清单与写入语义见 **[impl-api.md](impl-api.md)**。实现时以该文档为准，并保持与 Apifox `adc-test` 目录一致。

## 3. 组件拆分

```
src/views/vehicle-test/
├── case-library/
│   ├── index.vue              # 左树 + 右侧表格（ContentWrap）
│   ├── components/CaseTree.vue        # 用例集树：搜索、折叠、节点选中
│   ├── components/CaseForm.vue        # 新建/编辑用例 Dialog
│   ├── components/CaseDetailDrawer.vue# 用例详情抽屉（只读 + 快捷操作）
│   ├── components/CaseSetManager.vue  # 用例集管理 Dialog（集 + 类别 CRUD）
│   ├── components/CaseMoveDialog.vue  # 批量/单个移动用例
│   ├── components/CaseLinkDialog.vue  # 批量/单个关联到测试计划
│   └── components/CaseImportDialog.vue# 后置：导入向导（依赖后端接口，本期未建）
├── test-plan/
│   ├── index.vue              # DataTablePage 列表
│   ├── components/TestPlanForm.vue    # 新建/编辑：名称 + 用例树多选
│   ├── components/CasePickerTree.vue  # 用例集→类别→用例 勾选树（父子级联）
│   └── components/TestPlanDetail.vue  # 基本信息 + 用例清单
├── data-plan/
│   ├── index.vue
│   ├── components/DataPlanForm.vue    # 名称 + 数据需求多选
│   └── components/DataPlanDetail.vue
└── trip-record/index.vue      # 只读列表
```

公共小逻辑（计划 ID 复制、类型标签映射、时长格式化）先放各页 `utils.ts`，出现第 3 处再提到 `src/utils`。

## 4. 页面实现要点

### 4.1 用例库（工作量最大）

- 布局：`ContentWrap` 内 `el-row`，左列树（约 240px）、右列表格 + `Pagination`；表格容器 `height: 100%`，不做 `max-height`。
- 树：`el-tree` 展示 `getCaseSetTree` 返回结构（用例集 → 类别 → 用例），**默认收起**（不给 `default-expand-all`，按需点开展开）；搜索框 `keyword` 走接口（命中集整棵返回），本地不做二次过滤。树体 `el-scrollbar` 的 `always` 由实测溢出决定：内容超出可视高度时常显纵向滚动条（不靠 hover 出现），未超出时不留空轨道；用 `ResizeObserver` 同时观察 wrap 与内容，节点展开/收起、窗口缩放都能触发重算。横向滚动条直接隐藏（标签已省略号截断）。
- 选中节点 → 记录 `{ setId, categoryId, categoryIds }` → 用例列表查询；切 Tab 只改 `enabled` 并回第 1 页。
- **类别按子树取用例**：后端 `categoryId` 是精确过滤，而用例实际挂在最深一层类别上，父类别自己名下 0 条（树徽标却显示子树合计，点进去空列表）。因此树节点点击时带上自身 + 全部子类别 id，前端 `allPages` 拉该集全量后按子树 `categoryId` 过滤，再本地分页；只有单个类别（叶子）时仍走后端 `categoryId` 分页。后端若支持子树查询可去掉这段本地过滤。
- 表格最右「操作」列 `width="248" fixed="right"`：**所有行内操作直接平铺**（编辑 / 停用·启用 / 移动 / 关联计划 / 删除），不再收进 `···` 下拉；横向滚动时保持贴底可见。列宽按 5 个 link 按钮 + 间距算，改文案或加按钮要同步加宽，否则会被单元格裁掉。启用/删除的禁用条件与原下拉一致（有 Clip 时分别不可启用、不可删除，用 `title` 说明原因）。
- 表格：`el-table` + `border`，保留表头竖线与列宽拖动；批量选择用 `type="selection"`。
- 批量删除按返回值分两种提示：全部成功走 `message.success`；存在 `rejected` 时按行列出原因（如「已积累 3 个 Clip，不可删除」）。
- 关联计划返回 `existing` 时提示「N 条已在该计划中，已跳过」。
- 新建用例表单：用例集、用例编码、用例名称为必填；测试步骤、预期结果非必填（2026-11-11 调整，后端 `CaseSaveReqVO` 的非空校验仍待同步）；一级/二级类别级联依赖所选用例集的 `categories`，切换用例集要清空类别；编码在集内查重（后端校验，前端做即时重复提示）。
- 详情抽屉内操作后要回刷列表与树上的 `caseCount`。

### 4.2 测试计划

- 列表用 `DataTablePage`：`#toolbar .table-actions` 放「+ 新建测试计划」，`#filter` 放关键字，行内「查看 / 删除」。
- 新建弹窗里 `CasePickerTree` 用 `el-tree` + `show-checkbox`，`node-key` 用 `set-{id}` / `cat-{id}` / `case-{id}` 区分节点类型；`getCheckedKeys()` 过滤 `case-` 前缀得到 `caseIds`；父节点全选/半选由 `el-tree` 默认级联处理。
- 提交成功后展示 `planNo`，提供复制按钮（`navigator.clipboard` + 兜底 textarea，参考原型 `copyText`）。
- 详情弹窗用 `Dialog`，表格展示用例编码 / 名称 / 状态；计划 ID 与名称都可复制。
- 编辑弹窗复用一个组件：`open(type, planNo?)`，编辑时先 `getTestPlanDetail` 回填名称与已选用例（勾选态按 `cases[].id` 反查树节点）。

### 4.3 数采计划

- 列表 `DataPlanVO.demandNames` 可能很长：单行省略 + `title` 悬浮；`demandCount > 1` 时显示「等 N 项」。
- 需求数据源：复用 `src/api/data-label/requirement` 的 `getRequirementPage`（`POST /data-label/requirement/page`），参数 `{ name?, pageNo, pageSize }`，按名称远端搜索。
- 注意该模块的 request 实例**不自动解包**：返回 `Result<T>`，取值是 `res.data.list` / `res.data.total`（与 `/tc` 的拦截器解包不同）。
- 选择器：`el-select` 多选 + `filterable` + `remote` + `remote-method`；选项显示「需求 ID + 名称」，`value = String(requirement.id)`，提交前统一转成 `string[]`。
- 编辑回填：先渲染详情里的 `demands[]`（`demandId` / `demandName`），再异步拉取候选；已选项不在当前搜索结果里也要正常显示，不能变空。
- 需求状态（`CREATED/RUNNING/COMPLETED/CLOSED`）只在选项里做弱提示，不在数采计划里做过滤条件（本期）。

### 4.4 出车记录

- 只读 `DataTablePage`，三个筛选：关键字、计划号、出车类型（下拉：全部 / 测试 / 数采）。
- 计划列：`plans.length === 0` 显示「未关联」标签 + 「有采集数据，未纳入计划」；多条时第一条 + 「等 N 个」。
- 类型、状态映射为中文标签（测试/数采、进行中/已结束/已废弃），放在页面内常量，不做字典。
- 时长 `durationSec` 显示为 `Xh Ym`。

## 5. 菜单与权限

用 `menu-management` 的 `menu-cli.ts` 创建（先 `list` 找父目录）：

| 类型 | 名称 | path | component / permission |
| --- | --- | --- | --- |
| 目录 | 测试平台 | `/vehicle-test` | — |
| 菜单 | 测试用例库 | `case-library` | `vehicle-test/case-library/index`，`tc:case:query` |
| 菜单 | 测试计划 | `test-plan` | `vehicle-test/test-plan/index`，`tc:test-plan:query` |
| 菜单 | 数采计划 | `data-plan` | `vehicle-test/data-plan/index`，`tc:data-plan:query` |
| 菜单 | 出车记录 | `trip-record` | `vehicle-test/trip-record/index`，`tc:trip-record:query` |

按钮权限（示例）：`tc:case:create|update|delete|move|enable|link|import|export`、`tc:set:create|update|delete`、`tc:category:create|update|delete`、`tc:test-plan:create|update|delete`、`tc:data-plan:create|update|delete`。

## 6. 开发计划

| 阶段 | 内容 | 交付物 | 依赖 |
| --- | --- | --- | --- |
| P0 契约与骨架 | 6 个 api 模块 + 类型；4 个空页面；菜单与权限点；确认 §8 的联调点 | 可访问的空页面 + 接口函数可调用 | 菜单权限 key 确认 |
| P1 用例库 | 树 + 列表 + 筛选/Tab + 新建/编辑 + 详情抽屉 + 批量移动/启停用/删除 + 用例集与类别管理 | 用例库可用 | P0 |
| P2 测试计划 | 列表 + 新建（树形勾选）+ 详情 + 改名/重算 + 删除；用例库侧「新建计划 / 批量关联」 | 测试计划闭环 | P1（复用树与用例查询） |
| P3 数采计划 | 列表 + 新建（需求多选，接 `data-label/requirement/page`）+ 详情 + 改名/重算 + 删除 | 数采计划可用 | 需求接口已具备 |
| P4 出车记录 | 只读列表 + 3 个筛选 + 未关联展示 | 出车记录可用 | P0 |
| P5 收口 | 联调、`pnpm check:ui`、`pnpm build`、文档回写（`source_paths` / INDEX / 本文件状态） | 验收通过 | P1–P4 |
| P6 后续迭代 | 导入向导、导出、Clip 关联展示 | 已于 2026-11-10 落地导入/导出（见 §10） | 导入/导出接口 |

工作量粗估（前端）：P1 约 4–5 人日，P2 约 2–3 人日，P3 约 2 人日，P4 约 1 人日，P0/P5 各 1 人日；不含导入导出。

## 7. 验收清单

- [ ] 4 个页面可从菜单进入，刷新深链不丢路由
- [ ] 用例库：树选中 / 搜索 / Tab 切换都会重查并回第 1 页；批量删除能展示 `rejected` 原因
- [ ] 用例：编码集内重复有提示；编码改动后计划里的用例关联不断
- [ ] 测试计划：勾选父级自动全选子级、半选态正确；`caseIds` 三种语义（不改/清空/重算）行为正确
- [ ] 数采计划：`demandIds` 至少 1 个；需求下拉能按名称远端搜索；编辑回填时已选需求不丢；详情展示名称快照
- [ ] 出车记录：无计划的记录正常展示且不被筛选过滤
- [ ] `pnpm check:ui` 通过；`pnpm build` 通过
- [ ] 文档：`docs/INDEX.md` 增加本 feature 行，`README.md` 的 `source_paths` / `last_updated` 与实际一致

验证口径：以上为**源码 + 构建 + 手工页面**验收；浏览器不可用时如实标注未做视觉验收。

## 8. 联调确认点与风险

| # | 待确认 | 影响 |
| --- | --- | --- |
| 1 | `GET /tc/sets/tree` 的 `pageNo/pageSize` 是按用例集分页还是按用例分页 | 树分页策略、是否需要懒加载 |
| 2 | `GET /tc/cases?categoryId=` 是否包含子类别用例 | 选中一级类别时的结果集 |
| 3 | `steps` / `expected` 本期必填；后续若要非必填 | 先改 Apifox 契约（去掉 required），前端再同步去掉校验 |
| 4 | 改二级类别编码是否真会同步用例编码前缀 | 编辑器交互与提示 |
| 5 | 删除用例集 / 类别时，有数据是否直接拒绝，错误码是什么 | 前端提示文案 |
| 6 | `demandIds` 是 `string[]`、需求 `id` 是 number | 前端按 `String(id)` 传，需后端确认不做二次转码 |
| 7 | `recordStatus` 是否需要前端展示、`ONGOING` 是否要自动刷新 | 出车记录交互 |
| 8 | 菜单权限 key 与后端权限表是否一致 | 按钮可见性 |

## 9. 实现记录（2026-11-06）

### 9.1 实际落地文件

| 层 | 文件 |
| --- | --- |
| API | `src/api/tc/set/index.ts`、`category/index.ts`、`case/index.ts`、`testPlan/index.ts`、`dataPlan/index.ts`、`tripRecord/index.ts` |
| 请求层 | `src/config/axios/index.ts` 新增 `patch` 方法（后端更新接口用 PATCH，原有封装只有 get/post/put/delete） |
| 用例库 | `case-library/index.vue` + `CaseTree`、`CaseForm`、`CaseDetailDrawer`、`CaseSetManager`、`CaseMoveDialog`、`CaseLinkDialog` |
| 测试计划 | `test-plan/index.vue` + `TestPlanForm`、`CasePickerTree`、`TestPlanDetail` |
| 数采计划 | `data-plan/index.vue` + `DataPlanForm`、`DataPlanDetail` |
| 出车记录 | `trip-record/index.vue` |

### 9.2 与计划的差异

- **用例库改成自绘面板**：`DataTablePage` 的 `#filter` / `#toolbar` 无法同时容纳 Tab、批量操作和左树，因此用自绘面板承载；面板高度仍按 `--top-tool-height` / `--tags-view-height` 计算，不使用魔法数字。
- **`pageSize` 全部 ≤ 200**：后端校验「每页条数最大值为 200」，树、候选用例、用例集选项统一 200；最初用 500 会直接报错。
- **时间字段格式化**：接口 `date-time` 实际返回毫秒时间戳，列用 `dateFormatter`，详情用 `formatDate`，否则显示 `1793861656003`。
- **`TestPlanForm` 增加 `openWithCases(caseIds)`**：用例库「新建测试计划」带选中用例直接打开。
- **数据需求选择器**：调用 `data-label/requirement` 的 `getRequirementPage`（返回值不解包，取 `res.data.list`），远端搜索，`value = String(id)`；测试环境需求列表为空，只验证了空态。
- **导入/导出占位**：用例库标题右侧放「导入 / 导出」按钮，点击提示「功能开发中」；权限 `tc:case:import`（6178）/ `tc:case:export`（6179）。接口就绪后替换 `handleImportPlaceholder` / `handleExportPlaceholder` 并补三步列映射向导。
- **窄屏收敛**：≤1440px 时左侧树 240→200px，用例表格列宽收紧（编码 130、名称 ≥150、状态 78、Clip 80、更新时间 168、操作 104，操作列固定右侧），1280×800 下不再出现操作列压住数据列。
- **暗色修正**：左侧「全部用例」选中态改用 `--app-color-fill-tertiary`；`--app-color-primary-bg` 在暗色主题不翻转（仍是 `#e6f1ff`），会显示白块。
- **表单细节**：用例表单 `label-width` 140px（「测试步骤（方法）」8 个全角字符在 130px 下会折行）；关联/移动弹窗 120px（「选择测试计划」6 个字符在 100px 下折行）；状态开关去掉 `inline-prompt`，改为文案外置。
- **按原型事件补齐交互**（详见 [parity.md](parity.md)）：左树补用例节点（点击开抽屉）、用例集节点「⋯」菜单（重命名/有数据禁删）、行内「···」菜单（编辑/启停用/移动/关联/删除，含 Clip 禁用规则）、导出下拉（全部/选中）、关键字输入防抖实时查询（四个列表页）、二级类别选中后自动生成用例编码、新建计划时停用用例禁选（编辑保留）。

### 9.3 验证结果

| 项 | 结论 |
| --- | --- |
| `pnpm build:dev` | 通过 |
| `pnpm check:ui` | 新文件 0 违规；存量 14 条（`DataSearchPage`、`TagFilter` 等）与本功能无关 |
| `pnpm ts:check` | 新文件 0 报错；存量历史错误仍在 |
| `npx eslint src/views/vehicle-test src/api/tc` | 0 报错 |
| 真实页面（`http://127.0.0.1:5175`，测试环境网关） | 四页可打开并出数；用例新建/删除、用例集与类别管理、Tab 过滤（`enabled=false` 生效）、关键字查询、测试计划创建→详情→编辑回填→删除全部走通；1512×806 明暗主题、1280×800 小屏已截图检查，测试数据已清理 |
| 未验证 | 数采计划新建（需求列表为空）、导入导出（仅占位）；1280×800 已截图确认列宽与操作列，但第二次 Token 在截图时过期，数据行未复验 |

测试环境 Token 在 2026-11-06 16:19 左右过期（接口返回 401「账号未登录」），后续验证需重新提供 Token。
## 10. 导入 / 导出实现记录（2026-11-10）

### 10.1 落地文件

| 层 | 文件 | 说明 |
| --- | --- | --- |
| API | `src/api/tc/case/index.ts` | 追加 `exportCases` 与 `CaseExport*` 类型 |
| API | `src/api/tc/caseImport/index.ts` | 新建：`parseCaseImportFile` / `classifyCaseImport` / `confirmCaseImport` + 全部类型 |
| 工具 | `src/utils/xlsx.ts` | 新建：无第三方依赖的 xlsx 生成器（STORE zip + SpreadsheetML），`buildXlsxBlob` / `downloadXlsx` |
| 组件 | `src/views/vehicle-test/case-library/components/CaseImportDialog.vue` | 新建：三步导入向导 |
| 页面 | `src/views/vehicle-test/case-library/index.vue` | 导入按钮接向导；导出下拉改为「全部 / 选中用例集 / 选中用例」 |

### 10.2 关键实现决策

- **xlsx 自己写，不引 SheetJS**：后端只回行网格 JSON。项目没有 `xlsx` / `jszip` 依赖，直接实现 STORE 模式 zip + OOXML，单元格一律 `inlineStr`（编码、日期保持文本，不会被 Excel 截断前导零或转成日期），Sheet 名净化到 31 字符内并按 Excel 规则去重。
- **multipart 绕过封装**：`request.post` 会注入 `application/json` 默认头，axios 随之把 `FormData` 序列化成 JSON。`parseCaseImportFile` 改用 `service({ method, url, data })`，不设 `Content-Type`，由浏览器写出带 boundary 的 multipart。
- **懒归类 + 会话保护**：parse 后只归类第一个 Sheet，切页签/改映射/删页签按需归类；每个 Sheet 有自增 `seq`，弹窗开关有 `session` 序号，晚到的旧响应不能覆盖当前树与 loading 态。
- **删页签必须补归类**：删掉当前 Sheet 后 `active` 自动落到原下一个，`removeSheet` 要先按索引关系修正 `active`（删前面项整体前移、删末尾回退），再对新的当前 Sheet 调 `classify`；否则新页签显示「未归类」却永远不发 `POST /tc/imports/classify`。已归类（`dirty=false`）的 Sheet 由 `classify` 自身的闸门跳过，不会重复请求。
- **未映射用例编码时不上网络**：`classify` 先判 `hasCaseCode`，缺失就只写 `sheet.error` 不发请求；这一步目前只有预览区一行小字提示，后端 parse 返回的 `roles` 缺 `caseCode` 时（2026-11-11 测试环境实测：`headerRowIndex` 指向最后一行数据行，`roles` 只有 `expected`）表现为「点页签没反应」，排查时先看 parse 响应。
- **第二步整体滚动**：映射表和归类预览都不再各自内部滚动（映射表去掉 `max-height`/`scrollbar-always-on`，预览去掉固定 `260px` 的 `el-scrollbar`），内容按自然高度铺开，滚动交给 `AppDialog` 正文（`max-height: calc(100dvh - 220px); overflow: auto`），从映射表到预览是一个整体滚动区。
- **第三步是两级表格**：父行一个用例集（`sheetBlocks`）——目标用例集、来源 Sheet、用例数、可导入、跳过（文件内/集内）、字段映射摘要（已映射 N/7 + 前两项），`type="expand"` 展开后上半是完整字段映射（`mappingCheck`，系统字段 ← 所选表头列，未映射灰字、用例名称固定取编码列下一列），下半是该集的用例明细二级表（编码/名称/功能类别/导入状态）。合计仍在表格上方一行，不重复列出每个集。
- **导入接口超时放宽**：`caseImport` 里上传走 `IMPORT_UPLOAD_TIMEOUT = 5 * 60 * 1000`（`POST /tc/imports`），归类与落库走 `IMPORT_TIMEOUT = 3 * 60 * 1000`（`/tc/imports/classify`、`/tc/imports/confirm`）——不限大小后 parse 要回传整张网格、confirm 要逐行落库，30s 必超时；其它接口仍走全局 `request_timeout: 30000`。
- **不限文件大小**：第一步只校验扩展名（`.xlsx/.xlsm/.xls`），不再按 MB 拦截；20MB 上限已按业务要求去掉，提示文案同步改为「不限文件大小」。真正能不能吃下由后端/网关决定，超大文件会在解析或网关层失败。
- **单文件 + 框内展示**：`el-upload` 关掉内置文件列表（`:show-file-list="false"`、`drag`、`limit=1`），已选文件名、大小与「移除」直接渲染在拖拽框内，不再占框下方一行；再次选择文件走 `on-exceed`，先 `clearFiles()` 再 `handleStart(newFile)` 完成替换，不弹「一次只能导入一个」的提示。非法后缀/超限时连已选状态一起清空（`resetPickedFile`），避免框里留着上一个文件却被拒绝。
- **预览只渲染后端结论**：`fileDup` / `setDup` / `libraryDup` 全部来自 `classify`，前端不自行判重；第三步合计是同一份标记的汇总。
- **必填闸门在提交前**：`setName` 非空、`caseCode` 必须映射，校验不通过就把 active Sheet 切到出问题的那一个并给提示，不静默提交。

### 10.3 验证结果

| 项 | 结论 |
| --- | --- |
| `pnpm build:dev` | 通过（构建产物写入 `dist`） |
| `pnpm check:ui` | 新增文件 0 违规；存量 14 条与本功能无关 |
| `npx vue-tsc --noEmit` | 本次涉及文件 0 报错（存量历史错误未处理） |
| `npx eslint`（改动文件） | 0 报错 0 警告 |
| xlsx 生成器 | 用 node 原生类型擦除调用 `buildXlsxBlob` 落盘，openpyxl 3.1.5 可正常打开：中文 Sheet 名净化、重名加序号、前导零编码保持文本、冻结首行与列宽生效 |
| 未验证 | **真实页面 + 真实后端未联调**：`/tc/imports*`、`/tc/cases/export` 的实参形状、20MB 上限、超时与错误文案均未在真机确认；导入向导的视觉（长 Sheet 名、几十个 Sheet 的页签换行、暗色）未截图检查 |
