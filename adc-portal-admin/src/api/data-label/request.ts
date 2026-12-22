/**
 * 数据标注（V2）模块专用请求实例
 * V2 后端统一返回 Result<T> 包装（code=0 成功），前端不做二次解包，
 * 调用方需自行读取 res.data 字段。
 */
import { service } from '@/config/axios/service'
import { config } from '@/config/axios/config'

const { default_headers } = config

const dataLabelRequest = {
  post: <T = any>(option: any) => {
    const { headers, ...otherOption } = option
    return service({
      method: 'POST',
      ...otherOption,
      headers: {
        'Content-Type': default_headers,
        ...(headers || {})
      }
    }) as Promise<T>
  }
}

export default dataLabelRequest
