/**
 * TagSummaryList - 已打标签（接口标签摘要渲染）
 *
 * 渲染「已打标签」子页签：刷新按钮拉取的 tagSummary 接口数据
 * （ClipTagSummaryResponse）以表格呈现，支持：
 *   - 三筛选：打标级别 / 来源（数据动态去重）/ 状态（本地派生）
 *   - 帧号链接点击跳帧、「详情」打开帧时间详情弹窗
 *   - 反馈流程：反馈（修改值 / 删除标签）在行内选定单个区间产生草稿，
 *     按摘要行组键（tagCode+级别+targetId+值+来源）+ 区间起止时间戳
 *     精确覆盖，仅在「打标记录」保存草稿时入库；
 *     无区间的行无法反馈（按钮禁用）。
 *
 * 状态推导（逐区间；反馈草稿优先，其次在途待确认记录）：
 *   删除 → 已删除；修改 → 已修改（展示新值）；否则无反馈。
 *   多区间行状态徽标挂各区间旁，行级徽标/样式仅当全部区间同状态；
 *   单区间行保持行级展示。草稿保存入库后，靠 recordStatus=1 的修改/删除
 *   在途记录与摘要区间精确匹配（tagCode + targetId + 区间起止时间戳 + 旧值）
 *   重建视觉状态。
 *
 * @module pages/ViewerPage/components/workbench/TagSummaryList
 */

import { memo, useCallback, useMemo, useState } from 'react'

import { Loader2, RefreshCw, SquarePen } from 'lucide-react'

import type {
  ClipTagSummaryGroup,
  ClipTagSummaryResponse,
  ClipTagSummarySegment,
} from '../../../../services/clipTagSummaryApi'
import { summaryGroupKey } from '../../../../services/clipTagSummaryApi'
import type { TagMeta } from '../../../../services/tagTreeApi'
import type { TagDraft } from '../../../../hooks/useTagDrafts'
import type { TagModifyRecord } from '../../../../services/tagModifyApi'
import { showToast } from '../../../../components/ui/Toast'

import FrameTimeModal from './components/FrameTimeModal'

interface TagSummaryListProps {
  /** 标签摘要数据（未刷新时为 null → 空态引导） */
  data: ClipTagSummaryResponse | null
  /** 刷新进行中（首次加载提示 + 刷新按钮 loading 态） */
  loading?: boolean
  /** 帧跳转（1-based 帧号） */
  onSeek: (frame: number) => void
  /** 刷新标签摘要（内容区头部刷新按钮） */
  onRefresh: () => void
  /** 是否允许刷新（当前 clip 无编号时为 false → 按钮禁用） */
  canRefresh: boolean
  /** 标签元信息（反馈下拉可选值；标签树拉取失败为空 Map → 仅可删除） */
  tagMeta: Map<string, TagMeta>
  /** 当前 clip 的草稿（按组键 + 区间派生逐区间状态） */
  drafts: TagDraft[]
  /** 在途待确认的修改/删除记录（草稿保存入库后重建视觉状态） */
  inflight: TagModifyRecord[]
  /** 反馈提交：产生/覆盖选定区间的草稿（value='' 表示删除标签） */
  onFeedback: (
    group: ClipTagSummaryGroup,
    segment: ClipTagSummarySegment,
    value: string,
    remark: string,
  ) => void
  /** 展示范围：全部 / 当前帧（状态由常驻父级持有，跨子页签保持） */
  scope: 'all' | 'frame'
  onScopeChange: (scope: 'all' | 'frame') => void
  /** 门控后的当前帧号（1-based）：仅适用集合跨 segment 边界时变化，避免播放逐帧重渲染 */
  currentFrameNo?: number
  /** 暂停播放（当前帧模式打开反馈时调用） */
  onPausePlayback?: () => void
}

/* ───────────────────────── 数据模型 ───────────────────────── */

/** 行状态：无反馈 / 已修改 / 已删除（本地派生） */
type RowStatus = 'none' | 'modified' | 'deleted'

/** 单个区间的反馈状态（与 group.segments 对齐） */
interface SegmentFeedback {
  status: RowStatus
  /** 反馈新值（仅修改时有值） */
  value?: string
}

