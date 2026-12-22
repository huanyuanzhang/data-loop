/**
 * useTaggingPlanPager - 打标计划列表分页（打标面板一级视图）
 *
 * 职责：
 *   1. 分页拉取 GET /admin-api/collection/tagging/plan/page
 *      （固定 planStatus=2、pageSize=20）：
 *      - pageCache：已访问页结果缓存，回退翻页命中缓存零请求
 *      - refresh：清空全部页缓存并回第 1 页（手动刷新防脏数据）
 *   2. 竞态防护：请求序号 + AbortController（快速翻页仅保留最后一次结果）
 *   3. 懒加载：仅当 active（打标面板可见）时发起请求
 *
 * @module hooks/useTaggingPlanPager
 */

import { useCallback, useEffect, useRef, useState } from 'react'

import type { TaggingPlanPage, TaggingPlanRow } from '../services/tagPanelApi'
import { PLAN_PAGE_SIZE, fetchTaggingPlans } from '../services/tagPanelApi'

export interface TaggingPlanPagerApi {
  /** 当前页码（1-based） */
  pageNo: number
  /** 当前页计划行 */
  plans: TaggingPlanRow[]
  /** 总条数（最近一次响应） */
  total: number
  /** 总页数（至少 1） */
  pageCount: number
  /** 翻页请求在途 */
  loading: boolean
  /** 当前页加载失败信息（空 = 无错误） */
  error: string
  gotoPage: (pageNo: number) => void
  /** 刷新：清空全部页缓存并回第 1 页 */
  refresh: () => void
}

export function useTaggingPlanPager(active: boolean): TaggingPlanPagerApi {
  const [pageNo, setPageNo] = useState(1)
  const [page, setPage] = useState<TaggingPlanPage | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  // 已访问页结果缓存（回退翻页零请求；刷新时整体清空）
  const cacheRef = useRef<Map<number, TaggingPlanPage>>(new Map())
  // 竞态防护：请求序号 + 在途请求的 AbortController
  const seqRef = useRef(0)
  const controllerRef = useRef<AbortController | null>(null)

  const loadPage = useCallback((target: number, force = false) => {
    if (target < 1) return
    const cached = cacheRef.current.get(target)
    if (cached && !force) {
      setPageNo(target)
      setPage(cached)
      setError('')
      return
    }
    const seq = ++seqRef.current
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setPageNo(target)
    setLoading(true)
    setError('')
    fetchTaggingPlans(target, controller.signal)
      .then((result) => {
        if (seq !== seqRef.current) return
        cacheRef.current.set(target, result)
        setPage(result)
      })
      .catch((err) => {
        if (seq !== seqRef.current) return
        if (err instanceof DOMException && err.name === 'AbortError') return
        setError(err instanceof Error ? err.message : '未知错误')
      })
      .finally(() => {
        if (seq === seqRef.current) setLoading(false)
      })
  }, [])

  // 懒加载：面板可见且当前页未缓存时拉取。
  // 已访问页（含子页签切走再切回）命中缓存零请求；失败页重新进入自动重试
  useEffect(() => {
    if (active) loadPage(pageNo)
  }, [active, pageNo, loadPage])

  // 卸载中断在途请求
  useEffect(() => {
    return () => {
      controllerRef.current?.abort()
    }
  }, [])

  const refresh = useCallback(() => {
    cacheRef.current.clear()
    setPage(null)
    loadPage(1, true)
  }, [loadPage])

  const total = page?.total ?? 0
  const pageCount = Math.max(1, Math.ceil(total / PLAN_PAGE_SIZE))

  return {
    pageNo,
    plans: page?.list ?? [],
    total,
    pageCount,
    loading,
    error,
    gotoPage: loadPage,
    refresh,
  }
}
