/**
 * useSpacePlayHotkeys - 空格键全局播放/暂停（精准防误触守卫链，保留控件原生语义）
 *
 * 背景：当前仅播放按钮（原生 button）聚焦时，浏览器原生空格→click 才能播放；
 * 需让空格在画面/空白等中性表面也能播放/暂停，普通/沉浸两种模式、所有视图都生效。
 *
 * 边界方案 A（保留控件原生语义）：空格在按钮/输入框等控件上有原生含义（激活/打字/勾选），
 * 全局监听必须豁免这些控件，只在中性表面才动作。这样既防误触，又天然避免
 * 「全局切换 + 原生 button keyup click」的双切换抵消，还保住无障碍。
 *
 * 守卫链（按成本从低到高短路，全过 = 中性表面上的播放意图才动作）：
 *   ① 物理键 Space（免疫键盘布局）；
 *   ② 无修饰键（绝不劫持 Cmd+Space 切换输入法等系统/浏览器快捷键）；
 *   ③ 非长按重复、非 IME 组合中（一次按下只切换一次；拼音选词不切换）；
 *   ④ 事件目标非交互元素（button/a/input/select/textarea/contentEditable/ARIA widget；
 *      range 滑块无空格原生语义，视为中性，允许播放）；
 *   ⑤ 无打开的浮层（dialog/alertdialog/listbox/menu；不含 role=alert，Toast 不阻塞）。
 *
 * 动作：preventDefault（防滚动）+ 调用页面提供的 onAction（镜像播放按钮语义）。
 * 只监听 keydown、不碰 keyup：原生 button 的 Space keyup→click 不受影响，无二次切换。
 *
 * 遵循 React best practices:
 *   - client-event-listeners: 单一全局监听，仅挂载一次；
 *   - ref 桥接用无依赖 effect 同步（useClipSwitchHotkeys 同款先例），避免渲染期写 ref 触发 lint。
 *
 * @module hooks/useSpacePlayHotkeys
 */

import { useEffect, useRef } from 'react'

/** 交互元素选择器：空格在这些控件上有原生语义（激活/打字/勾选/开合），全局监听须豁免 */
const INTERACTIVE_SELECTOR = [
  'button',
  'a[href]',
  'input',
  'select',
  'textarea',
  'summary',
  '[contenteditable="true"]',
  '[contenteditable=""]',
  '[role="button"]',
  '[role="link"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="menuitem"]',
  '[role="menuitemcheckbox"]',
  '[role="menuitemradio"]',
  '[role="option"]',
  '[role="tab"]',
  '[role="switch"]',
  '[role="slider"]',
  '[role="spinbutton"]',
  '[role="textbox"]',
  '[role="combobox"]',
  '[role="listbox"]',
  '[role="menu"]',
  '[role="menubar"]',
  '[role="treeitem"]',
  '[role="gridcell"]',
].join(',')

/** 交互元素判定：contentEditable 或命中选择器（含祖先）。range 滑块无空格原生语义，视为中性 */
function isInteractive(t: HTMLElement): boolean {
  if (t.isContentEditable) return true
  if (t.tagName === 'INPUT' && (t as HTMLInputElement).type === 'range') return false
  return t.closest(INTERACTIVE_SELECTOR) !== null
}

interface UseSpacePlayHotkeysOptions {
  /** 播放动作（镜像播放按钮语义：结束态重播，其余播放/暂停），由页面提供 */
  onAction: () => void
}

export function useSpacePlayHotkeys(opts: UseSpacePlayHotkeysOptions): void {
  // ref 桥接：每次渲染后同步最新快照，监听内读 ref（空依赖，仅挂载一次）
  const ctxRef = useRef(opts)
  useEffect(() => {
    ctxRef.current = opts
  })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // ① 物理键
      if (e.code !== 'Space') return
      // ② 修饰键
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
      // ③ 长按重复 / IME 组合中
      if (e.repeat || e.isComposing || e.keyCode === 229) return
      // ④ 交互元素 → 保留原生空格语义（含播放按钮自身，避免双切换）
      const t = e.target
      if (t instanceof HTMLElement && isInteractive(t)) return
      // ⑤ 打开的浮层（Toast role=alert 不含在内）
      if (
        document.querySelector('[role="dialog"],[role="alertdialog"],[role="listbox"],[role="menu"]')
      ) {
        return
      }

      // 守卫全过 = 中性表面上的播放意图
      e.preventDefault()
      ctxRef.current.onAction()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}