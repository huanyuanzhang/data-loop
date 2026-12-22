/**
 * ClipStatusCheckbox - clip 状态 checkbox（可送标 / 不可送标）
 *
 * 复用项目既有原生 checkbox 视觉族（accent-color: primary，同 annotation.css / TagPanel）。
 * 受控组件：checked = AVAILABLE；标签随状态显示 可送标 / 不可送标。
 * 提交制翻转（在途禁用显旧值、成功才翻转）由编排层 useDatasetItemStatus 负责。
 *
 * @module components/ClipStatusCheckbox
 */

import { memo } from 'react'
import { DATASET_STATUS_LABEL, type DatasetClipStatus } from '../types'

interface ClipStatusCheckboxProps {
  /** 当前生效状态（受控） */
  value: DatasetClipStatus
  /** 在途 / busy 时禁用 */
  disabled?: boolean
  onChange: (next: DatasetClipStatus) => void
}

function ClipStatusCheckbox({ value, disabled, onChange }: ClipStatusCheckboxProps) {
  return (
    <label className={`clip-status-check${value === 'AVAILABLE' ? ' on' : ''}`}>
      <input
        type="checkbox"
        checked={value === 'AVAILABLE'}
        disabled={disabled}
        onChange={() => onChange(value === 'AVAILABLE' ? 'UNAVAILABLE' : 'AVAILABLE')}
      />
      <span>{DATASET_STATUS_LABEL[value]}</span>
    </label>
  )
}

export default memo(ClipStatusCheckbox)