/** 反馈表单：目标区间序号（null=未选中）+ 处理后标签值（''=删除）+ 反馈原因 */
interface FbForm {
  segIdx: number | null
  note: string
  value: string
}

/** 表格行模型：接口 group + 草稿/在途记录逐区间派生状态 */
interface SummaryRow {
  /** 渲染 key：tagCode + 组内序号（接口无唯一 id） */
  rowId: string
  group: ClipTagSummaryGroup
  /** 反馈组键（跨刷新稳定） */
  groupKey: string
  /** 逐区间反馈状态（无区间行为空数组） */
  segFeedback: SegmentFeedback[]
  /** 行级状态：仅当全部区间同状态时非 none（行级徽标/样式） */
  status: RowStatus
  /** 行展示值：单区间取反馈新值；多区间保持原值（新值逐区间展示） */
  displayValue: string
}

/** 来源枚举 → 中文展示（未知枚举原样展示；后续以接口文档为准校正） */
const SOURCE_CN: Record<string, string> = {
  AUTOLABEL: '模型自动',
  MANUAL: '人工数采',
  SUPPLEMENT: '人工补标',
  RULE: '规则自动',
}

/** 来源色点（沿用设计稿配色；未知来源灰点） */
const SOURCE_TICK: Record<string, string> = {
  人工数采: '#2f6bed',
  人工补标: '#d6336c',
  规则自动: '#6c757d',
  模型自动: '#1098ad',
}

/** 状态文案 */
const STATUS_CN: Record<Exclude<RowStatus, 'none'>, string> = {
  modified: '已修改',
  deleted: '已删除',
}

function sourceLabel(source: string): string {
  return SOURCE_CN[source] ?? source
}

/** 行排序键：首个区间起始帧（CLIP 级无区间时置 0 排最前） */
function firstFrameNo(group: ClipTagSummaryGroup): number {
  return group.segments?.[0]?.firstFrameNo ?? 0
}

/** 状态筛选：任一区间命中即整行命中；无区间行视为「无反馈」 */
function matchStatus(row: SummaryRow, status: RowStatus): boolean {
  return row.segFeedback.length > 0
    ? row.segFeedback.some((f) => f.status === status)
    : status === 'none'
}

/* ───────────────────────── 筛选 ───────────────────────── */

interface TagFilters {
  level: 'all' | 'clip' | 'frame'
  source: string // 'all' | 具体来源（原始枚举值）
  status: 'all' | RowStatus
}

const DEFAULT_FILTERS: TagFilters = { level: 'all', source: 'all', status: 'all' }

/* ───────────────────────── 组件 ───────────────────────── */

