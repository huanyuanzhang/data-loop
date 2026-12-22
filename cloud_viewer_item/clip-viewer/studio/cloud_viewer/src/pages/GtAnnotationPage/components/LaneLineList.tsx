/**
 * LaneLineList —— lane_bev_2d 车道线列表（左栏 Labels tab 内容）
 *
 * <p>镜像 AvmShapeList 范式：当前关键帧 lines 清单，按 category + instance 分组
 * （组头 = 类别 · instance · 组类型；组行 = piece，色点 + class/color chips）。
 * 点击行 = selectObject + gtMainBridge.focusObject（lane 无 3D 框，桥内查找落空静默 no-op）；
 * selectedId 入 store.gt 共享（相机折线反选高亮同一选中态）。
 * 外壳（标题栏 + tree-scroll）由 FileTree 提供，本组件只输出列表内容。
 *
 * <p>搜索 / 空态归因 / 局部 query 范式与 AvmShapeList 一致（render 期派生过滤，
 * 空帧也渲染搜索行避免输入框卸载丢焦点）。色表取 lanePlugin.laneLineColor（与相机折线一致）。
 * groups 仅作组头元数据（line_ids 引用 instance_id，不新增几何行）。
 *
 * @module pages/GtAnnotationPage/components/LaneLineList
 */

