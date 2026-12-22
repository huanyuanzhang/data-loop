/**
 * useClipSwitchHotkeys - Q/E 键盘切换上一个/下一个 Clip（精准防误触守卫链）
 *
 * 背景：沉浸模式（最大化）隐藏左栏后 ClipSwitchBar ←/→ 按钮不可见，需键盘切换；
 * 普通/沉浸两种模式都生效，防误触完全由守卫链承担。
 *
 * 守卫链（按成本从低到高短路，全过 = 确认切换意图才动作）：
 *   ① 物理键 KeyQ/KeyE（免疫 CapsLock/大小写）；
 *   ② 无修饰键（绝不劫持 Cmd+Q 等系统/浏览器快捷键）；
 *   ③ 非长按重复、非 IME 组合中（一次按下只切一次；拼音选词不切）；
 *   ④ 非加载/确认挂起/无当前 clip（与 ←/→ 按钮 disabled 同语义，规避 handleScan 竞态）；
 *   ⑤ 事件目标非「可见的文本输入上下文」（输入框打字不切；range 滑块等非文本
 *      控件聚焦不拦截；沉浸态隐藏输入框不视为打字上下文）；
 *   ⑥ 无打开的浮层（dialog/listbox/menu；不含 role=alert，Toast 不阻塞）。
 *
 * 动作：复用 useClipQueue.requestSwitch（越界忽略、草稿确认走现有弹窗）；
 * 反馈：成功短 Toast「已切换：name（i/n）」；首/末边界短 Toast「已是第一个/最后一个 Clip」。
 *
 * 遵循 React best practices:
 *   - client-event-listeners: 单一全局监听，仅挂载一次；
 *   - ref 桥接渲染期读最新状态（usePlayback 同款先例），避免高频重订阅。
 *
 * @module hooks/useClipSwitchHotkeys
 */

import { useEffect, useRef } from 'react'

import type { ClipQueueItem } from '../types'
import { showToast } from '../components/ui/Toast'

/** 非文本输入 type：聚焦这些控件不构成打字上下文（Q/E 在其上无原生语义） */
const NON_TEXT_INPUT_TYPES = new Set([
  'range',
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'file',
  'color',
  'image',
  'hidden',
])

/** 文本输入上下文：textarea/select/contentEditable/文本类 input（number 保留拦截，因接受 'e' 指数符；未知 type 保守拦截） */
function isTextContext(t: HTMLElement): boolean {
  if (t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable) return true
  if (t.tagName === 'INPUT') return !NON_TEXT_INPUT_TYPES.has((t as HTMLInputElement).type)
  return false
}

/** 可见性：中心点 elementFromPoint 命中自身或后代（尊重祖先 overflow 裁剪，可识别沉浸态宽度归零的隐藏输入框） */
function isVisible(t: HTMLElement): boolean {
  const r = t.getBoundingClientRect()
  if (r.width <= 0 || r.height <= 0) return false
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
  return hit === t || t.contains(hit)
}

interface UseClipSwitchHotkeysOptions {
  /** 与 ClipSwitchBar 按钮 disabled 同条件：scanning || loading || datasetPager.loading */
  busy: boolean
  queue: ClipQueueItem[]
  currentIndex: number
  /** 草稿确认弹窗挂起（非空拦截，不叠加弹窗） */
  pendingTarget: unknown | null
  requestSwitch: (index: number) => void
  /** 切换前预判：将弹确认弹窗则不发「已切换」Toast */
  hasEditingDrafts: () => boolean
}

export function useClipSwitchHotkeys(opts: UseClipSwitchHotkeysOptions): void {
  // ref 桥接：每次渲染后同步最新快照，监听内读 ref（空依赖，仅挂载一次）
  const ctxRef = useRef(opts)
  useEffect(() => {
    ctxRef.current = opts
  })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // ① 物理键
      if (e.code !== 'KeyQ' && e.code !== 'KeyE') return
      // ② 修饰键
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
      // ③ 长按重复 / IME 组合中
      if (e.repeat || e.isComposing || e.keyCode === 229) return
      const s = ctxRef.current
      // ④ 加载 / 确认挂起 / 无当前 clip
      if (s.busy || s.pendingTarget !== null || s.currentIndex < 0 || s.queue.length === 0) return
      // ⑤ 可见的文本输入上下文 → 字符归输入框
      const t = e.target as HTMLElement | null
      if (t && isTextContext(t) && isVisible(t)) return
      // ⑥ 打开的浮层（Toast role=alert 不含在内）
      if (
        document.querySelector('[role="dialog"],[role="alertdialog"],[role="listbox"],[role="menu"]')
      ) {
        return
      }

      // 守卫全过 = 确认切换意图
      e.preventDefault()
      const dir = e.code === 'KeyQ' ? -1 : 1
      const next = s.currentIndex + dir
      if (next < 0 || next >= s.queue.length) {
        showToast(dir < 0 ? '已是第一个 Clip' : '已是最后一个 Clip', 1500, 'info')
        return
      }
      const target = s.queue[next]
      const willConfirm = s.hasEditingDrafts()
      s.requestSwitch(next)
      if (!willConfirm) {
        showToast(`已切换：${target.displayName}（${next + 1}/${s.queue.length}）`, 1800, 'info')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}