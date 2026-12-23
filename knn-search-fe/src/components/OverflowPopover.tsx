import { Popover } from 'antd'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

interface Props {
  text?: string | null
  className?: string
  empty?: ReactNode
  title?: string
  onPeek?: () => void
}

function contentOverflows(element: HTMLElement): boolean | null {
  if (element.clientWidth === 0) return null
  if (element.scrollWidth - element.clientWidth > 1) return true
  if (element.scrollHeight - element.clientHeight > 1) return true
  const parent = element.parentElement
  if (!parent) return false
  const clone = element.cloneNode(true) as HTMLElement
  clone.style.position = 'absolute'
  clone.style.visibility = 'hidden'
  clone.style.pointerEvents = 'none'
  clone.style.height = 'auto'
  clone.style.maxHeight = 'none'
  clone.style.display = 'block'
  clone.style.overflow = 'visible'
  clone.style.whiteSpace = 'normal'
  clone.style.webkitLineClamp = 'unset'
  clone.style.width = `${element.clientWidth}px`
  parent.appendChild(clone)
  const overflows = clone.getBoundingClientRect().height > element.clientHeight + 1
  clone.remove()
  return overflows
}

export function OverflowPopover({ text, className, empty, title, onPeek }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const overflowRef = useRef((text?.length ?? 0) > 42)
  const [overflow, setOverflow] = useState(overflowRef.current)

  const publish = (value: boolean) => {
    overflowRef.current = value
    setOverflow(value)
  }

  useLayoutEffect(() => {
    const element = ref.current
    if (!element || !text) return
    const measure = () => {
      const result = contentOverflows(element)
      if (result == null) return
      if (result) publish(true)
      else if (text.length <= 90) publish(false)
    }
    measure()
    const frame = window.requestAnimationFrame(measure)
    const fontsReady = document.fonts?.ready.then(measure)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(element)
    return () => {
      window.cancelAnimationFrame(frame)
      observer?.disconnect()
      void fontsReady
    }
  }, [text])

  const body = (
    <div
      ref={ref}
      className={className}
      data-overflow={overflow ? 'true' : 'false'}
      onMouseEnter={() => {
        if (overflowRef.current) onPeek?.()
      }}
      onClick={(event) => {
        if (overflowRef.current) {
          event.stopPropagation()
          onPeek?.()
        }
      }}
    >
      {text || empty}
    </div>
  )

  if (!text || !overflow) return body

  return (
    <Popover
      trigger={['hover', 'click']}
      mouseEnterDelay={0.15}
      title={title}
      content={<div className="overflow-popover-text">{text}</div>}
    >
      {body}
    </Popover>
  )
}
