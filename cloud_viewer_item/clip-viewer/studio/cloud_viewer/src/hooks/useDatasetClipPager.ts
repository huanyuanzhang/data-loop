/**
 * useDatasetClipPager - Dataset clip 队列游标分页（外部平台跳转入口专用）
 *
 * 职责：
 *   1. 版本列表（GET /admin-api/data/dataset/versions，需 datasetId）：
 *      - datasetId 缺失 → 无版本下拉（versions=null），保持旧行为直接拉 clips
 *      - 版本列表为空 → 不查询 clips（versionNo 必填），toast 提示
 *   2. 游标分页拉取 GET /admin-api/data/dataset/clips（默认 limit=15；addedOnly/status 受控筛选）：
 *      - cursorStack：各页请求游标表（第 0 页 = null，后续页游标在上一页响应的
 *        nextCursor 中发现）；游标只向前发现，"上一页"靠游标表回退
 *      - pageCache：已访问页结果缓存，回退页零请求命中
 *      - 分页状态仅同一查询条件（版本/状态/增全）内有效：任一条件切换经确认后重置为第 0 页
 *   3. 页提交经 useClipQueue.applyExternal：复用队列激活与草稿确认机制
 *      （有编辑中草稿 → 确认弹窗；确认 → 提交页码/版本；取消 → 回滚到提交前）
 *   4. 竞态防护：请求序号 + AbortController；isActive 守卫防止旧页响应
 *      覆盖用户已切换到的其他数据源的结果
 *
 * @module hooks/useDatasetClipPager
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchDatasetClips, fetchDatasetVersions } from '../services/api'
import { showToast } from '../components/ui/Toast'
import type { ClipQueueItem, DatasetClipPage, DatasetClipStatus, DatasetVersion } from '../types'
import { displayNameOf, normalizeClipRoot, type ApplyExternalItems } from './useClipQueue'

interface UseDatasetClipPagerOptions {
  /** 数据集编号（空 = 禁用，不发请求） */
  datasetNo: string
  /** 数据集版本号（入口初始版本；空 = 禁用，不发请求） */
  versionNo: string
  /** 数据集 ID（空 = 无版本下拉，保持旧行为直接拉 clips） */
  datasetId: string
  /** 增/全初始值（入口 URL added_only；缺省 true = 增，与旧固定行为一致） */
  addedOnly?: boolean
  /** 当前队列是否仍归 Dataset 所有（用户切走数据源后丢弃旧页响应） */
  isActive: () => boolean
  /** 外部入队（useClipQueue.applyExternal） */
  applyExternal: ApplyExternalItems
}

interface UseDatasetClipPagerResult {
  page: number
  hasPrev: boolean
  hasNext: boolean
  loading: boolean
  gotoPrevPage: () => void
  gotoNextPage: () => void
  /** 版本列表（null = 无 datasetId，版本下拉不可用；[] = 空版本态） */
  versions: DatasetVersion[] | null
  /** 版本列表请求是否在途 */
  versionsLoading: boolean
  /** 当前生效版本（提交制：版本切换实际应用后才更新） */
  selectedVersion: string
  /** 切换版本（重置分页到新版本第 0 页；草稿确认由队列层处理） */
  switchVersion: (versionNo: string) => void
  /** 当前生效状态过滤（提交制；'' = 全部，请求不携带 status） */
  status: DatasetClipStatus | ''
  /** 当前生效增/全（提交制；true = 增，false = 全） */
  addedOnly: boolean
  /** 切换状态过滤（重置分页到新条件第 0 页；保留当前版本/增全） */
  switchStatus: (status: DatasetClipStatus | '') => void
  /** 切换增/全（重置分页到新条件第 0 页；保留当前版本/状态） */
  switchAddedOnly: (addedOnly: boolean) => void
  /** 状态修改成功后按 itemId 补丁页缓存/已提交页（不重查、不重置游标/页码） */
  patchCachedItemStatus: (itemId: number, status: DatasetClipStatus) => void
}

/** 查询条件切换补丁（缺省字段 = 保留当前提交值；版本/状态/增全条件正交） */
interface QueryPatch {
  versionNo?: string
  status?: DatasetClipStatus | ''
  addedOnly?: boolean
}

