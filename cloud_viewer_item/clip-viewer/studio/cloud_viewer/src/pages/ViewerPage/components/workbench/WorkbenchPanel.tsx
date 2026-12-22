/**
 * WorkbenchPanel - 标签与标注工作台
 *
 * 右栏容器，双 Tab 结构：
 *   - 标签 Tab：打标面板（两级钻取：计划列表 → 计划标签）
 *               + 已打标签（表格审核）+ 打标记录（草稿 + 已入库记录）
 *   - 标注 Tab：标注草稿（勾选提交）+ 标注结果（查看修正）
 *
 * 联动：annotation.active 变化时自动切到标注 Tab + 对应 SubTab。
 *
 * 打标面板：
 *   一级 = 进行中的打标计划分页列表（每页固定 20，已访问页缓存，刷新清缓存回第 1 页）；
 *   二级 = 选中计划的标签卡片（详情按 (categoryCode, tagCode) 分组复用折叠卡片；
 *          详情按计划内存缓存，一级刷新时清空缓存、再次进入重新拉取），
 *          点击 chip 起帧/止帧产生打标任务；止帧完成 → 转为「草稿」（仅存前端），
 *          在「打标记录」面板批量保存才入库。
 *          存在进行中任务时，返回/切计划弹确认丢弃；切换 clip 弹确认丢弃任务与草稿。
 *
 * 「已打标签」内容区头部刷新按钮：按当前 clipNo 拉取标签摘要
 * （fetchClipTagSummary），结果渲染为标签表格（TagSummaryList）；
 * 刷新同时重拉标签树（反馈下拉可选值）与在途待确认记录（视觉状态重建）。
 * 「已打标签」反馈（修改值 / 删除标签）按摘要行组键 + 选定区间产生/覆盖草稿，
 * 与打标面板草稿一起在「打标记录」保存草稿时入库。
 *
 * 打标记录待确认行支持单条「确认」与头部「确认全部」（均带提示框）：
 * 确认写回结果表并置记录已生效；全部确认先拉该 clip 全量待确认 id，
 * 逐条独立事务，完成后弹批量结果提示框；成功后刷新列表 + 在途 + 摘要。
 *
 * @module pages/ViewerPage/components/workbench/WorkbenchPanel
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { AnnotationApi } from '../../../../types/annotation'
import type { FrameInfo } from '../../../../types'
import type {
  ClipTagSummaryGroup,
  ClipTagSummaryResponse,
  ClipTagSummarySegment,
} from '../../../../services/clipTagSummaryApi'
import type { TagMeta } from '../../../../services/tagTreeApi'
import type {
  TaggingPlanRow,
  TagPanelButton,
  TagPanelCard,
} from '../../../../services/tagPanelApi'
import type { TagModifyRecord, TagModifyConfirmFailure } from '../../../../services/tagModifyApi'
import type { TaggingGuardApi } from '../../../../hooks/useTaggingTasks'
import { fetchClipTagSummary, summaryGroupKey } from '../../../../services/clipTagSummaryApi'
import { fetchPublishedTagTree, flattenTagTree } from '../../../../services/tagTreeApi'
import { fetchTaggingPlanDetail } from '../../../../services/tagPanelApi'
import {
  fetchTagModifyPage,
  confirmTagModify,
  confirmTagModifyBatch,
} from '../../../../services/tagModifyApi'
import { showToast } from '../../../../components/ui/Toast'
import { useTaggingPlanPager } from '../../../../hooks/useTaggingPlanPager'
import { useTaggingTasks } from '../../../../hooks/useTaggingTasks'
import { useTagDrafts } from '../../../../hooks/useTagDrafts'

import TagPanelContent from './TagPanelContent'
import type { TagPanelPendingAction } from './TagPanelContent'
import TagSummaryList from './TagSummaryList'
import TagModifyList from './TagModifyList'
import TagModifyConfirmDialog, {
  TagModifyBatchResultDialog,
} from './components/TagModifyConfirmDialog'
import type { TagModifyConfirmRequest } from './components/TagModifyConfirmDialog'
import DraftListContent from './DraftListContent'
import ResultListContent from './ResultListContent'

interface WorkbenchPanelProps {
  annotation: AnnotationApi
  currentFrame: number
  totalFrames: number
  onSeek: (frame: number) => void
  /** 当前展示的 clip 编号（路径输入入口为空 → 刷新按钮禁用） */
  clipNo?: string
  /** 当前 clip 帧索引（纳秒时间戳 → 帧号反查用） */
  frames: FrameInfo[]
  /** 1-based 显示帧号 → 纳秒时间戳字符串（打标任务草稿时间戳） */
  getFrameTimestampNs: (frame1: number) => string
  /** 注册打标守卫（进行中任务 + 草稿；供切换 clip 拦截确认；卸载时置空） */
  onRegisterTagGuard: (guard: TaggingGuardApi | null) => void
  /** 暂停播放（当前帧模式打开反馈时调用，避免行随帧变化卸载；playback.pause 引用稳定） */
  onPausePlayback?: () => void
}

