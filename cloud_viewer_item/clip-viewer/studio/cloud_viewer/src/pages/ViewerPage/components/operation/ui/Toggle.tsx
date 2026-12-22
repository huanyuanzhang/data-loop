/**
 * Toggle - 通用开关（clip-viewer 风格）
 *
 * 视觉规格（对齐 clip-viewer .switch）：
 *   - 容器 36×20，圆角 10px
 *   - dot 16×16，translateX 16px
 *   - 未激活：border-strong 灰底
 *   - 激活：品牌蓝底
 *
 * React best practices:
 *   - rerender-functional-setstate: 外部传受控 value + onChange
 *   - rerender-memo: memo 包裹
 */

import { memo } from 'react'

interface ToggleProps {
  checked: boolean
  onChange: (checked: boolean) => void
}

function Toggle({ checked, onChange }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="relative inline-flex h-[20px] w-[36px] shrink-0 cursor-pointer items-center rounded-[10px] transition-colors duration-200"
      style={{
        backgroundColor: checked
          ? 'hsl(var(--primary))'
          : 'hsl(var(--border-strong))',
      }}
    >
      <span
        className="absolute left-[2px] top-[2px] size-[16px] rounded-full bg-white transition-transform duration-200"
        style={{
          transform: checked ? 'translateX(16px)' : 'translateX(0)',
          boxShadow: 'var(--shadow-sm)',
        }}
      />
    </button>
  )
}

export default memo(Toggle)
