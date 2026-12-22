/**
 * TagModifyList - 打标记录
 *
 * 「打标记录」子页签：草稿（前端未入库）与已保存记录（/page 查询）
 * 混合单列表展示，布局对齐「已打标签」（头部计数 + 筛选下拉框 + 表格）。
 *
 *   - 草稿行：状态=草稿（橙色），操作列可删除；含打标面板新增草稿
 *     与「已打标签」反馈的修改/删除草稿（展示「旧 → 新」，单条删除）；
 *   - 已保存行：待确认行可「确认」（写回结果表），其余状态只读；
 *   - 头部「保存草稿」按钮：批量提交全部草稿（后端单事务，
 *     任一失败整批回滚，草稿全部保留）；
 *   - 头部「确认全部」按钮：确认当前 clip 全部待确认记录
 *     （由父组件先拉全量待确认 id，逐条独立事务）。
 *
 * 帧号展示：纳秒时间戳经当前 clip 帧索引反查为 1-based 帧号，
 * 反查不到时降级展示时间（HH:mm:ss.SSS）。
 *
 * @module pages/ViewerPage/components/workbench/TagModifyList
 */

import { memo, useMemo, useState } from 'react'

import { Loader2, RefreshCw } from 'lucide-react'

import type { TagModifyRecord } from '../../../../services/tagModifyApi'
import type { TagDraft } from '../../../../hooks/useTagDrafts'

interface TagModifyListProps {
  /** 当前 clip 的草稿（前端未入库） */
  drafts: TagDraft[]
  /** 已保存记录（接口查询） */
  saved: TagModifyRecord[]
  /** 已保存记录拉取中 */
  loading: boolean
  /** 拉取失败信息（空 = 无错误） */
  error: string
  /** 草稿保存中 */
  saving: boolean
  onSaveDrafts: () => void
  onDeleteDraft: (draftId: number) => void
  /** 确认请求在途（确认按钮禁用） */
  confirming: boolean
  /** 单条确认（弹提示框，参数为记录 id） */
  onConfirm: (recordId: number) => void
  /** 全部确认（父组件先拉该 clip 全量待确认 id，再弹提示框） */
  onConfirmAll: () => void
  /** 刷新已保存记录 */
  onRefreshSaved: () => void
  /** 纳秒时间戳 → 1-based 帧号（反查不到返回 null） */
  findFrameNo: (ns: string) => number | null
  /** 帧跳转（1-based 帧号） */
  onSeek: (frame: number) => void
}

/* ───────────────────────── 统一行模型 ───────────────────────── */

/** 统一状态：草稿 / 已保存记录的四态 */
type RowStatus = 'draft' | 'submitted' | 'confirmed' | 'cancelled' | 'superseded'

/** 统一操作类型 */
type RowOpType = 1 | 2 | 3

interface ModifyRow {
  /** React key：草稿用 draftId，已保存用记录 id */
  key: string
  source: 'draft' | 'saved'
  draftId?: number
  /** 已保存记录 id（待确认行「确认」用） */
  recordId?: number
  /** 帧级目标标识（无目标为空，展示 -） */
  targetId?: string
  tagCode: string
  tagName: string
  tagValue: string
  valueType: string
  startTime: string
  endTime: string
  operationType: RowOpType
  /** 修改/删除前的旧值（反馈草稿；展示「旧 → 新」用） */
  oldValue?: string
  /** 反馈组键（反馈草稿；标识来源摘要行） */
  groupKey?: string
  status: RowStatus
  operatorName: string
  /** 最近一次变更该记录的操作人姓名（已废弃行展示覆盖人） */
  updaterName?: string
  createTime: string
}

/** 状态文案与筛选选项 */
const STATUS_OPTIONS: { value: RowStatus | 'all'; label: string }[] = [
  { value: 'all', label: '全部状态' },
  { value: 'draft', label: '草稿' },
  { value: 'submitted', label: '待确认' },
  { value: 'confirmed', label: '已生效' },
  { value: 'cancelled', label: '已撤销' },
  { value: 'superseded', label: '已废弃' },
]

const OP_OPTIONS: { value: RowOpType | 'all'; label: string }[] = [
  { value: 'all', label: '全部操作' },
  { value: 1, label: '新增' },
  { value: 2, label: '修改' },
  { value: 3, label: '删除' },
]

const STATUS_CN: Record<RowStatus, string> = {
  draft: '草稿',
  submitted: '待确认',
  confirmed: '已生效',
  cancelled: '已撤销',
  superseded: '已废弃',
}

const OP_CN: Record<RowOpType, string> = { 1: '新增', 2: '修改', 3: '删除' }

function statusToSaved(status: number): RowStatus {
  return status === 2
    ? 'confirmed'
    : status === 3
      ? 'cancelled'
      : status === 4
        ? 'superseded'
        : 'submitted'
}

