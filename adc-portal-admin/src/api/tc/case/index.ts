import request from '@/config/axios'

/** 用例（唯一 ID 为跨系统关联键，不在界面展示） */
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

export interface CasePageReqVO {
  keyword?: string
  setId?: number
  categoryId?: number
  enabled?: boolean
  pageNo: number
  pageSize: number
}

export interface CasePageResult {
  total: number
  list: CaseVO[]
}

export interface CaseSaveReqVO {
  caseCode: string
  name: string
  setId: number
  categoryId?: number | null
  funcDesc?: string
  steps: string
  expected: string
  enabled?: boolean
}

export interface CaseUpdateReqVO {
  caseCode?: string
  name?: string
  categoryId?: number | null
  funcDesc?: string
  steps?: string
  expected?: string
  enabled?: boolean
}

export interface CaseBatchMoveReqVO {
  ids: number[]
  /** 目标层级类别 ID；为空表示集下扁平直挂 */
  categoryId?: number | null
  /** 目标用例集 ID */
  setId?: number | null
}

export interface CaseBatchEnabledReqVO {
  ids: number[]
  enabled: boolean
}

export interface CaseBatchLinkReqVO {
  ids: number[]
  planNo: string
}

export interface CaseBatchLinkRespVO {
  added: number[]
  existing: number[]
}

export interface CaseBatchDeleteRejected {
  id: number
  reason: string
}

export interface CaseBatchDeleteRespVO {
  deleted: number[]
  rejected: CaseBatchDeleteRejected[]
}

/** 分页查询测试用例 */
export const getCasePage = (params: CasePageReqVO) => {
  return request.get<CasePageResult>({ url: '/tc/cases', params })
}

/** 查询用例详情 */
export const getCase = (id: number) => {
  return request.get<CaseVO>({ url: `/tc/cases/${id}` })
}

/** 新建测试用例 */
export const createCase = (data: CaseSaveReqVO) => {
  return request.post<number>({ url: '/tc/cases', data })
}

/** 更新测试用例 */
export const updateCase = (id: number, data: CaseUpdateReqVO) => {
  return request.patch<boolean>({ url: `/tc/cases/${id}`, data })
}

/** 删除测试用例 */
export const deleteCase = (id: number) => {
  return request.delete<boolean>({ url: `/tc/cases/${id}` })
}

/** 批量移动用例（集 / 类别） */
export const moveCases = (data: CaseBatchMoveReqVO) => {
  return request.post<boolean>({ url: '/tc/cases/batch/move', data })
}

/** 批量启用 / 停用用例 */
export const setCasesEnabled = (data: CaseBatchEnabledReqVO) => {
  return request.post<boolean>({ url: '/tc/cases/batch/enabled', data })
}

/** 批量关联用例到测试计划 */
export const linkCasesToPlan = (data: CaseBatchLinkReqVO) => {
  return request.post<CaseBatchLinkRespVO>({ url: '/tc/cases/batch/link', data })
}

/** 批量删除测试用例（请求体为用例唯一 ID 数组） */
export const deleteCases = (ids: number[]) => {
  return request.delete<CaseBatchDeleteRespVO>({ url: '/tc/cases/batch', data: ids })
}

/** 导出用例：caseIds 优先（仅导出选中用例，按所属集分 Sheet），其次 setIds（导出这些集的全部用例），都为空 = 全部导出 */
export interface CaseExportReqVO {
  caseIds?: number[]
  setIds?: number[]
}

/** 导出的单个 Sheet：name 为用例集名（后端已净化/截断 31 字符），rows 首行表头，链式布局可回导入 */
export interface SheetExport {
  name: string
  rows: string[][]
}

export interface CaseExportRespVO {
  fileName: string
  sheets: SheetExport[]
}

/** 导出测试用例（返回行网格 JSON，前端生成 Excel 文件） */
export const exportCases = (data: CaseExportReqVO) => {
  return request.post<CaseExportRespVO>({ url: '/tc/cases/export', data })
}
