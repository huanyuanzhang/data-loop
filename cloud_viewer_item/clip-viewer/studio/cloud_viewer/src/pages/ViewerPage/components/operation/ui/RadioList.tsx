/**
 * RadioList - 单选列表（暗夜金色风格）
 *
 * React best practices:
 *   - rerender-memo: memo 包裹
 */

import { memo } from 'react'

interface RadioOption<T extends string> {
  id: T
  label: string
}

interface RadioListProps<T extends string> {
  options: ReadonlyArray<RadioOption<T>>
  value: T
  onChange: (value: T) => void
}

function RadioList<T extends string>({
  options,
  value,
  onChange,
}: RadioListProps<T>) {
  return (
    <div className="flex flex-col gap-1">
      {options.map((opt) => {
        const selected = opt.id === value
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            className={[
              'flex cursor-pointer items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm transition-colors duration-150',
              selected
                ? 'bg-amber-500/10 text-amber-300'
                : 'text-zinc-400 hover:bg-white/5 hover:text-zinc-200',
            ].join(' ')}
          >
            <span
              className={[
                'flex size-4 items-center justify-center rounded-full border transition-colors',
                selected ? 'border-amber-500' : 'border-zinc-600',
              ].join(' ')}
            >
              {selected && (
                <span className="size-2 rounded-full bg-amber-500" />
              )}
            </span>
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}

export default memo(RadioList) as <T extends string>(
  props: RadioListProps<T>,
) => React.ReactElement
