import request from './request'

/** 标注项目分页查询 */
export const getProjectPage = (data: any) => {
  return request.post({ url: '/dl/project/page', data })
}

/** 获取标注项目详情 */
export const getProject = (id: number) => {
  return request.get({ url: '/dl/project/get', params: { id } })
}

/** 创建标注项目 */
export const createProject = (data: any) => {
  return request.post({ url: '/dl/project/create', data })
}

/** 更新标注项目 */
export const updateProject = (id: number, data: any) => {
  return request.put({ url: '/dl/project/update', data, params: { id } })
}

/** 删除标注项目 */
export const deleteProject = (id: number) => {
  return request.delete({ url: '/dl/project/delete', params: { id } })
}

/** 启用/禁用项目 */
export const updateProjectStatus = (id: number, status: string) => {
  return request.put({ url: '/dl/project/update-status', params: { id, status } })
}

/** 获取所有启用的项目 */
export const getEnabledProjects = () => {
  return request.get({ url: '/dl/project/enabled-list' })
}
