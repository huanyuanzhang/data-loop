/**
 * DatasetSection - 左栏「数据 CLIP」区块（clip-viewer 风格）
 *
 * 布局：side-section + side-label + 自定义下拉（触发器对齐 .side-select 视觉）
 *
 * 遵循 React best practices:
 *   - rerender-memo: memo 包裹
 *   - rendering-hoist-jsx: 静态 JSX 提取
 *   - js-set-map-lookups: 用 find 查找当前选中项
 */

import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { ChevronDown, CheckCircle2, FolderOpen } from 'lucide-react'
import type { DatasetInfo } from '../../../../types'

interface DatasetSectionProps {
  /** 可选数据集列表 */
  datasets: DatasetInfo[]
  /** 当前选中的数据集名 */
  selectedName: string
  /** 选择回调 */
  onSelect: (name: string) => void
}

/**
 * 数据集下拉选择区块
 */
function DatasetSection({ datasets, selectedName, onSelect }: DatasetSectionProps) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  // 点击外部关闭（client-event-listeners: 单一全局监听）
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
    (name: string) => {
      onSelect(name)
      setOpen(false)
    },
    [onSelect],
  )

  // 当前选中项
  const current = datasets.find((d) => d.name === selectedName)

  return (
    <section className="side-section">
      <label className="side-label" htmlFor="clip-select">
        数据 Clip
      </label>

      <div ref={ref} className="relative">
        {/* 下拉触发器（商务风内嵌式字段：浅灰蓝凹槽 + hover 点亮） */}
        <button
          type="button"
          id="clip-select"
          onClick={handleToggle}
          disabled={datasets.length === 0}
          aria-expanded={open}
          aria-haspopup="listbox"
          className="side-select-btn flex items-center justify-between gap-[8px] text-left"
        >
          <span className={`truncate ${current ? 'font-mono text-[12px]' : 'text-muted-foreground'}`}>
            {current ? current.name : datasets.length === 0 ? '暂无数据集' : '请选择'}
          </span>
          <ChevronDown
            className={`size-[12px] shrink-0 transition-transform duration-200 ${
              open ? 'rotate-180 text-primary' : 'text-muted-foreground'
            }`}
          />
        </button>

        {/* 下拉列表（样式由 global.css .side-select-menu* 系列承载，与页面 token 统一） */}
        {open && datasets.length > 0 && (
          <div className="side-select-menu absolute left-0 right-0 top-full z-50 mt-[6px]">
            {/* 面板头：小标题 + 计数（对齐 .panel-title 视觉） */}
            <div className="side-select-menu-head">
              <span className="side-select-menu-title">数据集</span>
              <span className="side-select-menu-count">{datasets.length}</span>
            </div>

            {/* 列表区：内缩留白 + 圆角行 */}
            <div className="side-select-menu-list">
              {datasets.map((ds) => {
                const isActive = ds.name === selectedName
                return (
                  <button
                    key={ds.name}
                    type="button"
                    onClick={() => handleSelect(ds.name)}
                    className={`side-select-item ${isActive ? 'active' : ''}`}
                  >
                    {isActive ? (
                      <CheckCircle2 className="size-[15px] shrink-0 text-primary" strokeWidth={2.2} />
                    ) : (
                      <FolderOpen className="size-[15px] shrink-0 text-muted-foreground" />
                    )}
                    <div className="flex min-w-0 flex-1 flex-col gap-[2px]">
                      <span className="side-select-item-name truncate">
                        {ds.name}
                      </span>
                      <span className="side-select-item-meta">
                        {ds.frameCount} 帧 · {ds.cameraCount} 相机
                      </span>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  )
}

export default memo(DatasetSection)
