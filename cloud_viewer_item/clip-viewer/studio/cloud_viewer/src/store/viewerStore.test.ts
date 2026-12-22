/**
 * store 骨架单测 —— deriveSource 纯函数 + 工厂初始态 + engines 非响应式槽位
 *
 * @module store/viewerStore.test
 */

import { describe, expect, it, vi } from 'vitest'

import { deriveSource } from './slices/dataSlice'
import { selectTotalFrames } from './slices/frameClockSlice'
import { createViewerStore } from './viewerStore'
import type { EntrySource } from '../types'
import type { AnnotationDraft } from '../types/annotation'

/** 最小合法标注草稿夹具（供 annotation setter 单测） */
const draft = (gid: number): AnnotationDraft => ({
  gid,
  id: gid,
  user: '张三',
  updatedAt: '',
  kind: 'miss',
  status: 'recording',
  type: 'car',
  f0: 1,
  f1: null,
  single: false,
  x0: 0,
  y0: 0,
  z0: 0,
  x1: null,
  y1: null,
  z1: 0,
  l: 4,
  w: 1.8,
  h: 1.6,
  hd: 0,
})

const labelEntry: EntrySource = { kind: 'label', rawUrl: 'https://example.com/clip_raw_data.json' }
const standardEntry: EntrySource = { kind: 'standard', clipRoot: 'bos:/bucket/clip' }

describe('deriveSource', () => {
  it('label 入口直取 entrySource', () => {
    expect(deriveSource(labelEntry, '', '', '')).toBe(labelEntry)
  })

  it('路径/版本/Profile 任一缺失返回 null', () => {
    expect(deriveSource(null, '', '', '')).toBeNull()
    expect(deriveSource(null, '/data/clip', '', '')).toBeNull()
    expect(deriveSource(null, '/data/clip', 'v1', '')).toBeNull()
    expect(deriveSource(standardEntry, '', 'v1', 'p1')).toBeNull()
  })

  it('三要素齐备派生 clip 数据源', () => {
    expect(deriveSource(null, '/data/clip', 'v1', 'p1')).toEqual({
      kind: 'clip',
      clipRoot: '/data/clip',
      version: 'v1',
      profile: 'p1',
    })
  })
})

