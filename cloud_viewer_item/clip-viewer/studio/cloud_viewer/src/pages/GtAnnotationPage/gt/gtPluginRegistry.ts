/**
 * gtPluginRegistry —— GT 类型插件注册表（v18 P0 骨架 / P1 avm 接入，设计 §12.4）
 *
 * <p>判别联合 payload：objects3d（3D 框）/ avm2d（BEV 线带 + 标定）/ lane2d（车道线米制折线）。
 * resolvePlugin = 专用注册表 ?? objects3d 默认插件（odd/leader_car/tan_3d 等
 * legacy 类型走默认，行为零差）；解析出口由 GtFrameLoader.fetchWithRetry 硬调
 * sanitizeGtObjects 改为 plugin.parse；对齐策略由 plugin.align 声明（GtFrameAligner 消费）。
 *
 * <p>P1 契约扩展：ListPanel（左栏 Labels 列表，lazyPanel 懒加载断静态循环依赖）/
 * assets.ensure（版本级资产供给，avm=npz 标定）/ cameraOverlays（相机区米制折线叠画，
 * avm2d 专用；objects3d 仍走 GtCameraGrid 既有 gtBoxEdges 路径）。
 *
 * <p>EMPTY_OBJECTS / EMPTY_SHAPES / EMPTY_PAYLOAD 为模块级稳定引用：收窄 selector
 * kind 不符返回同一引用，避免 zustand 每渲染新 [] 触发订阅者重渲染死循环。
 *
 * @module pages/GtAnnotationPage/gt/gtPluginRegistry
 */

import type { ComponentType } from 'react'

import type { AnnotationPoint } from '../../../utils/projection'
import type { AlignPolicy } from './GtFrameAligner'
import type { BevCalib } from './avmBevCalib'
import { lazyPanel } from './gtListPanel'
import { sanitizeGtObjects, type AvmShape, type GtObject, type LaneGroup, type LaneLine } from './gtTypes'
import { avmPlugin } from './plugins/avmPlugin'
import { lanePlugin } from './plugins/lanePlugin'

/** 当前帧 GT payload 判别联合 */
export type GtFramePayload =
  | { kind: 'objects3d'; objects: GtObject[] }
  | { kind: 'avm2d'; shapes: AvmShape[]; calib: BevCalib | null }
  | { kind: 'lane2d'; lines: LaneLine[]; groups: LaneGroup[] }

/** 资产供给上下文（fetchAsset 复用 loader 数据源分支：本地 / BOS STS / external 代理） */
export interface GtAssetContext {
  type: string
  version: string
  fetchAsset: (path: string, signal?: AbortSignal) => Promise<Response>
}

/** 相机区米制折线叠画（喂 CameraCell annotationLines 既有通道；逐线色/宽/id/中心/箭头） */
export interface GtCameraOverlays {
  lines: AnnotationPoint[][]
  colors: string[]
  widths: number[]
  ids: string[]
  centers: AnnotationPoint[]
  /** 逐线方向箭头开关（lane/avm 米制折线恒 true；点序已归一为语义前向，箭头顺点序） */
  arrows: boolean[]
}

/** GT 类型插件契约 */
export interface GtTypePlugin {
  /** payload 判别符 */
  kind: GtFramePayload['kind']
  /** 帧对齐策略（discoverVersions → alignGtDomain 消费） */
  align: AlignPolicy
  /** 边界校验：帧级非法抛错（F4 隔离）；对象级跳过 */
  parse: (raw: unknown, idPrefix: string) => GtFramePayload
  /** 空标注帧（空 objects / 空 shapes / 空 lines） */
  isEmpty: (payload: GtFramePayload) => boolean
  /** 空标注帧是否 toast 归因（avm/lane=true；objects3d 缺省不 toast，legacy 零差） */
  toastOnEmpty?: boolean
  /** 右栏是否需要点云（avm/lane=true 纯点云） */
  needsPointCloud: boolean
  /** 可选中 id 清单（自动反选 / 列表语义） */
  selectableIds: (payload: GtFramePayload) => string[]
  /** 左栏 Labels 列表组件（lazyPanel 懒加载） */
  ListPanel: ComponentType
  /** 版本级资产供给（avm=npz 标定）：入参解析后 payload，返回合并资产后的最终 payload；
   *  缺失归一 null + toast 一次（插件内缓存）；无资产类型缺省 */
  assets?: { ensure: (ctx: GtAssetContext, payload: GtFramePayload) => Promise<GtFramePayload> }
  /** 相机区叠画（avm2d/lane2d 米制折线；objects3d 缺省走 GtCameraGrid gtBoxEdges 路径） */
  cameraOverlays?: (payload: GtFramePayload, selectedId: string | null) => GtCameraOverlays
}

/** 稳定空对象数组引用（收窄不符 / 非关键帧供给） */
export const EMPTY_OBJECTS: GtObject[] = []
/** 稳定空 shapes 数组引用（avm 收窄不符） */
export const EMPTY_SHAPES: AvmShape[] = []
/** 稳定空 lines 数组引用（lane 收窄不符） */
export const EMPTY_LINES: LaneLine[] = []
/** 稳定空 groups 数组引用（lane 收窄不符） */
export const EMPTY_GROUPS: LaneGroup[] = []
/** 稳定空 payload 引用 */
export const EMPTY_PAYLOAD: GtFramePayload = { kind: 'objects3d', objects: EMPTY_OBJECTS }

/** objects3d 默认插件：包装现有 sanitizeGtObjects，legacy 类型行为零差 */
const objects3dDefault: GtTypePlugin = {
  kind: 'objects3d',
  align: { mode: 'exact' },
  parse: (raw, idPrefix) => ({ kind: 'objects3d', objects: sanitizeGtObjects(raw, idPrefix) }),
  isEmpty: (p) => p.kind === 'objects3d' && p.objects.length === 0,
  needsPointCloud: true,
  selectableIds: (p) => (p.kind === 'objects3d' ? p.objects.map((o) => o.tracking_info.id) : []),
  ListPanel: lazyPanel(() => import('../components/GtObjectList')),
}

/** 专用插件注册表 */
const dedicated: Readonly<Record<string, GtTypePlugin>> = {
  avm: avmPlugin,
  lane_bev_2d: lanePlugin,
}

/** 类型 → 插件：专用优先，objects3d 默认兜底（恒有返回，下拉无需禁用） */
export function resolvePlugin(type: string): GtTypePlugin {
  return dedicated[type] ?? objects3dDefault
}
