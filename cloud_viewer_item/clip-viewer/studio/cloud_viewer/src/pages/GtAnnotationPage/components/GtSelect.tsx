/**
 * GtSelect —— GT title 条通用单选下拉（类型 / 标注版本）
 *
 * <p>自定义下拉替代原生 select：面板恒定位触发器下方（top: calc(100% + 6px)），
 * 根治 macOS 原生 select 把选中项锚定到选择框、默认选末项时向上展开的问题。
 * 复用 side-select-menu 范式（同 PointCloudDropdowns）：点外关闭、选中回写并收起。
 *
 * @module pages/GtAnnotationPage/components/GtSelect
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronDown, CheckCircle2 } from 'lucide-react'

interface GtSelectProps {
  /** 当前选中值（'' → 显示 placeholder） */
  value: string
  /** 选项清单（目录树序，不排序） */
  options: string[]
  /** 无选项占位文案 */
  placeholder: string
  onChange: (value: string) => void
}

export default function GtSelect({ value, options, placeholder, onChange }: GtSelectProps) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  // 点击外部关闭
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

  const handleSelect = useCallback(
    (v: string) => {
      onChange(v)
      setOpen(false)
    },
    [onChange],
  )

  const disabled = options.length === 0

  return (
    <div ref={ref} className="gt-select">
      <button
        type="button"
        className="gt-select-trigger"
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => setOpen((v) => !v)}
      >
        <span>{value || placeholder}</span>
        <ChevronDown className="gt-select-chevron" />
      </button>

      {open && !disabled && (
        <div className="side-select-menu gt-select-menu">
          <div className="side-select-menu-list">
            {options.map((opt) => {
              const active = opt === value
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => handleSelect(opt)}
                  className={`side-select-item ${active ? 'active' : ''}`}
                >
                  {active ? (
                    <CheckCircle2 className="size-[15px] shrink-0 text-primary" strokeWidth={2.2} />
                  ) : (
                    <span className="size-[15px] shrink-0" />
                  )}
                  <span className="side-select-item-name">{opt}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
