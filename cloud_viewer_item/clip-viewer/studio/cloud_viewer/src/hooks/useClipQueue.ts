/**
 * useClipQueue - 多 Clip 队列管理（队列驱动 rootPath，rootPath 驱动现有链路）
 *
 * 职责：
 *   1. 按输入类型获取队列：
 *      - pingcode → POST /admin-api/data/clip/list-by-source-refs 查询
 *        （前端过滤 processStatus=STANDARDIZED，含未找到判定）
 *      - path     → 路径直接归一化入队
 *      - dataset  → 手动输入暂未开放（后续接口），跳转入口走 useDatasetClipPager
 *        的 applyExternal 入队，复用本队列的激活 / 草稿确认机制
 *   2. 队列切换：草稿确认判定（编辑中草稿弹窗确认）→ onActivate(clipRoot)
 *   3. 竞态防护：请求序号 + AbortController（新获取中断旧查询）
 *
 * 下游零改动约定：激活 = 调 onActivate(clipRoot)，ViewerPage 仅在此
 * 暂停播放 + setRootPath，source 派生 / 索引加载 / 播放全部复用原链路。
 *
 * @module hooks/useClipQueue
 */

import { useCallback, useMemo, useRef, useState } from 'react'

import type { ClipQueueItem, DataSourceInputType, DatasetClipStatus } from '../types'
import { fetchClipsBySourceRefs } from '../services/api'
import { showToast } from '../components/ui/Toast'

/**
 * 归一化 clip 根路径：`bos://bucket/...` → `bos:/bucket/...`
 * 防标注 storageKey 因写法不同而分裂
 */
export function normalizeClipRoot(p: string): string {
  return p.replace(/^bos:\/+/i, 'bos:/')
}

/** 取路径末段作为显示名 */
export function displayNameOf(root: string): string {
  const segs = root.split('/').filter(Boolean)
  return segs[segs.length - 1] ?? root
}

/** 待确认操作（切换 / 整页替换前存在编辑中草稿时挂起） */
interface PendingSwitch {
  /** 确认对话框展示的目标名 */
  targetName: string
  /** 确认后执行 */
  action: () => void
  /** 取消时回调（外部调用方据此回滚预提交状态） */
  onCancel?: () => void
}

interface UseClipQueueOptions {
  /** 初始队列（如 src=standard 入口：预置该单条，不触发 onActivate） */
  initialItems?: ClipQueueItem[]
  /** 队列激活某条 clip（暂停播放 + 重新扫描由调用方完成） */
  onActivate: (clipRoot: string) => void
  /** 是否存在编辑中草稿（任一草稿未生成 或 有 active 编辑） */
  hasEditingDrafts: () => boolean
}

/** 外部入队签名（Dataset 分页等旁路查询结果复用队列激活 / 草稿确认机制） */
export type ApplyExternalItems = (
  items: ClipQueueItem[],
  source: DataSourceInputType,
  targetName: string,
  onSettled?: (applied: boolean) => void,
) => void

interface UseClipQueueResult {
  /** 队列（空 = 未获取，ClipSwitchBar 不渲染） */
  queue: ClipQueueItem[]
  /** 当前队列来源类型（决定是否展示 Dataset 翻页等类型专属交互） */
  sourceType: DataSourceInputType | null
  /** 当前下标（-1 = 无） */
  currentIndex: number
  current: ClipQueueItem | null
  /** 未找到的输入值（红字提示） */
  missing: string[]
  fetching: boolean
  /** 发起获取（按类型路由查询/入队） */
  fetch: (type: DataSourceInputType, values: string[]) => void
  /** 外部入队（整批替换队列 + 激活第一条；有编辑中草稿时先弹确认） */
  applyExternal: ApplyExternalItems
  /** 按 itemId 原地更新条目状态（状态开关提交成功后调用；切走再切回状态随队列项保持） */
  patchItemStatus: (itemId: number, status: DatasetClipStatus) => void
  /** 请求切换（先判草稿，需要确认时弹对话框） */
  requestSwitch: (index: number) => void
  /** 待确认切换（非空 = 显示确认对话框） */
  pendingTarget: PendingSwitch | null
  confirmSwitch: () => void
  cancelSwitch: () => void
}