function TagSummaryList({
  data,
  loading,
  onSeek,
  onRefresh,
  canRefresh,
  tagMeta,
  drafts,
  inflight,
  onFeedback,
  scope,
  onScopeChange,
  currentFrameNo,
  onPausePlayback,
}: TagSummaryListProps) {
  const [filters, setFilters] = useState<TagFilters>(DEFAULT_FILTERS)
  /** 展开反馈表单的行 id（同一时刻仅一行展开） */
  const [expanded, setExpanded] = useState<string | null>(null)
  /** 反馈表单：目标区间 + 处理后标签值（''=删除）+ 反馈原因 */
  const [fbForm, setFbForm] = useState<FbForm>({ segIdx: null, note: '', value: '' })
  /** 帧时间详情弹窗：目标区间 + 触发按钮（焦点还原） */
  const [frameTime, setFrameTime] = useState<{
    label: string
    segment: ClipTagSummarySegment
    trigger: HTMLElement | null
  } | null>(null)

  const groups = useMemo(() => data?.groups ?? [], [data])

  // 数据刷新（对象变化）→ 收起展开面板与弹窗（行状态由草稿/在途记录派生，无需重置）。
  // 采用「渲染期间调整 state」模式（react.dev 推荐），避免 effect 内 setState 级联渲染
  const [lastData, setLastData] = useState(data)
  if (data !== lastData) {
    setLastData(data)
    setExpanded(null)
    setFrameTime(null)
  }

  /** 表格行模型：接口 group + 草稿/在途记录逐区间派生状态（排序按首帧升序） */
  const rows = useMemo<SummaryRow[]>(() => {
    return groups
      .map((g, idx) => {
        const groupKey = summaryGroupKey(g)
        // 逐区间派生：反馈草稿优先（组键 + 区间精确匹配），其次在途待确认记录
        const segFeedback: SegmentFeedback[] = (g.segments ?? []).map((s): SegmentFeedback => {
          const draft = drafts.find(
            (d) =>
              d.groupKey === groupKey &&
              d.startTime === s.firstFrameTs &&
              d.endTime === s.lastFrameTs,
          )
          if (draft) {
            return draft.operationType === 3
              ? { status: 'deleted' }
              : { status: 'modified', value: draft.tagValue }
          }
          // 无草稿 → 匹配在途待确认记录（草稿保存入库后重建视觉状态）
          let fb: SegmentFeedback = { status: 'none' }
          for (const r of inflight) {
            if (r.tagCode !== g.tagCode) continue
            if ((r.targetId ?? '') !== (g.targetId ?? '')) continue
            if ((r.tagValueOld ?? '') !== (g.tagValue ?? '')) continue
            if (s.firstFrameTs !== r.startTime || s.lastFrameTs !== r.endTime) continue
            if (r.operationType === 3) {
              fb = { status: 'deleted' }
              break
            }
            if (r.operationType === 2) fb = { status: 'modified', value: r.tagValue }
          }
          return fb
        })
        // 行级状态：全部区间同状态才生效（含单区间）；混合状态行级不挂徽标
        const status: RowStatus =
          segFeedback.length > 0 && segFeedback.every((f) => f.status === segFeedback[0].status)
            ? segFeedback[0].status
            : 'none'
        return {
          rowId: `${g.tagCode}-${idx}`,
          group: g,
          groupKey,
          segFeedback,
          status,
          displayValue:
            segFeedback.length === 1
              ? segFeedback[0].value ?? g.tagValue ?? ''
              : g.tagValue ?? '',
        }
      })
      .sort((a, b) => firstFrameNo(a.group) - firstFrameNo(b.group))
  }, [groups, drafts, inflight])

  /** 来源筛选选项：数据去重动态生成 */
  const sourceOptions = useMemo(
    () => [...new Set(groups.map((g) => g.resultSource))],
    [groups],
  )

  const filtering =
    filters.level !== 'all' || filters.source !== 'all' || filters.status !== 'all'

  /** 范围过滤：当前帧模式仅保留适用组（无区间组恒显；有区间组不分 CLIP/FRAME
   *  均按 segment 闭区间命中）。在全量 rows 之后过滤，保持 rowId（tagCode-idx）
   *  稳定，不破坏展开态/草稿匹配。 */
  const scopedRows = useMemo(() => {
    if (scope !== 'frame') return rows
    const f = currentFrameNo ?? 0
    return rows.filter(
      (r) =>
        !r.group.segments?.length ||
        r.group.segments.some((s) => s.firstFrameNo <= f && f <= s.lastFrameNo),
    )
  }, [rows, scope, currentFrameNo])

  const visibleRows = useMemo(
    () =>
      scopedRows.filter(
        (r) =>
          (filters.level === 'all' ||
            r.group.level.toLowerCase() === filters.level) &&
          (filters.source === 'all' || r.group.resultSource === filters.source) &&
          (filters.status === 'all' || matchStatus(r, filters.status)),
      ),
    [scopedRows, filters],
  )

  /* ── 反馈流程（产生/覆盖草稿，保存草稿才入库） ── */

  /** 打开反馈表单（重置表单；单区间自动选中，多区间需手选） */
  const openFeedbackForm = useCallback(
    (row: SummaryRow) => {
      // 当前帧模式下打开反馈先暂停播放，避免行随帧变化卸载导致表单丢失
      if (scope === 'frame') onPausePlayback?.()
      setFbForm({
        segIdx: row.group.segments?.length === 1 ? 0 : null,
        note: '',
        value: '',
      })
      setExpanded(row.rowId)
    },
    [scope, onPausePlayback],
  )

  /** 提交反馈：交由父级产选定区间草稿，收起面板 */
  const submitFeedback = useCallback(
    (row: SummaryRow) => {
      if (fbForm.segIdx == null) return
      const segment = row.group.segments?.[fbForm.segIdx]
      if (!segment) return
      onFeedback(row.group, segment, fbForm.value, fbForm.note.trim())
      setExpanded(null)
    },
    [fbForm, onFeedback],
  )

  /* ── 帧跳转 / 帧时间详情 ── */

  const seekFrame = useCallback(
    (frameNo: number) => {
      onSeek(frameNo)
      showToast(`已跳转到 F${frameNo}`, 4000, 'info')
    },
    [onSeek],
  )

  const openFrameTime = useCallback(
    (label: string, segment: ClipTagSummarySegment, trigger: HTMLElement) => {
      setFrameTime({ label, segment, trigger })
    },
    [],
  )

  /* ───────────────────────── 渲染 ───────────────────────── */

  // 内容区头部：计数 + 截断提示 + 刷新按钮。
  // 刷新入口置于内容区（与「打标面板」「打标记录」统一），
  // 头部独立于数据渲染，保证空态下仍可点击刷新。
  const header = (
    <div className="list-header">
      {data && (
        <>
          <span className="list-count">
            {filtering ? (
              <>
                {visibleRows.length} <span className="cnt">/ {scopedRows.length} 条</span>
              </>
            ) : (
              <>共 {scopedRows.length} 条</>
            )}
          </span>
          {data.truncated && <span className="list-sub truncated-warn">结果被截断，非全量</span>}
        </>
      )}
      <div className="list-header-actions">
        {data && (
          <div className="tag-scope-toggle" role="group" aria-label="标签范围">
            <button
              type="button"
              className={scope === 'all' ? 'on' : ''}
              onClick={() => onScopeChange('all')}
            >
              全部
            </button>
            <button
              type="button"
              className={scope === 'frame' ? 'on' : ''}
              onClick={() => onScopeChange('frame')}
            >
              当前帧
            </button>
          </div>
        )}
        <button
          type="button"
          className="plan-refresh-btn list-refresh-btn"
          disabled={!canRefresh || loading}
          title={canRefresh ? '刷新标签摘要' : '当前 clip 无编号，无法刷新'}
          onClick={onRefresh}
        >
          <RefreshCw className={`size-3 ${loading ? 'animate-spin' : ''}`} />
          刷新
        </button>
      </div>
    </div>
  )

  if (!data) {
    return (
      <div className="tag-summary-list">
        {header}
        {loading ? (
          <div className="wb-loading">
            <Loader2 className="size-4 animate-spin" />
            标签摘要拉取中…
          </div>
        ) : (
          <div className="wb-empty">暂无标签数据：点击右上角「刷新」拉取标签摘要</div>
        )}
      </div>
    )
  }

  return (
    <div className="tag-summary-list">
      {header}

      {/* 三筛选 */}
      <div className="tag-filters" aria-label="标签筛选">
        <label>
          打标级别
          <select
            className={filters.level !== 'all' ? 'on' : ''}
            value={filters.level}
            onChange={(e) => setFilters((f) => ({ ...f, level: e.target.value as TagFilters['level'] }))}
          >
            <option value="all">全部级别</option>
            <option value="clip">Clip级</option>
            <option value="frame">帧级</option>
          </select>
        </label>
        <label>
          来源
          <select
            className={filters.source !== 'all' ? 'on' : ''}
            value={filters.source}
            onChange={(e) => setFilters((f) => ({ ...f, source: e.target.value }))}
          >
            <option value="all">全部来源</option>
            {sourceOptions.map((s) => (
              <option key={s} value={s}>
                {sourceLabel(s)}
              </option>
            ))}
          </select>
        </label>
        <label>
          状态
          <select
            className={filters.status !== 'all' ? 'on' : ''}
            value={filters.status}
            onChange={(e) =>
              setFilters((f) => ({ ...f, status: e.target.value as TagFilters['status'] }))
            }
          >
            <option value="all">全部状态</option>
            <option value="none">无反馈</option>
            <option value="modified">已修改</option>
            <option value="deleted">已删除</option>
          </select>
        </label>
      </div>

      {/* 表格 */}
      {visibleRows.length > 0 ? (
        <div className="tag-table-wrap">
          <table className="tag-table tag-summary-table">
            <colgroup>
              <col className="c-tag" />
              <col className="c-target" />
              <col className="c-level" />
              <col className="c-src" />
              <col className="c-fr" />
              <col className="c-act" />
            </colgroup>
            <thead>
              <tr>
                <th>标签</th>
                <th>目标ID</th>
                <th>打标级别</th>
                <th>来源 / 状态</th>
                <th>帧 · 时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row) => {
                const g = row.group
                // 反馈可选值：排除选中区间当前值（未选中时回退行原值）；空 = 仅可删除
                const selectedFb =
                  fbForm.segIdx != null ? row.segFeedback[fbForm.segIdx] : undefined
                const currentValue = selectedFb
                  ? selectedFb.value ?? g.tagValue ?? ''
                  : row.displayValue
                const tagOptions = (tagMeta.get(g.tagCode)?.values ?? []).filter(
                  (v) => v !== currentValue,
                )
                return (
                  <RowFragment
                    key={row.rowId}
                    row={row}
                    chipLabel={row.displayValue || g.tagName}
                    clipLevel={g.level === 'CLIP'}
                    expanded={expanded === row.rowId}
                    fbForm={fbForm}
                    onFbFormChange={setFbForm}
                    tagOptions={tagOptions}
                    onSeek={seekFrame}
                    onOpenFrameTime={openFrameTime}
                    onOpenFeedback={() => openFeedbackForm(row)}
                    onCancelPanel={() => setExpanded(null)}
                    onSubmitFeedback={() => submitFeedback(row)}
                  />
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="wb-empty">
          {scopedRows.length === 0
            ? scope === 'frame'
              ? '当前帧无适用标签'
              : '该 clip 暂无标签数据'
            : '没有符合筛选条件的标签'}
        </div>
      )}

      {/* 帧时间详情弹窗 */}
      {frameTime && (
        <FrameTimeModal
          label={frameTime.label}
          segment={frameTime.segment}
          trigger={frameTime.trigger}
          onClose={() => setFrameTime(null)}
        />
      )}
    </div>
  )
}

/* ───────────────────────── 行渲染 ───────────────────────── */

interface RowFragmentProps {
  row: SummaryRow
  chipLabel: string
  clipLevel: boolean
  expanded: boolean
  fbForm: FbForm
  onFbFormChange: (form: FbForm) => void
  /** 反馈下拉可选值（标签树；不含当前展示值；空 = 仅可删除） */
  tagOptions: string[]
  onSeek: (frame: number) => void
  onOpenFrameTime: (label: string, segment: ClipTagSummarySegment, trigger: HTMLElement) => void
  onOpenFeedback: () => void
  onCancelPanel: () => void
  onSubmitFeedback: () => void
}

function RowFragment({
  row,
  chipLabel,
  clipLevel,
  expanded,
  fbForm,
  onFbFormChange,
  tagOptions,
  onSeek,
  onOpenFrameTime,
  onOpenFeedback,
  onCancelPanel,
  onSubmitFeedback,
}: RowFragmentProps) {
  const g = row.group
  const ranged = g.segments?.length > 0
  const hasFeedback = row.segFeedback.some((f) => f.status !== 'none')
  const fbLabel = hasFeedback ? '修改反馈' : '反馈'
  /** 多区间未选目标区间 → 确定禁用 */
  const segUnselected = g.segments.length > 1 && fbForm.segIdx == null

  return (
    <>
      <tr
        className={`tag-row${row.status === 'deleted' ? ' deleted-tag' : row.status === 'modified' ? ' modified-tag' : ''}`}
        data-id={row.rowId}
      >
        {/* 标签 */}
        <td>
          <span className="value-chip">{chipLabel || '—'}</span>
          {g.tagValue && row.displayValue !== g.tagName && (
            <span className="tag-key">{g.tagName}</span>
          )}
          <span className="tag-meta">
            <code className="tagcode">{g.tagCode}</code>
          </span>
          <span className="dir-line">📁 {g.categoryNamePath}</span>
        </td>

        {/* 目标ID（无值展示 -） */}
        <td>
          {g.targetId ? (
            <code className="tagcode target-id" title={g.targetId}>
              {g.targetId}
            </code>
          ) : (
            '-'
          )}
        </td>

        {/* 打标级别 */}
        <td>{clipLevel ? 'Clip级' : '帧级'}</td>

        {/* 来源 / 状态 */}
        <td>
          <span className="src-dot" title={`来源：${sourceLabel(g.resultSource)}`}>
            <i style={{ background: SOURCE_TICK[sourceLabel(g.resultSource)] ?? '#999' }} />
            {sourceLabel(g.resultSource)}
          </span>
          {row.status !== 'none' && (
            <span className={`status-val ${row.status === 'deleted' ? 'mis' : 'warn'}`}>
              {STATUS_CN[row.status]}
            </span>
          )}
        </td>

        {/* 帧 · 时间：segments 为空显示 -；非空展示帧号，多区间行逐区间挂反馈徽标 */}
        <td>
          {!ranged ? (
            '-'
          ) : (
            g.segments.map((seg, i) => {
              const single = seg.firstFrameNo === seg.lastFrameNo
              const fb = row.segFeedback[i]
              return (
                <div className="seg-block" key={`${seg.firstFrameNo}-${i}`}>
                  <span className="frame-links">
                    <button
                      type="button"
                      className="frame-link"
                      title={`跳转到起始帧 F${seg.firstFrameNo}`}
                      onClick={() => onSeek(seg.firstFrameNo)}
                    >
                      F{seg.firstFrameNo}
                      {!single && `–F${seg.lastFrameNo}`}
                    </button>
                    <button
                      type="button"
                      className="frame-detail-btn"
                      aria-haspopup="dialog"
                      onClick={(e) =>
                        onOpenFrameTime(chipLabel || g.tagName, seg, e.currentTarget)
                      }
                    >
                      详情
                    </button>
                  </span>
                  {g.segments.length > 1 && fb && fb.status !== 'none' && (
                    <span
                      className={`seg-status status-val ${fb.status === 'deleted' ? 'mis' : 'warn'}`}
                    >
                      {fb.status === 'deleted' ? '已删除' : `已修改 → ${fb.value}`}
                    </span>
                  )}
                </div>
              )
            })
          )}
        </td>

        {/* 操作：编辑图标按钮（title 区分 反馈/修改反馈，可按区间覆盖/撤销） */}
        <td>
          <div className="row-actions col-actions">
            <button
              type="button"
              disabled={!ranged}
              title={!ranged ? '该标签无区间信息，无法反馈' : fbLabel}
              aria-label={!ranged ? '该标签无区间信息，无法反馈' : fbLabel}
              onClick={onOpenFeedback}
            >
              <SquarePen size={14} />
            </button>
          </div>
        </td>
      </tr>

      {/* 反馈表单：目标区间（多区间单选）+ 处理后标签（下拉）+ 反馈原因（选填） */}
      {expanded && (
        <tr className="feedback-row" data-id={row.rowId}>
          <td colSpan={6}>
            <div className="fb-form">
              {g.segments.length > 1 && (
                <div className="fb-seg-picker" role="radiogroup" aria-label="反馈目标区间">
                  <span className="fb-seg-title">目标区间</span>
                  <div className="fb-seg-options">
                    {g.segments.map((seg, i) => (
                      <label key={`${seg.firstFrameNo}-${i}`} className="fb-seg-option">
                        <input
                          type="radio"
                          name={`fb-seg-${row.rowId}`}
                          checked={fbForm.segIdx === i}
                          onChange={() => onFbFormChange({ ...fbForm, segIdx: i, value: '' })}
                        />
                        F{seg.firstFrameNo}
                        {seg.firstFrameNo !== seg.lastFrameNo && `–F${seg.lastFrameNo}`}
                      </label>
                    ))}
                  </div>
                </div>
              )}
              <label>
                处理后标签
                <select
                  value={fbForm.value}
                  autoFocus
                  onChange={(e) => onFbFormChange({ ...fbForm, value: e.target.value })}
                >
                  <option value="">清空标签（删除）</option>
                  {tagOptions.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                反馈原因（选填）
                <textarea
                  maxLength={1000}
                  placeholder="描述标签哪里不正确"
                  value={fbForm.note}
                  onChange={(e) => onFbFormChange({ ...fbForm, note: e.target.value })}
                />
              </label>
              <div className="fb-actions">
                <button type="button" onClick={onCancelPanel}>
                  取消
                </button>
                <button
                  type="button"
                  className="primary"
                  disabled={segUnselected}
                  title={segUnselected ? '请先选择目标区间' : undefined}
                  onClick={onSubmitFeedback}
                >
                  确定
                </button>
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  )
}

export default memo(TagSummaryList)
