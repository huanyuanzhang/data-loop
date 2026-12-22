/**
 * Topic 数据层类型定义
 *
 * <p>4 路默认 topic 的 payload 结构（基于真实 parquet payload_json 反序列化结果）。
 * 后端返回的 {@link TopicFrame.payload} 是任意 JSON 对象，前端按 topicPath 选择对应类型断言。
 *
 * @module services/topicData/types
 */

// ---------------------------------------------------------------------------
// 后端响应通用类型
// ---------------------------------------------------------------------------

/** topic 列表项（POST /admin-api/data/viz/clips/topics 返回项） */
export interface TopicInfo {
  /** topic 通道名，如 perception/em/obstacles */
  channel: string
  /** ROS 消息类型，如 perception_em_msgs.msg.EmObstacles；BOS 场景可能为 null */
  messageType: string | null
  /** 数据帧数（parquet 总行数）；BOS 场景可能为 0 */
  rows: number
}

/** topic 单帧数据（GET /admin-api/data/viz/clips/topic-frame 返回） */
export interface TopicFrame<T = unknown> {
  /** 查询的 frameId（来自 datasetIndex.frames[i].frameId） */
  frameId: string
  /** 实际命中的 frameId（最近邻匹配时可能与 frameId 不同；当前后端实现返回 frameId） */
  matchedFrameId: string
  /** ROS 消息类型；当前后端实现返回 null */
  messageType: string | null
  /** payload_json 反序列化后的 JSON 对象 */
  payload: T
}

// ---------------------------------------------------------------------------
// 默认 4 路 topic 的 payload 类型
// ---------------------------------------------------------------------------

/** 默认可见的 topic 通道（与后端 DEFAULT_TOPICS 对齐） */
export const DEFAULT_TOPIC_CHANNELS = [
  'perception/em/obstacles',
  'perception/em/predictionleadervehicle',
  'perception/em/lanes',
  'localization/output',
  'hmi/vehicle_config',
] as const

/** 默认可见的 topic 通道字面量类型 */
export type DefaultTopicChannel = (typeof DEFAULT_TOPIC_CHANNELS)[number]

/**
 * 2D/3D 点（自车坐标系，单位米）
 *
 * <p>em 系列 topic 的 position / polygon_point / pts_vehicle_coord 等共用此结构。
 */
export interface Vec3 {
  x: number
  y: number
  z: number
}

// ---------------------------------------------------------------------------
// /perception/em/obstacles —— EmObstacles
// ---------------------------------------------------------------------------

/** em 单源传感器测量（em_obstacle.measurements[]） */
export interface EmMeasurement {
  sensor_id: string
  position: Vec3
  theta: number
  velocity: Vec3
  acceleration?: Vec3
}

/** em 障碍物（em_obstacle[]） */
export interface EmObstacle {
  id: number
  /** 自车坐标系下的位置（米） */
  position: Vec3
  /** 朝向角（弧度） */
  theta: number
  /** 尺寸（米）：length / width / height */
  length: number
  width: number
  height: number
  /** 类型与子类型（数字编码，需 schema 映射到中文名） */
  type: number
  sub_type: number
  velocity: Vec3
  acceleration: Vec3
  /** 4 角点（自车坐标系），比 box 更精确 */
  polygon_point: Vec3[]
  /** 多源传感器测量列表 */
  measurements: EmMeasurement[]
  lidar_converged: boolean
  fusion_state: number
  tracking_times: number
  obs_probs: number
}

/** /perception/em/obstacles payload（perception_em_msgs.msg.EmObstacles） */
export interface EmObstaclesPayload {
  em_obstacle: EmObstacle[]
}

// ---------------------------------------------------------------------------
// /perception/em/lanes —— EmLanes
// ---------------------------------------------------------------------------

/** 车道标线点序列（lane_mark[]） */
export interface EmLaneMark {
  /** 标线类型（数字编码） */
  type: number
  /** 标线颜色（数字编码） */
  color: number
  /** 自车坐标系下的标线点序列 */
  pts_vehicle_coord: Vec3[]
}

/** 车道中心线信息（lane_info[]，字段对齐 msg_defs.py LaneInfo） */
export interface EmLaneInfo {
  lane_id?: number
  /** 车道宽度（米） */
  width?: number
  /** 中心线点序列（字段名为 pts_center，非 center_line） */
  pts_center?: Vec3[]
  [k: string]: unknown
}

/**
 * 道路边界点（left/right_road_boudary[]，字段对齐 msg_defs.py RoadBoundaryPoint）。
 *
 * <p>注意：边界是**扁平点数组**（每个元素直接是 {x, y, road_boundary_type}），
 * 与 lane_mark 的嵌套 { pts_vehicle_coord } 结构不同；对齐 lichtblick converter
 * 直接读 {@code p.x / p.y} 的处理。
 */
