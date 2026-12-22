/**
 * annotation slice —— 点云标注开关 / 已完成折线 / 感知轨迹 + useAnnotation 共享态
 *
 * <p>M0-5 行为引擎化：useAnnotation 的 17 个共享态（drafts/active/sel 等）一次性迁入，
 * hook 直接读写 store（禁止 useState + useEffect 镜像双事实源）。纯内部 ref
 * （gtSeqRef/recSeqRef/notifyRef/unsavedFpGidRef/refreshSeqRef/prevPlayingRef）仍留 hook。
 *
 * <p>setter 采用「值或函数式更新」签名（镜像 useState 语义）：函数式更新在 set 内对最新态求值，
 * 保证 hook body 中 setDrafts(prev => ...) / setSel(prev => ...) 等回调逐行不变、行为零变化。
 * 折线增删移逻辑逐行镜像 ViewerPage handleAnnotationLine*。
 *
 * @module store/slices/annotationSlice
 */

import type { StateCreator } from 'zustand/vanilla'

import type {
  ActiveKeyFrame,
  AnnotationDraft,
  ObstacleSnapshot,
  PerceptionTrack,
  TagRecord,
} from '../../types/annotation'
import type { AnnotationPoint } from '../../utils/projection'
import type { ViewerState } from '../viewerStore'

/** 值或函数式更新（镜像 React useState 的 SetStateAction 语义） */
type Update<T> = T | ((prev: T) => T)

/**
 * 函数式更新在 set 内对最新态求值；值更新直接写入。
 * 断言 justification：泛型 T 未实例化时 TS 无法排除 T 本身可调用，typeof 守卫后仍需断言；
 * 各调用点 T 均为具体非函数类型（数组/Set/对象/原始值），守卫成立时 next 必为更新函数，断言安全。
 */
function resolve<T>(next: Update<T>, prev: T): T {
  return typeof next === 'function' ? (next as (p: T) => T)(prev) : next
}

export interface AnnotationSlice {
  /** 标注模式开关 */
  annotationEnabled: boolean
  /** 已完成标注折线（供参考相机投影绘制） */
  annotationLines: AnnotationPoint[][]
  /** 当前帧感知轨迹（标注目标来源） */
  perceptionTracks: PerceptionTrack[]

  // ===== useAnnotation 共享态（M0-5 迁入；初值镜像原 useState） =====
  /** 标注草稿/结果列表 */
  drafts: AnnotationDraft[]
  /** 当前编辑中的草稿 */
  active: AnnotationDraft | null
  /** 勾选提交的草稿 gid 集合 */
  sel: Set<number>
  /** 修正模式（打开已生成结果时为 true） */
  correcting: boolean
  /** 修正前快照（取消/还原用） */
  snap: AnnotationDraft | null
  /** 感知输出排除集（误检 fpId） */
  excludedIds: Set<string>
  /** 感知输出 heading 修正表（hd fpId → 角度） */
  headingFix: Record<string, number>
  /** 保存拦截原因（非空 → 信息栏弹框） */
  saveWhy: string
  /** 漏检标注态（0=未进入 / 1=等待拖拽或编辑） */
  missArm: number
  /** 误检拾取态 */
  fpArm: boolean
  /** 修改拾取态 */
  hdArm: boolean
  /** 活跃关键帧（起/止） */
  activeKf: ActiveKeyFrame
  /** 网格点击坐标 */
  clickPt: [number, number] | null
  /** 标签记录 */
  tagRecs: TagRecord[]
  /** 当前帧障碍物快照（误检拾取回显） */
  obstacleSnapshots: ObstacleSnapshot[]
  /** 批量提交中 */
  submitting: boolean
  /** 刷新标注结果中 */
  resultsLoading: boolean

  toggleAnnotation: () => void
  setAnnotationEnabled: (enabled: boolean) => void
  setLines: (lines: AnnotationPoint[][]) => void
  /** esc 结束一条折线后追加（镜像 handleAnnotationLineComplete） */
  lineComplete: (points: AnnotationPoint[]) => void
  /** 删除某条已画线（镜像 handleAnnotationLineRemove） */
  lineRemove: (index: number) => void
  /** 平移某条已画线（镜像 handleAnnotationLineMove） */
  lineMove: (index: number, points: AnnotationPoint[]) => void
  /** 标注关闭时清空折线（空数组保持引用稳定，镜像 setAnnotationLines(prev => prev.length===0?prev:[])） */
  clearLines: () => void
  setPerceptionTracks: (tracks: PerceptionTrack[]) => void

