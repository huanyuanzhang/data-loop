/**
 * GtRegionPanel —— GT title 条「区域」下拉面板（自车地面线框配置）
 *
 * <p>触发按钮（Scan + 区域，gt-toggle 范式）→ 右缘对齐暗色玻璃面板（同 gt-info-panel）。
 * 手风琴单展开：折叠行 = 色点 + 名 + 摘要 + 逐组眼睛 + 两步删除 + 箭头；
 * 展开编辑区 = 形状 segmented（矩形/圆形）+ 名称 + 数值（矩形单行四列 / 圆单列半径）
 * + 8 色 swatch + 取消/保存（脏标记）。草稿本地态，保存才入库绘制；
 * 切换展开 / 关面板丢弃脏草稿。全局 localStorage 持久化（regionSlice write-through）。
 *
 * @module pages/GtAnnotationPage/components/GtRegionPanel
 */

import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Eye, EyeOff, Plus, Scan, Trash2, X } from 'lucide-react'

import { useViewerStore } from '../../../store/useViewerStore'
import { REGION_PALETTE } from '../gt/gtColors'
import type { RegionGeometry, RegionGroup } from '../gt/gtTypes'

/** 组数上限 */
const MAX_GROUPS = 20
/** 名称长度上限 */
const MAX_NAME = 20
/** 距离上限（米） */
const MAX_DIST = 1000
/** 新建草稿展开哨兵 id */
const NEW_ID = '__new__'
/** 删除确认还原延时（ms） */
const CONFIRM_MS = 3000

/** 编辑草稿（数值为字符串，保存时解析校验；id=null 表示新建未入库） */
interface RegionDraft {
  id: string | null
  name: string
  color: string
  shape: 'rect' | 'circle'
  front: string
  back: string
  left: string
  right: string
  radius: string
}

/** 数值格式化（去尾零） */
function fmt(n: number): string {
  return String(Number(n.toFixed(2)))
}

/** 折叠行摘要 */
function groupSummary(g: RegionGroup): string {
  const geo = g.geometry
  if (geo.shape === 'circle') return `R=${fmt(geo.radius)}`
  return `前${fmt(geo.front)} 后${fmt(geo.back)} 左${fmt(geo.left)} 右${fmt(geo.right)}`
}

/** 已存组 → 草稿 */
function groupToDraft(g: RegionGroup): RegionDraft {
  const geo = g.geometry
  return {
    id: g.id,
    name: g.name,
    color: g.color,
    shape: geo.shape,
    front: geo.shape === 'rect' ? String(geo.front) : '10',
    back: geo.shape === 'rect' ? String(geo.back) : '10',
    left: geo.shape === 'rect' ? String(geo.left) : '5',
    right: geo.shape === 'rect' ? String(geo.right) : '5',
    radius: geo.shape === 'circle' ? String(geo.radius) : '10',
  }
}

/** 新建草稿（按序取色 / 默认名） */
function newDraft(index: number): RegionDraft {
  return {
    id: null,
    name: `区域 ${index + 1}`,
    color: REGION_PALETTE[index % REGION_PALETTE.length],
    shape: 'rect',
    front: '10',
    back: '10',
    left: '5',
    right: '5',
    radius: '10',
  }
}

/** 草稿 → 几何（非法返回 null） */
function draftGeometry(d: RegionDraft): RegionGeometry | null {
  if (d.shape === 'circle') {
    const r = Number(d.radius)
    if (d.radius.trim() === '' || !Number.isFinite(r) || r <= 0 || r > MAX_DIST) return null
    return { shape: 'circle', radius: r }
  }
  const f = Number(d.front)
  const b = Number(d.back)
  const l = Number(d.left)
  const r = Number(d.right)
  if (
    [d.front, d.back, d.left, d.right].some((s) => s.trim() === '') ||
    [f, b, l, r].some((v) => !Number.isFinite(v) || v < 0 || v > MAX_DIST)
  ) {
    return null
  }
  if (f + b <= 0 || l + r <= 0) return null
  return { shape: 'rect', front: f, back: b, left: l, right: r }
}

/** 草稿校验提示（null = 合法） */
function draftError(d: RegionDraft): string | null {
  if (d.shape === 'circle') {
    const r = Number(d.radius)
    if (d.radius.trim() === '' || !Number.isFinite(r) || r <= 0 || r > MAX_DIST) {
      return '半径需为 0–1000 之间的数值（不含 0）'
    }
    return null
  }
  const vals = [d.front, d.back, d.left, d.right].map(Number)
  if (
    [d.front, d.back, d.left, d.right].some((s) => s.trim() === '') ||
    vals.some((v) => !Number.isFinite(v) || v < 0 || v > MAX_DIST)
  ) {
    return '前后左右需为 0–1000 之间的数值'
  }
  const [f, b, l, r] = vals
  if (f + b <= 0 || l + r <= 0) return '前后之和、左右之和需大于 0'
  return null
}

