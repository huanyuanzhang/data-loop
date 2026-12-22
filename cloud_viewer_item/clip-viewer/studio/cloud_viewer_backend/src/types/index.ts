/**
 * 全局类型定义
 *
 * 包含：
 * - 应用错误类（AppError）用于统一错误处理
 * - 下载任务相关类型
 * - BOS 对象类型
 * - API 响应 DTO
 */

// ---------------------------------------------------------------------------
// 错误类型
// ---------------------------------------------------------------------------

/** 应用错误基类，携带 HTTP 状态码 */
export class AppError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number = 500,
    public readonly code: string = 'INTERNAL_ERROR',
  ) {
    super(message)
    this.name = 'AppError'
  }
}

/** 请求参数错误（400） */
export class ValidationError extends AppError {
  constructor(message: string) {
    super(message, 400, 'VALIDATION_ERROR')
    this.name = 'ValidationError'
  }
}

/** 资源不存在（404） */
export class NotFoundError extends AppError {
  constructor(resource: string) {
    super(`${resource} 不存在`, 404, 'NOT_FOUND')
    this.name = 'NotFoundError'
  }
}

/** BOS 配置缺失错误（503） */
export class BosNotConfiguredError extends AppError {
  constructor() {
    super('BOS_AK 和 BOS_SK 环境变量未配置', 503, 'BOS_NOT_CONFIGURED')
    this.name = 'BosNotConfiguredError'
  }
}

// ---------------------------------------------------------------------------
// 下载任务类型
// ---------------------------------------------------------------------------

export type TaskStatus =
  | 'pending'
  | 'listing'
  | 'downloading'
  | 'completed'
  | 'failed'
  | 'cancelled'

/** 下载任务内部状态 */
export interface DownloadTask {
  id: string
  bosPath: string
  datasetName: string
  status: TaskStatus
  totalFiles: number
  downloadedFiles: number
  totalBytes: number
  downloadedBytes: number
  currentFile?: string
  localDir: string
  errors: string[]
  createdAt: number
  finishedAt?: number
  cancelRequested: boolean
}

/** 任务响应 DTO（对外暴露的字段，隐藏内部实现细节） */
export interface TaskResponseDTO {
  id: string
  bosPath: string
  datasetName: string
  status: TaskStatus
  totalFiles: number
  downloadedFiles: number
  totalBytes: number
  downloadedBytes: number
  /** 下载进度百分比 0-100 */
  progress: number
  currentFile?: string
  errors: string[]
  createdAt: number
  finishedAt?: number
}

// ---------------------------------------------------------------------------
// BOS 对象类型
// ---------------------------------------------------------------------------

/** BOS 对象信息 */
export interface BosObject {
  key: string
  size: number
  /** 去掉 prefix 后的相对路径，用于本地存储 */
  relPath: string
}

/** 下载进度回调数据 */
export interface DownloadProgress {
  totalFiles: number
  downloadedFiles: number
  totalBytes: number
  downloadedBytes: number
  currentFile?: string
}

/** 下载选项 */
export interface DownloadOptions {
  localRoot: string
  maxConcurrency: number
  onProgress?: (progress: DownloadProgress) => void
  shouldCancel?: () => boolean
}

/** 下载结果 */
export interface DownloadResult {
  downloaded: number
  errors: string[]
}

// ---------------------------------------------------------------------------
// 数据集索引类型
// ---------------------------------------------------------------------------

/** 相机分组 */
export type CameraGroup = 'front' | 'left' | 'right'

/** 相机信息（从 hardware_config.json 解析） */
export interface CameraInfo {
  /** 相机ID，如 'front_long' */
  id: string
  /** 中文名，如 '前长焦' */
  name: string
  /** 目录名，如 'front_long_camera' */
  dir: string
  /** 帧JSON中的 sensorKey，如 'camera_front_long_h265compressed' */
  sensorKey: string
  /** 分组 */
  group: CameraGroup
  /** 图像宽度 */
  imageWidth: number
  /** 图像高度 */
  imageHeight: number
  /** 内参 fx */
  fx: number
  /** 内参 fy */
  fy: number
  /** 内参 cx */
  cx: number
  /** 内参 cy */
  cy: number
  /** 相机模型：'PINHOLE' | 'EQUIDISTANT' 等 */
  cameraModel: string
  /** 畸变系数数组（8 元素，按 OpenCV 约定） */
  distortion: number[]
  /** 外参-旋转 */
  rotation: { yaw: number; pitch: number; roll: number }
  /** 外参-平移 */
  translation: { x: number; y: number; z: number }
}

/** Lidar 外参信息（从 hardware_config.json 的 lidarParam 解析） */
export interface LidarInfo {
  /** Lidar ID，如 'front_long' | 'left' | 'right' */
  id: string
  /** 中文名，如 '前长距激光雷达' */
  name: string
  /** 目录名，如 'front_long_lidar' */
  dir: string
  /** 帧JSON中的 sensorKey，如 'lidar_front_long' */
  sensorKey: string
  /** 外参-旋转（yaw/pitch/roll，弧度） */
  rotation: { yaw: number; pitch: number; roll: number }
  /** 外参-平移（lidar 在车体系下的位置，米） */
  translation: { x: number; y: number; z: number }
}

/** 单帧信息（从 frames/*.json 解析） */
export interface FrameInfo {
  /** 帧序号（从0开始，按时间戳排序） */
  index: number
  /** 时间戳（来自帧JSON文件名） */
  timestamp: string
  /** 各相机的图片相对路径，key 为 cameraId */
  images: Record<string, string>
  /** 各 lidar 的点云相对路径，key 为 lidarId（如 'front_long'） */
  pointClouds: Record<string, string>
  /** 是否完整帧 */
  complete: boolean
}

/** 数据集摘要（列表用） */
export interface DatasetInfo {
  name: string
  frameCount: number
  cameraCount: number
}

/** 数据集完整索引 */
export interface DatasetIndex {
  /** 数据集名 */
  dataset: string
  /** 总帧数 */
  frameCount: number
  /** 相机列表 */
  cameras: CameraInfo[]
  /** Lidar 列表 */
  lidars: LidarInfo[]
  /** 帧列表（按时间戳升序） */
  frames: FrameInfo[]
}

// ---------------------------------------------------------------------------
// 物理文件树类型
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