describe('createViewerStore', () => {
  it('默认入口：rootPath 空 / source null / 帧时钟初始态', () => {
    const store = createViewerStore()
    const s = store.getState()
    expect(s.rootPath).toBe('')
    expect(s.source).toBeNull()
    expect(s.currentFrameIndex).toBe(0)
    expect(s.isPlaying).toBe(false)
    expect(s.speed).toBe(1)
    expect(selectTotalFrames(s)).toBe(0)
    expect(s.viewMode).toBe('quick')
    expect(s.quickCameraIds).toEqual(['front_long', 'front_wide'])
    expect(s.gtStatus).toBe('empty')
    expect(s.showAll2d).toBe(false)
  })

  it('standard 入口预填 rootPath', () => {
    const store = createViewerStore(standardEntry)
    expect(store.getState().rootPath).toBe('bos:/bucket/clip')
    expect(store.getState().source).toBeNull()
  })

  it('label 入口 source 直取', () => {
    const store = createViewerStore(labelEntry)
    expect(store.getState().source).toBe(labelEntry)
  })

  it('setSelectedVersion/Profile 同步重算 source', () => {
    const store = createViewerStore()
    store.getState().setRootPath('/data/clip')
    expect(store.getState().source).toBeNull()
    store.getState().setSelectedVersion('v1')
    store.getState().setSelectedProfile('p1')
    expect(store.getState().source).toEqual({
      kind: 'clip',
      clipRoot: '/data/clip',
      version: 'v1',
      profile: 'p1',
    })
  })

  it('resetData 重置数据态但保留 entrySource', () => {
    const store = createViewerStore(standardEntry)
    store.getState().setSelectedVersion('v1')
    store.getState().setSelectedProfile('p1')
    store.getState().setLoading(true)
    store.getState().resetData()
    const s = store.getState()
    expect(s.entrySource).toBe(standardEntry)
    expect(s.rootPath).toBe('bos:/bucket/clip')
    expect(s.selectedVersion).toBe('')
    expect(s.loading).toBe(false)
    expect(s.source).toBeNull()
  })

  it('engines 槽位：registerEngines 原地更新，恒等不变且不触发订阅', () => {
    const store = createViewerStore()
    const engines = store.getState().engines
    const listener = vi.fn()
    const unsub = store.subscribe(listener)
    const playback = { isPlaying: false, isWaiting: false, play: () => {}, pause: () => {}, toggle: () => {} }
    store.getState().registerEngines({ playback })
    expect(store.getState().engines).toBe(engines)
    expect(engines.playback).toBe(playback)
    expect(listener).not.toHaveBeenCalled()
    unsub()
  })

  it('frameClock actions 委托 engines.playback', () => {
    const store = createViewerStore()
    const play = vi.fn()
    const pause = vi.fn()
    const toggle = vi.fn()
    store.getState().registerEngines({
      playback: { isPlaying: false, isWaiting: false, play, pause, toggle },
    })
    store.getState().play()
    expect(play).toHaveBeenCalledTimes(1)
    store.getState().toggle()
    expect(toggle).toHaveBeenCalledTimes(1)
    store.getState().seek(42)
    expect(pause).toHaveBeenCalledTimes(1)
    expect(store.getState().currentFrameIndex).toBe(42)
  })

  it('camera 条添加按规范顺序重排 / 默认 2 路不可删', () => {
    const store = createViewerStore()
    store.getState().addQuickCamera('leftrear_wide')
    store.getState().addQuickCamera('leftfront_wide')
    expect(store.getState().quickCameraIds).toEqual([
      'front_long',
      'front_wide',
      'leftfront_wide',
      'leftrear_wide',
    ])
    store.getState().removeQuickCamera('front_long')
    expect(store.getState().quickCameraIds).toContain('front_long')
    store.getState().removeQuickCamera('leftrear_wide')
    expect(store.getState().quickCameraIds).not.toContain('leftrear_wide')
  })

  it('pointCloud toggleLidar 增删互逆', () => {
    const store = createViewerStore()
    store.getState().toggleLidar('front_long')
    expect(store.getState().selectedLidarIds.has('front_long')).toBe(true)
    store.getState().toggleLidar('front_long')
    expect(store.getState().selectedLidarIds.has('front_long')).toBe(false)
  })

  it('annotation 折线增删移镜像 ViewerPage 逻辑', () => {
    const store = createViewerStore()
    const lineA = [{ x: 0, y: 0, z: 0 }]
    const lineB = [{ x: 1, y: 1, z: 1 }]
    store.getState().lineComplete(lineA)
    store.getState().lineComplete(lineB)
    expect(store.getState().annotationLines).toEqual([lineA, lineB])
    const moved = [{ x: 2, y: 2, z: 2 }]
    store.getState().lineMove(0, moved)
    expect(store.getState().annotationLines[0]).toBe(moved)
    store.getState().lineRemove(1)
    expect(store.getState().annotationLines).toEqual([moved])
  })

  it('ui refreshTree 递增 treeNonce / toggleFocus 互逆', () => {
    const store = createViewerStore()
    store.getState().refreshTree()
    store.getState().refreshTree()
    expect(store.getState().treeNonce).toBe(2)
    store.getState().toggleFocus()
    expect(store.getState().focusMode).toBe(true)
    store.getState().setFocusMode(false)
    expect(store.getState().focusMode).toBe(false)
  })

  it('ui viewMode/selectedFile/treeRefreshing/projection/header setter', () => {
    const store = createViewerStore()
    const s = () => store.getState()
    expect(s().viewMode).toBe('quick')
    s().setViewMode('point')
    expect(s().viewMode).toBe('point')
    expect(s().selectedFile).toBeNull()
    s().setSelectedFile('a/b.pcd')
    expect(s().selectedFile).toBe('a/b.pcd')
    s().setSelectedFile(null)
    expect(s().selectedFile).toBeNull()
    expect(s().treeRefreshing).toBe(false)
    s().setTreeRefreshing(true)
    expect(s().treeRefreshing).toBe(true)
    expect(s().projectionEnabled).toBe(false)
    s().toggleProjection()
    expect(s().projectionEnabled).toBe(true)
    s().toggleProjection()
    expect(s().projectionEnabled).toBe(false)
    s().setHeader({ clipNo: 'C1', clipRoot: 'bos:/b/c', pingCode: 'P1' })
    expect(s().header).toEqual({ clipNo: 'C1', clipRoot: 'bos:/b/c', pingCode: 'P1' })
  })

  it('annotation 共享态初值镜像 useAnnotation 原 useState', () => {
    const s = createViewerStore().getState()
    expect(s.drafts).toEqual([])
    expect(s.active).toBeNull()
    expect(s.sel.size).toBe(0)
    expect(s.correcting).toBe(false)
    expect(s.snap).toBeNull()
    expect(s.excludedIds.size).toBe(0)
    expect(s.headingFix).toEqual({})
    expect(s.saveWhy).toBe('')
    expect(s.missArm).toBe(0)
    expect(s.fpArm).toBe(false)
    expect(s.hdArm).toBe(false)
    expect(s.activeKf).toBe('start')
    expect(s.clickPt).toBeNull()
    expect(s.tagRecs).toEqual([])
    expect(s.obstacleSnapshots).toEqual([])
    expect(s.submitting).toBe(false)
    expect(s.resultsLoading).toBe(false)
  })

  it('annotation setter 值更新与函数式更新（函数式对最新态求值）', () => {
    const store = createViewerStore()
    const s = () => store.getState()
    s().setMissArm(1)
    expect(s().missArm).toBe(1)
    s().setMissArm((prev) => prev + 1)
    expect(s().missArm).toBe(2)
    s().setSaveWhy('a')
    s().setSaveWhy((prev) => prev + 'b')
    expect(s().saveWhy).toBe('ab')
    s().setSel((prev) => new Set(prev).add(7))
    expect(s().sel.has(7)).toBe(true)
    s().setSel((prev) => {
      const next = new Set(prev)
      next.delete(7)
      return next
    })
    expect(s().sel.has(7)).toBe(false)
    s().setDrafts([draft(1)])
    s().setDrafts((prev) => [...prev, draft(2)])
    expect(s().drafts.map((d) => d.gid)).toEqual([1, 2])
    s().setActive(draft(1))
    expect(s().active?.gid).toBe(1)
    s().setActive((prev) => (prev ? { ...prev, gid: 9 } : prev))
    expect(s().active?.gid).toBe(9)
    s().setActive(null)
    expect(s().active).toBeNull()
  })

  it('annotation 函数式更新内嵌套另一 setter（镜像 setDraftField）最终态一致', () => {
    const store = createViewerStore()
    const s = () => store.getState()
    s().setDrafts([draft(1)])
    s().setActive(draft(1))
    s().setActive((prev) => {
      if (!prev) return prev
      const updated = { ...prev, hd: 45 }
      s().setDrafts((ds) => ds.map((d) => (d.gid === prev.gid ? { ...d, hd: 45 } : d)))
      return updated
    })
    expect(s().active?.hd).toBe(45)
    expect(s().drafts[0].hd).toBe(45)
  })

  it('annotation clearLines 空数组保持引用稳定 / 非空清空', () => {
    const store = createViewerStore()
    const empty = store.getState().annotationLines
    store.getState().clearLines()
    expect(store.getState().annotationLines).toBe(empty)
    store.getState().lineComplete([{ x: 0, y: 0, z: 0 }])
    expect(store.getState().annotationLines.length).toBe(1)
    store.getState().clearLines()
    expect(store.getState().annotationLines).toEqual([])
    expect(store.getState().annotationLines).not.toBe(empty)
  })
})