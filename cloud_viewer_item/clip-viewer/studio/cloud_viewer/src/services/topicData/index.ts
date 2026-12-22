/**
 * Topic 数据层统一出口
 *
 * <p>导出 4 路 topic 的 API、缓存、类型，供上层 Layer 与 UI 消费。
 *
 * @module services/topicData
 */

export { fetchTopicFrame, fetchTopicList } from './topicApi'
export { TopicFrameCache, topicFrameCache } from './TopicFrameCache'

export type {
  DefaultTopicChannel,
  EmLaneInfo,
  EmLaneMark,
  EmLanesPayload,
  EmMeasurement,
  EmObstacle,
  EmObstaclesPayload,
  EmRoadBoundaryPoint,
  EulerYpr,
  LeadPerceptionObstacle,
  LocalizationOutputPayload,
  LocalLocalizeResult,
  PredictionLeadVehicle,
  PredictionLeadVehiclesPayload,
  TopicFrame,
  TopicInfo,
  TrailerDetectionPayload,
  Vec3,
  VehicleConfigPayload,
} from './types'
export { DEFAULT_TOPIC_CHANNELS } from './types'
