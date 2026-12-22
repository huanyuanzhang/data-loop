/**
 * ClipSwitchBar - Clip 切换条（渲染在左栏输入框下方）
 *
 * 布局：[←] [当前 clip ▾ 下拉] [→]
 *   - 下拉列出本次获取的全部 clip（序号 + 名称 + PingCode 徽标 + 元信息）
 *   - Dataset 来源时下拉头部追加游标翻页按钮（←/→ 图标：上一页/下一页），
 *     以及第二行筛选行（[增|全] [状态 ▾] [版本 ▾]）
 *   - 底部红字列出未找到的输入值
 *   - 加载/扫描期间禁用翻页与下拉
 *
 * 遵循 React best practices:
 *   - rerender-memo: memo 包裹
 *   - client-event-listeners: 点击外部 / Esc 关闭下拉（单一全局监听）
 */

import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react'

import { DATASET_STATUS_LABEL, type ClipQueueItem, type DatasetClipStatus, type DatasetVersion } from '../../../../types'

/** Dataset 版本下拉控件（仅 dataset 来源且入口携带 datasetId 时传入） */
export interface ClipVersionPickerControls {
  /** 版本列表（可能为空 = 空版本态：下拉渲染但禁用） */
  versions: DatasetVersion[]
  /** 版本列表请求是否在途 */
  loading: boolean
  /** 当前生效版本（提交制：切换实际应用后才更新） */
  selected: string
  /** 切换版本（重置分页到新版本第 0 页） */
  onSwitch: (versionNo: string) => void
}

/** Dataset 查询筛选控件（增/全 + 状态；渲染在下拉头部第二行，仅 dataset 来源） */
export interface ClipFilterControls {
  /** 当前生效状态过滤（提交制；'' = 全部） */
  status: DatasetClipStatus | ''
  /** 当前生效增/全（提交制；true = 增，false = 全） */
  addedOnly: boolean
  /** 切换状态过滤（'' = 清除选择，查全部） */
  onStatusChange: (status: DatasetClipStatus | '') => void
  /** 切换增/全 */
  onAddedOnlyChange: (addedOnly: boolean) => void
}

/** Dataset 游标翻页配置（仅队列来源为 dataset 时由上层传入） */
export interface ClipPagerControls {
  /** 当前页码（0-based） */
  page: number
  hasPrev: boolean
  hasNext: boolean
  /** 翻页请求在途（禁用按钮） */
  loading: boolean
  onPrev: () => void
  onNext: () => void
  /** 版本下拉（渲染在筛选行；未传则不渲染） */
  versionPicker?: ClipVersionPickerControls
  /** 查询筛选（头部第二行：[增|全] [状态 ▾] [版本 ▾]；未传则不渲染） */
  filters?: ClipFilterControls
}

interface ClipSwitchBarProps {
  queue: ClipQueueItem[]
  currentIndex: number
  /** 未找到的输入值（红字提示） */
  missing: string[]
  /** 禁用交互（扫描/加载数据期间防翻页） */
  busy: boolean
  /** 请求切换（草稿确认由上层 useClipQueue 处理） */
  onSwitch: (index: number) => void
  /** Dataset 游标翻页（缺省 = 非 Dataset 来源，不展示翻页按钮） */
  pager?: ClipPagerControls | null
}

