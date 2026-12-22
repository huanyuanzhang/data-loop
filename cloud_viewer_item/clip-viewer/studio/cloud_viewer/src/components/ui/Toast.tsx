/**
 * Toast - 轻量全局提示（顶部居中浮层）
 *
 * 行业通用错误/提示展示方式：模块级单例 + ToastHost 渲染，
 * 业务代码任意位置调用 {@link showToast} 即可，无需 props 透传。
 *
 * 特性：
 *   - 顶部居中固定（fixed + z-index 最上层），不占用布局空间
 *   - 4 秒自动消失，可点 × 手动关闭
 *   - 最多同屏 3 条，新消息追加在底部
 *
 * @module components/ui/Toast
 */

import { memo, useEffect, useState } from 'react'
import { X } from 'lucide-react'

/** Toast 类型（决定底色：success 成功绿 / info 中性深灰蓝 / error 错误红） */
export type ToastType = 'success' | 'info' | 'error'

interface ToastItem {
  id: number
  msg: string
  type: ToastType
}

/** 单条默认存活时长（ms） */
const DEFAULT_DURATION = 4000
/** 同屏上限 */
const MAX_VISIBLE = 3

let counter = 0
let items: ToastItem[] = []
const listeners = new Set<(items: ToastItem[]) => void>()

/** 同文案去重窗口（ms）：窗口内重复文案不再追加新条目 */
const DEDUPE_WINDOW = DEFAULT_DURATION
let lastMsg = ''
let lastMsgAt = 0

function emit() {
  const snapshot = [...items]
  listeners.forEach((l) => l(snapshot))
}

/** 关闭指定 toast */
export function dismissToast(id: number) {
  items = items.filter((i) => i.id !== id)
  emit()
}

/**
 * 弹出一条顶部居中 toast
 *
 * @param msg 提示文本（错误场景建议携带上下文，如「PingCode 查询失败：账号未登录」）
 * @param duration 自动消失时长（ms），默认 4000
 * @param type 类型（底色）：success 成功 / info 中性 / error 错误（默认）
 */
export function showToast(msg: string, duration = DEFAULT_DURATION, type: ToastType = 'error') {
  // 同文案短窗口去重：同一提示在存活期内重复触发时静默跳过，避免堆叠刷屏
  const now = Date.now()
  if (msg === lastMsg && now - lastMsgAt < DEDUPE_WINDOW) return
  lastMsg = msg
  lastMsgAt = now

  const item: ToastItem = { id: ++counter, msg, type }
  items = [...items, item].slice(-MAX_VISIBLE)
  emit()
  window.setTimeout(() => dismissToast(item.id), duration)
}

/** Toast 渲染宿主（页面根部挂载一次） */
export const ToastHost = memo(function ToastHost() {
  const [list, setList] = useState<ToastItem[]>([])

  useEffect(() => {
    const listener = (next: ToastItem[]) => setList(next)
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }, [])

  if (list.length === 0) return null

  return (
    <div className="toast-stack" role="alert">
      {list.map((item) => (
        <div key={item.id} className={`toast-item toast-${item.type}`}>
          <span className="toast-msg">{item.msg}</span>
          <button
            type="button"
            className="toast-close"
            aria-label="关闭提示"
            onClick={() => dismissToast(item.id)}
          >
            <X className="size-[12px]" />
          </button>
        </div>
      ))}
    </div>
  )
})