export interface EmRoadBoundaryPoint {
  /** 前向坐标（米） */
  x: number
  /** 左向坐标（米） */
  y: number
  /** 边界类型（数字编码） */
  road_boundary_type?: number
}

/** /perception/em/lanes payload（perception_em_msgs.msg.EmLanes） */
export interface EmLanesPayload {
  lane_info: EmLaneInfo[]
  lane_mark: EmLaneMark[]
  left_road_boudary: EmRoadBoundaryPoint[]
  right_road_boudary: EmRoadBoundaryPoint[]
}

// ---------------------------------------------------------------------------
// /localization/output —— 用于 ego_model + heading
// ---------------------------------------------------------------------------

/** 定位欧拉角（local_localize_result.euler_ypr） */
export interface EulerYpr {
  /** yaw（弧度），自车朝向 */
  x: number
  /** pitch（弧度） */
  y: number
  /** roll（弧度） */
  z: number
}

/** 定位结果 */
export interface LocalLocalizeResult {
  position: Vec3
  euler_ypr: EulerYpr
  /** 旋转四元数（w, x, y, z） */
  rotation?: { w: number; x: number; y: number; z: number }
}

/** /localization/output payload（localization_msgs.msg.LocalizationEstimate） */
export interface LocalizationOutputPayload {
  local_localize_result: LocalLocalizeResult
  common_header?: {
    timestamp_sec: number
    [k: string]: unknown
  }
  [k: string]: unknown
}

// ---------------------------------------------------------------------------
// /hmi/vehicle_config —— 用于 ego_model 尺寸
// ---------------------------------------------------------------------------

/** /hmi/vehicle_config payload（vehicle_config） */
export interface VehicleConfigPayload {
  /** 车辆 ID */
  vehicle_id?: string
  /** 整车总长（米，含 tractor + hitch + trailer，参考 lichtblick） */
  vehicle_length: number
  /** 车宽（米，HMI 通常不发，由常量兜底） */
  vehicle_width?: number
  /** 车高（米，HMI 通常不发，由常量兜底） */
  vehicle_height?: number
  /** 是否挂车（1=有挂车，0=无） */
  towing: number
  /** 重量（吨） */
  weight?: number
  [k: string]: unknown
}

// ---------------------------------------------------------------------------
// /perception/em/inner/lidar_trailer_detection —— 挂车相对牵引车的转向角度
// ---------------------------------------------------------------------------

/**
 * /perception/em/inner/lidar_trailer_detection payload。
 *
 * <p>参考 lichtblick EgoVehicles TrailerDetectionLike：
 * <ul>
 *   <li>{@code angle}：挂车相对牵引车的转向角（弧度），0=直行</li>
 *   <li>{@code valid}：检测是否有效（true 时才应用 angle 渲染挂车转向）</li>
 * </ul>
 */
export interface TrailerDetectionPayload {
  /** 挂车相对牵引车的转向角（弧度，绕 z 轴） */
  angle?: number
  /** 检测是否有效 */
  valid?: boolean
  [k: string]: unknown
}

// ---------------------------------------------------------------------------
// /perception/em/predictionleadervehicle —— 头车（含铰接挂车）
// ---------------------------------------------------------------------------

/**
 * 头车感知障碍物（prediction_lead_vehicle[].prediction_obstacle.perception_obstacle）。
 *
 * <p>仅保留渲染需要的字段；其余字段（acceleration / polygon_point 等）原样透传。
 */
export interface LeadPerceptionObstacle {
  id: number
  /** 自车坐标系下的位置（米）；position 为牵引车几何中心（对齐 lichtblick） */
  position: Vec3
  /** 朝向角（弧度） */
  theta: number
  length: number
  width: number
  height: number
  velocity?: Vec3
  type?: number
  sub_type?: number
  [k: string]: unknown
}

/**
 * 头车条目（prediction_lead_vehicle[]）。
 *
 * <p>注意：{@code tralier_valid} / {@code tralier_angle} 是上游消息定义的拼写
 * （trailer → tralier），必须原样保留，不可「纠正」。
 */
export interface PredictionLeadVehicle {
  /** 头车追踪 id（与 perception_obstacle.id 不同，是预测层 id） */
  id: number
  /** 挂车信息是否有效（true 时按 tralier_angle 渲染铰接转向） */
  tralier_valid?: boolean
  /** 挂车相对牵引车的转向角（弧度，0=直行） */
  tralier_angle?: number
  prediction_obstacle?: {
    perception_obstacle?: LeadPerceptionObstacle
    [k: string]: unknown
  }
  [k: string]: unknown
}

/** /perception/em/predictionleadervehicle payload */
export interface PredictionLeadVehiclesPayload {
  prediction_lead_vehicle: PredictionLeadVehicle[]
  [k: string]: unknown
}
