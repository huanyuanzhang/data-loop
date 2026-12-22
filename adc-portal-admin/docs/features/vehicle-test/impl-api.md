# 测试平台 — 接口契约

> 实现方案与开发计划见 [impl.md](impl.md)　|　文档入口见 [README.md](README.md)

契约源头：Apifox 项目 `8404841`（`adc`）→ `adc-test` 目录（87834065）。统一 `CommonResult{ code, msg, data }` + `PageResult{ total, list }`，axios 拦截器已解包，业务函数直接拿到 `data`。

## 1. 类型（与 Apifox 对齐）

```ts
// 用例集
export interface CaseSetVO {
  id: number
  name: string
  caseCount: number
  categories: CategoryNode[]
}
export interface CategoryNode {
  id: number
  parentId: number | null
  code: string
  name: string
  caseCount: number
  cases: CaseLeaf[]         // 直接挂在该类别下的用例
  children: CategoryNode[]  // 最多两级
}
export interface CaseLeaf {
  id: number; caseCode: string; name: string
  enabled: boolean; clipCount: number; updateTime: string
}

// 用例
export interface CaseVO {
  id: number
  caseCode: string
  name: string
  setId: number
  setName: string
  categoryId: number | null
  categoryPath: string
  enabled: boolean
  funcDesc: string
  steps: string
  expected: string
  clipCount: number
  createTime: string
  updateTime: string
}

// 测试计划 / 数采计划
export interface TestPlanVO {
  planNo: string; name: string; caseCount: number
  creator: string; createTime: string; updater: string; updateTime: string
}
export interface TestPlanDetailVO extends TestPlanVO { cases: CaseVO[] }

export interface DataPlanVO {
  planNo: string; name: string; demandCount: number; demandNames: string
  creator: string; createTime: string; updater: string; updateTime: string
}
export interface DemandRefVO { demandId: string; demandName: string }
export interface DataPlanDetailVO extends DataPlanVO { demands: DemandRefVO[] }

// 出车记录
export interface TripRecordVO {
  recordNo: string
  vehicleNo: string
  tripDate: string
  startedAt: string
  endedAt: string | null
  durationSec: number
  recordType: 'TEST' | 'DATA_COLLECT'
  recordStatus: 'ONGOING' | 'CLOSED' | 'DISCARDED'
  plans: { planNo: string; planName: string | null }[]
  createTime: string
}
```

## 2. 接口函数

| 文件 | 函数 | 请求 |
| --- | --- | --- |
| `set` | `getCaseSetTree(params)` | `GET /tc/sets/tree`，`{ keyword?, pageNo, pageSize }` |
| `set` | `getCaseSetStructure()` | `GET /tc/sets/structure` |
| `set` | `createCaseSet / updateCaseSet / deleteCaseSet` | `POST /tc/sets`、`PUT /tc/sets/{id}`、`DELETE /tc/sets/{id}` |
| `category` | `createCategory / updateCategory / deleteCategory` | `POST /tc/categories`、`PUT/DELETE /tc/categories/{id}` |
| `case` | `getCasePage(params)` | `GET /tc/cases`，`{ keyword?, setId?, categoryId?, enabled?, pageNo, pageSize }` |
| `case` | `getCase(id)` | `GET /tc/cases/{id}` |
| `case` | `createCase / updateCase / deleteCase` | `POST /tc/cases`、`PATCH /tc/cases/{id}`、`DELETE /tc/cases/{id}` |
| `case` | `moveCases(data)` | `POST /tc/cases/batch/move`，`{ ids: number[], categoryId?, setId? }` |
| `case` | `setCasesEnabled(data)` | `POST /tc/cases/batch/enabled`，`{ ids: number[], enabled: boolean }` |
| `case` | `linkCasesToPlan(data)` | `POST /tc/cases/batch/link`，`{ ids: number[], planNo: string }` → `{ added, existing }` |
| `case` | `deleteCases(ids)` | `DELETE /tc/cases/batch`，**body 为 id 数组**（`request.delete({ url, data: ids })`）→ `{ deleted, rejected: { id, reason }[] }` |
| `testPlan` | `getTestPlanPage / getTestPlanDetail / createTestPlan / updateTestPlan / deleteTestPlan` | `GET\|POST /tc/test-plans`、`GET\|PATCH\|DELETE /tc/test-plans/{planNo}` |
| `dataPlan` | `getDataPlanPage / getDataPlanDetail / createDataPlan / updateDataPlan / deleteDataPlan` | 同上，路径 `/tc/data-plans` |
| `tripRecord` | `getTripRecordPage(params)` | `GET /tc/trip-records`，`{ keyword?, planNo?, recordType?, pageNo, pageSize }` |

## 3. 写入语义

- `PATCH /tc/test-plans/{planNo}` 的 `caseIds`：`null` = 不改关联、`[]` = 清空、非空 = 整体重算为该集合。
- `PATCH /tc/data-plans/{planNo}` 的 `demandIds`：`null` = 不改绑定、非 `null` = 重算（至少 1 个）。
- `POST /tc/data-plans` 的 `demandIds` 至少 1 个（`string[]`）。
- `POST /tc/cases/batch/link` 返回 `added` / `existing`，前端要提示「N 条已在该计划中，已跳过」。
- `DELETE /tc/cases/batch` 返回 `deleted` / `rejected`，`clipCount > 0` 被拒绝，前端按行提示原因。
- `CaseSaveReqVO` 的 `steps` / `expected` 按业务确认为**非必填**：前端新建/编辑弹窗已去掉非空校验（2026-11-11），留空按空字符串提交。**后端尚未同步**：测试环境实测新建空步骤/空预期仍返回 `400 请求参数不正确:预期结果不能为空`，需后端去掉该 DTO 上的 `@NotBlank` 后此改动才真正可用。用例集、用例编码、用例名称仍必填。

