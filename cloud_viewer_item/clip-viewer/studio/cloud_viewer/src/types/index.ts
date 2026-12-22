/**
 * 全局类型定义（前端）
 *
 * 与后端 types/index.ts 中的数据集索引类型保持一致
 */

/** 相机分组 */
export type CameraGroup = 'front' | 'left' | 'right'

/** 相机信息 */
export interface CameraInfo {
  id: string
  name: string
  dir: string
  sensorKey: string
  group: CameraGroup
  imageWidth: number
  imageHeight: number
  fx: number
  fy: number
  cx: number
  cy: number
  /** 相机模型：'PINHOLE' | 'EQUIDISTANT' 等 */
  cameraModel: string
  /** 畸变系数数组（8 元素，按 OpenCV 约定） */
  distortion: number[]
  rotation: { yaw: number; pitch: number; roll: number }
  translation: { x: number; y: number; z: number }
}

/** Lidar 外参信息 */
export interface LidarInfo {
  /** Lidar ID，如 'front_long' | 'left' | 'right' */
  id: string
  /** 中文名 */
  name: string
  /** 目录名，如 'front_long_lidar' */
  dir: string
  /** 帧JSON中的 sensorKey，如 'lidar_front_long' */
  sensorKey: string
  rotation: { yaw: number; pitch: number; roll: number }
  translation: { x: number; y: number; z: number }
}

/** 单帧信息 */
export interface FrameInfo {
  index: number
  timestamp: string
  images: Record<string, string>
  /** 各 lidar 的点云相对路径，key 为 lidarId（如 'front_long'） */
  pointClouds: Record<string, string>
  complete: boolean
  /**
   * topic 通道句柄（仅 /clips/index 传 topics 白名单时返回）：
   * 通道名 → 'data.parquet路径#frameId'（标准化对齐后的精确行句柄，
   * 与同帧 images/pointClouds 天然对齐）。
   * 通道缺失 = 该帧该路无对齐数据。
   */
  topics?: Record<string, string> | null
}

/** 数据集摘要 */
export interface DatasetInfo {
  name: string
  frameCount: number
  cameraCount: number
}

/** 数据集完整索引 */
export interface DatasetIndex {
  dataset: string
  frameCount: number
  cameras: CameraInfo[]
  /** Lidar 列表 */
  lidars: LidarInfo[]
  frames: FrameInfo[]
  /** label 数据的 clip 根路径（bos:/...，后端取自 clip_addr）；clip 链路无此字段 */
  clipRoot?: string
  /** 自定义标定反馈：首条为加载成功提示，其后为通道缺失/关键字段不全告警；仅传 calibOverride 时返回 */
  calibWarnings?: string[]
}

// ---------------------------------------------------------------------------
// 数据源抽象（隔离不同数据源形态，分支收敛到 services/api 一处）
// ---------------------------------------------------------------------------

/** 数据源种类 */
export type DataSourceKind = 'clip' | 'label'

/** 标准化 clip 数据源（本地 / BOS，含版本与 profile） */
export interface ClipDataSource {
  kind: 'clip'
  /** clip 根路径（本地绝对路径 或 bos:/bucket/key） */
  clipRoot: string
  /** 版本目录名 */
  version: string
  /** 对齐 profile 名称 */
  profile: string
}

/** label 数据源（外部平台跳转，无版本/profile，成员为 bos:/ 路径直取） */
export interface LabelDataSource {
  kind: 'label'
  /** clip_raw_data.json 的预签名 URL */
  rawUrl: string
  /** 跳转帧定位（帧的 timestamp 纳秒字符串；存在时索引加载完成后自动跳到该帧） */
  frameSid?: string
}

/** standard 入口（外部平台跳转，携带标准 clip 的 BOS 根路径，走默认标准解析链路） */
export interface StandardEntrySource {
  kind: 'standard'
  /** 标准 clip 的 BOS 根路径（bos:/bucket/... 或 bos://bucket/...） */
  clipRoot: string
  /** 跳转帧定位（帧的 timestamp 纳秒字符串；存在时索引加载完成后自动跳到该帧） */
  frameSid?: string
}