  // ===== useAnnotation 共享态 setter（值或函数式更新） =====
  setDrafts: (next: Update<AnnotationDraft[]>) => void
  setActive: (next: Update<AnnotationDraft | null>) => void
  setSel: (next: Update<Set<number>>) => void
  setCorrecting: (next: Update<boolean>) => void
  setSnap: (next: Update<AnnotationDraft | null>) => void
  setExcludedIds: (next: Update<Set<string>>) => void
  setHeadingFix: (next: Update<Record<string, number>>) => void
  setSaveWhy: (next: Update<string>) => void
  setMissArm: (next: Update<number>) => void
  setFpArm: (next: Update<boolean>) => void
  setHdArm: (next: Update<boolean>) => void
  setActiveKf: (next: Update<ActiveKeyFrame>) => void
  setClickPt: (next: Update<[number, number] | null>) => void
  setTagRecs: (next: Update<TagRecord[]>) => void
  setObstacleSnapshots: (next: Update<ObstacleSnapshot[]>) => void
  setSubmitting: (next: Update<boolean>) => void
  setResultsLoading: (next: Update<boolean>) => void
}

export const createAnnotationSlice: StateCreator<ViewerState, [], [], AnnotationSlice> = (
  set,
) => ({
  annotationEnabled: false,
  annotationLines: [],
  perceptionTracks: [],

  drafts: [],
  active: null,
  sel: new Set<number>(),
  correcting: false,
  snap: null,
  excludedIds: new Set<string>(),
  headingFix: {},
  saveWhy: '',
  missArm: 0,
  fpArm: false,
  hdArm: false,
  activeKf: 'start',
  clickPt: null,
  tagRecs: [],
  obstacleSnapshots: [],
  submitting: false,
  resultsLoading: false,

  toggleAnnotation: () => set((s) => ({ annotationEnabled: !s.annotationEnabled })),
  setAnnotationEnabled: (annotationEnabled) => set({ annotationEnabled }),
  setLines: (annotationLines) => set({ annotationLines }),
  lineComplete: (points) => set((s) => ({ annotationLines: [...s.annotationLines, points] })),
  lineRemove: (index) =>
    set((s) => ({ annotationLines: s.annotationLines.filter((_, i) => i !== index) })),
  lineMove: (index, points) =>
    set((s) => {
      const next = [...s.annotationLines]
      next[index] = points
      return { annotationLines: next }
    }),
  clearLines: () =>
    set((s) => ({ annotationLines: s.annotationLines.length === 0 ? s.annotationLines : [] })),
  setPerceptionTracks: (perceptionTracks) => set({ perceptionTracks }),

  setDrafts: (next) => set((s) => ({ drafts: resolve(next, s.drafts) })),
  setActive: (next) => set((s) => ({ active: resolve(next, s.active) })),
  setSel: (next) => set((s) => ({ sel: resolve(next, s.sel) })),
  setCorrecting: (next) => set((s) => ({ correcting: resolve(next, s.correcting) })),
  setSnap: (next) => set((s) => ({ snap: resolve(next, s.snap) })),
  setExcludedIds: (next) => set((s) => ({ excludedIds: resolve(next, s.excludedIds) })),
  setHeadingFix: (next) => set((s) => ({ headingFix: resolve(next, s.headingFix) })),
  setSaveWhy: (next) => set((s) => ({ saveWhy: resolve(next, s.saveWhy) })),
  setMissArm: (next) => set((s) => ({ missArm: resolve(next, s.missArm) })),
  setFpArm: (next) => set((s) => ({ fpArm: resolve(next, s.fpArm) })),
  setHdArm: (next) => set((s) => ({ hdArm: resolve(next, s.hdArm) })),
  setActiveKf: (next) => set((s) => ({ activeKf: resolve(next, s.activeKf) })),
  setClickPt: (next) => set((s) => ({ clickPt: resolve(next, s.clickPt) })),
  setTagRecs: (next) => set((s) => ({ tagRecs: resolve(next, s.tagRecs) })),
  setObstacleSnapshots: (next) =>
    set((s) => ({ obstacleSnapshots: resolve(next, s.obstacleSnapshots) })),
  setSubmitting: (next) => set((s) => ({ submitting: resolve(next, s.submitting) })),
  setResultsLoading: (next) => set((s) => ({ resultsLoading: resolve(next, s.resultsLoading) })),
})