## 3.1 导入 / 导出（2026-11-10 新增）

契约源头同为 Apifox `adc-test` → 「管理后台 - 测试用例」/「管理后台 - 测试用例导入」目录（接口 ID 534889020–534889023）。

```ts
// 导出请求/响应（src/api/tc/case）
export interface CaseExportReqVO { caseIds?: number[]; setIds?: number[] }
export interface SheetExport { name: string; rows: string[][] }
export interface CaseExportRespVO { fileName: string; sheets: SheetExport[] }

// 导入（src/api/tc/caseImport）
export type ImportFieldKey =
  | 'categoryLevel1Code' | 'categoryLevel2Code' | 'caseCode'
  | 'funcDesc' | 'steps' | 'expected' | 'enabled'
export type ImportMapping = Partial<Record<ImportFieldKey, number | null>>

export interface SheetParse {          // POST /tc/imports 的 sheets[] 项
  name: string                         // Sheet 名（默认用例集名）
  headerRowIndex: number               // 识别出的表头行（0 基）
  roles: ImportMapping                 // 已识别列角色，未识别不出现
  columns: { index: number; title: string }[]  // 压缩空列后的表头清单
  rows: string[][]                     // 压缩空列后的完整网格（含表头行）
}
export interface ImportParseRespVO { fileName: string; sheets: SheetParse[] }

export interface ImportClassifyReqVO {
  rows: string[][]
  headerRowIndex?: number
  mapping: ImportMapping
  setName?: string                     // 非空才按同名集查库判重
}
export interface ImportNodeVO {        // 层级树节点：每级同构，父子用 children
  level: number                        // 1 基深度
  code: string; name: string
  funcDesc?: string; steps?: string; expected?: string; enabled?: boolean
  rowIndex?: number                    // 源表行号（0 基）
  fileDup?: boolean | null             // 文件内编码+名称重复 → 导入跳过
  setDup?: boolean | null              // 当前集重复 → 导入跳过
  libraryDup?: boolean | null          // 库内其他集重复 → 仅提示，仍导入
  children?: ImportNodeVO[]
}
export interface ImportClassifyRespVO { maxLevel: number; tree: ImportNodeVO[] }

export interface SheetImport {
  setName: string                      // 用例集名（默认 Sheet 名，可改）
  caseLevel?: number | null             // 用例级（1 基），空默认取 maxLevel
  headerRowIndex?: number
  mapping: ImportMapping
  rows: string[][]
}
export interface ImportConfirmRespVO {
  totalRows: number; created: number; skipped: number; setCreated: number
  sets: { setName: string; setId: number; reused: boolean; imported: number }[]
  skippedDetail: { sheetName: string; rowIndex: number; caseCode: string; reason: string }[]
}
```

| 文件 | 函数 | 请求 |
| --- | --- | --- |
| `case` | `exportCases(data)` | `POST /tc/cases/export`，`{ caseIds?, setIds? }` → `CaseExportRespVO` |
| `caseImport` | `parseCaseImportFile(file)` | `POST /tc/imports`，`multipart/form-data`，字段名 `file`，超时 5 分钟 |
| `caseImport` | `classifyCaseImport(data)` | `POST /tc/imports/classify` → `ImportClassifyRespVO`，超时 3 分钟 |
| `caseImport` | `confirmCaseImport(data)` | `POST /tc/imports/confirm`，`{ sheets: SheetImport[] }`（`minItems: 1`），超时 3 分钟 |

写入/交互语义：

- 导出三模式按优先级：`caseIds` 非空 → 只导这些用例（按所属集分 Sheet）；否则 `setIds` 非空 → 导这些集全部；都为空 → 全量。响应只给行网格，xlsx 由前端 `src/utils/xlsx.ts` 生成（SheetJS 未引入，避免新增依赖与体积）。
- `parseCaseImportFile` 直接走 `service` 实例而非 `request.post`：封装的默认头是 `application/json`，axios 会把 `FormData` 序列化成 JSON；不设该头时浏览器才会写出带 boundary 的 multipart。
- 归类是纯预览（不写库）：改映射、切 Sheet、删 Sheet 都只影响前端状态与 `dirty` 标记，`classify` 按需触发。`rows` 必须原样回传 `parse` 的完整网格（含表头行），后端靠 `headerRowIndex` 自切数据行。
- 判重全在后端：`fileDup` / `setDup` 的行导入时跳过，`libraryDup` 只提示仍导入；前端第三步的合计只是同一份标记的汇总，不替代后端复核。
- `setName` 为 sheet 级目标用例集名，同名集已存在则复用（`reused: true`），层级按映射列原值保留。

## 4. 数据需求（复用需求管理）

数采计划的 `demandIds` 来自需求管理，不在 `/tc` 下：

```ts
import { getRequirementPage } from '@/api/data-label/requirement'

const res = await getRequirementPage({ name: keyword, pageNo: 1, pageSize: 20 })
// 该模块 request 不解包：res.data.list / res.data.total
// RequirementRespVO: { id: number, name: string, status: 'CREATED'|'RUNNING'|'COMPLETED'|'CLOSED', ... }
```

- 选择值：`String(requirement.id)`；展示文案：`需求 ID + 名称`。
- 状态枚举只做选项弱提示，不参与数采计划的筛选。
- 编辑回填以 `DataPlanDetailRespVO.demands[]` 为准（`demandId` / `demandName`），与候选列表合并去重。