/** dataset 入口（外部平台跳转，携带数据集编号 + 版本号，游标分页拉取关联 clips） */
export interface DatasetEntrySource {
  kind: 'dataset'
  /** 数据集编号（跳转参数 dataset_no） */
  datasetNo: string
  /** 数据集版本号（跳转参数 dataset_version） */
  versionNo: string
  /** 数据集 ID（跳转参数 datasetId；空 = 无版本下拉，保持旧行为直接拉 clips） */
  datasetId: string
  /** 数据集用途类型（跳转参数 usage_type 原值；仅 ANNOTATION 显示状态开关，大小写不敏感） */
  usageType?: string
  /** 增/全初始值（跳转参数 added_only；true = 增，false = 全；缺省/无效默认 true） */
  addedOnly: boolean
  /** 跳转帧定位（帧的 timestamp 纳秒字符串；存在时索引加载完成后自动跳到该帧） */
  frameSid?: string
}

/** 入口数据源判别联合（外部平台跳转：label / standard / dataset） */
export type EntrySource = LabelDataSource | StandardEntrySource | DatasetEntrySource

/** 数据源判别联合（渲染/播放策略完全复用，仅读取方式不同） */
export type DataSource = ClipDataSource | LabelDataSource

// ---------------------------------------------------------------------------
// 多 Clip 队列（队列驱动 rootPath：获取 / 切换）
// ---------------------------------------------------------------------------

/** 数据源输入类型（左栏下拉：PingCode ID / 数据路径 / Dataset） */
export type DataSourceInputType = 'pingcode' | 'path' | 'dataset'

/** Clip 队列项（获取后驱动 rootPath 切换） */
export interface ClipQueueItem {
  /** clip 根路径（已归一化：bos:/... 或本地路径） */
  clipRoot: string
  /** 显示名（clipNo 或路径末段） */
  displayName: string
  /** clip 编号（PingCode / Dataset 查询入口可得；路径输入为空，无法按编号查询） */
  clipNo?: string
  /** 对应 PingCode ID（路径输入时为空） */
  sourceRefId?: string
  /** 车辆 ID（下拉展示） */
  vehicleId?: string
  /** 时长秒（下拉展示） */
  durationSec?: number
  /** 处理状态（下拉展示） */
  processStatus?: string
  /** 数据集条目 ID（dm_dataset_item 主键；状态补丁匹配键；dataset 来源专属） */
  itemId?: number
  /** Clip ID（dm_clip 主键；update-status 的 clipId 入参；dataset 来源专属） */
  clipId?: number
  /** 数据集条目状态（header 状态开关受控值；dataset 来源专属） */
  itemStatus?: DatasetClipStatus
}

// ---------------------------------------------------------------------------
// dataset/clips 接口（数据集版本 → clip 游标分页查询，后端 @PermitAll 原生接口）
// ---------------------------------------------------------------------------

/**
 * 数据集版本下的单条 clip 条目
 * （GET /admin-api/data/dataset/clips，镜像后端 DatasetItemSimpleRespVO）
 */
export interface DatasetClipItem {
  /** 条目 ID（dm_dataset_item 主键，游标分页依据） */
  itemId: number
  /** Clip ID（dm_clip 主键；update-status 的 clipId 入参） */
  clipId?: number | null
  /** 条目编号（即 clip 编号 clipNo） */
  itemNo: string
  /** clip 的 BOS 根路径（dm_clip.clip_path）；为空 = 不可用，前端过滤 */
  bosUrl?: string | null
  /** 关联的 PingCode 编号（如 DEBUGBUG-L4-DEV-586）；null = 无关联 */
  pingCode?: string | null
  /** 条目状态（AVAILABLE/UNAVAILABLE）；后端未返回时缺省，前端不显示状态开关 */
  itemStatus?: DatasetClipStatus | null
}

/** 数据集 clip 游标分页结果 */
export interface DatasetClipPage {
  list: DatasetClipItem[]
  /** 下一页游标（上一批最后一条的 itemId）；null = 已取完全部数据 */
  nextCursor: number | null
}

/**
 * 数据集 clip 状态过滤值（GET /admin-api/data/dataset/clips 的 status 入参）；
 * 空串 '' = 不过滤（查全部，请求不携带 status）
 */
export type DatasetClipStatus = 'AVAILABLE' | 'UNAVAILABLE'

/** 数据集条目状态文案（产品口径：AVAILABLE=可送标 / UNAVAILABLE=不可送标；checkbox 标签与状态筛选下拉共用） */
export const DATASET_STATUS_LABEL: Record<DatasetClipStatus, string> = {
  AVAILABLE: '可送标',
  UNAVAILABLE: '不可送标',
}

