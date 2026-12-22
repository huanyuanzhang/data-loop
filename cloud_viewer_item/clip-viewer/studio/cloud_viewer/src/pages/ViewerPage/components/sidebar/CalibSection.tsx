/**
 * CalibSection - 左栏标定源切换附属行（默认 / 自定义 calib.json 覆盖）
 *
 * 形态（方案 A-1）：不再是独立 side-section，而是嵌入 Profile 下拉字段下方的
 * 附属行（经 SelectSection 的 footer 插槽注入）——Profile 决定「按什么组装数据」，
 * 标定决定「带哪份标定组装」，二者是同一次 /clips/index 请求的相邻参数，
 * 视觉邻近传达同一组配置，同时消除旧双按钮独立 section 的形态越级。
 *
 * 布局：[标定 标签] ←→ 轻量分段（默认 | 自定义，SegmentedControl light/sm/outlined）；
 * 自定义生效时下方追加 mono 小字文件名 + ✕（一键回默认）。
 *
 * - 「默认」：使用 clip 自带标定（calibration/calib.json）
 * - 「自定义」：立即弹出文件选择框，读取本地 .json 并前端预检
 *   （合法 JSON 对象、≤2MB）；失败 toast 提示并保持当前状态，
 *   成功则上报解析对象，由 ViewerPage 携带重请求 /clips/index
 *   （自定义态下再点「自定义」= 重新选择文件）
 *
 * 受控组件：当前是否自定义（fileName）与切换回调完全由父级决定，
 * 本组件不持有标定数据，只负责选择与预检。
 */

import { memo, useCallback, useRef } from 'react'
import type { ChangeEvent } from 'react'
import { X } from 'lucide-react'
import { showToast } from '../../../../components/ui/Toast'
import SegmentedControl from '../operation/ui/SegmentedControl'

/** 标定文件体积上限（2MB，与后端 CalibOverride.MAX_CALIB_LENGTH 对应） */
const MAX_CALIB_BYTES = 2 * 1024 * 1024

/** 分段选项（light/sm，与文件树标题栏「资源文件 / Topics」切换同款语言） */
const CALIB_MODE_OPTIONS = [
  { id: 'default', label: '默认' },
  { id: 'custom', label: '自定义' },
] as const

type CalibMode = 'default' | 'custom'

interface CalibSectionProps {
  /** 当前生效的自定义标定文件名（null = 默认标定） */
  fileName: string | null
  /** 切换回调：自定义传 (解析对象, 文件名)；回默认传 (null, null) */
  onChange: (data: Record<string, unknown> | null, fileName: string | null) => void
}

/**
 * 标定源切换附属行（默认 / 自定义）
 */
function CalibSection({ fileName, onChange }: CalibSectionProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const isCustom = fileName !== null

  const handlePickDefault = useCallback(() => {
    onChange(null, null)
  }, [onChange])

  /** 分段切换：自定义 = 触发隐藏文件输入（取消选择时保持原状态）；默认 = 回退 */
  const handleModeChange = useCallback(
    (mode: CalibMode) => {
      if (mode === 'custom') inputRef.current?.click()
      else handlePickDefault()
    },
    [handlePickDefault],
  )

  const handleFileChange = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0]
      // 立即清空：保证下次选同一文件仍能触发 change
      e.target.value = ''
      if (!file) return

      if (file.size > MAX_CALIB_BYTES) {
        showToast('标定文件超过 2MB 上限', 6000)
        return
      }
      let data: unknown
      try {
        data = JSON.parse(await file.text())
      } catch {
        showToast('标定文件不是合法 JSON', 6000)
        return
      }
      if (typeof data !== 'object' || data === null || Array.isArray(data)) {
        showToast('标定文件必须是 JSON 对象', 6000)
        return
      }
      onChange(data as Record<string, unknown>, file.name)
    },
    [onChange],
  )

  return (
    <div className="mt-[9px]">
      {/* 标签左 + 分段右（附属行，不再独占 side-label 一行） */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-muted-foreground">标定</span>
        <SegmentedControl
          options={CALIB_MODE_OPTIONS}
          value={isCustom ? 'custom' : 'default'}
          onChange={handleModeChange}
          variant="light"
          size="sm"
          outlined
        />
      </div>

      {/* 自定义生效时展示文件名（截断）+ ✕ 一键回默认 */}
      {isCustom ? (
        <div className="mt-[6px] flex items-center gap-[5px] font-mono text-[11px] text-muted-foreground">
          <span className="min-w-0 flex-1 truncate" title={fileName ?? ''}>
            {fileName}
          </span>
          <button
            type="button"
            onClick={handlePickDefault}
            title="恢复默认标定"
            aria-label="恢复默认标定"
            className="size-4 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0 text-[#9aa7bd] transition-colors duration-150 hover:bg-[hsl(var(--primary-soft))] hover:text-[hsl(var(--primary-ink))]"
          >
            <X className="mx-auto size-3" strokeWidth={2.5} />
          </button>
        </div>
      ) : null}

      {/* 隐藏文件输入：accept 限定 .json */}
      <input
        ref={inputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={handleFileChange}
      />
    </div>
  )
}

export default memo(CalibSection)
