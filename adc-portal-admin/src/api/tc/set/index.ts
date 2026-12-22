import request from '@/config/axios'

/** 树中的用例子节点 */
export interface CaseLeaf {
  id: number
  caseCode: string
  name: string
  enabled: boolean
  clipCount: number
  updateTime: string
}

/** 层级类别节点（最多两级） */
export interface CategoryNode {
  id: number
  parentId: number | null
  code: string
  name: string
  caseCount: number
  cases: CaseLeaf[]
  children: CategoryNode[]
}

/** 用例集 → 层级类别树 */
export interface CaseSetVO {
  id: number
  name: string
  caseCount: number
  categories: CategoryNode[]
}

export interface CaseSetPageReqVO {
  keyword?: string
  pageNo: number
  pageSize: number
}

export interface CaseSetPageResult {
  total: number
  list: CaseSetVO[]
}

export interface CaseSetSaveReqVO {
  name: string
}

/** 分页查询用例集与层级类别树（关键字命中集整棵返回） */
export const getCaseSetTree = (params: CaseSetPageReqVO) => {
  return request.get<CaseSetPageResult>({ url: '/tc/sets/tree', params })
}

/** 查询用例集与目录结构（不含用例，供目录骨架树） */
export const getCaseSetStructure = () => {
  return request.get<CaseSetVO[]>({ url: '/tc/sets/structure' })
}

/** 新建用例集 */
export const createCaseSet = (data: CaseSetSaveReqVO) => {
  return request.post<number>({ url: '/tc/sets', data })
}

/** 用例集改名 */
export const updateCaseSet = (id: number, data: CaseSetSaveReqVO) => {
  return request.put<boolean>({ url: `/tc/sets/${id}`, data })
}

/** 删除用例集 */
export const deleteCaseSet = (id: number) => {
  return request.delete<boolean>({ url: `/tc/sets/${id}` })
}