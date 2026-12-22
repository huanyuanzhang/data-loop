/**
 * 传感器命名注册表（共享模块）
 *
 * 集中维护传感器中文名映射、名称归一化、分组推断逻辑，
 * 供 BOS（buildDatasetIndex）与本地（LocalClipSource）两种数据源共用，
 * 消除重复定义（DRY）。
 *
 * @module clip/sensorRegistry
 */

import type { CameraGroup } from '../types/index.js'

/** 相机中文名映射（id → 中文名） */
export const CAMERA_NAME_MAP: Record<string, string> = {
  front_long: '前长焦',
  front_short: '前短焦',
  front_wide: '前广角',
  left_short: '左短焦',
  leftfront_wide: '左前广角',
  leftrear_wide: '左后广角',
  right_short: '右短焦',
  rightfront_wide: '右前广角',
  rightrear_wide: '右后广角',
}

/** Lidar 中文名映射（id → 中文名） */
export const LIDAR_NAME_MAP: Record<string, string> = {
  front_long: '前长距激光雷达',
  left: '左侧激光雷达',
  right: '右侧激光雷达',
}

/**
 * 传感器名 → cloud_viewer id
 *
 * 兼容两种命名：
 *   - 新结构：front_wide_camera → front_wide，front_long_lidar → front_long
 *   - 旧结构：camera_front_long → front_long，camera_front_long_h265compressed → front_long
 */
export function sensorNameToId(name: string): string {
  return name
    .replace(/^camera_/, '')
    .replace(/_lidar$/, '')
    .replace(/_camera$/, '')
    .replace(/_h265compressed$/, '')
    .replace(/_h264compressed$/, '')
}

/** 从传感器名推断分组（front/left/right） */
export function inferGroup(sensorName: string): CameraGroup {
  const id = sensorNameToId(sensorName)
  if (id.startsWith('front')) return 'front'
  if (id.startsWith('left')) return 'left'
  if (id.startsWith('right')) return 'right'
  return 'front'
}