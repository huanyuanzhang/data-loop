/**
 * useAnnotation - 标注功能核心 Hook
 *
 * 作为 QuickAnnotateView 和 WorkbenchPanel 的唯一共享桥梁，
 * 管理所有标注和标签的内部状态，对外暴露操作 API。
 *
 * 依赖外部仅 5 个值（currentFrame / totalFrames / isPlaying / onSeek / onPause），
 * ViewerPage 零 useState 侵入。
 *
 * 标注流程：
 *   - 漏检（miss）：记开始帧→网格取坐标→记结束帧→取坐标→填类型尺寸→保存→提交
 *   - 误检（fp）：拾取模式→点绿框选中→调帧范围→保存→提交→写入排除集
 *   - 修改（hd）：拾取模式→点绿框选中→改heading/类型/尺寸→保存→提交→写入修正表
 *
 * @module hooks/useAnnotation
 */

import { useCallback, useEffect, useMemo, useRef } from 'react'

import { useViewerStore } from '../store/useViewerStore'
import type {
  ActiveKeyFrame,
  AnnotationApi,
  AnnotationDraft,
  AnnotationKind,
  ObstacleSnapshot,
  PerceptionTrack,
  TagRecord,
} from '../types/annotation'
import type { DataSource } from '../types'
import { isBosClipRoot } from '../services/bosDirect'
import { postAnnotationCallback, revokeAnnotationGt } from '../services/api'
import type { ArchiveWarnings } from '../services/annotationGtArchive'
import { displayNameOf } from './useClipQueue'
import { SUB_TYPE_DEFS, SUB_TYPE_LABELS, getSubTypeDim } from '../pages/ViewerPage/components/views/QuickAnnotateView/layers/instances/obstacleSubTypes'

/** 默认当前用户（后续对接登录系统） */
const ME = '张三'

/** 漏检绘制兜底尺寸 [宽, 高]：类型被清空（无尺寸类型）时的 W/H 默认值（画布拖拽预览共用） */
export const MISS_FALLBACK_WH: [number, number] = [1.8, 1.6]

/** 漏检新建默认类型编码：1-car（业务约定漏检目标默认为小汽车，尺寸跟随类型表） */
export const MISS_DEFAULT_SUB_TYPE = 1

/** 按类型名从权威类型表取尺寸 [长, 宽, 高]（大小写不敏感；未收录/无尺寸 → null），供 hd 流程兼容旧 track.type */
function dimByName(type: string): [number, number, number] | null {
  const lower = type.toLowerCase()
  for (const def of Object.values(SUB_TYPE_DEFS)) {
    if (def.name.toLowerCase() === lower) return def.dim ?? null
  }
  return null
}

/** 目标类型 → 中文名 */
const TYPE_CN: Record<string, string> = {
  car: '车辆',
  truck: '卡车',
  ped: '行人',
  rider: '骑行者',
  cone: '锥桶',
}

/** 标签来源 → 颜色 */
export const SRC_TICK: Record<string, string> = {
  人工数采: '#2f6bed',
  人工补标: '#d6336c',
  规则自动: '#6c757d',
  模型自动: '#1098ad',
}

/** 审核状态 → 中文 */
export const ST_CN: Record<string, string> = {
  pending: '待审核',
  ok: '已确认',
  mis: '误打',
  na: '免审核',
}

/** 生成当前时间字符串 */
function nowTxt(): string {
  return new Date().toLocaleString('zh-CN', { hour12: false }).replaceAll('/', '-')
}

/** 标签记录结束帧 */
function fEnd(r: TagRecord): number {
  return r.f1 ?? r.f0
}

/** 草稿是否对当前用户可见（自己的草稿 + 所有人的结果） */
function visible(d: AnnotationDraft): boolean {
  return d.status === 'generated' || d.user === ME
}

/** 漏检草稿未完成原因（单帧：拖拽即完整；区间：止帧 + 止坐标必须独立就位） */
function missWhy(d: AnnotationDraft): string {
  if (d.x0 == null) return '在网格上按住左键拖拽绘制漏检物体'
  if (!d.single) {
    if (d.f1 == null) return '请点击「止」后播放/寻帧，设置止的帧号'
    if (d.x1 == null || d.y1 == null) return '请点击「止」后重新拖拽摆放止位置的长方体（止坐标独立，不可复制起坐标）'
    if (d.f1 <= d.f0) return '止的帧号必须大于起的帧号'
  }
  return ''
}

/** 草稿未完成原因（通用） */
function draftWhy(d: AnnotationDraft): string {
  if (d.kind === 'miss') return missWhy(d)
  if (d.single) return ''
  if (d.f1 == null) return '未记结束帧：点「止」后播放寻帧（暂停捕获），或手动填入止帧号'
  if (d.f1 <= d.f0) return '结束帧需大于起始帧'
  return ''
}

/** useAnnotation 输入参数 */
interface UseAnnotationParams {
  currentFrame: number
  totalFrames: number
  isPlaying: boolean
  onSeek: (frame: number) => void
  onPause: () => void
  source?: DataSource | null
  perceptionTracks?: PerceptionTrack[]
  /** 帧时间戳查询（1-based 帧号 → 时间戳字符串；空 = 缺失），供 GT 归档文件命名 */
  getFrameTimestamp?: (frame1: number) => string
  /**
   * 帧 topic 查询 id 查询（1-based 帧号 → frameId；空 = 缺失），
   * 供误检区间归档逐帧拉取 perception/em/obstacles 真实坐标
   */
  getFrameTopicId?: (frame1: number) => string
  /** Clip 业务编号获取器（标注状态回传用；提交时读取；缺失时兜底取 clipRoot 末段） */
  getClipNo?: () => string | undefined
}

/**
 * 标注功能核心 Hook
 *
 * 帧号约定：播放器内部为 0-based 索引，标注系统内部统一使用 1-based 帧号
 *（与左上角/帧选择器显示一致，从第 1 帧开始），在入参/出参边界做 ±1 转换。
 */
