/**
 * SelectSection - 侧栏通用下拉选择区块（clip-viewer 风格）
 *
 * 布局：side-section + side-label + 自定义下拉（视觉复用 .side-select 系列类）
 *
 * 与 DatasetSection 的区别：内容无关的通用下拉，供「版本」「Profile」等复用，
 * 明确 props 化（label/options/value/onChange/disabled），符合 DRY。
 *
 * 遵循 React best practices:
 *   - rerender-memo: memo 包裹
 *   - client-event-listeners: 点击外部关闭用单一全局监听
 *   - rerender-functional-setstate: setOpen 函数式更新
 */

import { memo, useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ChevronDown, CheckCircle2 } from 'lucide-react'

/** 下拉选项 */
export interface SelectOption {
  value: string
  label: string
  /** 附加说明（如帧数 / 最新标记） */
  meta?: string
}

interface SelectSectionProps {
  /** 区块标题，如「版本」「Profile」 */
  label: string
  /** 选项列表 */
  options: SelectOption[]
  /** 当前选中值 */
  value: string
  /** 选中回调 */
  onChange: (value: string) => void
  /** 是否禁用（无选项时置灰） */
  disabled?: boolean
  /** 无选项时的占位文案 */
  placeholder?: string
  /** 下拉字段下方的附属内容（仍在同一 section 内，如 Profile 区块的标定切换附属行） */
  footer?: ReactNode
}

/**
 * 通用下拉选择区块（clip-viewer side-select 视觉）
 */
function SelectSection({
  label,
  options,
  value,
  onChange,
  disabled = false,
  placeholder = '请选择',
  footer,
}: SelectSectionProps) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  // 点击外部关闭（client-event-listeners: 单一全局监听）
  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  const handleToggle = useCallback(() => setOpen((v) => !v), [])
  const handleSelect = useCallback(
    (v: string) => {
      onChange(v)
      setOpen(false)
    },
    [onChange],
  )

  const current = options.find((o) => o.value === value)
  const isEmpty = options.length === 0

  return (
    <section className="side-section">
      <label className="side-label">{label}</label>

      <div ref={ref} className="relative">
        {/* 下拉触发器（商务风内嵌式字段） */}
        <button
          type="button"
          onClick={handleToggle}
          disabled={disabled || isEmpty}
          aria-expanded={open}
          aria-haspopup="listbox"
          className="side-select-btn flex items-center justify-between gap-[8px] text-left"
        >
          <span className={`truncate ${current ? 'font-mono text-[12px]' : 'text-muted-foreground'}`}>
            {current ? current.label : isEmpty ? placeholder : '请选择'}
          </span>
          <ChevronDown
            className={`size-[12px] shrink-0 transition-transform duration-200 ${
              open ? 'rotate-180 text-primary' : 'text-muted-foreground'
            }`}
          />
        </button>

        {/* 下拉列表（样式由 global.css .side-select-menu* 系列承载） */}
        {open && !isEmpty && (
          <div className="side-select-menu absolute left-0 right-0 top-full z-50 mt-[6px]">
            <div className="side-select-menu-head">
              <span className="side-select-menu-title">{label}</span>
              <span className="side-select-menu-count">{options.length}</span>
            </div>

            <div className="side-select-menu-list">
              {options.map((o) => {
                const isActive = o.value === value
                return (
                  <button
                    key={o.value}
                    type="button"
                    onClick={() => handleSelect(o.value)}
                    className={`side-select-item ${isActive ? 'active' : ''}`}
                  >
                    {isActive ? (
                      <CheckCircle2 className="size-[15px] shrink-0 text-primary" strokeWidth={2.2} />
                    ) : (
                      <span className="size-[15px] shrink-0" />
                    )}
                    <div className="flex min-w-0 flex-1 flex-col gap-[2px]">
                      <span className="side-select-item-name truncate">{o.label}</span>
                      {o.meta && <span className="side-select-item-meta">{o.meta}</span>}
                    </div>
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </div>

      {/* 附属内容（下拉字段下方，同一 section 内；下拉菜单为绝对定位浮层，不受其影响） */}
      {footer}
    </section>
  )
}

export default memo(SelectSection)