// ---------------------------------------------------------------------------
// dataset/versions 接口（数据集版本列表查询，后端 @PermitAll 原生接口）
// ---------------------------------------------------------------------------

/** 数据集版本条目（GET /admin-api/data/dataset/versions） */
export interface DatasetVersion {
  /** 版本 ID（dm_dataset_version 主键） */
  id: number
  /** 所属数据集 ID */
  datasetId: number
  /** 版本号（原样用作下拉 key/label 与请求参数，禁止改动大小写） */
  versionNo: string
  /** 版本状态（如 BUILDING；前端当前不过滤） */
  status?: string
  /** 版本描述 */
  description?: string | null
}

// ---------------------------------------------------------------------------
// clip/list-by-source-refs 接口（PingCode → clip 查询，后端 @PermitAll 原生接口）
// ---------------------------------------------------------------------------

/**
 * 按 PingCode 查询返回的单条 clip 记录
 * （POST /admin-api/data/clip/list-by-source-refs，镜像后端 ClipBySourceRefRespVO）
 */
export interface ClipBySourceRefInfo {
  clipNo: string
  /** BOS 根路径（bos:/...）；为空 = 不可用，前端过滤并计入未找到 */
  clipPath?: string
  /** PingCode ID（归位 + 未找到判定） */
  sourceRefId: string
  vehicleId?: string
  durationSec?: number
  /** 处理状态：SEGMENTED/STANDARDIZING/STANDARDIZED/FAILED，前端仅保留 STANDARDIZED */
  processStatus?: string
}

// ---------------------------------------------------------------------------
// Clip v2 接口类型（与后端 clip/types.ts 保持一致）
// ---------------------------------------------------------------------------

/** 标准化 clip 版本信息（POST /api/v2/clips/versions 返回项） */
export interface VersionInfo {
  /** 版本目录名 */
  name: string
  /** 版本相对路径 */
  path: string
  /** 是否为 latest.json 指向的最新版本 */
  isLatest: boolean
}

/** 对齐 profile 信息（POST /api/v2/clips/profiles 返回项） */
export interface ProfileInfo {
  /** profile 名称 */
  name: string
  /** 帧数 */
  frameCount: number
  /** 主传感器通道 */
  mainSensorChannel: string
}

/** profile 列表响应体 */
export interface ProfilesResult {
  profiles: ProfileInfo[]
  /** 主 profile 名称 */
  primary: string
}

// ---------------------------------------------------------------------------
// 物理文件树类型（与后端 types/index.ts 保持一致）
// ---------------------------------------------------------------------------

/** 物理文件树节点（GET /api/v2/clips/tree 返回项） */
export interface TreeNode {
  /** 节点名（文件或目录名） */
  name: string
  /** 相对 clipRoot 的路径（供 /api/v2/clips/file 定位） */
  path: string
  /** 节点类型 */
  type: 'dir' | 'file'
  /** 文件大小（字节，仅文件节点） */
  size?: number
  /** 子节点（仅目录节点） */
  children?: TreeNode[]
}

// ---------------------------------------------------------------------------
// admin 标签树类型（POST /api/admin/tag-tree/* 返回项，经后端代理）
// ---------------------------------------------------------------------------

/** 标签分类节点（POST /api/admin/tag-tree/nodes 返回项） */
export interface TagCategory {
  parentCategoryCode: string
  categoryCode: string
  categoryName: string
  level: number
  categoryPath: string
  sortOrder: number
  description: string | null
  status: number
  creator: string
  createTime: number
  updater: string
  updateTime: number
  hasChildren: boolean
}

/** 标签分类节点响应体 */
export interface TagCategoriesResult {
  tagTreeVersionCode: string
  tagTreeVersionStatus: number
  editable: boolean
  total: number
  categories: TagCategory[]
}

/** 标签（POST /api/admin/tag-tree/tags/page 返回项） */
export interface TagInfo {
  tagCode: string
  tagName: string
  categoryCode: string
  tagPath: string
  valueType: string
  /** 枚举候选值（valueType=ENUM 时非空） */
  valueConfig: string[] | null
  valueUnit: string | null
  description: string | null
  status: number
  creator: string
  createTime: number
  updater: string
  updateTime: number
}

/** 标签分页响应体 */
export interface TagsPageResult {
  total: number
  list: TagInfo[]
}
