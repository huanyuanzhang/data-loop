// 引擎对外类型定义

import type { ColorModeEnum } from './PointsMaterial'

export { ColorModeEnum } from './PointsMaterial'

/** 引擎初始化选项 */
export interface EngineOptions {
  /** 点大小，默认 1 */
  pointSize?: number
  /** 初始着色模式，默认 HEIGHT（高度渐变） */
  colorMode?: ColorModeEnum
  /** 高度过滤范围 [min, max]，默认不过滤 */
  heightRange?: [number, number]
  /** 亮度，默认 1 */
  brightness?: number
  /** 背景色，默认 #050a14 */
  background?: string | number
}

/** 引擎对外暴露的事件 */
export type EngineEventType =
  | 'load_start'
  | 'load_progress'
  | 'load_complete'
  | 'load_error'
  | 'render'

export interface LoadProgressEvent {
  percent: number
}

export interface LoadCompleteEvent {
  pointCount: number
  hasColor: boolean
  hasIntensity: boolean
}

export interface EngineHandlers {
  load_start?: () => void
  load_progress?: (e: LoadProgressEvent) => void
  load_complete?: (e: LoadCompleteEvent) => void
  load_error?: (err: unknown) => void
  render?: () => void
}
