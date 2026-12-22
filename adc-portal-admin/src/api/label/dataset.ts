import request from './request'

/** 送标数据集分页查询 */
export const getDatasetPage = (data: any) => {
  return request.post({ url: '/dl/dataset/page', data })
}

/** 获取送标数据集详情 */
export const getDataset = (id: number) => {
  return request.get({ url: '/dl/dataset/get', params: { id } })
}

/** 创建送标数据集 */
export const createDataset = (data: any) => {
  return request.post({ url: '/dl/dataset/create', data })
}

/** 删除送标数据集 */
export const deleteDataset = (id: number) => {
  return request.delete({ url: '/dl/dataset/delete', params: { id } })
}

/** 获取数据集下的数据详情列表 */
export const getDatasetDetails = (datasetId: number) => {
  return request.get({ url: '/dl/dataset/details', params: { datasetId } })
}

/** 获取数据集下的数据详情分页 */
export const getDatasetDetailPage = (data: any) => {
  return request.post({ url: '/dl/dataset/detail/page', data })
}
