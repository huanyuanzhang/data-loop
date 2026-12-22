/**
 * FrameTimeModal - 帧时间详情弹窗（设计稿 #frameTimeModal 移植）
 *
 * 展示单个连续打标区间的逐帧时间点：
 *   摘要行（标签 · 帧范围 · 帧数）+ 「帧 | 时间点」表格。
 *
 * 时间点由区间起止纳秒时间戳线性插值（BigInt 运算，
 * 纳秒值超出 Number.MAX_SAFE_INTEGER，不可用 number 直接运算），
 * 末帧强制取 lastFrameTs 以消除整除截断误差。
 *
 * 无障碍（对齐设计稿）：打开聚焦关闭按钮、Esc 关闭、
 * Tab 在关闭按钮与滚动列表间循环、关闭后焦点还原触发按钮。
 *
 * @module pages/ViewerPage/components/workbench/components/FrameTimeModal
 */

import { memo, useEffect, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'

import type { ClipTagSummarySegment } from '../../../../../services/clipTagSummaryApi'

interface FrameTimeModalProps {
  /** 摘要前缀：标签展示值（或标签名） */
  label: string
  /** 目标连续区间 */
  segment: ClipTagSummarySegment
  /** 关闭（✕ / Esc / 遮罩点击），焦点还原由本组件内部处理 */
  onClose: () => void
  /** 触发弹窗的按钮（关闭后还原焦点） */
  trigger?: HTMLElement | null
}

/** 纳秒时间戳 → 'YYYY-MM-DD HH:mm:ss.SSS'（毫秒部分纳秒整除截断） */
function formatNs(ns: bigint): string {
  const d = new Date(Number(ns / 1_000_000n))
  const p = (n: number) => String(n).padStart(2, '0')
  return (
    `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ` +
    `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, '0')}`
  )
}

/** 逐帧时间点：起止纳秒线性插值（BigInt），单帧区间退化为起点 */
function useFrameTimes(segment: ClipTagSummarySegment) {
  return useMemo(() => {
    const firstNo = segment.firstFrameNo
    const lastNo = Math.max(segment.lastFrameNo, firstNo)
    const count = lastNo - firstNo + 1
    const firstTs = BigInt(segment.firstFrameTs || '0')
    const lastTs = BigInt(segment.lastFrameTs || segment.firstFrameTs || '0')
    const step = count > 1 ? (lastTs - firstTs) / BigInt(count - 1) : 0n
    return Array.from({ length: count }, (_, i) => {
      // 末帧直接取 lastFrameTs，避免整除截断造成的末帧漂移
      const ts = i === count - 1 ? lastTs : firstTs + step * BigInt(i)
      return { frameNo: firstNo + i, time: formatNs(ts) }
    })
  }, [segment])
}

function FrameTimeModal({ label, segment, onClose, trigger }: FrameTimeModalProps) {
  const closeRef = useRef<HTMLButtonElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  const firstNo = segment.firstFrameNo
  const lastNo = Math.max(segment.lastFrameNo, firstNo)
  const count = lastNo - firstNo + 1
  const rows = useFrameTimes(segment)

  // 打开：聚焦关闭按钮；卸载：焦点还原触发按钮
  useEffect(() => {
    closeRef.current?.focus()
    return () => trigger?.focus()
  }, [trigger])

  // Esc 关闭 + Tab 焦点循环（关闭按钮 ↔ 滚动列表）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
        return
      }
      if (e.key === 'Tab') {
        const close = closeRef.current
        const list = scrollRef.current
        if (e.shiftKey && document.activeElement === close) {
          e.preventDefault()
          list?.focus()
        } else if (!e.shiftKey && document.activeElement === list) {
          e.preventDefault()
          close?.focus()
        }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  return createPortal(
    <div
      className="pv-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="batch-modal frame-time-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="frame-time-title"
        aria-describedby="frame-time-summary"
      >
        <header className="batch-modal-head">
          <h3 id="frame-time-title">帧时间详情</h3>
          <button
            ref={closeRef}
            type="button"
            className="batch-modal-close"
            onClick={onClose}
            aria-label="关闭详情"
          >
            ✕
          </button>
        </header>

        <div className="frame-time-body">
          <div className="frame-time-summary" id="frame-time-summary">
            {label} · F{firstNo}
            {lastNo !== firstNo ? `–F${lastNo}` : ''} · 共 {count} 帧
          </div>
          <div className="frame-time-scroll" ref={scrollRef} tabIndex={0} aria-label="逐帧时间列表">
            <table className="frame-time-table">
              <thead>
                <tr>
                  <th scope="col">帧</th>
                  <th scope="col">时间点</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.frameNo}>
                    <td>F{r.frameNo}</td>
                    <td>{r.time}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}

export default memo(FrameTimeModal)
