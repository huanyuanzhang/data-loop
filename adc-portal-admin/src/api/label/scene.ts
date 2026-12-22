import request from './request'

/** 场景标签识别（上传图片调用 AI 服务） */
export const sceneLabel = (data: {
  images: string[]
  imageNames?: string[]
  prompt?: string
  categories?: string[]
  maxFrames?: number
}) => {
  return request.post({ url: '/dl/scene-label/label', data, timeout: 120000 })
}

/** 查询历史识别记录 */
export const getSceneLabelHistory = () => {
  return request.get({ url: '/dl/scene-label/history' })
}