/** Clip 切换条（队列为空时由上层决定不渲染） */
function ClipSwitchBar({ queue, currentIndex, missing, busy, onSwitch, pager }: ClipSwitchBarProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [versionOpen, setVersionOpen] = useState(false)
  const [statusOpen, setStatusOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const versionBtnRef = useRef<HTMLButtonElement>(null)
  const versionMenuRef = useRef<HTMLDivElement>(null)
  const statusBtnRef = useRef<HTMLButtonElement>(null)
  const statusMenuRef = useRef<HTMLDivElement>(null)

  const current = currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null
  const versionPicker = pager?.versionPicker
  const filters = pager?.filters

  const toggleVersionMenu = useCallback(() => setVersionOpen((v) => !v), [])
  const toggleStatusMenu = useCallback(() => setStatusOpen((v) => !v), [])

  // 点击外部关闭（与 SelectSection 同款单一全局监听）；Esc 优先级：状态 > 版本 > clip 菜单
  useEffect(() => {
    if (!menuOpen) return
    const handler = (e: MouseEvent) => {
      const target = e.target as Node
      if (rootRef.current && !rootRef.current.contains(target)) {
        setMenuOpen(false)
        setVersionOpen(false)
        setStatusOpen(false)
        return
      }
      // 点击 clip 下拉内其他区域 → 仅收起对应子下拉
      if (
        versionOpen &&
        !versionBtnRef.current?.contains(target) &&
        !versionMenuRef.current?.contains(target)
      ) {
        setVersionOpen(false)
      }
      if (
        statusOpen &&
        !statusBtnRef.current?.contains(target) &&
        !statusMenuRef.current?.contains(target)
      ) {
        setStatusOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (statusOpen) setStatusOpen(false)
      else if (versionOpen) setVersionOpen(false)
      else setMenuOpen(false)
    }
    document.addEventListener('mousedown', handler)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', handler)
      document.removeEventListener('keydown', onKey)
    }
  }, [menuOpen, versionOpen, statusOpen])

  const handlePick = useCallback(
    (index: number) => {
      setMenuOpen(false)
      onSwitch(index)
    },
    [onSwitch],
  )

  return (
    <div className="clipbar" ref={rootRef}>
      {/* 上一个 / 下一个 */}
      <button
        type="button"
        className="clipbar-nav"
        title="上一个 Clip (Q)"
        disabled={busy || !current || currentIndex <= 0}
        onClick={() => onSwitch(currentIndex - 1)}
      >
        <ChevronLeft className="size-[14px]" />
      </button>

      {/* 当前 clip 下拉触发器 */}
      <button
        type="button"
        className="clipbar-current"
        disabled={!current || busy}
        aria-expanded={menuOpen}
        aria-haspopup="listbox"
        onClick={() => setMenuOpen((v) => !v)}
      >
        <b className="truncate">{current ? current.displayName : '尚未获取 Clip'}</b>
        <span>
          {current
            ? `${currentIndex + 1} / ${queue.length}${current.sourceRefId ? ` · ${current.sourceRefId}` : ''}`
            : '0 / 0'}
        </span>
        {current && <ChevronDown className="ml-auto size-[11px] shrink-0 text-muted-foreground" />}
      </button>

      <button
        type="button"
        className="clipbar-nav"
        title="下一个 Clip (E)"
        disabled={busy || !current || currentIndex >= queue.length - 1}
        onClick={() => onSwitch(currentIndex + 1)}
      >
        <ChevronRight className="size-[14px]" />
      </button>

      {/* 队列下拉列表 */}
      {menuOpen && current && (
        <div className="clipbar-menu" role="listbox">
          <div className="clipbar-menu-head">
            <span>本次获取 {queue.length} 个 Clip</span>
            {/* Dataset 游标翻页：仅 Dataset 来源传入 pager 时渲染（左/右图标） */}
            {pager && (
              <span className="clipbar-pager">
                <button
                  type="button"
                  className="clipbar-pager-btn"
                  title="上一页"
                  disabled={busy || pager.loading || !pager.hasPrev}
                  onClick={pager.onPrev}
                >
                  <ChevronLeft className="size-[13px]" />
                </button>
                <span className="clipbar-pager-label">{pager.page + 1}</span>
                <button
                  type="button"
                  className="clipbar-pager-btn"
                  title="下一页"
                  disabled={busy || pager.loading || !pager.hasNext}
                  onClick={pager.onNext}
                >
                  <ChevronRight className="size-[13px]" />
                </button>
              </span>
            )}
          </div>
          {/* Dataset 筛选行（头部第二行）：[增|全] [状态 ▾] [版本 ▾]；仅 dataset 来源渲染 */}
          {filters && (
            <div className="clipbar-menu-filters">
              {/* 增/全 switch：增 = addedOnly true，全 = false；点击当前段无效 */}
              <span
                className="clipbar-switch"
                role="group"
                aria-label="增/全"
                title="增：仅本版本相对上一版本新增；全：截至本版本全部数据（去重）"
              >
                <button
                  type="button"
                  className={filters.addedOnly ? 'on' : ''}
                  disabled={busy || pager?.loading}
                  aria-pressed={filters.addedOnly}
                  onClick={() => {
                    if (!filters.addedOnly) filters.onAddedOnlyChange(true)
                  }}
                >
                  增
                </button>
                <button
                  type="button"
                  className={!filters.addedOnly ? 'on' : ''}
                  disabled={busy || pager?.loading}
                  aria-pressed={!filters.addedOnly}
                  onClick={() => {
                    if (filters.addedOnly) filters.onAddedOnlyChange(false)
                  }}
                >
                  全
                </button>
              </span>
              {/* 状态下拉：未选显示「状态」（= 全部）；菜单 全部 / 可送标 / 不可送标 */}
              <span className="clipbar-version">
                <button
                  ref={statusBtnRef}
                  type="button"
                  className={`clipbar-version-btn ${statusOpen ? 'open' : ''} ${filters.status ? '' : 'muted'}`}
                  disabled={busy || pager?.loading}
                  aria-expanded={statusOpen}
                  aria-haspopup="listbox"
                  title={filters.status ? DATASET_STATUS_LABEL[filters.status] : '按状态筛选（默认全部）'}
                  onClick={toggleStatusMenu}
                >
                  <span className="clipbar-version-value">{filters.status ? DATASET_STATUS_LABEL[filters.status] : '状态'}</span>
                  <ChevronDown className="size-[11px] shrink-0" />
                </button>
                {statusOpen && (
                  <div
                    ref={statusMenuRef}
                    className="clipbar-version-menu"
                    role="listbox"
                    aria-label="Clip 状态"
                  >
                    {(['', 'AVAILABLE', 'UNAVAILABLE'] as const).map((s) => {
                      const active = filters.status === s
                      return (
                        <button
                          key={s || 'ALL'}
                          type="button"
                          role="option"
                          aria-selected={active}
                          className={`clipbar-version-item ${active ? 'active' : ''}`}
                          onClick={() => {
                            setStatusOpen(false)
                            if (!active) filters.onStatusChange(s)
                          }}
                        >
                          {active ? (
                            <CheckCircle2 className="size-[13px] shrink-0" />
                          ) : (
                            <span className="size-[13px] shrink-0" />
                          )}
                          {s ? DATASET_STATUS_LABEL[s] : '全部'}
                        </button>
                      )
                    })}
                  </div>
                )}
              </span>
              {/* Dataset 版本下拉：仅 dataset 来源且入口携带 datasetId 时传入 */}
              {versionPicker && (
                <span className="clipbar-version">
                  <button
                    ref={versionBtnRef}
                    type="button"
                    className={`clipbar-version-btn ${versionOpen ? 'open' : ''}`}
                    disabled={
                      busy || pager?.loading || versionPicker.loading || versionPicker.versions.length === 0
                    }
                    aria-expanded={versionOpen}
                    aria-haspopup="listbox"
                    title="切换数据集版本"
                    onClick={toggleVersionMenu}
                  >
                    {versionPicker.loading ? (
                      <Loader2 className="size-[11px] shrink-0 animate-spin" />
                    ) : (
                      <span className="clipbar-version-value">{versionPicker.selected || '无版本'}</span>
                    )}
                    <ChevronDown className="size-[11px] shrink-0" />
                  </button>
                  {versionOpen && (
                    <div
                      ref={versionMenuRef}
                      className="clipbar-version-menu"
                      role="listbox"
                      aria-label="数据集版本"
                    >
                      {versionPicker.versions.map((v) => {
                        const active = v.versionNo === versionPicker.selected
                        return (
                          <button
                            key={v.versionNo}
                            type="button"
                            role="option"
                            aria-selected={active}
                            className={`clipbar-version-item ${active ? 'active' : ''}`}
                            onClick={() => {
                              setVersionOpen(false)
                              if (!active) versionPicker.onSwitch(v.versionNo)
                            }}
                          >
                            {active ? (
                              <CheckCircle2 className="size-[13px] shrink-0" />
                            ) : (
                              <span className="size-[13px] shrink-0" />
                            )}
                            {v.versionNo}
                          </button>
                        )
                      })}
                    </div>
                  )}
                </span>
              )}
            </div>
          )}
          <div className="clipbar-menu-rows">
            {queue.map((item, i) => (
              <button
                key={item.clipRoot}
                type="button"
                role="option"
                aria-selected={i === currentIndex}
                title={item.clipRoot}
                className={`clipbar-opt ${i === currentIndex ? 'on' : ''}`}
                onClick={() => handlePick(i)}
              >
                <span className="n">{i + 1}</span>
                <b>{item.displayName}</b>
                {item.sourceRefId && <span className="src">{item.sourceRefId}</span>}
                <small>
                  {[item.processStatus, item.vehicleId, item.durationSec != null ? `${item.durationSec}s` : null]
                    .filter(Boolean)
                    .join(' · ') || item.clipRoot}
                </small>
              </button>
            ))}
          </div>
          {missing.length > 0 && (
            <div className="clipbar-menu-miss">未找到 {missing.length} 个：{missing.join('、')}</div>
          )}
        </div>
      )}
    </div>
  )
}

export default memo(ClipSwitchBar)
