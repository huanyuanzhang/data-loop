import request from './request'

/** 交付记录分页查询 */
export const getDeliveryPage = (data: any) => {
  return request.post({ url: '/dl/delivery/page', data })
}

/** 上传 CSV 导入交付记录 */
export const importDeliveryCsv = (formData: FormData) => {
  return request.post({
    url: '/dl/delivery/import',
    headersType: 'multipart/form-data',
    data: formData
  })
}
