/**
 * BatchInputModal - 批量输入弹窗（设计图 #batchModal 移植）
 *
 * 交互约定（与用户确认）：
 *   - PingCode ID：支持换行 / 逗号 / 空格 / 分号分隔，自动去重
 *   - 数据路径：仅按换行分隔（路径本身可能含逗号），自动去重
 *   - 确定时上抛去重后的值列表，单值由调用方回填输入框
 *
 * 遵循 React best practices:
 *   - rerender-functional-setstate: setText 受控
 *   - rerender-derived-state-no-effect: 识别数量 / 去重数量在 render 中派生
 */

import { memo, useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

import type { DataSourceInputType } from '../../../../types'

/** 分隔符拆分：路径仅按换行（路径可含逗号），PingCode 按空白/逗号/分号 */
function splitRaw(raw: string, type: DataSourceInputType): string[] {
  const parts = type === 'path' ? raw.split(/\r?\n/) : raw.split(/[\s,，;；]+/)
  return parts.map((x) => x.trim()).filter(Boolean)
}

/** 拆分并去重（保持原序） */
export function parseValues(raw: string, type: DataSourceInputType): string[] {
  return [...new Set(splitRaw(raw, type))]
}

interface BatchInputModalProps {
  /** 输入类型（决定标题 / 提示 / 分隔规则） */
  type: DataSourceInputType
  /** 初始值（批量已应用时回填已有列表，否则取单行输入） */
  initialValue: string
  /** 确定：上抛去重后的值列表 */
  onApply: (values: string[]) => void
  /** 关闭（取消 / 蒙层 / Esc / ✕） */
  onClose: () => void
}

/** 批量输入弹窗 */
function BatchInputModal({ type, initialValue, onApply, onClose }: BatchInputModalProps) {
  const [text, setText] = useState(initialValue)
  const label = type === 'pingcode' ? 'PingCode ID' : '数据路径'
  const hint =
    type === 'pingcode'
      ? '粘贴多个 PingCode ID，支持换行 / 逗号 / 空格分隔，自动去重，一次查询全部命中。'
      : '每行一个数据路径（bos:/ 或本地路径），自动去重，一次查询全部命中。'
  const placeholder =
    type === 'pingcode' ? 'L4-19106\nL4-19107' : 'bos:/adc-data-process-prod/clips/…'

  // 派生：识别数量与去重数量（无 effect）
  const rawCount = splitRaw(text, type).length
  const values = parseValues(text, type)
  const dupCount = rawCount - values.length

  // Esc 关闭（与 FilePreviewModal 同款）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const handleOk = useCallback(() => {
    if (values.length === 0) return
    onApply(values)
  }, [values, onApply])

  // Portal 挂到 body：弹窗若渲染在左栏内部，会被侧栏容器的
  // overflow-hidden + transform 动画（slide-in）裁剪，position:fixed 失效
  return createPortal(
    // 点击遮罩不关闭：仅通过关闭按钮 / Esc 退出，避免误触丢失已输入内容
    <div className="pv-backdrop" role="presentation">
      <div
        className="batch-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`批量输入 ${label}`}
      >
        <header className="batch-modal-head">
          <h3>批量输入 {label}</h3>
          <button type="button" className="batch-modal-close" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </header>

        <div className="batch-modal-body">
          <div className="batch-modal-hint">{hint}</div>
          <textarea
            className="batch-modal-text"
            value={text}
            placeholder={placeholder}
            spellCheck={false}
            autoFocus
            onChange={(e) => setText(e.target.value)}
          />
          <div className="batch-modal-stat">
            {values.length > 0
              ? `已识别 ${values.length} 个 ${label}${dupCount > 0 ? `（已自动去重 ${dupCount} 个）` : ''}`
              : ''}
          </div>
        </div>

        <footer className="batch-modal-foot">
          <button type="button" className="btn-page" onClick={() => setText('')}>
            清空
          </button>
          <button type="button" className="btn-page" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn-page primary"
            disabled={values.length === 0}
            onClick={handleOk}
          >
            确定并查询
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  )
}

export default memo(BatchInputModal)
