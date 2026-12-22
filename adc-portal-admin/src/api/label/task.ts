import request from './request'

/** 送标任务分页查询 */
export const getTaskPage = (data: any) => {
  return request.post({ url: '/dl/task/page', data })
}

/** 获取送标任务详情 */
export const getTask = (id: number) => {
  return request.get({ url: '/dl/task/get', params: { id } })
}

/** 创建送标任务（支持 JSON 和 FormData） */
export const createTask = (data: any) => {
  return request.post({ url: '/dl/task/create', data })
}

/** 删除送标任务 */
export const deleteTask = (id: number) => {
  return request.delete({ url: '/dl/task/delete', params: { id } })
}

/** 获取Clip分页列表（支持关联任务筛选） */
export const getClipPage = (data: any) => {
  return request.post({ url: '/dl/task/clip/page', data })
}

/** 手动重跑流水线（仅FAILED状态允许） */
export const rerunPipeline = (taskId: number) => {
  return request.post({ url: '/dl/task/rerun', params: { taskId } })
}

/** 获取任务的流水线运行记录 */
export const getPipelineRuns = (taskId: number) => {
  return request.get({ url: '/dl/task/pipeline-runs', params: { taskId } })
}