type Tab = 'tag' | 'quick'
type TagSubTab = 'panel' | 'list' | 'records'
type QuickSubTab = 'draft' | 'result'

/** 「打标记录」已保存列表每页条数（固定） */
const RECORDS_PAGE_SIZE = 20

function WorkbenchPanel({
  annotation,
  currentFrame,
  onSeek,
  clipNo,
  frames,
  getFrameTimestampNs,
  onRegisterTagGuard,
  onPausePlayback,
}: WorkbenchPanelProps) {
  const [activeTab, setActiveTab] = useState<Tab>('quick')
  const [tagSubTab, setTagSubTab] = useState<TagSubTab>('panel')
  const [quickSubTab, setQuickSubTab] = useState<QuickSubTab>('draft')
  /** 标签摘要拉取中（刷新按钮 loading 态） */
  const [tagRefreshing, setTagRefreshing] = useState(false)
  /** 标签摘要数据（已打标签表格渲染；切换 clip 时清空） */
  const [tagSummary, setTagSummary] = useState<ClipTagSummaryResponse | null>(null)
  /** 标签元信息（反馈下拉可选值；标签树拉取失败降级为空 Map → 反馈仅可删除） */
  const [tagTreeMap, setTagTreeMap] = useState<Map<string, TagMeta>>(new Map())
  /** 在途待确认的修改/删除记录（草稿保存入库后重建已打标签视觉状态） */
  const [inflightRecords, setInflightRecords] = useState<TagModifyRecord[]>([])

  // 标签摘要请求的竞态防护：连续请求仅保留最后一次结果
  const tagRefreshSeqRef = useRef(0)
  // 在途请求的 AbortController：新请求发起时中断旧请求（快速切 clip 场景）
  const tagAbortRef = useRef<AbortController | null>(null)
  // 记录上一次拉取的 clip：切换后清空旧摘要，避免串数据
  const tagSummaryClipRef = useRef<string | undefined>(undefined)
  // 已自动拉取的 clip 标记（每个 clip 一次「首次进入」自动拉取）
  const tagAutoFetchedClipRef = useRef<string | undefined>(undefined)
  // 标签树：会话级仅首次进入标签 Tab 拉取一次（之后仅「已打标签」刷新按钮重拉）
  const tagTreeFetchedRef = useRef(false)
  // 标签树请求在途中断
  const tagTreeAbortRef = useRef<AbortController | null>(null)
  // 在途记录请求的竞态防护与在途中断
  const inflightSeqRef = useRef(0)
  const inflightAbortRef = useRef<AbortController | null>(null)

  // 标签/标注记录的帧号为 1-based 显示帧号（从第 1 帧开始），
  // 列表跳转时转换为播放器的 0-based 索引。
  // onSeek（ViewerPage handleSeek）依赖每次渲染新建的 playback/framePlayer 对象，
  // 引用不稳定会击穿下游 memo；用 latest-ref 固定回调引用，使表格 memo 生效。
  const onSeekRef = useRef(onSeek)
  onSeekRef.current = onSeek
  const seekDisplayFrame = useCallback((frame1: number) => {
    onSeekRef.current(Math.max(0, frame1 - 1))
  }, [])

  // ── 「已打标签」范围切换（全部/当前帧）──────────────────
  // scope 上提到常驻容器：TagSummaryList 随子页签卸载，状态需跨页签保持。
  const [tagScope, setTagScope] = useState<'all' | 'frame'>('all')

  // 当前帧适用集合的签名门控：播放时 currentFrame 每 ~100ms 变化，但适用
  // 集合仅在跨越 segment 边界时改变。每帧廉价计算签名，仅签名（或数据）变化
  // 时更新 gatedFrame，使下传表格的帧号成为「慢变量」，两次边界之间 memo 生效，
  // 表格不随播放重渲染。无区间组恒显，不参与签名；有区间组不分级别均参与。
  const summaryGroups = tagSummary?.groups
  const frameNo = currentFrame + 1
  const frameSig = useMemo(() => {
    if (!summaryGroups) return ''
    let sig = ''
    for (let i = 0; i < summaryGroups.length; i++) {
      const g = summaryGroups[i]
      if (!g.segments?.length) continue
      if (g.segments?.some((s) => s.firstFrameNo <= frameNo && frameNo <= s.lastFrameNo)) {
        sig += i + ','
      }
    }
    return sig
  }, [summaryGroups, frameNo])
  const [frameGate, setFrameGate] = useState({ groups: summaryGroups, sig: frameSig, frameNo })
  if (frameGate.groups !== summaryGroups || frameGate.sig !== frameSig) {
    setFrameGate({ groups: summaryGroups, sig: frameSig, frameNo })
  }

  // 切换 clip（clipNo 变化）→ 清空旧标签摘要，避免串数据
  useEffect(() => {
    if (clipNo !== tagSummaryClipRef.current) {
      tagSummaryClipRef.current = clipNo
      setTagSummary(null)
    }
  }, [clipNo])

  /** 拉取已发布标签树（反馈下拉可选值）；失败降级为空 Map（反馈仅可删除） */
  const loadTagTree = useCallback(async () => {
    tagTreeAbortRef.current?.abort()
    const controller = new AbortController()
    tagTreeAbortRef.current = controller
    try {
      const data = await fetchPublishedTagTree(controller.signal)
      setTagTreeMap(flattenTagTree(data.tree))
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
      setTagTreeMap(new Map())
      showToast(
        `标签树拉取失败：${err instanceof Error ? err.message : '未知错误'}（反馈仅可删除标签）`,
        6000,
      )
    }
  }, [])

  // 标签树：会话内首次进入标签 Tab 拉取一次；之后仅「已打标签」刷新按钮重拉
  useEffect(() => {
    if (activeTab !== 'tag' || tagTreeFetchedRef.current) return
    tagTreeFetchedRef.current = true
    void loadTagTree()
  }, [activeTab, loadTagTree])

  /** 拉取在途待确认的修改/删除记录（草稿保存入库后重建已打标签视觉状态） */
  const loadInflightRecords = useCallback(async () => {
    if (!clipNo) return
    const seq = ++inflightSeqRef.current
    inflightAbortRef.current?.abort()
    const controller = new AbortController()
    inflightAbortRef.current = controller
    try {
      const data = await fetchTagModifyPage(
        { clipNo, recordStatus: 1, pageNo: 1, pageSize: 100 },
        controller.signal,
      )
      if (seq !== inflightSeqRef.current) return
      setInflightRecords(
        data.list.filter((r) => r.operationType === 2 || r.operationType === 3),
      )
    } catch (err) {
      if (seq !== inflightSeqRef.current) return
      if (err instanceof DOMException && err.name === 'AbortError') return
      setInflightRecords([])
    }
  }, [clipNo])

  /**
   * 拉取标签摘要（刷新按钮与「首次进入自动拉取」共用）。
   * 发起新请求时中断在途旧请求（快速切换 clip 场景仅保留最后一次结果）。
   * 刷新同时重拉标签树（反馈下拉可选值）与在途记录（视觉状态重建）。
   */
  const handleRefreshTags = useCallback(async () => {
    if (!clipNo) return
    void loadTagTree()
    const seq = ++tagRefreshSeqRef.current
    tagAbortRef.current?.abort()
    const controller = new AbortController()
    tagAbortRef.current = controller
    setTagRefreshing(true)
    try {
      const data = await fetchClipTagSummary(clipNo, controller.signal)
      if (seq !== tagRefreshSeqRef.current) return
      setTagSummary(data)
      void loadInflightRecords()
      // 成功不弹 toast（loading 态已足够明确）；仅结果被截断（非全量）时提醒
      if (data.truncated) {
        showToast('标签摘要已拉取（结果被截断，非全量）', 4000, 'info')
      }
    } catch (err) {
      if (seq !== tagRefreshSeqRef.current) return
      if (err instanceof DOMException && err.name === 'AbortError') return
      showToast(
        `标签摘要拉取失败：${err instanceof Error ? err.message : '未知错误'}`,
        6000,
      )
    } finally {
      if (seq === tagRefreshSeqRef.current) setTagRefreshing(false)
    }
  }, [clipNo, loadTagTree, loadInflightRecords])

  // 「首次进入已打标签」自动拉取：每个 clip 仅自动拉一次。
  // 覆盖两种场景：① 用户第一次点「已打标签」页签；
  // ② 已停留在该页签时切换 clip（视为对新 clip 的首次进入）。
  // 之后仅能通过刷新按钮手动拉取。
  useEffect(() => {
    if (!clipNo || tagSubTab !== 'list') return
    if (tagAutoFetchedClipRef.current === clipNo) return
    tagAutoFetchedClipRef.current = clipNo
    void handleRefreshTags()
  }, [clipNo, tagSubTab, handleRefreshTags])

  // ── 打标面板：两级钻取 ──────────────────────────────────
  // 一级：计划分页（懒加载：仅面板子页签可见时请求；已访问页缓存零请求）
  const panelActive = activeTab === 'tag' && tagSubTab === 'panel'
  const planPager = useTaggingPlanPager(panelActive)

  // 二级：当前选中计划（null = 一级视图）
  const [selectedPlan, setSelectedPlan] = useState<TaggingPlanRow | null>(null)
  // 进行中任务/未保存草稿的拦截确认（返回 / 切换计划）
  const [pendingAction, setPendingAction] = useState<TagPanelPendingAction | null>(null)

  // 打标任务状态机
  const tagging = useTaggingTasks()
  // 打标草稿（止帧完成产生；保存草稿才入库）
  const draftsApi = useTagDrafts(clipNo)

  // 切换 clip → 丢弃全部打标任务与草稿（任务帧号/草稿均绑定旧 clip；
  // 有拦截确认的切换路径在确认时已丢弃，此处为兜底幂等清理）
  useEffect(() => {
    tagging.clearAll()
    draftsApi.clearAll()
  }, [clipNo, tagging.clearAll, draftsApi.clearAll])

  // 计划详情缓存（键 = 计划 id；内存缓存，会话内有效）
  const [detailCache, setDetailCache] = useState(() => new Map<number, TagPanelCard[]>())
  // 详情请求的竞态防护与在途中断
  const detailSeqRef = useRef(0)
  const detailAbortRef = useRef<AbortController | null>(null)
  // 详情拉取失败信息（计划 id 匹配时才展示）
  const [detailError, setDetailError] = useState<{ id: number; message: string } | null>(null)
  // 失败重试触发器（递增即重新发起当前计划的详情请求）
  const [detailNonce, setDetailNonce] = useState(0)

  const selectedPlanId = selectedPlan?.id

  // 选中计划变化（或重试）→ 拉取详情（每个计划一次，失败不自动重试）
  useEffect(() => {
    if (selectedPlanId == null) return
    if (detailCache.has(selectedPlanId)) return
    const seq = ++detailSeqRef.current
    detailAbortRef.current?.abort()
    const controller = new AbortController()
    detailAbortRef.current = controller
    void fetchTaggingPlanDetail(selectedPlanId, controller.signal)
      .then((model) => {
        if (seq !== detailSeqRef.current) return
        setDetailError(null)
        setDetailCache((prev) => new Map(prev).set(selectedPlanId, model.cards))
      })
      .catch((err) => {
        if (seq !== detailSeqRef.current) return
        if (err instanceof DOMException && err.name === 'AbortError') return
        setDetailError({
          id: selectedPlanId,
          message: err instanceof Error ? err.message : '未知错误',
        })
      })
  }, [selectedPlanId, detailCache, detailNonce])

  // 卸载中断详情在途请求
  useEffect(() => {
    return () => {
      detailAbortRef.current?.abort()
    }
  }, [])

  // 详情视图由缓存/错误派生：命中缓存 → 展示；失败 → 错误；其余 → loading
  const detailView = useMemo(() => {
    if (!selectedPlan) return null
    const cached = detailCache.get(selectedPlan.id)
    if (cached) return { cards: cached, loading: false, error: '' }
    if (detailError?.id === selectedPlan.id) {
      return { cards: [] as TagPanelCard[], loading: false, error: detailError.message }
    }
    return { cards: [] as TagPanelCard[], loading: true, error: '' }
  }, [selectedPlan, detailCache, detailError])

  /** 返回计划列表（有进行中任务先弹确认；草稿为 clip 级数据存于「打标记录」，返回不丢失） */
  const handleBack = useCallback(() => {
    if (tagging.hasRunning) {
      setPendingAction('back')
      return
    }
    tagging.clearAll()
    setSelectedPlan(null)
  }, [tagging.hasRunning, tagging.clearAll])

  /** 进入计划详情（有进行中任务先弹确认；草稿不随计划切换丢失） */
  const handleOpenPlan = useCallback(
    (plan: TaggingPlanRow) => {
      if (tagging.hasRunning) {
        setPendingAction(plan)
        return
      }
      tagging.clearAll()
      setSelectedPlan(plan)
    },
    [tagging.hasRunning, tagging.clearAll],
  )

  /** 确认拦截操作：丢弃进行中任务并继续（草稿保留） */
  const handleConfirmPending = useCallback(() => {
    const action = pendingAction
    setPendingAction(null)
    tagging.clearAll()
    if (action === 'back') setSelectedPlan(null)
    else if (action) setSelectedPlan(action)
  }, [pendingAction, tagging.clearAll])

  const handleCancelPending = useCallback(() => setPendingAction(null), [])

  /** 详情加载失败重试 */
  const handleRetryDetail = useCallback(() => setDetailNonce((n) => n + 1), [])

  /** 打标面板刷新：清空计划详情缓存与残留错误态，再刷新计划列表 */
  const refreshPlans = planPager.refresh
  const handlePanelRefresh = useCallback(() => {
    setDetailCache(new Map())
    setDetailError(null)
    // 作废在途详情请求，避免刷新前的旧响应回写已清空的缓存
    detailSeqRef.current += 1
    refreshPlans()
  }, [refreshPlans])

  /** 返回/切计划拦截的丢弃项：仅进行中任务（起帧） */
  const panelDiscardItems = useMemo(
    () =>
      tagging.runningTasks.map((t) => ({
        name: `${t.tagName}·${t.tagValue}`,
        frameInfo: `起帧 F${t.startFrame}（进行中）`,
      })),
    [tagging.runningTasks],
  )

  /** 切换 clip 守卫的丢弃项：进行中任务 + 未保存草稿（草稿绑定旧 clip，切换即丢弃） */
  const discardItems = useMemo(() => {
    const items = [...panelDiscardItems]
    for (const d of draftsApi.drafts) {
      items.push({
        name: `${d.tagName}·${d.tagValue}`,
        frameInfo: `F${d.startFrame} ~ F${d.endFrame}（未保存草稿）`,
      })
    }
    return items
  }, [panelDiscardItems, draftsApi.drafts])

  /** 点击 chip：起帧/止帧；止帧完成 → 生成草稿（不调接口，待「保存草稿」入库） */
  const handleChipClick = useCallback(
    (button: TagPanelButton) => {
      const completed = tagging.toggleChip(button, annotation.currentFrame)
      if (!completed) return
      if (!clipNo) {
        showToast('当前 clip 无编号，无法生成打标草稿', 6000)
        return
      }
      const startTime = getFrameTimestampNs(completed.startFrame)
      const endTime = getFrameTimestampNs(completed.endFrame ?? completed.startFrame)
      if (!startTime || !endTime) {
        showToast('打标完成但帧时间戳缺失，未生成草稿', 6000)
        return
      }
      draftsApi.addDraft({
        clipNo,
        tagCode: completed.tagCode,
        tagName: completed.tagName,
        tagValue: completed.tagValue,
        valueType: completed.valueType,
        startTime,
        endTime,
        startFrame: completed.startFrame,
        endFrame: completed.endFrame ?? completed.startFrame,
        operationType: 1,
      })
      showToast(
        `打标完成，已加入草稿：${completed.tagName}·${completed.tagValue}（F${completed.startFrame} ~ F${completed.endFrame ?? completed.startFrame}）`,
        4000,
        'success',
      )
    },
    [tagging.toggleChip, annotation.currentFrame, clipNo, getFrameTimestampNs, draftsApi.addDraft],
  )

  /** 删除草稿：单条删除（反馈草稿已精确到区间，不再整组删除） */
  const handleDeleteDraft = useCallback(
    (draftId: number) => {
      draftsApi.removeDraft(draftId)
    },
    [draftsApi.removeDraft],
  )

  /**
   * 「已打标签」反馈：产生/覆盖选定区间的草稿。
   * 按摘要行组键 + 区间精确覆盖：先清该区间旧草稿，再加一条；
   * 新值等于当前值 → 仅清空（撤销该区间反馈）。
   */
  const handleSummaryFeedback = useCallback(
    (
      group: ClipTagSummaryGroup,
      segment: ClipTagSummarySegment,
      value: string,
      remark: string,
    ) => {
      if (!clipNo) return
      const groupKey = summaryGroupKey(group)
      draftsApi.removeDraftSegment(groupKey, segment.firstFrameTs, segment.lastFrameTs)
      if (value !== '' && value === (group.tagValue ?? '')) return
      const isDelete = value === ''
      draftsApi.addDraft({
        clipNo,
        tagCode: group.tagCode,
        tagName: group.tagName,
        tagValue: value,
        valueType: group.valueType,
        startTime: segment.firstFrameTs,
        endTime: segment.lastFrameTs,
        startFrame: segment.firstFrameNo,
        endFrame: segment.lastFrameNo,
        operationType: isDelete ? 3 : 2,
        targetId: group.targetId,
        oldValue: group.tagValue ?? '',
        groupKey,
        remark: remark || undefined,
      })
      const range =
        segment.firstFrameNo === segment.lastFrameNo
          ? `F${segment.firstFrameNo}`
          : `F${segment.firstFrameNo}~F${segment.lastFrameNo}`
      showToast(
        isDelete
          ? `已加入反馈草稿：${group.tagName} → 删除（${range}）`
          : `已加入反馈草稿：${group.tagName} → ${value}（${range}）`,
        4000,
        'success',
      )
    },
    [clipNo, draftsApi.removeDraftSegment, draftsApi.addDraft],
  )

  // ── 打标记录：已保存记录查询 ────────────────────────────
  const [savedRecords, setSavedRecords] = useState<TagModifyRecord[]>([])
  const [savedLoading, setSavedLoading] = useState(false)
  const [savedError, setSavedError] = useState('')
  const savedSeqRef = useRef(0)
  const savedAbortRef = useRef<AbortController | null>(null)
  // 已自动拉取的标记：每个 (clip, 子页签进入) 一次；刷新按钮可重复触发
  const recordsAutoFetchedRef = useRef<string | undefined>(undefined)

  /** 拉取已保存打标记录（当前 clip 第 1 页；刷新按钮与自动拉取共用） */
  const handleRecordsRefresh = useCallback(async () => {
    if (!clipNo) return
    const seq = ++savedSeqRef.current
    savedAbortRef.current?.abort()
    const controller = new AbortController()
    savedAbortRef.current = controller
    setSavedLoading(true)
    setSavedError('')
    try {
      const data = await fetchTagModifyPage(
        { clipNo, pageNo: 1, pageSize: RECORDS_PAGE_SIZE },
        controller.signal,
      )
      if (seq !== savedSeqRef.current) return
      setSavedRecords(data.list)
    } catch (err) {
      if (seq !== savedSeqRef.current) return
      if (err instanceof DOMException && err.name === 'AbortError') return
      setSavedError(err instanceof Error ? err.message : '未知错误')
    } finally {
      if (seq === savedSeqRef.current) setSavedLoading(false)
    }
  }, [clipNo])

  // 「首次进入打标记录」自动拉取：每个 clip 仅自动拉一次（之后靠刷新按钮）
  useEffect(() => {
    if (!clipNo || tagSubTab !== 'records') return
    if (recordsAutoFetchedRef.current === clipNo) return
    recordsAutoFetchedRef.current = clipNo
    void handleRecordsRefresh()
  }, [clipNo, tagSubTab, handleRecordsRefresh])

  // 切换 clip → 清空旧已保存记录与在途记录，避免串数据
  useEffect(() => {
    setSavedRecords([])
    setSavedError('')
    setInflightRecords([])
  }, [clipNo])

  /** 保存草稿：批量提交（后端单事务整批回滚）；成功后刷新已保存列表 */
  const handleSaveDrafts = useCallback(async () => {
    try {
      const count = await draftsApi.saveAll()
      if (count > 0) {
        showToast(`已保存 ${count} 条打标记录`, 4000, 'success')
        void handleRecordsRefresh()
        // 草稿入库后转为在途待确认记录 → 重建「已打标签」视觉状态（无需刷新摘要）
        void loadInflightRecords()
      }
    } catch (err) {
      showToast(
        `保存失败：${err instanceof Error ? err.message : '未知错误'}（草稿已保留，未入库）`,
        6000,
      )
    }
  }, [draftsApi.saveAll, handleRecordsRefresh, loadInflightRecords])

  // ── 打标记录：确认（写回结果表） ─────────────────────────
  // 确认提示框请求（单条 / 全部）；null = 关闭
  const [confirmRequest, setConfirmRequest] = useState<TagModifyConfirmRequest | null>(null)
  // 确认请求在途（按钮禁用 + 弹窗 loading）
  const [confirming, setConfirming] = useState(false)
  // 批量确认结果弹窗；null = 关闭
  const [batchResult, setBatchResult] = useState<{
    successCount: number
    failures: TagModifyConfirmFailure[]
  } | null>(null)

  /** 确认成功后：刷新已保存列表 + 在途记录 + 标签摘要（若已加载） */
  const refreshAfterConfirm = useCallback(() => {
    void handleRecordsRefresh()
    // handleRefreshTags 内部会重拉在途记录；摘要未加载时仅刷新在途
    if (tagSummary != null) void handleRefreshTags()
    else void loadInflightRecords()
  }, [handleRecordsRefresh, handleRefreshTags, loadInflightRecords, tagSummary])

  /** 单条确认：弹提示框（记录取自当前已保存列表） */
  const handleConfirmRecord = useCallback(
    (recordId: number) => {
      const record = savedRecords.find((r) => r.id === recordId)
      if (!record) return
      setConfirmRequest({ kind: 'single', record })
    },
    [savedRecords],
  )

  /** 全部确认：先拉该 clip 全部待确认 id（非仅当前页），再弹提示框 */
  const handleConfirmAll = useCallback(async () => {
    if (!clipNo) return
    try {
      const ids: number[] = []
      let pageNo = 1
      let total = Infinity
      while (ids.length < total) {
        const data = await fetchTagModifyPage({
          clipNo,
          recordStatus: 1,
          pageNo,
          pageSize: 100,
        })
        total = data.total
        ids.push(...data.list.map((r) => r.id))
        if (data.list.length === 0) break
        pageNo += 1
      }
      if (ids.length === 0) {
        showToast('暂无待确认的打标记录', 4000, 'info')
        void handleRecordsRefresh()
        return
      }
      setConfirmRequest({ kind: 'all', ids })
    } catch (err) {
      showToast(
        `拉取待确认记录失败：${err instanceof Error ? err.message : '未知错误'}`,
        6000,
      )
    }
  }, [clipNo, handleRecordsRefresh])

  /** 提示框确认执行：单条 /confirm；全部 /confirm/batch（逐条独立事务） */
  const handleConfirmExecute = useCallback(async () => {
    const request = confirmRequest
    if (!request || confirming) return
    setConfirming(true)
    try {
      if (request.kind === 'single') {
        await confirmTagModify(request.record.id)
        setConfirmRequest(null)
        showToast(
          `已确认生效：${request.record.tagName || request.record.tagCode}`,
          4000,
          'success',
        )
      } else {
        const result = await confirmTagModifyBatch(request.ids)
        setConfirmRequest(null)
        setBatchResult({
          successCount: result.successList.length,
          failures: result.failureList,
        })
      }
      refreshAfterConfirm()
    } catch (err) {
      setConfirmRequest(null)
      showToast(
        `确认失败：${err instanceof Error ? err.message : '未知错误'}`,
        6000,
      )
      // 状态可能已变化（如已被处理），刷新取最新
      refreshAfterConfirm()
    } finally {
      setConfirming(false)
    }
  }, [confirmRequest, confirming, refreshAfterConfirm])

  const handleConfirmCancel = useCallback(() => {
    if (!confirming) setConfirmRequest(null)
  }, [confirming])

  /** 纳秒时间戳 → 1-based 帧号（当前 clip 帧索引精确匹配；未加载/匹配不到返回 null） */
  const findFrameNo = useCallback(
    (ns: string): number | null => {
      if (!ns) return null
      const idx = frames.findIndex((f) => f.timestamp === ns)
      return idx >= 0 ? idx + 1 : null
    },
    [frames],
  )

  // 打标守卫注册：供 ViewerPage 切换 clip 时拦截确认（进行中任务 + 未保存草稿）
  // （丢弃项快照变化时重新注册；卸载置空）
  const guardRunningTasks = tagging.runningTasks
  const guardClearAll = tagging.clearAll
  const guardClearDrafts = draftsApi.clearAll
  const guardHasDiscard = discardItems.length > 0
  useEffect(() => {
    onRegisterTagGuard({
      hasRunning: guardRunningTasks.length > 0,
      runningTasks: guardRunningTasks,
      hasDiscard: guardHasDiscard,
      discardItems,
      clearAll: guardClearAll,
      clearDrafts: guardClearDrafts,
    })
    return () => onRegisterTagGuard(null)
  }, [
    guardRunningTasks,
    guardHasDiscard,
    discardItems,
    guardClearAll,
    guardClearDrafts,
    onRegisterTagGuard,
  ])

  // 联动：active 变化 → 切到标注 Tab + 对应 SubTab
  useEffect(() => {
    if (annotation.active) {
      setActiveTab('quick')
      setQuickSubTab(annotation.active.status === 'generated' ? 'result' : 'draft')
    }
  }, [annotation.active])

  // 待审核标签数
  const pendingTagCount = annotation.tagRecs.filter(
    (r) => r.src !== '规则自动' && r.status === 'pending',
  ).length

  // 草稿数（「打标记录」子页签角标）
  const draftBadge = draftsApi.drafts.length

  // 草稿/结果计数
  const draftCount = annotation.drafts.filter(
    (d) => d.status !== 'generated' && d.user === '张三',
  ).length
  const resultCount = annotation.drafts.filter((d) => d.status === 'generated').length

  return (
    <div className="workbench-panel">
      <div className="workbench-head">
        <span className="workbench-title">标签与标注工作台</span>
      </div>

      {/* Tab 切换 */}
      <div className="workbench-tabs">
        <button
          className={activeTab === 'tag' ? 'on' : ''}
          onClick={() => setActiveTab('tag')}
        >
          标签
        </button>
        <button
          className={activeTab === 'quick' ? 'on' : ''}
          onClick={() => setActiveTab('quick')}
        >
          标注
        </button>
      </div>

      {/* 标签 Tab */}
      {activeTab === 'tag' && (
        <div className="workbench-pane">
          <div className="sub-tabs">
            <button
              className={tagSubTab === 'panel' ? 'on' : ''}
              onClick={() => setTagSubTab('panel')}
            >
              打标面板
            </button>
            <button
              className={tagSubTab === 'list' ? 'on' : ''}
              onClick={() => setTagSubTab('list')}
            >
              已打标签
              {pendingTagCount > 0 && (
                <span className="pending-count">{pendingTagCount}条待审</span>
              )}
            </button>
            <button
              className={tagSubTab === 'records' ? 'on has-badge' : 'has-badge'}
              onClick={() => setTagSubTab('records')}
            >
              打标记录
              {/* 草稿数角标：右上角数字徽标（类 Element UI badge） */}
              {draftBadge > 0 && (
                <span className="tab-badge">{draftBadge > 99 ? '99+' : draftBadge}</span>
              )}
            </button>
          </div>
          {tagSubTab === 'panel' ? (
            <TagPanelContent
              pager={planPager}
              selectedPlan={selectedPlan}
              detail={detailView}
              tasks={tagging.tasks}
              discardItems={panelDiscardItems}
              onChipClick={handleChipClick}
              onBack={handleBack}
              onOpenPlan={handleOpenPlan}
              onRefresh={handlePanelRefresh}
              onRetryDetail={handleRetryDetail}
              pendingAction={pendingAction}
              onConfirmPending={handleConfirmPending}
              onCancelPending={handleCancelPending}
            />
          ) : tagSubTab === 'list' ? (
            <TagSummaryList
              data={tagSummary}
              loading={tagRefreshing}
              onSeek={seekDisplayFrame}
              onRefresh={handleRefreshTags}
              canRefresh={!!clipNo}
              tagMeta={tagTreeMap}
              drafts={draftsApi.drafts}
              inflight={inflightRecords}
              onFeedback={handleSummaryFeedback}
              scope={tagScope}
              onScopeChange={setTagScope}
              currentFrameNo={tagScope === 'frame' ? frameGate.frameNo : 0}
              onPausePlayback={onPausePlayback}
            />
          ) : (
            <TagModifyList
              drafts={draftsApi.drafts}
              saved={savedRecords}
              loading={savedLoading}
              error={savedError}
              saving={draftsApi.saving}
              onSaveDrafts={() => void handleSaveDrafts()}
              onDeleteDraft={handleDeleteDraft}
              confirming={confirming}
              onConfirm={handleConfirmRecord}
              onConfirmAll={() => void handleConfirmAll()}
              onRefreshSaved={() => void handleRecordsRefresh()}
              findFrameNo={findFrameNo}
              onSeek={seekDisplayFrame}
            />
          )}
        </div>
      )}

      {/* 标注 Tab */}
      {activeTab === 'quick' && (
        <div className="workbench-pane">
          <div className="sub-tabs">
            <button
              className={quickSubTab === 'draft' ? 'on' : ''}
              onClick={() => setQuickSubTab('draft')}
            >
              标注草稿 <span className="sub-count">{draftCount}</span>
            </button>
            <button
              className={quickSubTab === 'result' ? 'on' : ''}
              onClick={() => setQuickSubTab('result')}
            >
              标注结果 <span className="sub-count">{resultCount}</span>
            </button>
          </div>
          {quickSubTab === 'draft' ? (
            <DraftListContent annotation={annotation} onSeek={seekDisplayFrame} />
          ) : (
            <ResultListContent annotation={annotation} onSeek={seekDisplayFrame} />
          )}
        </div>
      )}

      {/* 打标记录确认提示框（单条 / 全部）与批量结果提示框 */}
      {confirmRequest && (
        <TagModifyConfirmDialog
          request={confirmRequest}
          confirming={confirming}
          onConfirm={() => void handleConfirmExecute()}
          onCancel={handleConfirmCancel}
        />
      )}
      {batchResult && (
        <TagModifyBatchResultDialog
          successCount={batchResult.successCount}
          failures={batchResult.failures}
          onClose={() => setBatchResult(null)}
        />
      )}
    </div>
  )
}

export default memo(WorkbenchPanel)
