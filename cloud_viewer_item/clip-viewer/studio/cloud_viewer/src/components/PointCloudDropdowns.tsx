/**
 * PointCloudDropdowns —— 点云 header 两个下拉（共享组件）
 *
 * <p>抽自 PointCloudHeader（机械搬移，行为/样式不变），供主页面点云模块
 * 与 GT 标注 title 条共用（单一事实源）：
 *   - ColorModeDropdown：着色模式单选（高度/强度/纯白），选中回写并收起
 *   - LidarSelectDropdown：雷达多选，勾选不关菜单（便于连续勾选）；
 *     传 onToggleAll 时菜单顶部增「全部」行（全选/全取消，GT 页专属）
 * 均复用侧栏 side-select-menu 样式；收起态文字 + 常显小箭头。
 *
 * @module components/PointCloudDropdowns
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronDown, CheckCircle2, Square, SquareCheck, SquareMinus } from 'lucide-react'
import { ColorModeEnum } from '../engine/types'
import type { LidarInfo } from '../types'
import { COLOR_MODE_LABEL, COLOR_MODE_OPTIONS } from './pointCloudColorModes'

/**
 * 着色模式（单选）下拉：选中即回写并收起。
 */
export function ColorModeDropdown({
  colorMode,
  onChange,
}: {
  colorMode: ColorModeEnum
  onChange: (colorMode: ColorModeEnum) => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  // 点击外部关闭
  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  const handleToggle = useCallback(() => setOpen((v) => !v), [])
  const handleSelect = useCallback(
    (v: ColorModeEnum) => {
      onChange(v)
      setOpen(false)
    },
    [onChange],
  )

  return (
    <div ref={ref} className="pc-color-mode">
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={open}
        aria-haspopup="listbox"
        className="pc-color-mode-trigger"
      >
        <span className="muted" style={{ color: 'hsl(var(--primary))' }}>
          {COLOR_MODE_LABEL[colorMode]}
        </span>
        <ChevronDown className="pc-color-mode-chevron" />
      </button>

      {open && (
        <div className="side-select-menu pc-color-mode-menu">
          <div className="side-select-menu-list">
            {COLOR_MODE_OPTIONS.map((opt) => {
              const active = opt.value === colorMode
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => handleSelect(opt.value)}
                  className={`side-select-item ${active ? 'active' : ''}`}
                >
                  {active ? (
                    <CheckCircle2 className="size-[15px] shrink-0 text-primary" strokeWidth={2.2} />
                  ) : (
                    <span className="size-[15px] shrink-0" />
                  )}
                  <span className="side-select-item-name">{opt.label}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * 雷达选择（多选）下拉：勾选仅切换选中态不关菜单；
 * 收起文案 = 首路（按 lidars 顺序）+ N（额外选中路数）。
 * 传 onToggleAll 时菜单顶部渲染「全部」行：已全选 → 点击全取消；否则 → 点击全选。
 */
export function LidarSelectDropdown({
  lidars,
  selectedLidarIds,
  onToggle,
  onToggleAll,
}: {
  lidars: LidarInfo[]
  selectedLidarIds: ReadonlySet<string>
  onToggle: (lidarId: string) => void
  /** 可选：全选/全取消回调（true=全选 false=全取消）；缺省不渲染「全部」行 */
  onToggleAll?: (selectAll: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  // 点击外部关闭
  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  const handleToggleMenu = useCallback(() => setOpen((v) => !v), [])
  // 多选：仅切换选中状态，不关闭菜单，便于连续勾选
  const handleToggleLidar = useCallback(
    (id: string) => {
      onToggle(id)
    },
    [onToggle],
  )

  const selectedLidarCount = lidars.reduce(
    (n, l) => (selectedLidarIds.has(l.id) ? n + 1 : n),
    0,
  )
  // 「全部」行三态：全选（勾选）/ 部分选中（半选）/ 全未选（空框）
  const allSelected = lidars.length > 0 && selectedLidarCount === lidars.length
  const partialSelected = selectedLidarCount > 0 && !allSelected
  const firstSelectedLidar = lidars.find((l) => selectedLidarIds.has(l.id))
  const lidarLabel = firstSelectedLidar
    ? selectedLidarCount > 1
      ? `${firstSelectedLidar.name || firstSelectedLidar.id} +${selectedLidarCount - 1}`
      : firstSelectedLidar.name || firstSelectedLidar.id
    : '选择雷达'

  return (
    <div ref={ref} className="pc-color-mode pc-lidar-mode">
      <button
        type="button"
        onClick={handleToggleMenu}
        aria-expanded={open}
        aria-haspopup="listbox"
        className="pc-color-mode-trigger"
      >
        <span
          className="muted"
          style={{ color: selectedLidarCount > 0 ? 'hsl(var(--primary))' : undefined }}
        >
          {lidarLabel}
        </span>
        <ChevronDown className="pc-color-mode-chevron" />
      </button>

      {open && (
        <div className="side-select-menu pc-color-mode-menu">
          <div className="side-select-menu-list">
            {onToggleAll && (
              <>
                <button
                  type="button"
                  onClick={() => onToggleAll(!allSelected)}
                  className={`side-select-item ${allSelected ? 'active' : ''}`}
                >
                  {allSelected ? (
                    <SquareCheck className="size-[15px] shrink-0 text-primary" strokeWidth={2.2} />
                  ) : partialSelected ? (
                    <SquareMinus className="size-[15px] shrink-0 text-primary" strokeWidth={2.2} />
                  ) : (
                    <Square
                      className="size-[15px] shrink-0 text-muted-foreground"
                      strokeWidth={2}
                    />
                  )}
                  <span className="side-select-item-name">全部</span>
                </button>
                <div className="side-select-divider" aria-hidden="true" />
              </>
            )}
            {lidars.map((lidar) => {
              const active = selectedLidarIds.has(lidar.id)
              return (
                <button
                  key={lidar.id}
                  type="button"
                  onClick={() => handleToggleLidar(lidar.id)}
                  className={`side-select-item ${active ? 'active' : ''}`}
                >
                  {active ? (
                    <SquareCheck className="size-[15px] shrink-0 text-primary" strokeWidth={2.2} />
                  ) : (
                    <Square
                      className="size-[15px] shrink-0 text-muted-foreground"
                      strokeWidth={2}
                    />
                  )}
                  <span className="side-select-item-name">{lidar.name || lidar.id}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}