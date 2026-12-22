import axios from 'axios'
import { getAccessToken } from '@/utils/auth'

const pipelineApiUrl = import.meta.env.VITE_PIPELINE_API_URL

/** Pipeline 列表项 */
export interface PipelineItem {
  id: string | number
  name: string
  [key: string]: any
}

/** 获取 Pipeline 列表（直接请求 pipeline 服务，绕开标准响应拦截器） */
export const getPipelines = async (): Promise<PipelineItem[]> => {
  try {
    const headers: Record<string, string> = {}
    const token = getAccessToken()
    if (token) headers['Authorization'] = 'Bearer ' + token
    const res = await axios.get(`${pipelineApiUrl}/pipeline/api/v1/pipelines`, { headers })
    const body = res.data
    // pipeline 响应格式: { success: true, code: 'SUCCESS', data: [...] }
    if (Array.isArray(body)) return body
    if (body?.data && Array.isArray(body.data)) return body.data
    if (body?.list && Array.isArray(body.list)) return body.list
    return []
  } catch (e) {
    console.error('[Pipeline API] 请求失败:', e)
    return []
  }
}
