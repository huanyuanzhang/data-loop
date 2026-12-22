/**
 * DataSourceSection - 左栏「数据来源」区块（替换旧 PathSection，对齐设计图左栏）
 *
 * 布局：
 *   ┌─────────────────────────────┐
 *   │ 数据来源                     │ ← side-label
 *   │ [PingCode ID ▾]              │ ← 类型下拉（原生 select，设计图 .id-head）
 *   │ [── input ──[批量]] [获取]   │ ← open-row + 内嵌批量按钮
 *   └─────────────────────────────┘
 *
 * 交互（与设计图一致）：
 *   - 单值直接输入 + 「获取」；点「批量」弹窗粘贴多值
 *   - 批量应用后输入框显示「第一个 等 N 个」（蓝底高亮），重新键入即清除批量态
 *   - 「获取」按当前类型解析：PingCode 走 mining 查询，路径直接入队
 *   - 输入状态按类型分别保存草稿：切换类型不丢两侧已输入内容，
 *     仅当真正发起查询（获取 / 批量确定）后才清空另一类型的草稿
 *
 * 遵循 React best practices:
 *   - rerender-memo: memo 包裹
 *   - rerender-functional-setstate: 受控输入
 */

import { memo, useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { CheckCircle2, ChevronDown, Loader2, Search } from 'lucide-react'

import type { DataSourceInputType } from '../../../../types'
import BatchInputModal, { parseValues } from './BatchInputModal'

/** 类型下拉选项（三种输入类型：PingCode / BOS / Dataset） */
const TYPE_OPTIONS: Array<{ value: DataSourceInputType; label: string }> = [
  { value: 'pingcode', label: 'PingCode' },
  { value: 'path', label: 'BOS' },
  { value: 'dataset', label: 'Dataset' },
]

const PLACEHOLDER: Record<DataSourceInputType, string> = {
  pingcode: '如 L4-19106',
  path: '/本地路径 或 bos:/bucket/...',
  dataset: '如 DS20260901001',
}

/** 单类型输入草稿（输入框文本 + 已应用的批量值） */
interface TypeDraft {
  input: string
  batch: string[] | null
}

const EMPTY_DRAFT: TypeDraft = { input: '', batch: null }

interface DataSourceSectionProps {
  /** 初始输入值（standard 入口预填的 clip 根路径 / dataset 入口预填的 dataset_no） */
  initialValue: string
  /** 初始输入类型（显式指定时优先于按值推断；dataset 跳转入口传 'dataset'） */
  initialType?: DataSourceInputType
  /** 输入框只读（dataset 跳转入口：本期仅展示，手动输入为后续迭代） */
  inputReadonly?: boolean
  /** 是否正在获取（获取中禁用按钮） */
  fetching: boolean
  /** 获取回调（队列层统一处理查询/入队/切换） */
  onFetch: (type: DataSourceInputType, values: string[]) => void
  /** Clip 切换条（渲染在输入框下方、分割线上方；队列为空时不渲染） */
  clipBar?: ReactNode
}

/** 左栏「数据来源」区块 */
function DataSourceSection({
  initialValue,
  initialType,
  inputReadonly = false,
  fetching,
  onFetch,
  clipBar,
}: DataSourceSectionProps) {
  // standard 入口预填的是路径 → 默认选中数据路径类型；
  // dataset 入口显式指定类型（预填 dataset_no）
  const [type, setType] = useState<DataSourceInputType>(() => {
    if (initialType) return initialType
    return /^bos:\//i.test(initialValue) || initialValue.startsWith('/') ? 'path' : 'pingcode'
  })
  /** 按类型分别保存的输入草稿：切换类型时两侧输入都不丢失，仅真正查询后清空另一类型草稿 */
  const [drafts, setDrafts] = useState<Record<DataSourceInputType, TypeDraft>>(() => {
    const isPath = /^bos:\//i.test(initialValue) || initialValue.startsWith('/')
    return {
      pingcode: EMPTY_DRAFT,
      path: isPath && initialType !== 'dataset' ? { input: initialValue, batch: null } : EMPTY_DRAFT,
      dataset: initialType === 'dataset' ? { input: initialValue, batch: null } : EMPTY_DRAFT,
    }
  })
  const [modalOpen, setModalOpen] = useState(false)

  const { input, batch } = drafts[type]
  /** 类型下拉展开态（自定义下拉：菜单永远向下展开，不被系统原生弹层遮挡输入框） */
  const [typeOpen, setTypeOpen] = useState(false)
  const typeRef = useRef<HTMLDivElement>(null)

  // 点击外部关闭类型下拉（与 SelectSection 同款单一全局监听）
  useEffect(() => {
    if (!typeOpen) return
    const handler = (e: MouseEvent) => {
      if (typeRef.current && !typeRef.current.contains(e.target as Node)) setTypeOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTypeOpen(false)
    }
    document.addEventListener('mousedown', handler)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', handler)
      document.removeEventListener('keydown', onKey)
    }
  }, [typeOpen])

  // 重新键入单行输入 → 清除批量态（设计图 idInput.oninput 同款）
  const handleInput = useCallback(
    (v: string) => {
      setDrafts((prev) => {
        const d = prev[type]
        return { ...prev, [type]: { input: v, batch: d.batch ? null : d.batch } }
      })
    },
    [type],
  )

  // 切换类型：草稿按类型各自保存，仅换显隐（切回时可恢复原输入）
  const handleTypeChange = useCallback(
    (t: DataSourceInputType) => {
      if (t !== type) setType(t)
    },
    [type],
  )

  const handleFetch = useCallback(() => {
    // Dataset 手动输入为后续迭代：不发起查询，也不清空其他类型草稿
    if (type === 'dataset') return
    const values = batch ?? parseValues(input, type)
    if (values.length === 0) return
    onFetch(type, values)
    // 真正发起查询 → 其余类型的草稿已无意义，清空避免误提交
    setDrafts((prev) => {
      let changed = false
      const next: Record<DataSourceInputType, TypeDraft> = { ...prev }
      for (const o of TYPE_OPTIONS) {
        if (o.value === type) continue
        if (next[o.value].batch !== null || next[o.value].input !== '') {
          next[o.value] = EMPTY_DRAFT
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [batch, input, type, onFetch])

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') handleFetch()
    },
    [handleFetch],
  )

  const handleBatchApply = useCallback(
    (values: string[]) => {
      setModalOpen(false)
      const draft: TypeDraft =
        values.length === 1
          ? // 单值回填输入框（设计图同款）
            { input: values[0], batch: null }
          : { input: `${values[0]} 等 ${values.length} 个`, batch: values }
      // 真正发起查询 → 其余类型的草稿已无意义，一并清空避免误提交
      const next: Record<DataSourceInputType, TypeDraft> = {
        pingcode: EMPTY_DRAFT,
        path: EMPTY_DRAFT,
        dataset: EMPTY_DRAFT,
        [type]: draft,
      }
      setDrafts(next)
      onFetch(type, values)
    },
    [type, onFetch],
  )

  const typeLabel = TYPE_OPTIONS.find((o) => o.value === type)?.label ?? ''

  return (
    <section className="side-section">
      {/* 输入行（设计图 .id-row）：类型下拉 + 输入框无间隙组成 input group，右侧获取按钮 */}
      <div className="open-row">
        {/* input group：下拉与输入框视觉相连（下拉右圆角清零，边框重叠防双线） */}
        <div className="flex min-w-0 flex-1">
          {/* 类型下拉（自定义实现：菜单永远向下展开，避免原生 select 向上弹层遮挡输入框） */}
          <div ref={typeRef} className="relative flex-none">
            <button
              type="button"
              aria-label="数据源类型"
              aria-expanded={typeOpen}
              aria-haspopup="listbox"
              className={`source-type-select ${typeOpen ? 'open' : ''}`}
              onClick={() => setTypeOpen((v) => !v)}
            >
              <span className="truncate">{typeLabel}</span>
              <ChevronDown className="size-[12px] shrink-0 text-muted-foreground" />
            </button>

            {typeOpen && (
              <div className="source-type-menu absolute left-0 top-full z-50" role="listbox">
                {TYPE_OPTIONS.map((o) => {
                  const active = o.value === type
                  return (
                    <button
                      key={o.value}
                      type="button"
                      role="option"
                      aria-selected={active}
                      className={`source-type-item ${active ? 'active' : ''}`}
                      onClick={() => {
                        setTypeOpen(false)
                        handleTypeChange(o.value)
                      }}
                    >
                      {active ? (
                        <CheckCircle2 className="size-[14px] shrink-0 text-primary" strokeWidth={2.2} />
                      ) : (
                        <span className="size-[14px] shrink-0" />
                      )}
                      {o.label}
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          <div className="relative flex min-w-0 flex-1">
            <input
              id="source-input"
              type="text"
              value={input}
              onChange={(e) => handleInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={PLACEHOLDER[type]}
              spellCheck={false}
              readOnly={inputReadonly && type === 'dataset'}
              title={inputReadonly && type === 'dataset' ? 'Dataset 手动输入功能建设中' : undefined}
              className={`source-input ${batch ? 'source-input-applied' : ''}`}
            />
            {/* Dataset 手动输入为后续迭代：批量入口暂不开放 */}
            {type !== 'dataset' && (
              <button
                type="button"
                className={`source-batch-btn ${batch ? 'active' : ''}`}
                title="批量粘贴多个，一次查询"
                onClick={() => setModalOpen(true)}
              >
                批量
              </button>
            )}
          </div>
        </div>
        <button
          type="button"
          className="source-fetch-btn"
          disabled={
            fetching ||
            type === 'dataset' ||
            (!batch && parseValues(input, type).length === 0)
          }
          title={
            fetching
              ? '获取中…'
              : type === 'dataset'
                ? 'Dataset 手动输入功能建设中'
                : '获取'
          }
          onClick={handleFetch}
        >
          {fetching ? <Loader2 className="size-[14px] animate-spin" /> : <Search className="size-[14px]" />}
        </button>
      </div>

      {/* Clip 切换条：输入框下方、分割线上方（在 section 内渲染，队列为空时不渲染） */}
      {clipBar}

      {/* 批量输入弹窗 */}
      {modalOpen && (
        <BatchInputModal
          type={type}
          initialValue={batch ? batch.join('\n') : input.trim()}
          onApply={handleBatchApply}
          onClose={() => setModalOpen(false)}
        />
      )}
    </section>
  )
}

export default memo(DataSourceSection)
