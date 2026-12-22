/**
 * GtFailureToast 单测（M4-7）：
 * 单发 / burst 合并 / 同帧去重 / 切帧重置计数 / 切版本清 surfaced / dispose。
 *
 * @module pages/GtAnnotationPage/gt/gtFailureToast.test
 */

import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

import { GtFailureToast } from './gtFailureToast'

let emit: Mock<(msg: string) => void>

beforeEach(() => {
  vi.useFakeTimers()
  emit = vi.fn<(msg: string) => void>()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('聚合节流', () => {
  it('单发：400ms 后 emit「1 帧 GT 加载失败」，窗口内不弹', () => {
    const toast = new GtFailureToast(emit)
    toast.failed(1)
    vi.advanceTimersByTime(399)
    expect(emit).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(emit).toHaveBeenCalledTimes(1)
    expect(emit).toHaveBeenCalledWith('1 帧 GT 加载失败')
  })

  it('burst 合并：窗口内 3 帧失败 → 一条「3 帧 GT 加载失败」', () => {
    const toast = new GtFailureToast(emit)
    toast.failed(1)
    vi.advanceTimersByTime(100)
    toast.failed(2)
    vi.advanceTimersByTime(100)
    toast.failed(3)
    vi.advanceTimersByTime(400)
    expect(emit).toHaveBeenCalledTimes(1)
    expect(emit).toHaveBeenCalledWith('3 帧 GT 加载失败')
  })

  it('自定义 debounceMs', () => {
    const toast = new GtFailureToast(emit, 100)
    toast.failed(1)
    vi.advanceTimersByTime(100)
    expect(emit).toHaveBeenCalledTimes(1)
  })
})

describe('去重与重置', () => {
  it('同帧去重：重复 failed 不重复计数 / 不重弹', () => {
    const toast = new GtFailureToast(emit)
    toast.failed(1)
    toast.failed(1)
    vi.advanceTimersByTime(400)
    expect(emit).toHaveBeenCalledTimes(1)
    expect(emit).toHaveBeenCalledWith('1 帧 GT 加载失败')
    // 同版本内回旧失败帧 → 不再提示
    toast.failed(1)
    vi.advanceTimersByTime(400)
    expect(emit).toHaveBeenCalledTimes(1)
  })

  it('切帧重置计数：窗口内 frameChanged → 不弹；surfaced 保留', () => {
    const toast = new GtFailureToast(emit)
    toast.failed(1)
    toast.frameChanged()
    vi.advanceTimersByTime(400)
    expect(emit).not.toHaveBeenCalled()
    // surfaced 保留：旧失败帧不重弹
    toast.failed(1)
    vi.advanceTimersByTime(400)
    expect(emit).not.toHaveBeenCalled()
    // 新帧失败重新计数
    toast.failed(2)
    vi.advanceTimersByTime(400)
    expect(emit).toHaveBeenCalledTimes(1)
    expect(emit).toHaveBeenCalledWith('1 帧 GT 加载失败')
  })

  it('切版本清 surfaced：旧帧失败重新提示', () => {
    const toast = new GtFailureToast(emit)
    toast.failed(1)
    toast.versionChanged()
    vi.advanceTimersByTime(400)
    expect(emit).not.toHaveBeenCalled()
    toast.failed(1)
    vi.advanceTimersByTime(400)
    expect(emit).toHaveBeenCalledTimes(1)
    expect(emit).toHaveBeenCalledWith('1 帧 GT 加载失败')
  })

  it('dispose：清定时器不 flush', () => {
    const toast = new GtFailureToast(emit)
    toast.failed(1)
    toast.dispose()
    vi.advanceTimersByTime(400)
    expect(emit).not.toHaveBeenCalled()
  })
})