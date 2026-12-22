/**
 * 主视图 → 三视图共享桥（M3-7，D4 所有权归主引擎）
 *
 * <p>engine/layer 由 GtMainView mount 写入、unmount 置空；onPointsReady 由
 * GtThreeViewPanel 注册（点云加载完成 → 三视图按需重渲染）。
 * 命令式资源共享，不入 store（store 仅共享态）；GT 中央视图全应用单实例 →
 * 模块级单例（避 prop 突变，react-hooks/immutability）。
 *
 * @module pages/GtAnnotationPage/gt/gtMainBridge
 */

import type { PointCloudEngine } from '@/engine/PointCloudEngine'
import type { GtBoxLayer } from './GtBoxLayer'

export interface GtMainBridge {
  engine: PointCloudEngine | null
  layer: GtBoxLayer | null
  onPointsReady: (() => void) | null
  /** 点云同步就绪（GtMainView 注册；null = 未挂载 → 门控放行） */
  pcdReady: ((realIndex: number) => boolean) | null
  /** 点云同步失败（跳帧谓词；null = 未挂载 → 不跳） */
  pcdFailed: ((realIndex: number) => boolean) | null
  /** 幂等触发点云预取（门控未就绪时防死锁；无域时直载目标帧） */
  kickPcdPrefetch: ((realIndex: number) => void) | null
  /** GT JSON 同步就绪（useGtFrame 注册；null = 未挂载 → 门控放行） */
  gtJsonReady: ((realIndex: number) => boolean) | null
  /** GT JSON 同步失败（跳帧谓词；null = 未挂载 → 不跳） */
  gtJsonFailed: ((realIndex: number) => boolean) | null
  /** 幂等触发 GT JSON 预取（门控未就绪时防死锁） */
  kickGtPrefetch: ((realIndex: number) => void) | null
  /** 2D 反选相机定位（GtMainView 注册；null = 未挂载 → 不定位） */
  focusObject: ((id: string) => void) | null
}

/** 全应用单例桥（GtMainView / useGtFrame 写 / GtThreeViewPanel / ViewerPage 读） */
export const gtMainBridge: GtMainBridge = {
  engine: null,
  layer: null,
  onPointsReady: null,
  pcdReady: null,
  pcdFailed: null,
  kickPcdPrefetch: null,
  gtJsonReady: null,
  gtJsonFailed: null,
  kickGtPrefetch: null,
  focusObject: null,
}