import { memo, useMemo, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'

import { useViewerStore } from '../../../store/useViewerStore'
import { selectLaneGroups, selectLaneLines } from '../../../store/slices/gtSlice'
import { gtMainBridge } from '../gt/gtMainBridge'
import type { LaneCategory } from '../gt/gtTypes'
import { laneLineColor } from '../gt/plugins/lanePlugin'

/** 类别展示名（组头） */
const CATEGORY_LABELS: Readonly<Record<LaneCategory, string>> = {
  lane: '车道线',
  curb: '路缘',
  mark: '路面标记',
}

/** class/color chips（行尾小徽标，不占主名宽度） */
const CHIP_STYLE: React.CSSProperties = {
  flex: 'none',
  fontSize: 10,
  lineHeight: '16px',
  padding: '0 4px',
  borderRadius: 4,
  background: 'hsl(var(--primary-soft))',
  color: 'hsl(var(--muted-foreground))',
}

function LaneLineList() {
  // 窄 selector 订阅当前帧 lines/groups + 选中态 + 选中 action（单一事实源 store.gt）
  const lines = useViewerStore(selectLaneLines)
  const groups = useViewerStore(selectLaneGroups)
  const selectedId = useViewerStore((s) => s.selectedId)
  const selectObject = useViewerStore((s) => s.selectObject)
  // 空态归因所需信号（store 已有字段，不新增）
  const currentFrameIndex = useViewerStore((s) => s.currentFrameIndex)
  const gtDomain = useViewerStore((s) => s.gtDomain)
  const gtStatus = useViewerStore((s) => s.gtStatus)
  const gtFrameLoad = useViewerStore((s) => s.gtFrameLoad)

  // 搜索词局部态：换帧保留（组件挂载不变），切 tab / 切类型卸载重置
  const [query, setQuery] = useState('')

  // 点击行 = 选中 + 相机定位（lane 无 3D 框时桥静默 no-op）
  const activate = (id: string) => {
    selectObject(id)
    gtMainBridge.focusObject?.(id)
  }

  // render 期派生过滤：id + 类别 + 线型 + 子类 + 颜色拼接串大小写不敏感子串匹配
  const q = query.trim().toLowerCase()
  const visible = q
    ? lines.filter((l) =>
        `${l.id} ${l.category} ${l.cls} ${l.subclass} ${l.color}`.toLowerCase().includes(q),
      )
    : lines

  // 组元数据反查：`${category}:${instanceId}` → 组类型清单（组头展示）
  const groupTypes = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const g of groups) {
      for (const id of g.lineIds) {
        const key = `${g.category}:${id}`
        const list = map.get(key)
        if (list) list.push(g.type)
        else map.set(key, [g.type])
      }
    }
    return map
  }, [groups])

  // 空态归因（优先级同 AvmShapeList：目录态 → 非关键帧 → 加载中 → 失败/超时 → 真空）
  const gtPart =
    gtFrameLoad && gtFrameLoad.frameIndex === currentFrameIndex ? gtFrameLoad.gt : null
  const isKeyframe = gtDomain ? gtDomain.kfIndices.includes(currentFrameIndex) : false
  let emptyHint = '当前帧无 GT 标注（lines 为空）'
  if (gtStatus === 'loading') emptyHint = 'GT 目录加载中…'
  else if (gtStatus === 'empty') emptyHint = '该 clip 无 GT 数据'
  else if (gtStatus === 'error') emptyHint = 'GT 目录加载失败'
  else if (!isKeyframe) emptyHint = '当前帧非关键帧，无 GT 标注'
  else if (gtPart === 'pending') emptyHint = 'GT 加载中…'
  else if (gtPart === 'fail') emptyHint = '当前帧 GT 加载失败，点刷新重试'
  else if (gtPart === 'timeout') emptyHint = '当前帧 GT 加载超时，点刷新重试'

  // 分组渲染：category+instance 变化处插组头（解析序 = lane→curb→mark，同实例 piece 相邻）
  const rows: ReactNode[] = []
  let lastKey = ''
  for (const l of visible) {
    const key = `${l.category}:${l.instanceId}`
    if (key !== lastKey) {
      lastKey = key
      const types = groupTypes.get(key)
      rows.push(
        <div
          key={`h-${key}`}
          className="tree-row dir"
          style={{ paddingLeft: 8, cursor: 'default' }}
          title={`${CATEGORY_LABELS[l.category]} instance ${l.instanceId}${types?.length ? ` · 组: ${types.join(' / ')}` : ''}`}
        >
          <span className="tree-name">
            {CATEGORY_LABELS[l.category]} · {l.instanceId}
            {types?.length ? ` · ${types.join(' / ')}` : ''}
          </span>
        </div>,
      )
    }
    const active = selectedId === l.id
    rows.push(
      <div
        key={l.id}
        className={`tree-row file${active ? ' active' : ''}`}
        style={{ paddingLeft: 20, cursor: 'pointer' }}
        onClick={() => activate(l.id)}
        title={`${l.id} · ${l.cls || '-'} · ${l.color || '-'} · ${l.points.length} 点`}
      >
        <span className="tree-icon">
          <span
            aria-hidden="true"
            style={{
              display: 'inline-block',
              width: 8,
              height: 8,
              borderRadius: '50%',
              background: laneLineColor(l.category, l.color),
            }}
          />
        </span>
        <span className="tree-name">#{l.pieceIndex}</span>
        {l.cls ? <span style={CHIP_STYLE}>{l.cls}</span> : null}
        {l.color ? <span style={CHIP_STYLE}>{l.color}</span> : null}
      </div>,
    )
  }

  return (
    <>
      <div className="tree-search">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          name="lane-line-search"
          autoComplete="off"
          spellCheck={false}
          placeholder="搜索 id / 线型 / 颜色…"
          aria-label="搜索车道线"
        />
        {query ? (
          <button
            type="button"
            className="tree-refresh-btn"
            aria-label="清空搜索"
            onClick={() => setQuery('')}
          >
            <X strokeWidth={2} aria-hidden="true" />
          </button>
        ) : null}
      </div>
      {lines.length === 0 ? (
        <div className="tree-hint" role="status">
          {emptyHint}
        </div>
      ) : visible.length === 0 ? (
        <div className="tree-hint" role="status">
          无匹配车道线
        </div>
      ) : (
        rows
      )}
    </>
  )
}

export default memo(LaneLineList)
