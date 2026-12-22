/**
 * AvmShapeList —— avm GT 线带列表（左栏 Labels tab 内容，v18 P1 设计 §12.6）
 *
 * <p>镜像 GtObjectList 范式：当前关键帧 shapes 清单（合成 id `${label}#${i}` +
 * left/right 色点），点击行 = selectObject + gtMainBridge.focusObject（avm 无 3D 框，
 * 桥内查找落空静默 no-op）；selectedId 入 store.gt 共享（相机线带反选高亮同一选中态）。
 * 外壳（标题栏 + tree-scroll）由 FileTree 提供，本组件只输出列表内容。
 *
 * <p>搜索 / 空态归因 / 局部 query 范式与 GtObjectList 一致（render 期派生过滤，
 * 空帧也渲染搜索行避免输入框卸载丢焦点）。色表取 avmPlugin.avmColor（与相机线带一致）。
 *
 * @module pages/GtAnnotationPage/components/AvmShapeList
 */

import { memo, useState } from 'react'
import { X } from 'lucide-react'

import { useViewerStore } from '../../../store/useViewerStore'
import { selectAvmShapes } from '../../../store/slices/gtSlice'
import { gtMainBridge } from '../gt/gtMainBridge'
import { avmColor } from '../gt/plugins/avmPlugin'

function AvmShapeList() {
  // 窄 selector 订阅当前帧 shapes + 选中态 + 选中 action（单一事实源 store.gt）
  const shapes = useViewerStore(selectAvmShapes)
  const selectedId = useViewerStore((s) => s.selectedId)
  const selectObject = useViewerStore((s) => s.selectObject)
  // 空态归因所需信号（store 已有字段，不新增）
  const currentFrameIndex = useViewerStore((s) => s.currentFrameIndex)
  const gtDomain = useViewerStore((s) => s.gtDomain)
  const gtStatus = useViewerStore((s) => s.gtStatus)
  const gtFrameLoad = useViewerStore((s) => s.gtFrameLoad)

  // 搜索词局部态：换帧保留（组件挂载不变），切 tab / 切类型卸载重置
  const [query, setQuery] = useState('')

  // 点击行 = 选中 + 相机定位（avm 无 3D 框时桥静默 no-op）
  const activate = (id: string) => {
    selectObject(id)
    gtMainBridge.focusObject?.(id)
  }

  // render 期派生过滤：id + label 拼接串大小写不敏感子串匹配
  const q = query.trim().toLowerCase()
  const visible = q
    ? shapes.filter((s) => `${s.id} ${s.label}`.toLowerCase().includes(q))
    : shapes

  // 空态归因（优先级同 GtObjectList：目录态 → 非关键帧 → 加载中 → 失败/超时 → 真空）
  const gtPart =
    gtFrameLoad && gtFrameLoad.frameIndex === currentFrameIndex ? gtFrameLoad.gt : null
  const isKeyframe = gtDomain ? gtDomain.kfIndices.includes(currentFrameIndex) : false
  let emptyHint = '当前帧无 GT 标注（shapes 为空）'
  if (gtStatus === 'loading') emptyHint = 'GT 目录加载中…'
  else if (gtStatus === 'empty') emptyHint = '该 clip 无 GT 数据'
  else if (gtStatus === 'error') emptyHint = 'GT 目录加载失败'
  else if (!isKeyframe) emptyHint = '当前帧非关键帧，无 GT 标注'
  else if (gtPart === 'pending') emptyHint = 'GT 加载中…'
  else if (gtPart === 'fail') emptyHint = '当前帧 GT 加载失败，点刷新重试'
  else if (gtPart === 'timeout') emptyHint = '当前帧 GT 加载超时，点刷新重试'

  return (
    <>
      <div className="tree-search">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          name="avm-shape-search"
          autoComplete="off"
          spellCheck={false}
          placeholder="搜索 left / right…"
          aria-label="搜索 avm 线带"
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
      {shapes.length === 0 ? (
        <div className="tree-hint" role="status">
          {emptyHint}
        </div>
      ) : visible.length === 0 ? (
        <div className="tree-hint" role="status">
          无匹配线带
        </div>
      ) : (
        visible.map((s) => {
          const active = selectedId === s.id
          return (
            <div
              key={s.id}
              className={`tree-row file${active ? ' active' : ''}`}
              style={{ paddingLeft: 8, cursor: 'pointer' }}
              onClick={() => activate(s.id)}
              title={`${s.id} ${s.label} · ${s.points.length} 点`}
            >
              <span className="tree-icon">
                <span
                  aria-hidden="true"
                  style={{
                    display: 'inline-block',
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: avmColor(s.label),
                  }}
                />
              </span>
              <span className="tree-name">{s.id}</span>
            </div>
          )
        })
      )}
    </>
  )
}

export default memo(AvmShapeList)