export function useClipQueue({
  initialItems,
  onActivate,
  hasEditingDrafts,
}: UseClipQueueOptions): UseClipQueueResult {
  // 初始队列（仅首次渲染生效）：有初始项时下标 0 即当前
  const [queue, setQueue] = useState<ClipQueueItem[]>(() => initialItems ?? [])
  const [sourceType, setSourceType] = useState<DataSourceInputType | null>(() =>
    initialItems && initialItems.length > 0 ? 'path' : null,
  )
  const [currentIndex, setCurrentIndex] = useState(() =>
    initialItems && initialItems.length > 0 ? 0 : -1,
  )
  const [missing, setMissing] = useState<string[]>([])
  const [fetching, setFetching] = useState(false)
  const [pendingTarget, setPendingTarget] = useState<PendingSwitch | null>(null)

  // 竞态防护：请求序号 + 在途查询的 AbortController
  const seqRef = useRef(0)
  const controllerRef = useRef<AbortController | null>(null)

  const current = currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null

  /** 激活队列项（切换真正执行处） */
  const doActivate = useCallback(
    (index: number) => {
      const item = queue[index]
      if (!item) return
      setCurrentIndex(index)
      onActivate(item.clipRoot)
    },
    [queue, onActivate],
  )

  /** 应用整批队列结果（激活第一条；空结果必须有反馈） */
  const applyResult = useCallback(
    (items: ClipQueueItem[], miss: string[], source: DataSourceInputType) => {
      setFetching(false)
      setQueue(items)
      setSourceType(source)
      setMissing(miss)
      setPendingTarget(null)
      if (items.length > 0) {
        setCurrentIndex(0)
        onActivate(items[0].clipRoot)
      } else {
        setCurrentIndex(-1)
        // 空结果必须有反馈：否则用户点击查询后页面完全静默
        showToast('查询结果为空：未找到符合条件的已标准化 clip')
      }
    },
    [onActivate],
  )

  const fetch = useCallback(
    (type: DataSourceInputType, values: string[]) => {
      if (values.length === 0) return
      if (type === 'dataset') {
        // Dataset 手动输入为后续迭代（待新接口）：本期仅支持外部平台跳转入口
        showToast('Dataset 手动输入功能建设中，敬请期待')
        return
      }
      const seq = ++seqRef.current
      controllerRef.current?.abort()
      const controller = new AbortController()
      controllerRef.current = controller

      setFetching(true)

      const apply = (items: ClipQueueItem[], miss: string[]) => {
        if (seq !== seqRef.current) return
        applyResult(items, miss, type)
      }

      if (type === 'path') {
        // 路径类型：归一化后直接入队，无需网络查询
        const items: ClipQueueItem[] = values.map((v) => {
          const root = normalizeClipRoot(v.trim())
          return { clipRoot: root, displayName: displayNameOf(root) }
        })
        apply(items, [])
        return
      }

      // PingCode 类型：clip/list-by-source-refs 查询（响应 data 直接是数组）
      fetchClipsBySourceRefs(values, controller.signal)
        .then((clips) => {
          if (seq !== seqRef.current) return
          const items: ClipQueueItem[] = []
          const hitRefs = new Set<string>()
          for (const c of clips ?? []) {
            // 仅保留已标准化（STANDARDIZED）clip：后端不过滤，前端必须过滤
            if (c.processStatus !== 'STANDARDIZED') continue
            // clipPath 为空 = 不可用：过滤并计入未找到
            if (!c.clipPath) continue
            const root = normalizeClipRoot(c.clipPath)
            if (items.some((x) => x.clipRoot === root)) continue
            hitRefs.add((c.sourceRefId ?? '').toLowerCase())
            items.push({
              clipRoot: root,
              displayName: c.clipNo || displayNameOf(root),
              clipNo: c.clipNo || undefined,
              sourceRefId: c.sourceRefId,
              vehicleId: c.vehicleId,
              durationSec: c.durationSec,
              processStatus: c.processStatus,
            })
          }
          const miss = values.filter((v) => !hitRefs.has(v.toLowerCase()))
          apply(items, miss)
        })
        .catch((err) => {
          if (seq !== seqRef.current) return
          if (err instanceof DOMException && err.name === 'AbortError') return
          setFetching(false)
          // 错误以顶部居中 toast 展示（行业通用方式），不再占用侧栏底部
          showToast(
            `PingCode 查询失败：${err instanceof Error ? err.message : '未知错误'}`,
            6000,
          )
        })
    },
    [applyResult],
  )

  /**
   * 外部入队（Dataset 分页等旁路结果）：整批替换队列并激活第一条。
   * 与队列内切换一致的草稿守卫：存在编辑中草稿 → 挂起待确认，
   * 确认/取消后经 onSettled 通知调用方提交或回滚其预提交状态。
   */
  const applyExternal = useCallback<ApplyExternalItems>(
    (items, source, targetName, onSettled) => {
      if (items.length === 0) {
        showToast('该页暂无可用 clip')
        onSettled?.(false)
        return
      }
      const doApply = () => {
        seqRef.current += 1
        controllerRef.current?.abort()
        applyResult(items, [], source)
        onSettled?.(true)
      }
      if (hasEditingDrafts()) {
        setPendingTarget({
          targetName,
          action: doApply,
          onCancel: () => onSettled?.(false),
        })
        return
      }
      doApply()
    },
    [applyResult, hasEditingDrafts],
  )

  /** 按 itemId 原地更新条目状态（不可变更新 → current 派生值刷新 → 四个 header switch 同步翻转） */
  const patchItemStatus = useCallback((itemId: number, status: DatasetClipStatus) => {
    setQueue((prev) => prev.map((it) => (it.itemId === itemId ? { ...it, itemStatus: status } : it)))
  }, [])

  /** 请求切换：编辑中草稿 → 弹确认；否则直接切换 */
  const requestSwitch = useCallback(
    (index: number) => {
      if (index === currentIndex || index < 0 || index >= queue.length) return
      const target = queue[index]
      if (hasEditingDrafts()) {
        setPendingTarget({
          targetName: target.displayName,
          action: () => doActivate(index),
        })
        return
      }
      doActivate(index)
    },
    [currentIndex, queue, hasEditingDrafts, doActivate],
  )

  const confirmSwitch = useCallback(() => {
    if (!pendingTarget) return
    const pending = pendingTarget
    setPendingTarget(null)
    pending.action()
  }, [pendingTarget])

  // 从闭包读取 pendingTarget（而非 setState updater 内回调）：
  // updater 必须纯净，StrictMode 下可能执行两次导致 onCancel 重复触发
  const cancelSwitch = useCallback(() => {
    if (!pendingTarget) return
    pendingTarget.onCancel?.()
    setPendingTarget(null)
  }, [pendingTarget])

  return useMemo(
    () => ({
      queue,
      sourceType,
      currentIndex,
      current,
      missing,
      fetching,
      fetch,
      applyExternal,
      patchItemStatus,
      requestSwitch,
      pendingTarget,
      confirmSwitch,
      cancelSwitch,
    }),
    [queue, sourceType, currentIndex, current, missing, fetching, fetch, applyExternal, patchItemStatus, requestSwitch, pendingTarget, confirmSwitch, cancelSwitch],
  )
}