/** 单字段红框判定（空 / 非有限 / 越界；allowZero=false 时 0 也非法） */
function fieldInvalid(s: string, allowZero: boolean): boolean {
  if (s.trim() === '') return true
  const v = Number(s)
  if (!Number.isFinite(v) || v < 0 || v > MAX_DIST) return true
  if (!allowZero && v === 0) return true
  return false
}

/** 草稿相对已存组是否有改动 */
function isDraftDirty(d: RegionDraft, g: RegionGroup | undefined): boolean {
  if (!g) return true
  if (d.name !== g.name || d.color !== g.color) return true
  const geo = draftGeometry(d)
  if (!geo) return true
  return JSON.stringify(geo) !== JSON.stringify(g.geometry)
}

/** 生成组 id */
function genId(): string {
  return `region-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`
}

export default function GtRegionPanel() {
  const regions = useViewerStore((s) => s.regions)
  const showRegions = useViewerStore((s) => s.showRegions)
  const addRegion = useViewerStore((s) => s.addRegion)
  const updateRegion = useViewerStore((s) => s.updateRegion)
  const removeRegion = useViewerStore((s) => s.removeRegion)
  const toggleRegionVisible = useViewerStore((s) => s.toggleRegionVisible)
  const toggleShowRegions = useViewerStore((s) => s.toggleShowRegions)

  const [open, setOpen] = useState(false)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [draft, setDraft] = useState<RegionDraft | null>(null)
  const [confirmId, setConfirmId] = useState<string | null>(null)

  const wrapperRef = useRef<HTMLDivElement>(null)
  const confirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const clearConfirmTimer = () => {
    if (confirmTimerRef.current !== null) {
      clearTimeout(confirmTimerRef.current)
      confirmTimerRef.current = null
    }
  }

  // 卸载清定时器
  useEffect(
    () => () => {
      if (confirmTimerRef.current !== null) clearTimeout(confirmTimerRef.current)
    },
    [],
  )

  // 点外关闭（丢弃草稿）
  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false)
        setDraft(null)
        setExpandedId(null)
        setConfirmId(null)
        clearConfirmTimer()
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  const discard = () => {
    setDraft(null)
    setExpandedId(null)
    setConfirmId(null)
    clearConfirmTimer()
  }

  const onTrigger = () => {
    if (open) discard()
    setOpen(!open)
  }

  const closePanel = () => {
    discard()
    setOpen(false)
  }

  const onRowClick = (id: string) => {
    if (expandedId === id) {
      discard()
      return
    }
    const g = regions.find((r) => r.id === id)
    if (!g) return
    clearConfirmTimer()
    setConfirmId(null)
    setExpandedId(id)
    setDraft(groupToDraft(g))
  }

  const onAdd = () => {
    if (regions.length >= MAX_GROUPS) return
    clearConfirmTimer()
    setConfirmId(null)
    setExpandedId(NEW_ID)
    setDraft(newDraft(regions.length))
  }

  const setField = (
    key: 'name' | 'color' | 'front' | 'back' | 'left' | 'right' | 'radius',
    value: string,
  ) => {
    setDraft((d) => (d ? { ...d, [key]: value } : d))
  }

  const onShape = (shape: 'rect' | 'circle') => {
    setDraft((d) =>
      d && d.shape !== shape
        ? { ...d, shape, front: '10', back: '10', left: '5', right: '5', radius: '10' }
        : d,
    )
  }

  const onSave = () => {
    if (!draft) return
    const geometry = draftGeometry(draft)
    if (!geometry) return
    const name = draft.name.trim().slice(0, MAX_NAME) || `区域 ${regions.length + 1}`
    if (draft.id === null) {
      addRegion({ id: genId(), name, color: draft.color, visible: true, geometry })
    } else {
      updateRegion(draft.id, { name, color: draft.color, geometry })
    }
    discard()
  }

  const onDelete = (id: string) => {
    if (confirmId === id) {
      clearConfirmTimer()
      setConfirmId(null)
      removeRegion(id)
      if (expandedId === id) discard()
    } else {
      clearConfirmTimer()
      setConfirmId(id)
      confirmTimerRef.current = setTimeout(() => {
        confirmTimerRef.current = null
        setConfirmId(null)
      }, CONFIRM_MS)
    }
  }

  const error = draft ? draftError(draft) : null
  const dirty = draft
    ? draft.id === null
      ? true
      : isDraftDirty(draft, regions.find((r) => r.id === draft.id))
    : false

  /** 编辑区（矩形四列 / 圆单列 + 名称 + 色板 + 取消保存） */
  const renderEditor = (d: RegionDraft) => (
    <div className="gt-region-editor">
      <div className="gt-region-shape">
        <button
          type="button"
          className={d.shape === 'rect' ? 'active' : ''}
          onClick={() => onShape('rect')}
        >
          矩形
        </button>
        <button
          type="button"
          className={d.shape === 'circle' ? 'active' : ''}
          onClick={() => onShape('circle')}
        >
          圆形
        </button>
      </div>

      <div>
        <label className="gt-region-label">名称</label>
        <input
          className="gt-region-input"
          maxLength={MAX_NAME}
          value={d.name}
          placeholder="区域名称"
          onChange={(e) => setField('name', e.target.value)}
        />
      </div>

      {d.shape === 'rect' ? (
        <div className="gt-region-numgrid">
          {(['front', 'back', 'left', 'right'] as const).map((k, i) => (
            <div key={k}>
              <label className="gt-region-label">{['前', '后', '左', '右'][i]}</label>
              <input
                type="number"
                min={0}
                max={MAX_DIST}
                step={0.1}
                className={`gt-region-input${fieldInvalid(d[k], true) ? ' invalid' : ''}`}
                value={d[k]}
                onChange={(e) => setField(k, e.target.value)}
              />
            </div>
          ))}
        </div>
      ) : (
        <div className="gt-region-numgrid circle">
          <div>
            <label className="gt-region-label">半径</label>
            <input
              type="number"
              min={0}
              max={MAX_DIST}
              step={0.1}
              className={`gt-region-input${fieldInvalid(d.radius, false) ? ' invalid' : ''}`}
              value={d.radius}
              onChange={(e) => setField('radius', e.target.value)}
            />
          </div>
        </div>
      )}
      <div className="gt-region-unit">单位：米</div>

      <div className="gt-region-swatches">
        {REGION_PALETTE.map((c) => (
          <button
            key={c}
            type="button"
            className={`gt-region-swatch${d.color === c ? ' selected' : ''}`}
            style={{ background: c }}
            title={c}
            onClick={() => setField('color', c)}
          />
        ))}
      </div>

      {error && <div className="gt-region-error">{error}</div>}

      <div className="gt-region-actions">
        <button type="button" className="gt-region-btn" onClick={discard}>
          取消
        </button>
        <button
          type="button"
          className="gt-region-btn primary"
          disabled={!!error}
          onClick={onSave}
        >
          保存
          {dirty && <span className="gt-region-dirty" />}
        </button>
      </div>
    </div>
  )

  return (
    <div ref={wrapperRef} className="gt-region">
      <button
        type="button"
        className={`gt-toggle gt-region-trigger${open ? ' active' : ''}`}
        aria-expanded={open}
        title="配置自车区域（地面线框，全局保存）"
        onClick={onTrigger}
      >
        <Scan size={12} />
        区域
      </button>

      {open && (
        <div className="gt-region-panel">
          <div className="gt-region-head">
            <span className="gt-region-title">自车区域</span>
            <button
              type="button"
              className="gt-region-icon-btn"
              title={showRegions ? '隐藏全部区域' : '显示全部区域'}
              onClick={toggleShowRegions}
            >
              {showRegions ? <Eye size={14} /> : <EyeOff size={14} />}
            </button>
            <button type="button" className="gt-region-icon-btn" title="关闭" onClick={closePanel}>
              <X size={14} />
            </button>
          </div>

          <div className="gt-region-list">
            {regions.length === 0 && !draft && (
              <div className="gt-region-empty">暂无区域，点击下方添加</div>
            )}

            {regions.map((g) => {
              const expanded = expandedId === g.id && draft?.id === g.id
              return (
                <div className="gt-region-card" key={g.id}>
                  <div
                    className={`gt-region-row${g.visible ? '' : ' dimmed'}`}
                    onClick={() => onRowClick(g.id)}
                  >
                    <span className="gt-region-dot" style={{ background: g.color }} />
                    <span className="gt-region-name">{g.name || '未命名'}</span>
                    <span className="gt-region-summary">{groupSummary(g)}</span>
                    <span
                      className="gt-region-row-actions"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        className="gt-region-icon-btn"
                        title={g.visible ? '隐藏该区域' : '显示该区域'}
                        onClick={() => toggleRegionVisible(g.id)}
                      >
                        {g.visible ? <Eye size={13} /> : <EyeOff size={13} />}
                      </button>
                      {confirmId === g.id ? (
                        <button
                          type="button"
                          className="gt-region-confirm"
                          onClick={() => onDelete(g.id)}
                        >
                          确认?
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="gt-region-icon-btn"
                          title="删除"
                          onClick={() => onDelete(g.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </span>
                    <ChevronDown
                      size={13}
                      className={`gt-region-chevron${expanded ? ' expanded' : ''}`}
                    />
                  </div>
                  {expanded && draft && renderEditor(draft)}
                </div>
              )
            })}

            {draft?.id === null && expandedId === NEW_ID && (
              <div className="gt-region-card">
                <div className="gt-region-row" onClick={discard}>
                  <span className="gt-region-dot" style={{ background: draft.color }} />
                  <span className="gt-region-name">{draft.name || '新建区域'}</span>
                  <span className="gt-region-summary">新建</span>
                  <ChevronDown size={13} className="gt-region-chevron expanded" />
                </div>
                {renderEditor(draft)}
              </div>
            )}
          </div>

          <button
            type="button"
            className="gt-region-add"
            disabled={regions.length >= MAX_GROUPS}
            onClick={onAdd}
          >
            <Plus size={12} />
            添加区域{regions.length >= MAX_GROUPS ? '（已满 20 组）' : ''}
          </button>
        </div>
      )}
    </div>
  )
}