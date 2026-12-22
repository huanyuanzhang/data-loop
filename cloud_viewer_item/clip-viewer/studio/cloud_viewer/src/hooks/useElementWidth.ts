/**
 * useElementWidth - 监听元素宽度变化
 *
 * 返回 [ref, width]：
 *   - ref 绑到 DOM 元素上
 *   - width 在 useLayoutEffect 中同步测量，避免首次渲染为 0
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { RefCallback } from 'react'

export function useElementWidth<T extends HTMLElement>(): [RefCallback<T>, number] {
  const [width, setWidth] = useState(0)
  const elRef = useRef<T | null>(null)
  const observerRef = useRef<ResizeObserver | null>(null)

  const measure = useCallback(() => {
    if (elRef.current) {
      setWidth(elRef.current.getBoundingClientRect().width)
    }
  }, [])

  const setRef = useCallback<RefCallback<T>>((node) => {
    if (observerRef.current) {
      observerRef.current.disconnect()
      observerRef.current = null
    }
    elRef.current = node
    if (node) {
      observerRef.current = new ResizeObserver((entries) => {
        const entry = entries[0]
        if (entry) {
          setWidth(entry.contentRect.width)
        }
      })
      observerRef.current.observe(node)
    }
  }, [])

  useLayoutEffect(() => {
    measure()
  }, [measure])

  useEffect(() => {
    return () => {
      if (observerRef.current) {
        observerRef.current.disconnect()
        observerRef.current = null
      }
    }
  }, [])

  return [setRef, width]
}
