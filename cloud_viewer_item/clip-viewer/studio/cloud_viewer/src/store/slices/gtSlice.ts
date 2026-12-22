/**
 * gt slice —— GT 真值标注态（M1 填充）
 *
 * <p>字段对齐开发计划 §3.3 字段表；gtPayload 判别联合（当前关键帧供给；v18 P0 objects3d，
 * P1 增 avm2d / lane2d），3D 消费点经 selectObjects3d 收窄；gtDomain 由 GtFrameAligner 对齐产物写入。
 * showAll2d 默认 false（工具栏「投影」开关：3D 框投影范围，关=仅选中 / 开=全部）；
 * showGt2d 默认 false（工具栏「2d」开关：真实 2D 标注 objects_2d 相机叠画，独立于 showAll2d）。
 *
 * <p>命名注意：GT 标注版本清单用 gtVersions/setGtVersions——data slice 已占用
 * versions/setVersions（标准化版本 VersionInfo[]），7 slice 合并不得同名覆盖。
 *
 * @module store/slices/gtSlice
 */

import type { StateCreator } from 'zustand/vanilla'

import {
  EMPTY_GROUPS,
  EMPTY_LINES,
  EMPTY_OBJECTS,
  EMPTY_PAYLOAD,
  EMPTY_SHAPES,
  type GtFramePayload,
} from '../../pages/GtAnnotationPage/gt/gtPluginRegistry'
import type { AvmShape, GtObject, LaneGroup, LaneLine } from '../../pages/GtAnnotationPage/gt/gtTypes'
import type { ViewerState } from '../viewerStore'

/** GT 数据加载状态 */
export type GtStatus = 'empty' | 'loading' | 'error' | 'ready'

/** GT 关键帧域（store 仅存 kfIndices + 类型 + 版本；tsToIndex/indexToOrdinal 映射归 GtFrameLoader 域对象） */
export interface GtDomainState {
  /** 关键帧真实索引升序清单 */
  kfIndices: number[]
  /** GT 类型（gt 子目录名，如 three_d_fusion / autolabel_od） */
  type: string
  /** 标注版本（类型下版本目录名） */
  version: string
}

/** GT 显隐开关键 */
export type GtShowKey = 'showBoxes' | 'showLabels' | 'showAll2d' | 'showGt2d'

/** 帧数据单路加载结果（ok 已解析 / fail 失败 / timeout 超时） */
export type GtFramePartResult = 'ok' | 'fail' | 'timeout'
/** 帧数据加载聚合阶段（loading 指示仅在此阶段可见；ready/error/timeout 均隐藏） */
export type GtFrameLoadPhase = 'loading' | 'ready' | 'error' | 'timeout'

/** 当前帧 GT JSON + 点云聚合加载态（title 条 loading 指示单一事实源） */
export interface GtFrameLoadState {
  /** 聚合帧索引（陈旧帧 settle 丢弃） */
  frameIndex: number
  phase: GtFrameLoadPhase
  /** 点云部分（pending = 未完成） */
  pcd: 'pending' | GtFramePartResult
  /** GT JSON 部分（pending = 未完成） */
  gt: 'pending' | GtFramePartResult
}

export interface GtSlice {
  /** 选中对象 tracking id（null = 未选中） */
  selectedId: string | null
  /** 关键帧域（null = 未发现 GT 数据） */
  gtDomain: GtDomainState | null
  /** 当前关键帧 GT payload 判别联合（非关键帧 / 未加载 = EMPTY_PAYLOAD） */
  gtPayload: GtFramePayload
  /** GT 类型清单（gt 子目录名，目录树序；仅含有有效对齐帧的类型） */
  gtTypes: string[]
  /** GT 标注版本清单（当前类型下版本目录名，目录树序；区别于 data.versions 标准化版本） */
  gtVersions: string[]
  /** Labels 刷新 nonce（递增触发 useGtFrame 重拉当前帧，类比 topicRefreshKey） */
  gtRefreshNonce: number
  /** GT 框显隐 */
  showBoxes: boolean
  /** 标签显隐 */
  showLabels: boolean
  /** 全部 GT 2D 框（默认仅选中物体） */
  showAll2d: boolean
  /** 真实 2D 标注显隐（objects_2d 相机图片叠画；默认关） */
  showGt2d: boolean
  /** 属性浮面板总开关（默认关；ON 且有选中才显示，点云右上角 Info 按钮） */
  showInfoPanel: boolean
  /** 仅图片模式（默认关；ON 卸载点云/三视图，相机图片铺满左栏，线段类 GT 免点云加载） */
  imageOnly: boolean
  /** GT 数据加载状态 */
  gtStatus: GtStatus
  /** 分隔条拖拽中（左栏宽实时、右栏 3D 冻结重绘；松手补一次） */
  gtLayoutDragging: boolean
  /** 当前帧数据加载聚合态（null = 未在加载 / GT 未挂载） */
  gtFrameLoad: GtFrameLoadState | null

