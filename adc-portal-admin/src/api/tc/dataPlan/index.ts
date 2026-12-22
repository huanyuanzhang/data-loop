import request from '@/config/axios'

export interface DemandRefVO {
  demandId: string
  demandName: string
}

export interface DataPlanVO {
  planNo: string
  name: string
  demandCount: number
  /** 关联需求名称串（顿号分隔，列表页展示） */
  demandNames: string
  creator: string
  createTime: string
  updater: string
  updateTime: string
}

export interface DataPlanDetailVO extends DataPlanVO {
  demands: DemandRefVO[]
}

export interface DataPlanPageReqVO {
  keyword?: string
  pageNo: number
  pageSize: number
}

export interface DataPlanPageResult {
  total: number
  list: DataPlanVO[]
}

export interface DataPlanSaveReqVO {
  name: string
  demandIds: string[]
}

export interface DataPlanUpdateReqVO {
  /** 为空则不改动 */
  name?: string
  /** null = 不改动绑定；非 null = 重算为该集合（至少 1 个） */
  demandIds?: string[] | null
}

/** 分页查询数采计划 */
export const getDataPlanPage = (params: DataPlanPageReqVO) => {
  return request.get<DataPlanPageResult>({ url: '/tc/data-plans', params })
}

/** 查询数采计划详情（只读） */
export const getDataPlanDetail = (planNo: string) => {
  return request.get<DataPlanDetailVO>({ url: `/tc/data-plans/${planNo}` })
}

/** 新建数采计划 */
export const createDataPlan = (data: DataPlanSaveReqVO) => {
  return request.post<string>({ url: '/tc/data-plans', data })
}

/** 更新数采计划（改名 / 重算需求绑定） */
export const updateDataPlan = (planNo: string, data: DataPlanUpdateReqVO) => {
  return request.patch<boolean>({ url: `/tc/data-plans/${planNo}`, data })
}

/** 删除数采计划 */
export const deleteDataPlan = (planNo: string) => {
  return request.delete<boolean>({ url: `/tc/data-plans/${planNo}` })
}