export function useAnnotation(params: UseAnnotationParams): AnnotationApi {
  const { currentFrame: rawFrame, isPlaying, onSeek: rawSeek, onPause, source, perceptionTracks: externalTracks, getFrameTimestamp, getFrameTopicId, getClipNo } = params

  /** 帧时间戳查询（未提供时返回空串 = 缺失，归档跳过该帧并告警） */
  const tsOf = useCallback(
    (frame1: number) => getFrameTimestamp?.(frame1) ?? '',
    [getFrameTimestamp],
  )

  /** 帧 topic 查询 id（未提供时回退帧时间戳 = 后端最近邻匹配） */
  const frameTopicIdOf = useCallback(
    (frame1: number) => getFrameTopicId?.(frame1) ?? (getFrameTimestamp?.(frame1) ?? ''),
    [getFrameTopicId, getFrameTimestamp],
  )

  // ===== 帧号边界转换（0-based 播放器索引 ↔ 1-based 标注帧号） =====
  const currentFrame = rawFrame + 1
  const onSeek = useCallback(
    (frame1: number) => rawSeek(Math.max(0, frame1 - 1)),
    [rawSeek],
  )

  // ===== 标注草稿/结果（store.annotation 共享态；hook 直接读写，无 useState 镜像） =====
  const drafts = useViewerStore((s) => s.drafts)
  const setDrafts = useViewerStore((s) => s.setDrafts)
  const active = useViewerStore((s) => s.active)
  const setActive = useViewerStore((s) => s.setActive)
  const sel = useViewerStore((s) => s.sel)
  const setSel = useViewerStore((s) => s.setSel)
  const correcting = useViewerStore((s) => s.correcting)
  const setCorrecting = useViewerStore((s) => s.setCorrecting)
  const snap = useViewerStore((s) => s.snap)
  const setSnap = useViewerStore((s) => s.setSnap)

  // ===== 感知输出排除/修正 =====
  const excludedIds = useViewerStore((s) => s.excludedIds)
  const setExcludedIds = useViewerStore((s) => s.setExcludedIds)
  const headingFix = useViewerStore((s) => s.headingFix)
  const setHeadingFix = useViewerStore((s) => s.setHeadingFix)

  // ===== 工具栏交互状态 =====
  /** 保存拦截原因（漏检/误检通用；非空 → 信息栏弹框提示；「知道了」清除） */
  const saveWhy = useViewerStore((s) => s.saveWhy)
  const setSaveWhy = useViewerStore((s) => s.setSaveWhy)
  const missArm = useViewerStore((s) => s.missArm)
  const setMissArm = useViewerStore((s) => s.setMissArm)
  const fpArm = useViewerStore((s) => s.fpArm)
  const setFpArm = useViewerStore((s) => s.setFpArm)
  const hdArm = useViewerStore((s) => s.hdArm)
  const setHdArm = useViewerStore((s) => s.setHdArm)
  const activeKf = useViewerStore((s) => s.activeKf)
  const setActiveKf = useViewerStore((s) => s.setActiveKf)
  const clickPt = useViewerStore((s) => s.clickPt)
  const setClickPt = useViewerStore((s) => s.setClickPt)

  // ===== 标签记录 =====
  const tagRecs = useViewerStore((s) => s.tagRecs)
  const setTagRecs = useViewerStore((s) => s.setTagRecs)

  // ===== 感知输出（优先使用外部传入，否则空数组） =====
  const perceptionTracks = useMemo(() => externalTracks ?? [], [externalTracks])

  // ===== gtSeq 自增计数 =====
  const gtSeqRef = useRef(0)
  const recSeqRef = useRef(0)

  // ===== 数据加载（source 变化时加载持久化数据） =====
  // BOS clip 数据源：直连 BOS 读 {clip}/gt/fz_quick_label/fz_annotations.json（仅提交后的结果，全量共享）
  // 本地 / label 数据源：保持 localStorage
  useEffect(() => {
    if (!source) {
      setDrafts([])
      return
    }
    let cancelled = false
    const loader =
      source.kind === 'clip' && isBosClipRoot(source.clipRoot)
        ? import('../services/annotationBosApi').then(({ loadBosAnnotations }) =>
            loadBosAnnotations(source.clipRoot).catch(() => []),
          )
        : import('../services/annotationApi').then(({ loadDrafts }) => loadDrafts(source))
    loader.then((loaded) => {
      if (cancelled) return
      setDrafts(loaded)
      // 恢复 excludedIds / headingFix
      const ex = new Set<string>()
      const hf: Record<string, number> = {}
      loaded.forEach((d) => {
        if (d.status === 'generated') {
          if (d.kind === 'fp' && d.fpId) ex.add(d.fpId)
          if (d.kind === 'hd' && d.fpId) hf[d.fpId] = d.hd
        }
      })
      setExcludedIds(ex)
      setHeadingFix(hf)
      // 更新 gtSeq
      const maxGid = loaded.reduce((max, d) => Math.max(max, d.gid), 0)
      gtSeqRef.current = maxGid
    })
    return () => {
      cancelled = true
    }
  }, [source, setDrafts, setExcludedIds, setHeadingFix])

  // ===== 数据持久化（drafts 变化时保存；仅本地数据源，BOS 结果走显式「提交生产」上传） =====
  useEffect(() => {
    if (!source) return
    if (source.kind === 'clip' && isBosClipRoot(source.clipRoot)) return
    import('../services/annotationApi').then(({ saveDrafts }) => {
      void saveDrafts(source, drafts)
    })
  }, [drafts, source])

  // ===== 派生：可见草稿 =====
  const visibleDrafts = useMemo(() => drafts.filter(visible), [drafts])

  // ===== 辅助：当前编辑中的草稿 =====
  const missDraft = useCallback(() => {
    return active && active.kind === 'miss' && missArm === 1 ? active : null
  }, [active, missArm])

  const editDraft = useCallback(
    (kind: AnnotationKind): AnnotationDraft | null => {
      if (!active || active.kind !== kind) return null
      return kind === 'miss' ? missDraft() : active
    },
    [active, missDraft],
  )

  const rangeDraft = useCallback((): AnnotationDraft | null => {
    return active ? editDraft(active.kind) : null
  }, [active, editDraft])

  // ===== Toast 通知（通过自定义事件，避免耦合 UI 组件） =====
  const notifyRef = useRef<((msg: string) => void) | null>(null)

  /** 外部设置 toast 回调 */
  const setNotify = useCallback((fn: (msg: string) => void) => {
    notifyRef.current = fn
  }, [])

  const toast = useCallback((msg: string) => {
    notifyRef.current?.(msg)
  }, [])

  // ===== 暂停播放 =====
  const pausePlay = useCallback(
    (why?: string) => {
      onPause()
      if (why) toast(why)
    },
    [onPause, toast],
  )

  // ===== 操作互斥：收起其他 arm 态 + 关闭编辑中的信息栏 =====
  const endCurrent = useCallback(() => {
    setFpArm(false)
    setHdArm(false)
    setMissArm(0)
    // 修正模式下未保存的改动还原
    if (active && correcting && snap) {
      setDrafts((prev) => prev.map((d) => (d.gid === snap.gid ? { ...snap } : d)))
    }
    setActive(null)
    setCorrecting(false)
    setSnap(null)
    setClickPt(null)
    setSaveWhy('')
  }, [active, correcting, snap, setFpArm, setHdArm, setMissArm, setDrafts, setActive, setCorrecting, setSnap, setClickPt, setSaveWhy])

  // ===== 漏检标注（简化版：选帧 → 进入标注态 → 拖拽画框 → 表单调整 → 保存/提交） =====
  const startMiss = useCallback(() => {
    // 已在漏检标注态（等待拖拽 或 编辑漏检草稿）→ 退出；已生成的草稿保留在列表中
    if (missArm === 1) {
      endCurrent()
      toast('已退出标注')
      return
    }

    // 进入漏检标注态：暂停（捕获当前帧为起帧），播放不锁定（可继续播放寻帧）
    endCurrent()
    setMissArm(1)
    setActiveKf('start')
    setCorrecting(false)
    pausePlay()
    toast(`漏检标注 F${currentFrame}：可播放寻帧（帧号实时跟随），暂停后在网格上拖拽绘制长方体`)
  }, [missArm, currentFrame, endCurrent, pausePlay, toast, setMissArm, setActiveKf, setCorrecting])

  // ===== 漏检拖拽完成：按编辑焦点（起/止）分发 + 捕获当前帧 =====
  // 无草稿 → 新建（起：写 x0/y0，捕获 f0）；
  // 起 → 更新 x0/y0 + 捕获 f0；止 → 独立摆放写 x1/y1（不复制起坐标）+ 捕获 f1（必须大于起帧）
  const onMissDraw = useCallback(
    (cx: number, cy: number, length: number, headingDeg: number) => {
      if (missArm !== 1) return
      // 范围检查（与网格点击一致）
      if (cx < -60 || cx > 60 || cy < -15 || cy > 120) {
        toast('绘制位置超出网格范围（x ±60m / y −15~120m）')
        return
      }
      const x = +cx.toFixed(2)
      const y = +cy.toFixed(2)
      const l = +length.toFixed(2)
      const hd = +headingDeg.toFixed(1)

      // 编辑已有漏检草稿 → 按起/止分发（坐标独立，朝向独立，尺寸共享）。
      // 重拖尺寸规则：已选带尺寸类型 → 重置为类型尺寸（覆盖手动微调值）；
      // 无尺寸类型 / 未选类型 → 全部重置为绘制尺寸（L=拖拽长度，W/H=兜底默认）
      if (active && active.kind === 'miss') {
        const dim = getSubTypeDim(active.subType)
        const size = dim
          ? { l: dim[0], w: dim[1], h: dim[2] }
          : { l, w: MISS_FALLBACK_WH[0], h: MISS_FALLBACK_WH[1] }
        if (activeKf === 'end') {
          if (currentFrame <= active.f0) {
            toast(`止的帧号必须大于起帧 F${active.f0}：当前 F${currentFrame}，请播放到更后面的帧再拖拽`)
            return
          }
          setActive((prev) =>
            prev ? { ...prev, x1: x, y1: y, ...size, hdEnd: hd, f1: currentFrame } : prev,
          )
          setDrafts((prev) =>
            prev.map((dd) =>
              dd.gid === active.gid ? { ...dd, x1: x, y1: y, ...size, hdEnd: hd, f1: currentFrame } : dd,
            ),
          )
          toast(`止已摆放（F${currentFrame}, ${x}, ${y}）：起/止坐标与朝向独立，可继续调整`)
        } else {
          setActive((prev) =>
            prev ? { ...prev, x0: x, y0: y, ...size, hd, f0: currentFrame } : prev,
          )
          setDrafts((prev) =>
            prev.map((dd) =>
              dd.gid === active.gid ? { ...dd, x0: x, y0: y, ...size, hd, f0: currentFrame } : dd,
            ),
          )
          toast(`起已摆放（F${currentFrame}, ${x}, ${y}）`)
        }
        return
      }
      if (active) return

      // 无草稿 → 新建（默认区间标注；止坐标保持空，必须重新拖拽摆放；也可点「单帧」切回）。
      // 新建默认类型 1-car：尺寸全量跟随类型表（拖拽只决定位置与朝向，与重拖/切类型规则一致）；
      // 用户可在类型下拉清空类型，回到拖拽尺寸
      const defDim = getSubTypeDim(MISS_DEFAULT_SUB_TYPE)
      const gid = ++gtSeqRef.current
      const nd: AnnotationDraft = {
        gid,
        user: ME,
        updatedAt: nowTxt(),
        id: drafts.filter((x2) => x2.kind === 'miss').length + 1,
        kind: 'miss',
        type: SUB_TYPE_DEFS[MISS_DEFAULT_SUB_TYPE].name,
        subType: MISS_DEFAULT_SUB_TYPE,
        single: false,
        f0: currentFrame,
        f1: null,
        x0: x,
        y0: y,
        x1: null,
        y1: null,
        z0: 0,
        z1: 0,
        l: defDim ? defDim[0] : l,
        w: defDim ? defDim[1] : MISS_FALLBACK_WH[0],
        h: defDim ? defDim[2] : MISS_FALLBACK_WH[1],
        hd,
        status: 'recording',
      }
      setDrafts((prev) => [...prev, nd])
      setActive(nd)
      setActiveKf('start')
      toast(`已生成漏检 GT-${gid}（起：F${currentFrame}, ${x}, ${y}）：默认区间标注，点「止」播放寻帧后拖拽摆放止位置`)
    },
    [missArm, active, activeKf, drafts, currentFrame, toast, setActive, setDrafts, setActiveKf],
  )

  // ===== 当前帧障碍物快照（EmObstaclesLayer → AnnotationCanvas 转发） =====
  // 误检拾取由画布 Raycaster 3D 求交完成（onFpPick）；此处 state 供画布回显 / 相机投影 / 只读卡片
  const obstacleSnapshots = useViewerStore((s) => s.obstacleSnapshots)
  const setObstacleSnapshots = useViewerStore((s) => s.setObstacleSnapshots)

  const onObstacleSnapshots = useCallback((snapshots: ObstacleSnapshot[]) => {
    setObstacleSnapshots((prev) => {
      // 内容未变时保持引用稳定，避免无谓重渲染
      if (
        prev.length === snapshots.length &&
        prev.every((p, i) => p.id === snapshots[i].id && p.x === snapshots[i].x && p.y === snapshots[i].y)
      ) {
        return prev
      }
      return snapshots
    })
  }, [setObstacleSnapshots])

  // ===== 误检标注（默认单帧；区间在信息栏点「单帧/区间」切换） =====
  // 不锁播放：可先播放寻帧（帧号实时跟随），暂停后点选感知目标；再暂停时捕获帧号
  const toggleFpArm = useCallback(() => {
    if (fpArm || editDraft('fp')) {
      // 已在误检标注态（等待拾取 或 编辑误检草稿）→ 退出；已保存的草稿保留在列表中
      endCurrent()
      toast('已退出误检标注')
      return
    }
    endCurrent()
    setFpArm(true)
    setCorrecting(false)
    toast('误检标注（默认单帧）：可播放寻帧（帧号实时跟随），暂停后点击感知框选中误检目标')
  }, [fpArm, editDraft, endCurrent, toast, setFpArm, setCorrecting])

  // 当前「已创建未保存」的误检草稿 gid：点新盒子时弃旧建新（从列表移除），保存后清空。
  // 仅标记 startFP 新建的草稿，从列表打开的已保存草稿不受影响
  const unsavedFpGidRef = useRef<number | null>(null)

  const startFP = useCallback(
    (snapshot: ObstacleSnapshot) => {
      // 未保存就点新盒子：丢弃上一个未保存的误检草稿（未保存时最多保留 1 个误检草稿）
      const discardGid = unsavedFpGidRef.current
      if (discardGid != null) {
        setDrafts((prev) => prev.filter((d) => d.gid !== discardGid))
        setSel((prev) => {
          const next = new Set(prev)
          next.delete(discardGid)
          return next
        })
      }
      endCurrent()
      // 保持误检标注态：endCurrent 会收起所有 arm 态，这里重新进入误检拾取模式，
      // 保证「保存 → 直接点选下一个感知框」的连续标注流程无需再点按钮
      setFpArm(true)
      const gid = ++gtSeqRef.current
      // 属性全部来自 topic 实时数据（障碍物快照）；默认单帧标注，
      // 信息栏可点「单帧/区间」切换；区间模式止帧由「暂停捕获/兜底校准」写入
      const d: AnnotationDraft = {
        gid,
        user: ME,
        updatedAt: nowTxt(),
        id: drafts.filter((x) => x.kind === 'fp').length + 1,
        kind: 'fp',
        fpId: String(snapshot.id),
        // 类型优先取 sub_type 名称（与画布标签「1-car」一致）；缺失时回退 type 编码串（兼容旧快照）
        type: SUB_TYPE_LABELS[snapshot.subType ?? -1] ?? (snapshot.type || 'car'),
        subType: snapshot.subType,
        single: true,
        f0: currentFrame,
        f1: null,
        x0: snapshot.x,
        y0: snapshot.y,
        x1: snapshot.x,
        y1: snapshot.y,
        z0: snapshot.z,
        z1: snapshot.z,
        l: snapshot.l,
        w: snapshot.w,
        h: snapshot.h,
        hd: (snapshot.theta * 180) / Math.PI,
        status: 'ready',
      }
      setDrafts((prev) => [...prev, d])
      setActive(d)
      setActiveKf('start')
      setCorrecting(false)
      unsavedFpGidRef.current = gid
      toast(`已选中误检目标（ID ${snapshot.id}）：默认单帧标记 F${currentFrame}；可在信息栏切「区间」播放寻帧后暂停捕获止帧号`)
    },
    [drafts, currentFrame, endCurrent, toast, setDrafts, setSel, setFpArm, setActive, setActiveKf, setCorrecting],
  )

  // ===== 误检 3D 拾取结果（画布 Raycaster 对障碍物拾取盒体求交） =====
  // 替代旧的「点击点投地面平面 + 局部系 2D 矩形判定」：3D 透视下点盒子侧面/顶面也能命中。
  // 播放中点击 → 先暂停（防帧跳变错位）；无草稿 → 创建；有草稿点中另一目标 → 原地切换（保留帧区间）
  const onFpPick = useCallback(
    (snapshot: ObstacleSnapshot | null) => {
      if (!fpArm) return
      if (!snapshot) {
        toast('未点中感知框：请点击感知障碍物的立体框')
        return
      }
      // 播放中点选目标 → 先暂停（暂停瞬间由 hook 捕获当前帧；已暂停时为 no-op）
      if (isPlaying) onPause()
      const existing = editDraft('fp')
      if (existing && existing.fpId === String(snapshot.id)) {
        toast(`目标已在编辑中（ID ${snapshot.id}）：可调整帧范围后保存`)
        return
      }
      if (existing) {
        // 编辑中点中另一个目标 → 原地切换目标（保留起/止帧区间，属性快照整体替换为新目标）
        const patch: AnnotationDraft = {
          ...existing,
          fpId: String(snapshot.id),
          type: snapshot.type || existing.type,
          x0: snapshot.x,
          y0: snapshot.y,
          x1: snapshot.x,
          y1: snapshot.y,
          z0: snapshot.z,
          z1: snapshot.z,
          l: snapshot.l,
          w: snapshot.w,
          h: snapshot.h,
          hd: (snapshot.theta * 180) / Math.PI,
        }
        setActive(patch)
        setDrafts((prev) => prev.map((d) => (d.gid === existing.gid ? { ...d, ...patch } : d)))
        toast(`已切换目标为 ID ${snapshot.id}（帧区间保留：起 F${existing.f0}${existing.single ? '' : ` – 止 F${existing.f1 ?? '未设置'}`}）`)
        return
      }
      // 无正在编辑的草稿 → 创建新的误检草稿
      startFP(snapshot)
    },
    [fpArm, isPlaying, onPause, editDraft, startFP, toast, setActive, setDrafts],
  )

  // ===== 修改标注 =====
  const toggleHdArm = useCallback(() => {
    if (editDraft('hd')) {
      // markCycle('hd')
      const d = editDraft('hd')!
      if (currentFrame <= d.f0) {
        setDrafts((prev) =>
          prev.map((x) => (x.gid === d.gid ? { ...x, single: true, f1: null } : x)),
        )
        pausePlay()
        toast(`两次点击都在 F${currentFrame}：按单帧处理`)
        return
      }
      setDrafts((prev) =>
        prev.map((x) => (x.gid === d.gid ? { ...x, single: false, f1: currentFrame } : x)),
      )
      pausePlay()
      toast(`已记结束帧 F${currentFrame}（已暂停）`)
      return
    }
    const on = !hdArm
    endCurrent()
    setHdArm(on)
    toast(on ? '点击绿色感知框选中要修改的目标' : '')
  }, [editDraft, hdArm, currentFrame, endCurrent, pausePlay, toast, setDrafts, setHdArm])

  const startHD = useCallback(
    (track: PerceptionTrack) => {
      endCurrent()
      const gid = ++gtSeqRef.current
      const curHd = headingFix[track.id] ?? track.hd
      const dim = dimByName(track.type)
      const d: AnnotationDraft = {
        gid,
        user: ME,
        updatedAt: nowTxt(),
        id: drafts.filter((x) => x.kind === 'hd').length + 1,
        kind: 'hd',
        fpId: track.id,
        type: track.type,
        single: false,
        f0: track.f0,
        f1: track.f1,
        x0: track.x,
        y0: track.y,
        x1: track.x,
        y1: track.y,
        z0: 0,
        z1: 0,
        l: track.l,
        w: track.w,
        h: dim ? dim[2] : 1.6,
        hd0: curHd,
        hd: curHd,
        status: 'ready',
      }
      setDrafts((prev) => [...prev, d])
      setActive(d)
      setActiveKf('start')
      setCorrecting(false)
      toast(`已选中 ${track.id}：范围默认 F${track.f0}–F${track.f1}，可改`)
    },
    [drafts, headingFix, endCurrent, toast, setDrafts, setActive, setActiveKf, setCorrecting],
  )

  // ===== 替换目标（草稿编辑中点另一个绿框） =====
  const retargetDraft = useCallback(
    (track: PerceptionTrack) => {
      if (!active) return
      const dim = dimByName(track.type)
      setDrafts((prev) =>
        prev.map((d) => {
          if (d.gid !== active.gid) return d
          const updated: AnnotationDraft = {
            ...d,
            fpId: track.id,
            type: track.type,
            x0: track.x,
            y0: track.y,
            x1: track.x,
            y1: track.y,
            z0: 0,
            z1: 0,
            l: track.l,
            w: track.w,
            f0: track.f0,
            f1: track.f1,
            single: false,
          }
          if (d.kind === 'hd') {
            const curHd = headingFix[track.id] ?? track.hd
            updated.hd0 = curHd
            updated.hd = curHd
            updated.h = dim ? dim[2] : 1.6
          }
          return updated
        }),
      )
      setActiveKf('start')
      toast(`已改标 ${track.id}：范围重置为该 track 区间 F${track.f0}–F${track.f1}`)
    },
    [active, headingFix, toast, setDrafts, setActiveKf],
  )

  // ===== markCycle（点两次打帧） =====
  const markCycle = useCallback(
    (kind: AnnotationKind) => {
      const d = editDraft(kind)
      if (!d) return

      if (currentFrame <= d.f0) {
        setDrafts((prev) =>
          prev.map((x) => (x.gid === d.gid ? { ...x, single: true, f1: null } : x)),
        )
        setActiveKf('start')
        pausePlay()
        toast(`两次点击都在 F${currentFrame}：按单帧处理`)
        return
      }

      setDrafts((prev) =>
        prev.map((x) => (x.gid === d.gid ? { ...x, single: false, f1: currentFrame } : x)),
      )
      setActiveKf('end')
      pausePlay()
      toast(
        `已记结束帧 F${currentFrame}（已暂停）${kind === 'miss' ? '：点网格取结束帧坐标' : ''}`,
      )
    },
    [editDraft, currentFrame, pausePlay, toast, setDrafts, setActiveKf],
  )

  // ===== 网格点击处理 =====
  const onCanvasClick = useCallback(
    (x: number, y: number) => {
      // 范围检查
      if (x < -60 || x > 60 || y < -15 || y > 120) {
        toast('点击位置超出网格范围（x ±60m / y −15~120m）')
        return
      }

      const mx = +x.toFixed(1)
      const my = +y.toFixed(1)
      setClickPt([mx, my])

      // fp/hd 拾取模式
      if (fpArm || hdArm) {
        // 误检（fp）的几何拾取已迁移到 AnnotationCanvas 的真实 3D 拾取（onFpPick），
        // 不再走「射线投地面平面 + 局部系 2D 矩形判定」——3D 透视下点盒子侧面/顶面也能命中
        if (fpArm) return
        // hd 拾取（修改标注，保持旧逻辑）
        const kind = 'hd' as const
        const hit = perceptionTracks.find(
          (p) =>
            currentFrame >= p.f0 &&
            currentFrame <= p.f1 &&
            !excludedIds.has(p.id) &&
            Math.abs(mx - p.x) < p.w / 2 + 0.8 &&
            Math.abs(my - p.y) < p.l / 2 + 0.8,
        )
        if (hit) {
          const existing = editDraft(kind)
          if (existing) {
            retargetDraft(hit)
          } else {
            startHD(hit)
          }
        } else {
          toast('未点中感知框：请点击绿色立体框')
        }
        return
      }

      // miss 简化版：坐标由拖拽（onMissDraw）给出，不再支持网格点击拾取
    },
    [fpArm, hdArm, perceptionTracks, currentFrame, excludedIds, editDraft, retargetDraft, startHD, toast, setClickPt],
  )

  // ===== 取消草稿 =====
  const cancelDraft = useCallback(() => {
    if (!active) return
    if (correcting && snap) {
      // 修正模式：还原快照
      setDrafts((prev) => prev.map((d) => (d.gid === snap.gid ? { ...snap } : d)))
    } else {
      // 新建草稿：直接删除
      setDrafts((prev) => prev.filter((d) => d.gid !== active.gid))
    }
    if (unsavedFpGidRef.current === active.gid) unsavedFpGidRef.current = null
    setActive(null)
    setMissArm(0)
    setCorrecting(false)
    setSnap(null)
    setClickPt(null)
  }, [active, correcting, snap, setDrafts, setActive, setMissArm, setCorrecting, setSnap, setClickPt])

  // ===== GT 归档文件同步（时间戳文件与主文件同步维护） =====

  /** 归档版本 = 版本下拉框选中的值（source.version） */
  const gtAnnotationVersion = useCallback(
    () => (source?.kind === 'clip' ? source.version : ''),
    [source],
  )

  /** 归档告警（帧时间戳缺失 / 误检目标该帧缺失 → 跳过归档，不阻断主流程） */
  const warnMissingTs = useCallback(
    (warnings: ArchiveWarnings) => {
      if (warnings.missingTs.length > 0) {
        toast(`部分帧时间戳缺失（${warnings.missingTs.map((f) => 'F' + f).join('、')}），未同步到时间戳归档文件`)
      }
      for (const miss of warnings.missingFp) {
        toast(`误检 GT-${miss.gid} 的区间内部分帧无该目标数据（${miss.frames.map((f) => 'F' + f).join('、')}），已跳过这些帧的归档`)
      }
    },
    [toast],
  )

  // ===== 保存草稿/保存修正 =====
  const applyEffects = useCallback(
    (d: AnnotationDraft, prev?: AnnotationDraft) => {
      if (d.kind === 'fp' && d.fpId) {
        if (prev?.fpId) setExcludedIds((prevSet) => {
          const next = new Set(prevSet)
          next.delete(prev.fpId!)
          return next
        })
        setExcludedIds((prevSet) => new Set(prevSet).add(d.fpId!))
      }
      if (d.kind === 'hd' && d.fpId) {
        if (prev && prev.fpId !== d.fpId) {
          setHeadingFix((prevFix) => {
            const next = { ...prevFix }
            delete next[prev.fpId!]
            return next
          })
        }
        setHeadingFix((prevFix) => ({ ...prevFix, [d.fpId!]: d.hd }))
      }
    },
    [setExcludedIds, setHeadingFix],
  )

  const saveDraft = useCallback(() => {
    if (!active) return
    const updatedAt = nowTxt()
    let draft = active

    // 漏检草稿保存校验（修正模式不介入）：起坐标 + 区间（止帧/止坐标/帧序）必须就位，不满足 → 弹框拦截
    // 兜底：暂停捕获已同步帧号，保存时再按活跃关键帧以当前帧校准（暂停后才可点保存，状态已稳定）
    if (!correcting && draft.kind === 'miss') {
      if (draft.x0 == null) {
        setSaveWhy('请先在网格上拖拽绘制漏检长方体（起位置）')
        return
      }
      const fixed: AnnotationDraft = { ...draft }
      if (activeKf === 'start') fixed.f0 = currentFrame
      else if (!fixed.single && currentFrame > fixed.f0) fixed.f1 = currentFrame
      if (fixed.f0 !== draft.f0 || fixed.f1 !== draft.f1) {
        setActive(fixed)
        setDrafts((prev) => prev.map((d) => (d.gid === draft.gid ? { ...d, ...fixed } : d)))
      }
      const why = missWhy(fixed)
      if (why) {
        setSaveWhy(why)
        return
      }
      draft = fixed
    }

    // 误检草稿保存校验：区间模式止帧必须就位（止帧已设 + 止帧 > 起帧），不满足 → 弹框拦截
    // 兜底：暂停捕获已同步帧号，保存时再按活跃关键帧以当前帧校准（暂停后才可点保存，状态已稳定）
    // 误检止阶段只定帧（目标位置跟随感知轨迹，无需摆盒子），坐标来自 topic 快照不做校验
    if (!correcting && draft.kind === 'fp') {
      const fixed: AnnotationDraft = { ...draft }
      if (activeKf === 'start') fixed.f0 = currentFrame
      else if (!fixed.single && currentFrame > fixed.f0) fixed.f1 = currentFrame
      if (fixed.f0 !== draft.f0 || fixed.f1 !== draft.f1) {
        setActive(fixed)
        setDrafts((prev) => prev.map((d) => (d.gid === draft.gid ? { ...d, ...fixed } : d)))
      }
      if (!fixed.single) {
        if (fixed.f1 == null) {
          setSaveWhy('止的帧号未设置：请点击「止」后播放寻帧（暂停捕获止帧号）')
          return
        }
        if (fixed.f1 <= fixed.f0) {
          setSaveWhy(`止的帧号（F${fixed.f1}）必须大于起的帧号（F${fixed.f0}）`)
          return
        }
      }
      draft = fixed
    }

    if (correcting) {
      // 保存修正
      if (snap) applyEffects(active, snap)
      const updated: AnnotationDraft = { ...active, modifiedBy: ME, updatedAt }
      setDrafts((prev) =>
        prev.map((d) =>
          d.gid === active.gid
            ? { ...d, ...active, modifiedBy: ME, updatedAt }
            : d,
        ),
      )
      // BOS 数据源：修正必须回写远端（持久化 effect 对 BOS 显式跳过，否则重新进入读到旧数据）。
      // saveBosAnnotations 按 gid 读-改-写合并，传入单条更新项即可。
      if (source?.kind === 'clip' && isBosClipRoot(source.clipRoot)) {
        const clipRoot = source.clipRoot
        // 主文件写回成功 → 按其完整内容全量重建归档目录（串行，避免旧状态追踪误差）；失败不阻断主流程
        void import('../services/annotationBosApi')
          .then(({ saveBosAnnotations }) => saveBosAnnotations(clipRoot, [updated]))
          .then((merged) => {
            toast(`修正已保存并上传到 BOS：GT-${active.gid}`)
            return import('../services/annotationGtArchive')
              .then(({ rebuildArchiveFromMain }) =>
                rebuildArchiveFromMain(clipRoot, merged, gtAnnotationVersion(), tsOf, frameTopicIdOf),
              )
              .then(warnMissingTs)
              .catch((e: unknown) => {
                toast(`修正同步时间戳归档文件失败：${e instanceof Error ? e.message : String(e)}`)
              })
          })
          .catch((e: unknown) => {
            toast(`修正已保存在本地，但上传 BOS 失败：${e instanceof Error ? e.message : String(e)}`)
          })
      } else {
        toast(`修正已保存：GT-${active.gid} 真值已更新`)
      }
      setActive(null)
      setCorrecting(false)
      setSnap(null)
      setClickPt(null)
      return
    }

    // 保存草稿（漏检已在上方校验完整；误检/修改允许未完成）
    setDrafts((prev) =>
      prev.map((d) => (d.gid === draft.gid ? { ...d, ...draft, updatedAt } : d)),
    )
    const why = draftWhy(draft)
    toast(
      why
        ? `草稿 GT-${draft.gid} 已保存（未完成：${why}）`
        : `草稿 GT-${draft.gid} 已保存，可在「标注草稿」勾选提交`,
    )
    if (draft.kind === 'miss') {
      // 漏检草稿保存后停留在漏检标注态：清空 active 后可直接拖拽绘制下一个盒子，
      // 已保存的盒子按「当前帧 === f0」继续在画布显示（播放不锁定，可继续播放寻帧）
      setSaveWhy('')
      setActive(null)
      setClickPt(null)
      return
    }
    if (draft.kind === 'fp') {
      // 误检草稿保存后停留在误检标注态：可继续点击其他感知框（连续标注）。
      // 清除「未保存」标记，保存后点新盒子走正常创建（不再丢弃已保存项）
      if (unsavedFpGidRef.current === draft.gid) unsavedFpGidRef.current = null
      setSaveWhy('')
      setActive(null)
      setClickPt(null)
      return
    }
    setActive(null)
    setMissArm(0)
    setClickPt(null)
  }, [active, activeKf, currentFrame, correcting, snap, source, applyEffects, toast, gtAnnotationVersion, tsOf, frameTopicIdOf, warnMissingTs, setSaveWhy, setActive, setDrafts, setCorrecting, setSnap, setClickPt, setMissArm])

  /**
   * 标注状态回传：通知数据管理平台登记 GT 产物（labelStatus 固定 2 = 已验收）
   *
   * 仅在 BOS 主文件写回成功且归档重建完成后调用（见 submitDrafts）；上传失败不调用。
   * 失败仅提示、不回滚本地状态——接口幂等（同版本/路径仅更新 size_bytes），
   * 下次提交会再次回传自愈。
   */
  const notifyAnnotationCallback = useCallback(
    (bosClipRoot: string, gtDir: string) => {
      const no = (getClipNo?.() ?? '').trim() || displayNameOf(bosClipRoot)
      if (!no) {
        toast('标注状态回传跳过：无法确定 clipNo')
        return
      }
      postAnnotationCallback([
        {
          clipNo: no,
          taskType: 'fz_quick_label',
          labelStatus: 2,
          gtVersion: 'V1', // 对应归档目录 gt/fz_quick_label/v1/（GT_ARCHIVE_DIR）
          gtPath: `${bosClipRoot}/${gtDir}`,
        },
      ])
        .then(() => toast('标注状态已回传数据管理平台'))
        .catch((e: unknown) => {
          toast(`标注状态回传失败（不影响提交结果）：${e instanceof Error ? e.message : String(e)}`)
        })
    },
    [getClipNo, toast],
  )

  /**
   * GT 产物撤销：标注结果删除并同步 BOS、归档重建完成后通知数据管理平台废弃 GT 产物
   *
   * 是 notifyAnnotationCallback（提交登记产物）的逆操作。仅当全部标注结果删空
   * （主文件写回为空数组）后调用；失败仅提示「GT同步失败」、不回滚本地状态（删除已完成，接口幂等：已撤销返回 0）。
   */
  const notifyGtRevoke = useCallback(
    (bosClipRoot: string) => {
      const no = (getClipNo?.() ?? '').trim() || displayNameOf(bosClipRoot)
      if (!no) {
        toast('GT同步失败：无法确定 clipNo')
        return
      }
      revokeAnnotationGt({
        clipNo: no,
        taskType: 'fz_quick_label',
        gtVersion: 'V1', // 对应归档目录 gt/fz_quick_label/v1/（GT_ARCHIVE_DIR）
      }).catch((e: unknown) => {
        toast(`GT同步失败：${e instanceof Error ? e.message : String(e)}`)
      })
    },
    [getClipNo, toast],
  )

  // ===== 批量提交生成（BOS clip 直连上传，读-改-写全量覆盖） =====
  const submitting = useViewerStore((s) => s.submitting)
  const setSubmitting = useViewerStore((s) => s.setSubmitting)

  const submitDrafts = useCallback(() => {
    const submittable = drafts.filter(
      (d) => d.status !== 'generated' && sel.has(d.gid) && !draftWhy(d),
    )
    if (submittable.length === 0 || submitting) return

    const updatedAt = nowTxt()
    const gids = submittable.map((d) => d.gid)
    const generated: AnnotationDraft[] = submittable.map((d) => ({
      ...d,
      status: 'generated' as const,
      updatedAt,
    }))

    const bosClipRoot =
      source?.kind === 'clip' && isBosClipRoot(source.clipRoot) ? source.clipRoot : null

    if (bosClipRoot) {
      // 直连 BOS：先读远端全量，合并本地提交项后覆盖写回；失败回滚并 toast
      setSubmitting(true)
      toast('提交中：正在上传标注到 BOS...')
      void import('../services/annotationBosApi')
        .then(({ saveBosAnnotations }) => saveBosAnnotations(bosClipRoot, generated))
        .then((merged) => {
          setDrafts((prev) =>
            prev.map((d) => {
              if (!gids.includes(d.gid)) return d
              applyEffects(d)
              return { ...d, status: 'generated' as const, updatedAt }
            }),
          )
          setSel(new Set())
          if (active && gids.includes(active.gid)) {
            setActive(null)
            setMissArm(0)
            setClickPt(null)
          }
          toast(`已提交 ${submittable.length} 条到 BOS → 标注结果（${gids.map((g) => 'GT-' + g).join('、')}）`)
          // GT 归档全量重建：主文件写回成功后按其完整内容重建时间戳文件（幂等自愈，含孤儿清理）；失败不阻断主提交。
          // 归档完成（无论成败）后回传标注状态到数据管理平台：平台产物登记读归档目录，须等归档落盘；
          // 归档失败不阻断回传（主文件已是事实来源），回传失败仅提示不回滚（接口幂等，下次提交自愈）
          void import('../services/annotationGtArchive')
            .then((m) =>
              m
                .rebuildArchiveFromMain(bosClipRoot, merged, gtAnnotationVersion(), tsOf, frameTopicIdOf)
                .then(warnMissingTs)
                .catch((e: unknown) => {
                  toast(`时间戳归档文件同步失败：${e instanceof Error ? e.message : String(e)}`)
                })
                .then(() => notifyAnnotationCallback(bosClipRoot, m.GT_ARCHIVE_DIR)),
            )
        })
        .catch((e: unknown) => {
          toast(`提交失败：${e instanceof Error ? e.message : String(e)}`)
        })
        .finally(() => setSubmitting(false))
      return
    }

    // 本地 / label 数据源：纯本地生成
    setDrafts((prev) =>
      prev.map((d) => {
        if (!gids.includes(d.gid)) return d
        applyEffects(d)
        return { ...d, status: 'generated' as const, updatedAt }
      }),
    )
    setSel(new Set())
    if (active && gids.includes(active.gid)) {
      setActive(null)
      setMissArm(0)
      setClickPt(null)
    }
    toast(`已生成 ${submittable.length} 条 → 标注结果（${gids.map((g) => 'GT-' + g).join('、')}）`)
  }, [drafts, sel, active, source, submitting, applyEffects, toast, gtAnnotationVersion, tsOf, frameTopicIdOf, warnMissingTs, notifyAnnotationCallback, setSubmitting, setDrafts, setSel, setActive, setMissArm, setClickPt])

  // ===== 删除草稿 =====
  const deleteDraft = useCallback(
    (gid: number) => {
      setDrafts((prev) => prev.filter((d) => d.gid !== gid))
      setSel((prev) => {
        const next = new Set(prev)
        next.delete(gid)
        return next
      })
      // 删除的若是当前未保存的误检草稿，同步清除标记，避免后续误丢弃其他草稿
      if (unsavedFpGidRef.current === gid) unsavedFpGidRef.current = null
      if (active?.gid === gid) {
        // 漏检/误检草稿删除后停留在对应标注态，可直接绘制/选择下一个目标
        const keepMiss = active.kind === 'miss' && missArm === 1
        const keepFp = active.kind === 'fp' && fpArm
        setActive(null)
        if (!keepMiss) setMissArm(0)
        if (!keepFp) setFpArm(false)
        setClickPt(null)
      }
      toast(`草稿 GT-${gid} 已删除`)
    },
    [active, missArm, fpArm, toast, setDrafts, setSel, setActive, setMissArm, setFpArm, setClickPt],
  )

  // ===== 删除标注结果（结果列表的删除按钮，需同步到 BOS） =====
  const deleteResult = useCallback(
    (gid: number) => {
      const target = drafts.find((d) => d.gid === gid)
      if (!target) return
      // 本地立即移除，避免删除请求期间仍可见
      setDrafts((prev) => prev.filter((d) => d.gid !== gid))
      setSel((prev) => {
        const next = new Set(prev)
        next.delete(gid)
        return next
      })
      if (active?.gid === gid) {
        setActive(null)
        setCorrecting(false)
        setSnap(null)
        setMissArm(0)
        setFpArm(false)
        setClickPt(null)
      }
      // 释放该结果的感知排除/修正效果
      if (target.fpId) {
        setExcludedIds((prev) => {
          if (!prev.has(target.fpId!)) return prev
          const next = new Set(prev)
          next.delete(target.fpId!)
          return next
        })
        setHeadingFix((prev) => {
          if (!(target.fpId! in prev)) return prev
          const next = { ...prev }
          delete next[target.fpId!]
          return next
        })
      }
      // BOS 数据源：删除必须同步远端（读-改-写全量回写）
      if (source?.kind === 'clip' && isBosClipRoot(source.clipRoot)) {
        const clipRoot = source.clipRoot
        // 主文件写回成功 → 按其完整内容全量重建归档目录（串行，自动清掉该 gid 的孤儿文件）；失败不阻断主流程
        void import('../services/annotationBosApi')
          .then(({ deleteBosAnnotation }) => deleteBosAnnotation(clipRoot, gid))
          .then((merged) => {
            toast(`标注 GT-${gid} 已删除并同步到 BOS`)
            return import('../services/annotationGtArchive')
              .then(({ rebuildArchiveFromMain }) =>
                rebuildArchiveFromMain(clipRoot, merged, gtAnnotationVersion(), tsOf, frameTopicIdOf),
              )
              .then(warnMissingTs)
              .catch((e: unknown) => {
                toast(`删除同步时间戳归档文件失败：${e instanceof Error ? e.message : String(e)}`)
              })
              // 归档重建完成（无论成败）后，仅当全部标注结果删空（merged 为空 = 主文件已空）才撤销 GT 产物；失败仅提示不回滚
              .then(() => {
                if (merged.length === 0) notifyGtRevoke(clipRoot)
              })
          })
          .catch((e: unknown) => {
            toast(`删除同步 BOS 失败：${e instanceof Error ? e.message : String(e)}（本地已移除，刷新后将恢复）`)
          })
      } else {
        toast(`标注结果 GT-${gid} 已删除`)
      }
    },
    [drafts, active, source, toast, gtAnnotationVersion, tsOf, frameTopicIdOf, warnMissingTs, notifyGtRevoke, setDrafts, setSel, setActive, setCorrecting, setSnap, setMissArm, setFpArm, setClickPt, setExcludedIds, setHeadingFix],
  )

  // ===== 刷新标注结果（结果列表头部刷新按钮；重新拉取持久化数据） =====
  const resultsLoading = useViewerStore((s) => s.resultsLoading)
  const setResultsLoading = useViewerStore((s) => s.setResultsLoading)
  // 刷新请求竞态防护：连续刷新仅保留最后一次结果
  const refreshSeqRef = useRef(0)

  const refreshResults = useCallback(() => {
    if (!source) return
    const seq = ++refreshSeqRef.current
    setResultsLoading(true)
    const isBos = source.kind === 'clip' && isBosClipRoot(source.clipRoot)
    const loader =
      source.kind === 'clip' && isBosClipRoot(source.clipRoot)
        ? import('../services/annotationBosApi').then(({ loadBosAnnotations }) =>
            loadBosAnnotations(source.clipRoot),
          )
        : import('../services/annotationApi').then(({ loadDrafts }) => loadDrafts(source))
    loader
      .then((loaded) => {
        if (seq !== refreshSeqRef.current) return
        // BOS 主文件仅含已提交结果：保留本地未提交草稿，仅替换已生成结果；
        // 本地 / label 数据源 localStorage 存全量，直接整体替换
        setDrafts((prev) =>
          isBos ? [...prev.filter((d) => d.status !== 'generated'), ...loaded] : loaded,
        )
        // 重建感知排除/修正（仅来自已生成结果，与首次加载一致）
        const ex = new Set<string>()
        const hf: Record<string, number> = {}
        loaded.forEach((d) => {
          if (d.status === 'generated') {
            if (d.kind === 'fp' && d.fpId) ex.add(d.fpId)
            if (d.kind === 'hd' && d.fpId) hf[d.fpId] = d.hd
          }
        })
        setExcludedIds(ex)
        setHeadingFix(hf)
        // gid 计数器取本地与远端最大值（保留的本地草稿 gid 不回退）
        const remoteMax = loaded.reduce((max, d) => Math.max(max, d.gid), 0)
        gtSeqRef.current = Math.max(gtSeqRef.current, remoteMax)
      })
      .catch((e: unknown) => {
        if (seq !== refreshSeqRef.current) return
        toast(`刷新标注结果失败：${e instanceof Error ? e.message : String(e)}`)
      })
      .finally(() => {
        if (seq === refreshSeqRef.current) setResultsLoading(false)
      })
  }, [source, toast, setResultsLoading, setDrafts, setExcludedIds, setHeadingFix])

  // ===== 打开已有草稿/结果 =====
  const openDraft = useCallback(
    (d: AnnotationDraft) => {
      endCurrent()
      setActive({ ...d })
      setSnap({ ...d })
      setCorrecting(d.status === 'generated')
      setMissArm(d.kind === 'miss' ? 1 : 0)
      setFpArm(d.kind === 'fp')
      setActiveKf('start')
      pausePlay()
      onSeek(d.f0)
    },
    [endCurrent, pausePlay, onSeek, setActive, setSnap, setCorrecting, setMissArm, setFpArm, setActiveKf],
  )

  // ===== 设置草稿字段 =====
  // 类型切换的尺寸联动统一走 applyType（类型下拉框入口），此处仅做纯字段写入
  const setDraftField = useCallback(
    (field: keyof AnnotationDraft, value: unknown) => {
      if (!active) return
      setActive((prev) => {
        if (!prev) return prev
        const updated = { ...prev, [field]: value }

        // 同步到 drafts（fp/hd 坐标联动）
        setDrafts((prevDrafts) =>
          prevDrafts.map((d) => {
            if (d.gid !== prev.gid) return d
            return { ...d, [field]: value }
          }),
        )
        return updated
      })
    },
    [active, setActive, setDrafts],
  )

  // ===== 应用类型选择（类型下拉框统一入口：同时写 type + subType） =====
  // null → 清空类型（尺寸不动，允许保存/提交，归档 class_name 写 null）；
  // 编码 → 写类型名 + 编码：漏检且类型带尺寸 → L/W/H 全量覆盖（拖拽长度丢弃）；
  //        无尺寸类型 / 误检 / 修改 → 尺寸不动（误检/修改尺寸来自 topic 只读）
  const applyType = useCallback(
    (subType: number | null) => {
      if (!active) return
      const def = subType != null ? SUB_TYPE_DEFS[subType] : undefined
      if (subType != null && !def) return
      const patch: Partial<AnnotationDraft> =
        subType != null && def
          ? { type: def.name, subType }
          : { type: null, subType: undefined }
      if (def && active.kind === 'miss' && def.dim) {
        const [l, w, h] = def.dim
        patch.l = l
        patch.w = w
        patch.h = h
      }
      setActive((prev) => (prev ? { ...prev, ...patch } : prev))
      setDrafts((prev) =>
        prev.map((d) => (d.gid === active.gid ? { ...d, ...patch } : d)),
      )
    },
    [active, setActive, setDrafts],
  )

  // ===== 关键帧切换 =====
  const setKeyFrame = useCallback(
    (kf: ActiveKeyFrame) => {
      const d = rangeDraft()
      if (!d) return
      if (kf === 'end' && d.single) {
        toast('单帧模式没有结束帧：点「单帧」退出后再选')
        return
      }
      setActiveKf(kf)
      setSaveWhy('')
      // 漏检/误检：切换起/止时，暂停态下同步 seek 到对应帧号——编辑已有标注时
      // 播放头停在该关键帧上才能直接拖拽/调整（否则拖拽会因「止帧必须大于起帧」被拦截）；
      // 播放中不打断（用户正寻帧）；止帧未设置（新建流程）不 seek，帧号由「暂停瞬间捕获」写入
      if (d.kind === 'miss' || d.kind === 'fp') {
        const target = kf === 'start' ? d.f0 : d.f1
        const seeked = !isPlaying && target != null && target !== currentFrame
        if (seeked) onSeek(target)
        toast(
          d.kind === 'miss'
            ? kf === 'end'
              ? seeked
                ? `已切到「止」并跳到止帧 F${target}：可直接拖拽调整止位置（拖拽会重新捕获当前帧为止帧）`
                : '已切到「止」：播放寻帧（暂停时捕获止帧号），再拖拽摆放止位置的长方体（坐标与起独立）'
              : seeked
                ? `已切到「起」并跳到起帧 F${target}：可直接拖拽调整起位置（拖拽会重新捕获当前帧为起帧）`
                : '已切到「起」：暂停后拖拽调整起位置（暂停时捕获起帧号）'
            : kf === 'end'
              ? seeked
                ? `已切到「止」并跳到止帧 F${target}：可继续播放寻帧重新捕获，或在输入框调整`
                : '已切到「止」：播放寻帧（暂停时捕获止帧号），目标沿用起阶段选中的目标'
              : seeked
                ? `已切到「起」并跳到起帧 F${target}：可重新点击感知框更换目标`
                : '已切到「起」：播放寻帧（暂停时捕获起帧号）；可重新点击感知框更换目标',
        )
        return
      }
      pausePlay()
      onSeek(kf === 'start' ? d.f0 : d.f1 ?? d.f0)
    },
    [rangeDraft, isPlaying, currentFrame, pausePlay, onSeek, toast, setActiveKf, setSaveWhy],
  )

  // ===== 单帧/区间切换 =====
  const setSingleMode = useCallback(
    (single: boolean) => {
      const d = rangeDraft()
      if (!d || single === !!d.single) return
      setActive((prev) => {
        if (!prev) return prev
        const updated = { ...prev, single }
        if (d.kind === 'miss') {
          updated.f1 = null
          // 起/止坐标独立：切区间不复制起坐标，止必须重新拖拽摆放
          if (!single) {
            updated.x1 = null
            updated.y1 = null
          }
        }
        if (d.kind === 'fp') {
          // 误检切区间 → 止帧重新捕获（切单帧 → 清空止帧）
          updated.f1 = null
        }
        return updated
      })
      setDrafts((prev) =>
        prev.map((x) => {
          if (x.gid !== d.gid) return x
          const merged = { ...x, single }
          if (d.kind === 'miss') {
            merged.f1 = null
            if (!single) {
              merged.x1 = null
              merged.y1 = null
            }
          }
          if (d.kind === 'fp') merged.f1 = null
          return merged
        }),
      )
      // 切区间 → 焦点给「止」（下一步就是定止帧/摆止盒）；切单帧 → 回到「起」
      setActiveKf(single ? 'start' : 'end')
      setSaveWhy('')
      toast(
        d.kind === 'miss'
          ? single
            ? `已切单帧：只标 F${d.f0}，不做区间插值`
            : '已切区间：播放寻帧后暂停（捕获止帧号），再拖拽摆放止位置的长方体（与起独立，不复制坐标）'
          : d.kind === 'fp'
            ? single
              ? `已切单帧：只排除 F${d.f0} 一帧`
              : '已切区间：播放寻帧后暂停（捕获止帧号），目标沿用起阶段选中的目标'
            : single
              ? `已切单帧：只修正 F${d.f0} 一帧的 heading`
              : `已切区间：修正 F${d.f0}–F${d.f1} 区间的 heading`,
      )
    },
    [rangeDraft, toast, setActive, setDrafts, setActiveKf, setSaveWhy],
  )

  // ===== 取当前帧写入选中的关键帧 =====
  // active 与 drafts 双份同步（信息栏输入框读 active.f0/f1，漏同步会导致输入框不更新）
  const markCurrentFrame = useCallback(() => {
    const d = rangeDraft()
    if (!d) return
    if (activeKf === 'start') {
      setActive((prev) =>
        prev && prev.gid === d.gid ? { ...prev, f0: currentFrame } : prev,
      )
      setDrafts((prev) => prev.map((x) => (x.gid === d.gid ? { ...x, f0: currentFrame } : x)))
      toast(`起始帧已设为当前帧 F${currentFrame}`)
    } else {
      setActive((prev) =>
        prev && prev.gid === d.gid ? { ...prev, single: false, f1: currentFrame } : prev,
      )
      setDrafts((prev) =>
        prev.map((x) => (x.gid === d.gid ? { ...x, single: false, f1: currentFrame } : x)),
      )
      toast(`结束帧已设为当前帧 F${currentFrame}`)
    }
  }, [rangeDraft, activeKf, currentFrame, toast, setActive, setDrafts])

  const clearSaveWhy = useCallback(() => setSaveWhy(''), [setSaveWhy])

  // ===== 播放中按下拖拽：先暂停再继续（暂停瞬间捕获当前帧到活跃关键帧，防帧跳变错位） =====
  const onPauseAfterPointerDown = useCallback(() => {
    const missNow = missArm === 1 && (active == null || active.kind === 'miss')
    if (!missNow) return
    onPause()
  }, [missArm, active, onPause])

  // ===== 暂停快照：漏检/误检标注中「播放 → 暂停」瞬间，把当前帧捕获进活跃关键帧 =====
  // 播放中帧输入框只读跟随（不写状态），暂停才落帧；保存时 hook 侧兜底再捕获
  const prevPlayingRef = useRef(false)
  useEffect(() => {
    const wasPlaying = prevPlayingRef.current
    prevPlayingRef.current = isPlaying
    if (!wasPlaying || isPlaying) return
    const d = active
    // 漏检：编辑漏检草稿时捕获；误检：编辑误检草稿时捕获（漏检等待拖拽态无草稿不捕获）
    if (!d || !(d.kind === 'miss' || d.kind === 'fp')) return
    if (d.kind === 'miss' && missArm !== 1) return
    if (activeKf === 'start') {
      if (d.f0 === currentFrame) return
      setActive((prev) => (prev && prev.gid === d.gid ? { ...prev, f0: currentFrame } : prev))
      setDrafts((prev) => prev.map((x) => (x.gid === d.gid ? { ...x, f0: currentFrame } : x)))
    } else {
      // 止帧必须大于起帧；不满足则不捕获并提示（保持旧值）
      if (currentFrame <= d.f0) {
        toast(`止的帧号必须大于起帧 F${d.f0}：当前 F${currentFrame}，请继续播放到更后面的帧`)
        return
      }
      setActive((prev) => (prev && prev.gid === d.gid ? { ...prev, single: false, f1: currentFrame } : prev))
      setDrafts((prev) =>
        prev.map((x) => (x.gid === d.gid ? { ...x, single: false, f1: currentFrame } : x)),
      )
    }
  }, [isPlaying, missArm, active, activeKf, currentFrame, toast, setActive, setDrafts])

  // ===== 勾选/取消勾选 =====
  const toggleSelect = useCallback((gid: number) => {
    setSel((prev) => {
      const next = new Set(prev)
      if (next.has(gid)) next.delete(gid)
      else next.add(gid)
      return next
    })
  }, [setSel])

  const toggleSelectAll = useCallback(
    (checked: boolean) => {
      const ok = drafts.filter(
        (d) => d.status !== 'generated' && d.user === ME && !draftWhy(d),
      )
      setSel((prev) => {
        const next = new Set(prev)
        ok.forEach((d) => {
          if (checked) next.add(d.gid)
          else next.delete(d.gid)
        })
        return next
      })
    },
    [drafts, setSel],
  )

  // ===== 标签操作 =====

  /** 检查某帧是否已有指定标签 */
  const hasRecAt = useCallback(
    (key: string, val: string, frame: number): boolean => {
      return tagRecs.some(
        (r) =>
          r.key === key &&
          r.val === val &&
          frame >= r.f0 &&
          frame <= fEnd(r) &&
          r.src !== '规则自动' &&
          r.src !== '模型自动',
      )
    },
    [tagRecs],
  )

  const toggleTag = useCallback(
    (key: string, val: string) => {
      const exist = tagRecs.find(
        (r) =>
          r.key === key &&
          r.val === val &&
          currentFrame >= r.f0 &&
          currentFrame <= fEnd(r) &&
          r.src === '人工补标',
      )
      if (exist) {
        setTagRecs((prev) => prev.filter((r) => r !== exist))
        toast(`已移除 F${currentFrame} 的标签：${val}`)
      } else {
        const rec: TagRecord = {
          id: ++recSeqRef.current,
          dir: '基础道路网 / 道路基础属性',
          key,
          val,
          f0: currentFrame,
          f1: null,
          src: '人工补标',
          status: 'pending',
        }
        setTagRecs((prev) => [...prev, rec])
        toast(`已打标签：${key} · ${val} · F${currentFrame}（人工补标，待审核）`)
      }
    },
    [tagRecs, currentFrame, toast, setTagRecs],
  )

  const confirmTag = useCallback(
    (id: number) => {
      setTagRecs((prev) => prev.map((r) => (r.id === id ? { ...r, status: 'ok' } : r)))
      const rec = tagRecs.find((r) => r.id === id)
      if (rec) toast(`已确认：${rec.val}`)
    },
    [tagRecs, toast, setTagRecs],
  )

  const markMisTag = useCallback(
    (id: number) => {
      setTagRecs((prev) => prev.map((r) => (r.id === id ? { ...r, status: 'mis' } : r)))
      const rec = tagRecs.find((r) => r.id === id)
      if (rec) toast(`已标记误打：${rec.val}`)
    },
    [tagRecs, toast, setTagRecs],
  )

  const setTagNote = useCallback(
    (id: number, note: string) => {
      setTagRecs((prev) =>
        prev.map((r) => (r.id === id ? { ...r, note: note || r.note } : r)),
      )
      toast('描述已保存')
    },
    [toast, setTagRecs],
  )

  // ===== 派生：漏检绘制态（等待拖拽 或 编辑漏检草稿）→ 冻结画布交互（播放不锁定：可播放寻帧） =====
  const missDrawing = missArm === 1 && (active == null || active.kind === 'miss')
  // 误检标注态（拾取模式 或 编辑误检草稿）：画布交互可用（播放不锁定：可播放寻帧）
  const fpDrawing = fpArm && (active == null || active.kind === 'fp')
  // 漏检/误检均已解锁播放：标注中可播放（帧号实时跟随），暂停瞬间捕获当前帧进活跃关键帧
  const playbackLocked = false

  // ===== 返回 API =====
  return {
    drafts,
    active,
    sel,
    tagRecs,
    perceptionTracks,
    excludedIds,
    headingFix,
    clickPt,
    obstacleSnapshots,
    missArm,
    fpArm,
    hdArm,
    activeKf,
    correcting,
    missDrawing,
    fpDrawing,
    playbackLocked,
    isPlaying,
    saveWhy,
    currentFrame,
    startMiss,
    onMissDraw,
    startFP,
    onFpPick,
    startHD,
    markCycle,
    cancelDraft,
    saveDraft,
    submitDrafts,
    deleteDraft,
    deleteResult,
    refreshResults,
    resultsLoading,
    openDraft,
    retargetDraft,
    setDraftField,
    applyType,
    setKeyFrame,
    setSingleMode,
    markCurrentFrame,
    clearSaveWhy,
    onPauseAfterPointerDown,
    toggleSelect,
    toggleSelectAll,
    toggleFpArm,
    toggleHdArm,
    toggleTag,
    confirmTag,
    markMisTag,
    setTagNote,
    draftWhy,
    visibleDrafts,
    onCanvasClick,
    setNotify,
    hasRecAt,
    onObstacleSnapshots,
  }
}

// 导出辅助常量和函数供组件使用（SRC_TICK/ST_CN 已在上方 export const 声明）
export { TYPE_CN, nowTxt, fEnd, visible, missWhy, draftWhy, ME }