  selectObject: (id: string | null) => void
  setDomain: (domain: GtDomainState | null) => void
  setPayload: (payload: GtFramePayload) => void
  setGtTypes: (types: string[]) => void
  setGtVersions: (versions: string[]) => void
  toggleShow: (key: GtShowKey) => void
  /** 切换属性浮面板总开关（点云右上角 Info 按钮） */
  toggleInfoPanel: () => void
  /** 切换仅图片模式（工具栏「仅图片」按钮） */
  toggleImageOnly: () => void
  setStatus: (status: GtStatus) => void
  /** 置分隔条拖拽态（index.tsx 拖拽 start / 松手分发） */
  setGtLayoutDragging: (dragging: boolean) => void
  /** 请求重拉当前帧 GT（左栏 Labels 刷新按钮分发） */
  requestGtRefresh: () => void
  /** 开始当前帧某一路加载（换帧新建两路 pending；同帧仅重置该路，保留另一路已落定态，
   *  避免单侧 effect 重跑把另一路打回 pending 后无人 settle 而卡死 loading） */
  beginGtFramePart: (frameIndex: number, part: 'pcd' | 'gt') => void
  /** 单路落定（陈旧帧丢弃；两路 ok → ready；任一 fail/timeout → error/timeout） */
  settleGtFramePart: (frameIndex: number, part: 'pcd' | 'gt', result: GtFramePartResult) => void
  /** 重置聚合态（GT 卸载调用，避免重入残留 loading） */
  resetGtFrameLoad: () => void
}

export const createGtSlice: StateCreator<ViewerState, [], [], GtSlice> = (set) => ({
  selectedId: null,
  gtDomain: null,
  gtPayload: EMPTY_PAYLOAD,
  gtTypes: [],
  gtVersions: [],
  gtRefreshNonce: 0,
  showBoxes: true,
  showLabels: true,
  showAll2d: false,
  showGt2d: false,
  showInfoPanel: false,
  imageOnly: false,
  gtStatus: 'empty',
  gtLayoutDragging: false,
  gtFrameLoad: null,
  selectObject: (selectedId) => set({ selectedId }),
  setDomain: (gtDomain) => set({ gtDomain }),
  setPayload: (gtPayload) => set({ gtPayload }),
  setGtTypes: (gtTypes) => set({ gtTypes }),
  setGtVersions: (gtVersions) => set({ gtVersions }),
  toggleShow: (key) =>
    set((s) => {
      if (key === 'showBoxes') return { showBoxes: !s.showBoxes }
      if (key === 'showLabels') return { showLabels: !s.showLabels }
      if (key === 'showGt2d') return { showGt2d: !s.showGt2d }
      return { showAll2d: !s.showAll2d }
    }),
  toggleInfoPanel: () => set((s) => ({ showInfoPanel: !s.showInfoPanel })),
  toggleImageOnly: () => set((s) => ({ imageOnly: !s.imageOnly })),
  setStatus: (gtStatus) => set({ gtStatus }),
  setGtLayoutDragging: (gtLayoutDragging) => set({ gtLayoutDragging }),
  requestGtRefresh: () => set((s) => ({ gtRefreshNonce: s.gtRefreshNonce + 1 })),
  beginGtFramePart: (frameIndex, part) =>
    set((s) => {
      const cur = s.gtFrameLoad
      // 换帧 / 首次：新建聚合（两路 pending，两消费者各自 begin 自己那路）
      if (!cur || cur.frameIndex !== frameIndex) {
        return { gtFrameLoad: { frameIndex, phase: 'loading', pcd: 'pending', gt: 'pending' } }
      }
      // 同帧：仅重置调用方自己那路，保留另一路已落定态（修复单侧重跑卡死 loading）
      const pcd = part === 'pcd' ? 'pending' : cur.pcd
      const gt = part === 'gt' ? 'pending' : cur.gt
      let phase: GtFrameLoadPhase = 'loading'
      if (pcd === 'timeout' || gt === 'timeout') phase = 'timeout'
      else if (pcd === 'fail' || gt === 'fail') phase = 'error'
      else if (pcd === 'ok' && gt === 'ok') phase = 'ready'
      return { gtFrameLoad: { frameIndex, phase, pcd, gt } }
    }),
  settleGtFramePart: (frameIndex, part, result) =>
    set((s) => {
      const cur = s.gtFrameLoad
      if (!cur || cur.frameIndex !== frameIndex) return {}
      const pcd = part === 'pcd' ? result : cur.pcd
      const gt = part === 'gt' ? result : cur.gt
      let phase: GtFrameLoadPhase = 'loading'
      if (pcd === 'timeout' || gt === 'timeout') phase = 'timeout'
      else if (pcd === 'fail' || gt === 'fail') phase = 'error'
      else if (pcd === 'ok' && gt === 'ok') phase = 'ready'
      return { gtFrameLoad: { frameIndex, phase, pcd, gt } }
    }),
  resetGtFrameLoad: () => set({ gtFrameLoad: null }),
})

/** 收窄 selector：objects3d payload → 对象数组；kind 不符返回稳定空引用（avm 纯点云态） */
export function selectObjects3d(s: ViewerState): GtObject[] {
  return s.gtPayload.kind === 'objects3d' ? s.gtPayload.objects : EMPTY_OBJECTS
}

/** 收窄 selector：avm2d payload → shapes 数组；kind 不符返回稳定空引用（objects3d 态） */
export function selectAvmShapes(s: ViewerState): AvmShape[] {
  return s.gtPayload.kind === 'avm2d' ? s.gtPayload.shapes : EMPTY_SHAPES
}

/** 收窄 selector：lane2d payload → lines 数组；kind 不符返回稳定空引用 */
export function selectLaneLines(s: ViewerState): LaneLine[] {
  return s.gtPayload.kind === 'lane2d' ? s.gtPayload.lines : EMPTY_LINES
}

/** 收窄 selector：lane2d payload → groups 数组（列表分组元数据）；kind 不符返回稳定空引用 */
export function selectLaneGroups(s: ViewerState): LaneGroup[] {
  return s.gtPayload.kind === 'lane2d' ? s.gtPayload.groups : EMPTY_GROUPS
}