/** 页结果 → 队列条目（过滤空 bosUrl + clipRoot 去重） */
function buildQueueItems(result: DatasetClipPage): ClipQueueItem[] {
  const items: ClipQueueItem[] = []
  for (const it of result.list) {
    // bosUrl 为空 = 不可用：过滤掉（与 PingCode 的 clipPath 判定一致）
    if (!it.bosUrl) continue
    const root = normalizeClipRoot(it.bosUrl)
    if (items.some((x) => x.clipRoot === root)) continue
    items.push({
      clipRoot: root,
      displayName: it.itemNo || displayNameOf(root),
      clipNo: it.itemNo || undefined,
      // PingCode 编号（API pingCode 字段）：与 PingCode 入口 sourceRefId 语义一致，供头部徽标展示
      sourceRefId: it.pingCode || undefined,
      // Dataset 条目 ID / 状态：状态补丁匹配键 + header checkbox 受控值
      itemId: it.itemId,
      // Clip ID（dm_clip 主键）：update-status 的 clipId 入参
      clipId: it.clipId ?? undefined,
      itemStatus: it.itemStatus ?? undefined,
    })
  }
  return items
}

/** 页结果状态补丁（纯函数）：命中 itemId 且状态不同才替换条目；无变化返回原对象 */
function patchPageItemStatus(
  result: DatasetClipPage,
  itemId: number,
  status: DatasetClipStatus,
): DatasetClipPage {
  let changed = false
  const list = result.list.map((it) => {
    if (it.itemId !== itemId || it.itemStatus === status) return it
    changed = true
    return { ...it, itemStatus: status }
  })
  return changed ? { ...result, list } : result
}

