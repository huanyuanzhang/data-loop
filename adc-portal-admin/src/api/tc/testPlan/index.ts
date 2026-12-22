import request from '@/config/axios'
import type { CaseVO } from '../case'

export interface TestPlanVO {
  planNo: string
  name: string
  caseCount: number
  creator: string
  createTime: string
  updater: string
  updateTime: string
}

export interface TestPlanDetailVO extends TestPlanVO {
  cases: CaseVO[]
}

export interface TestPlanPageReqVO {
  keyword?: string
  pageNo: number
  pageSize: number
}

export interface TestPlanPageResult {
  total: number
  list: TestPlanVO[]
}

export interface TestPlanSaveReqVO {
  name: string
  caseIds?: number[]
}

export interface TestPlanUpdateReqVO {
  /** 为空则不改动 */
  name?: string
  /** null = 不改动关联；[] = 清空；非空 = 重算为该集合 */
  caseIds?: number[] | null
}

/** 分页查询测试计划 */
export const getTestPlanPage = (params: TestPlanPageReqVO) => {
  return request.get<TestPlanPageResult>({ url: '/tc/test-plans', params })
}

/** 查询测试计划详情（含用例清单） */
export const getTestPlanDetail = (planNo: string) => {
  return request.get<TestPlanDetailVO>({ url: `/tc/test-plans/${planNo}` })
}

/** 新建测试计划 */
export const createTestPlan = (data: TestPlanSaveReqVO) => {
  return request.post<string>({ url: '/tc/test-plans', data })
}

/** 更新测试计划（改名 / 重算勾选关联） */
export const updateTestPlan = (planNo: string, data: TestPlanUpdateReqVO) => {
  return request.patch<boolean>({ url: `/tc/test-plans/${planNo}`, data })
}

/** 删除测试计划 */
export const deleteTestPlan = (planNo: string) => {
  return request.delete<boolean>({ url: `/tc/test-plans/${planNo}` })
}