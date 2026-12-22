/**
 * Topic Layer 架构统一出口
 *
 * <p>对外导出 TopicLayer 接口、注册表、管理器，供 AnnotationCanvas 与 UI 消费。
 * 启动时自动注册默认 3 路 Layer（元信息 + factory）。
 *
 * @module QuickAnnotateView/layers
 */

import { collectDefaultTopicChannels, registerDefaultLayers, topicLayerRegistry } from './TopicLayerRegistry'
import { TopicLayerManager } from './TopicLayerManager'
import { EgoModelLayer, EmLanesLayer, EmObstaclesLayer, PredictionLeadVehicleLayer } from './instances'

export type {
  LayerContext,
  LayerFrameData,
  NamespaceMeta,
  TopicLayer,
} from './types'

export { collectDefaultTopicChannels, registerDefaultLayers, topicLayerRegistry }
export { TopicLayerManager }

// 启动副作用：注册元信息 + 注入 factory
// @vercel-react-best-practices/advanced-init-once: 用模块级 guard 防止 HMR/SSR 重复初始化
let didInit = false
if (!didInit) {
  didInit = true
  registerDefaultLayers()
  topicLayerRegistry.updateFactory('ego_model', () => new EgoModelLayer())
  topicLayerRegistry.updateFactory('em_obstacles', () => new EmObstaclesLayer())
  topicLayerRegistry.updateFactory('em_lanes', () => new EmLanesLayer())
  topicLayerRegistry.updateFactory('prediction_lead_vehicle', () => new PredictionLeadVehicleLayer())
}