export function useDatasetClipPager({
  datasetNo,
  versionNo,
  datasetId,
  addedOnly: initialAddedOnly = true,
  isActive,
  applyExternal,
}: UseDatasetClipPagerOptions): UseDatasetClipPagerResult {
  const enabled = datasetNo !== '' && versionNo !== ''
  const versionsEnabled = enabled && datasetId !== ''

  const [page, setPage] = useState(0)
  const [loading, setLoading] = useState(false)
  const [committed, setCommitted] = useState<DatasetClipPage | null>(null)
  /** 当前生效版本（提交制）：初始 = 入口 versionNo（原样）；版本切换实际应用后才更新 */
  const [selectedVersion, setSelectedVersion] = useState(versionNo)
  /** 当前生效状态过滤（提交制）：'' = 全部（不传 status）；切换实际应用后才更新 */
  const [status, setStatus] = useState<DatasetClipStatus | ''>('')
  /** 当前生效增/全（提交制）：true = 增，false = 全；初始 = 入口 added_only（缺省 true，与旧固定行为一致） */
  const [addedOnly, setAddedOnly] = useState(initialAddedOnly)

  // ===== 版本列表 =====
  const [versionList, setVersionList] = useState<DatasetVersion[]>([])
  const [versionsLoading, setVersionsLoading] = useState(false)
  /** 版本列表请求状态：idle=未请求 loading=在途 loaded=非空 empty=空列表 error=失败 */
  const [versionsStatus, setVersionsStatus] = useState<'idle' | 'loading' | 'loaded' | 'empty' | 'error'>('idle')
  const versionsSeqRef = useRef(0)
  const versionsControllerRef = useRef<AbortController | null>(null)

  // ===== 分页状态（仅同一查询条件内有效；任一条件切换确认后重置）=====
  /** 各页请求游标表：page 0 = null；page N 游标在 page N-1 响应的 nextCursor 中发现 */
  const cursorStackRef = useRef<(number | null)[]>([null])
  /** 已访问页结果缓存：回退页零请求命中 */
  const pageCacheRef = useRef(new Map<number, DatasetClipPage>())
  /** 请求序号（竞态防护）：每次请求自增；响应回来时序号不匹配 = 已被更新的请求取代，丢弃 */
  const seqRef = useRef(0)
  /** 在途请求控制器：翻页/切换版本/重新获取时中断旧请求 */
  const controllerRef = useRef<AbortController | null>(null)
  /**
   * 待提交状态（null = 无）：
   * - -1 = 版本切换请求在途（哨兵：提交前阻断翻页与再次切换）
   * - >=0 = 页结果已回、等待 applyExternal 确认
   */
  const pendingPageRef = useRef<number | null>(null)

  // isActive/applyExternal 的 ref 镜像：保持回调稳定，不随 ViewerPage 重渲染变化
  // （effect 内更新，避免渲染期写 ref；声明在使用方 effect 之前，保证同批提交先执行）
  const isActiveRef = useRef(isActive)
  const applyExternalRef = useRef(applyExternal)
  useEffect(() => {
    isActiveRef.current = isActive
    applyExternalRef.current = applyExternal
  })

  // ===== 版本列表拉取（每个 datasetId 一次；StrictMode 重挂载经 abort 补发）=====
  useEffect(() => {
    if (!versionsEnabled || versionsStatus !== 'idle' || !isActiveRef.current()) return
    const seq = ++versionsSeqRef.current
    versionsControllerRef.current?.abort()
    const controller = new AbortController()
    versionsControllerRef.current = controller
    setVersionsLoading(true)
    setVersionsStatus('loading')
    fetchDatasetVersions(datasetId, controller.signal)
      .then((list) => {
        if (seq !== versionsSeqRef.current || !isActiveRef.current()) return
        const vs = Array.isArray(list) ? list : []
        setVersionList(vs)
        if (vs.length === 0) {
          // 版本列表为空 → 不查询 clips（versionNo 必填），toast 提示
          setVersionsStatus('empty')
          showToast('数据集版本为空，无clip数据', 6000)
        } else {
          setVersionsStatus('loaded')
        }
      })
      .catch((err) => {
        if (seq !== versionsSeqRef.current) return
        if (err instanceof DOMException && err.name === 'AbortError') return
        setVersionsStatus('error')
        showToast(`Dataset 版本查询失败：${err instanceof Error ? err.message : '未知错误'}`, 6000)
      })
      .finally(() => {
        if (seq === versionsSeqRef.current) setVersionsLoading(false)
      })
  }, [versionsEnabled, datasetId, versionsStatus])

  /** 提交翻页结果（确认后才写入页码；取消停留原页） */
  const commitPage = useCallback((target: number, result: DatasetClipPage) => {
    const items = buildQueueItems(result)
    if (items.length === 0) {
      showToast('该数据集页暂无可用 clip')
      return
    }
    pendingPageRef.current = target
    applyExternalRef.current(items, 'dataset', `第 ${target + 1} 页（${items.length} 个 clip）`, (applied) => {
      pendingPageRef.current = null
      if (applied) {
        setPage(target)
        setCommitted(result)
      }
    })
  }, [])

  /** 提交查询条件切换结果（确认后才写入新条件 + 重置分页状态；取消停留原条件/原页） */
  const commitQuerySwitch = useCallback(
    (patch: QueryPatch, result: DatasetClipPage) => {
      const items = buildQueueItems(result)
      if (items.length === 0) {
        pendingPageRef.current = null
        showToast(
          patch.versionNo !== undefined
            ? `版本 ${patch.versionNo} 暂无可用 clip`
            : '当前筛选条件下暂无可用 clip',
        )
        return
      }
      const version = patch.versionNo ?? selectedVersion
      pendingPageRef.current = 0
      applyExternalRef.current(items, 'dataset', `${version} 第 1 页（${items.length} 个 clip）`, (applied) => {
        pendingPageRef.current = null
        if (applied) {
          // 条件切换生效：分页状态重置为新条件第 0 页（游标/页缓存仅同一查询条件内有效）
          cursorStackRef.current = [null]
          pageCacheRef.current.clear()
          pageCacheRef.current.set(0, result)
          if (result.nextCursor != null) cursorStackRef.current[1] = result.nextCursor
          setPage(0)
          setCommitted(result)
          if (patch.versionNo !== undefined) setSelectedVersion(patch.versionNo)
          if (patch.status !== undefined) setStatus(patch.status)
          if (patch.addedOnly !== undefined) setAddedOnly(patch.addedOnly)
        }
      })
    },
    [selectedVersion],
  )

  const gotoPage = useCallback(
    (target: number) => {
      if (!enabled || target < 0 || pendingPageRef.current !== null) return
      const cached = pageCacheRef.current.get(target)
      if (cached) {
        commitPage(target, cached)
        return
      }
      if (target > cursorStackRef.current.length) return // 游标尚未发现
      const cursor = cursorStackRef.current[target]
      if (cursor === undefined) return
      // 中断在途请求（快速连点翻页）：seq 使旧响应作废
      controllerRef.current?.abort()
      const seq = ++seqRef.current
      const controller = new AbortController()
      controllerRef.current = controller
      setLoading(true)
      fetchDatasetClips(datasetNo, selectedVersion, {
        cursor: cursor ?? undefined,
        addedOnly,
        status,
        signal: controller.signal,
      })
        .then((result) => {
          if (seq !== seqRef.current || !isActiveRef.current()) return
          pageCacheRef.current.set(target, result)
          if (result.nextCursor != null) cursorStackRef.current[target + 1] = result.nextCursor
          commitPage(target, result)
        })
        .catch((err) => {
          if (seq !== seqRef.current) return
          if (err instanceof DOMException && err.name === 'AbortError') return
          showToast(`Dataset clip 查询失败：${err instanceof Error ? err.message : '未知错误'}`, 6000)
        })
        .finally(() => {
          if (seq === seqRef.current) setLoading(false)
        })
    },
    [enabled, datasetNo, selectedVersion, status, addedOnly, commitPage],
  )

  /**
   * 统一查询条件切换（版本/状态/增全正交：patch 缺省字段保留当前提交值）。
   * 任一条件变化 → 中断在途请求 → 以新条件恒拉第 0 页 → 确认后替换队列并重置游标/页缓存；
   * 取消确认则停留原条件/原页，分页状态不受影响。
   * versionNo 严格相等比较（大小写敏感，禁止改动任何值）。
   */
  const switchQuery = useCallback(
    (patch: QueryPatch) => {
      // 草稿确认中 / 条件切换在途：禁止再次触发
      if (!enabled || pendingPageRef.current !== null) return
      const nextVersion = patch.versionNo ?? selectedVersion
      const nextStatus = patch.status ?? status
      const nextAddedOnly = patch.addedOnly ?? addedOnly
      // 条件无变化：不重复查询
      if (nextVersion === selectedVersion && nextStatus === status && nextAddedOnly === addedOnly) return
      // 中断在途分页请求（seq 使旧响应作废）
      controllerRef.current?.abort()
      const seq = ++seqRef.current
      const controller = new AbortController()
      controllerRef.current = controller
      pendingPageRef.current = -1 // 在途哨兵：提交前阻断翻页与再次切换
      setLoading(true)
      fetchDatasetClips(datasetNo, nextVersion, {
        addedOnly: nextAddedOnly,
        status: nextStatus,
        signal: controller.signal,
      })
        .then((result) => {
          if (seq !== seqRef.current) return // 被更新的请求取代：pending 状态由新请求管理
          if (!isActiveRef.current()) {
            pendingPageRef.current = null
            return
          }
          commitQuerySwitch(patch, result)
        })
        .catch((err) => {
          if (seq !== seqRef.current) return
          pendingPageRef.current = null
          if (err instanceof DOMException && err.name === 'AbortError') return
          showToast(`Dataset clip 查询失败：${err instanceof Error ? err.message : '未知错误'}`, 6000)
        })
        .finally(() => {
          if (seq === seqRef.current) setLoading(false)
        })
    },
    [enabled, datasetNo, selectedVersion, status, addedOnly, commitQuerySwitch],
  )

  /** 切换版本（对外签名不变；保留当前 status/addedOnly） */
  const switchVersion = useCallback((target: string) => switchQuery({ versionNo: target }), [switchQuery])
  /** 切换状态过滤（'' = 全部；保留当前版本/增全） */
  const switchStatus = useCallback(
    (target: DatasetClipStatus | '') => switchQuery({ status: target }),
    [switchQuery],
  )
  /** 切换增/全（true = 增，false = 全；保留当前版本/状态） */
  const switchAddedOnly = useCallback((target: boolean) => switchQuery({ addedOnly: target }), [switchQuery])

  // 入口自动拉第 0 页：以"尚未提交过任何页"守卫。不能用一次性标志（StrictMode 模拟卸载会
  // abort 请求，标志会导致首页永远加载不出）；状态守卫 + abort 补发是安全的。
  // 有 datasetId 时需等版本列表加载成功：版本为空则不查 clips（versionNo 必填）。
  useEffect(() => {
    if (!enabled || committed !== null || !isActiveRef.current()) return
    if (versionsEnabled && versionsStatus !== 'loaded') return
    gotoPage(0)
  }, [enabled, versionsEnabled, versionsStatus, committed, gotoPage])

  // 卸载时中断在途请求（含版本列表请求）
  useEffect(() => {
    return () => {
      controllerRef.current?.abort()
      versionsControllerRef.current?.abort()
    }
  }, [])

  const hasPrev = page > 0
  const hasNext = committed != null && committed.nextCursor != null

  const gotoPrevPage = useCallback(() => gotoPage(page - 1), [gotoPage, page])
  const gotoNextPage = useCallback(() => gotoPage(page + 1), [gotoPage, page])

  /**
   * 状态修改成功后同步页缓存与已提交页（按 itemId 补丁）。
   * 回退页零请求命中时状态也是新的；不触碰 cursorStack/page/nextCursor，分页进度完全保留。
   */
  const patchCachedItemStatus = useCallback((itemId: number, status: DatasetClipStatus) => {
    for (const [p, cached] of pageCacheRef.current.entries()) {
      const patched = patchPageItemStatus(cached, itemId, status)
      if (patched !== cached) pageCacheRef.current.set(p, patched)
    }
    setCommitted((prev) => (prev ? patchPageItemStatus(prev, itemId, status) : prev))
  }, [])

  return {
    page,
    hasPrev,
    hasNext,
    loading,
    gotoPrevPage,
    gotoNextPage,
    versions: versionsEnabled ? versionList : null,
    versionsLoading,
    selectedVersion,
    switchVersion,
    status,
    addedOnly,
    switchStatus,
    switchAddedOnly,
    patchCachedItemStatus,
  }
}