/** 'HH:mm:ss.SSS'（纳秒时间戳，BigInt 防精度溢出） */
function tsShort(ns: string): string {
  const ms = Number(BigInt(ns || '0') / 1_000_000n)
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, '0')}`
}

/* ───────────────────────── 组件 ───────────────────────── */

function TagModifyList({
  drafts,
  saved,
  loading,
  error,
  saving,
  onSaveDrafts,
  onDeleteDraft,
  confirming,
  onConfirm,
  onConfirmAll,
  onRefreshSaved,
  findFrameNo,
  onSeek,
}: TagModifyListProps) {
  const [statusFilter, setStatusFilter] = useState<RowStatus | 'all'>('all')
  const [opFilter, setOpFilter] = useState<RowOpType | 'all'>('all')

  /** 统一行：草稿 + 已保存，按打标完成/提交时间倒序 */
  const rows = useMemo<ModifyRow[]>(() => {
    const draftRows: ModifyRow[] = drafts.map((d) => ({
      key: `draft-${d.draftId}`,
      source: 'draft',
      draftId: d.draftId,
      targetId: d.targetId,
      tagCode: d.tagCode,
      tagName: d.tagName,
      tagValue: d.tagValue,
      valueType: d.valueType,
      startTime: d.startTime,
      endTime: d.endTime,
      operationType: d.operationType,
      oldValue: d.oldValue,
      groupKey: d.groupKey,
      status: 'draft',
      operatorName: '我',
      createTime: d.createdAt,
    }))
    const savedRows: ModifyRow[] = saved.map((r) => ({
      key: `saved-${r.id}`,
      source: 'saved',
      recordId: r.id,
      targetId: r.targetId,
      tagCode: r.tagCode,
      tagName: r.tagName,
      tagValue: r.tagValue,
      valueType: r.valueType,
      startTime: r.startTime,
      endTime: r.endTime,
      operationType: r.operationType,
      oldValue: r.tagValueOld,
      status: statusToSaved(r.recordStatus),
      operatorName: r.operatorName,
      updaterName: r.updaterName,
      createTime: r.createTime,
    }))
    return [...draftRows, ...savedRows].sort((a, b) =>
      b.createTime.localeCompare(a.createTime),
    )
  }, [drafts, saved])

  const filtering = statusFilter !== 'all' || opFilter !== 'all'
  const visibleRows = useMemo(
    () =>
      rows.filter(
        (r) =>
          (statusFilter === 'all' || r.status === statusFilter) &&
          (opFilter === 'all' || r.operationType === opFilter),
      ),
    [rows, statusFilter, opFilter],
  )

  const draftCount = drafts.length
  /** 待确认记录数（当前已加载页；「确认全部」实际提交由父组件拉全量 id） */
  const pendingCount = saved.filter((r) => r.recordStatus === 1).length

  return (
    <div className="tag-summary-list tag-modify-list">
      {/* 头部：计数 + 保存草稿 + 刷新（刷新按钮与「打标面板」「已打标签」统一样式） */}
      <div className="list-header tm-header">
        <span className="list-count">
          {filtering ? (
            <>
              {visibleRows.length} <span className="cnt">/ {rows.length} 条</span>
            </>
          ) : (
            <>共 {rows.length} 条</>
          )}
        </span>
        <span className="tm-header-actions">
          {draftCount > 0 && (
            <button
              type="button"
              className="tm-save-btn"
              disabled={saving}
              title="批量保存全部草稿入库"
              onClick={onSaveDrafts}
            >
              {saving ? (
                <>
                  <Loader2 className="size-3 animate-spin" />
                  保存中…
                </>
              ) : (
                `保存草稿（${draftCount}）`
              )}
            </button>
          )}
          {pendingCount > 0 && (
            <button
              type="button"
              className="tm-confirm-btn"
              disabled={confirming || saving}
              title="确认当前 clip 全部待确认记录并写回标签结果"
              onClick={onConfirmAll}
            >
              确认全部（{pendingCount}）
            </button>
          )}
          <button
            type="button"
            className="plan-refresh-btn"
            disabled={loading}
            title="刷新已保存记录"
            onClick={onRefreshSaved}
          >
            <RefreshCw className={`size-3 ${loading ? 'animate-spin' : ''}`} />
            刷新
          </button>
        </span>
      </div>

      {/* 筛选：状态 / 操作类型 */}
      <div className="tag-filters" aria-label="打标记录筛选">
        <label>
          状态
          <select
            className={statusFilter !== 'all' ? 'on' : ''}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as RowStatus | 'all')}
          >
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          操作类型
          <select
            className={opFilter !== 'all' ? 'on' : ''}
            value={opFilter}
            onChange={(e) => {
              const v = e.target.value
              setOpFilter(v === 'all' ? 'all' : (Number(v) as RowOpType))
            }}
          >
            {OP_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* 表格 */}
      {loading && rows.length === 0 ? (
        <div className="wb-loading">
          <Loader2 className="size-4 animate-spin" />
          正在加载打标记录…
        </div>
      ) : error ? (
        <div className="wb-empty">
          打标记录加载失败：{error}
        </div>
      ) : rows.length === 0 ? (
        <div className="wb-empty">
          暂无打标记录：在「打标面板」完成打标后，记录将显示在这里
        </div>
      ) : visibleRows.length === 0 ? (
        <div className="wb-empty">没有符合筛选条件的记录</div>
      ) : (
        <div className="tag-table-wrap">
          <table className="tag-table tag-modify-table">
            <colgroup>
              <col />
              <col className="c-target" />
              <col className="c-fr" />
              <col className="c-src" />
              <col className="c-status" />
              <col className="c-act" />
            </colgroup>
            <thead>
              <tr>
                <th>标签</th>
                <th>目标ID</th>
                <th>帧 · 时间</th>
                <th>操作人</th>
                <th>状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row) => {
                const startFrameNo = findFrameNo(row.startTime)
                const endFrameNo = findFrameNo(row.endTime)
                const single = startFrameNo != null && startFrameNo === endFrameNo
                const rowClass =
                  row.source === 'draft'
                    ? ' tm-draft-row'
                    : row.status === 'confirmed'
                      ? ' tm-confirmed-row'
                      : row.status === 'cancelled'
                        ? ' tm-cancelled-row'
                        : row.status === 'superseded'
                          ? ' tm-superseded-row'
                          : ''
                return (
                  <tr key={row.key} className={`tag-row${rowClass}`}>
                    {/* 标签：修改/删除展示「旧 → 新」，新增展示标签值 */}
                    <td>
                      <span className="value-chip">
                        {row.operationType === 3
                          ? `${row.oldValue || '—'} → 已删除`
                          : row.operationType === 2
                            ? `${row.oldValue || '—'} → ${row.tagValue || '—'}`
                            : row.tagValue || '—'}
                      </span>
                      <span className="tag-key">{row.tagName || row.tagCode}</span>
                      <span className="tag-meta">
                        <span className="tm-op">{OP_CN[row.operationType]}</span>
                        <code className="tagcode">{row.tagCode}</code>
                      </span>
                    </td>

                    {/* 目标ID（与「已打标签」一致：无值展示 -，长 id 省略 + title） */}
                    <td>
                      {row.targetId ? (
                        <code className="tagcode target-id" title={row.targetId}>
                          {row.targetId}
                        </code>
                      ) : (
                        '-'
                      )}
                    </td>

                    {/* 帧 · 时间 */}
                    <td>
                      <div className="seg-block">
                        {startFrameNo != null ? (
                          <button
                            type="button"
                            className="frame-link"
                            title={`跳转到起始帧 F${startFrameNo}`}
                            onClick={() => onSeek(startFrameNo)}
                          >
                            F{startFrameNo}
                            {!single && endFrameNo != null && `–F${endFrameNo}`}
                          </button>
                        ) : (
                          <span className="tm-ts-only">
                            {tsShort(row.startTime)}
                            {!single && ` ~ ${tsShort(row.endTime)}`}
                          </span>
                        )}
                        {startFrameNo != null && (
                          <span className="ts-line">
                            {!single && '起 '}
                            {tsShort(row.startTime)}
                          </span>
                        )}
                        {startFrameNo != null && !single && (
                          <span className="ts-line">止 {tsShort(row.endTime)}</span>
                        )}
                      </div>
                    </td>

                    {/* 操作人 */}
                    <td>{row.operatorName || '—'}</td>

                    {/* 状态 */}
                    <td>
                      <span
                        className={`tm-status ${row.status}`}
                        title={
                          row.status === 'superseded'
                            ? '该记录已被同目标更晚的提交覆盖'
                            : undefined
                        }
                      >
                        {STATUS_CN[row.status]}
                      </span>
                      {row.status === 'superseded' && row.updaterName && (
                        <span className="ts-line">覆盖人：{row.updaterName}</span>
                      )}
                    </td>

                    {/* 操作：草稿可删除；待确认记录可确认；其余只读 */}
                    <td>
                      {row.source === 'draft' ? (
                        <div className="row-actions col-actions">
                          <button
                            type="button"
                            title="删除该草稿"
                            onClick={() => row.draftId != null && onDeleteDraft(row.draftId)}
                          >
                            删除
                          </button>
                        </div>
                      ) : row.status === 'submitted' ? (
                        <div className="row-actions col-actions">
                          <button
                            type="button"
                            disabled={confirming}
                            title="确认该记录并写回标签结果"
                            onClick={() => row.recordId != null && onConfirm(row.recordId)}
                          >
                            确认
                          </button>
                        </div>
                      ) : (
                        <span className="tm-readonly">—</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export default memo(TagModifyList)
