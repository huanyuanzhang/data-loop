/**
 * GtAnnotationView - GT 真值标注中央视图（设计 §3.1 白卡范式 / M1-13 布局骨架）
 *
 * <p>套 .quick-annotate-view 白卡（title 条 + 主体 grid），注入 viz-workspace。
 * 主体两列（中间可拖分隔条调左栏宽，复刻快速标注 .qa-resizer）：
 * 左 = 相机焦点大图（上）+ 六路相机两列网格（下，纵向滚动），
 * 右 = 主 3D（上）+ 三视图横排（下）；属性卡暂不渲染（组件/样式保留）。
 * M1 布局骨架 + F1 目录级空态横幅；M2 主 3D = GtMainView（GtBoxLayer 框层 + 拾取 +
 * 框内点染色）；M3 三视图 = GtThreeViewPanel（右栏底部横排 3 列）；
 * M4 相机区 = GtCameraGrid（焦点大图 + 六路 2D 框 + 类别色/选中高亮 + 全部2D 开关）。
 *
 * <p>自动取消选中（设计 v5）：播放步 id diff 后 selectedId 不在当前帧 objects → 清
 * selectedId（store action 驱动，三视图/属性卡/列表随之复位；ID 回归不自动恢复）。
 *
 * <p>useGtFrame 挂本组件（GT 路由激活才实例化）：目录发现 / 域吸附 / 当前关键帧供给 /
 * 版本切换 / 重试。返回/Pager/沉浸在 GtToolbar title 条（壳层头部 GT 态隐藏），空态横幅另带返回。
 *
 * @module pages/GtAnnotationPage
 */

import { memo, useCallback, useEffect, useRef, useState } from 'react'

import { useNavigate } from 'react-router-dom'

import { useGtFrame } from '../../hooks/useGtFrame'
import { resolvePlugin } from './gt/gtPluginRegistry'
import { useViewerStore } from '../../store/useViewerStore'
import GtCameraGrid from './components/GtCameraGrid'
import GtMainView from './components/GtMainView'
import GtThreeViewPanel from './components/GtThreeViewPanel'
import GtToolbar from './components/GtToolbar'
import GtViewOverlay from './components/GtViewOverlay'

function GtAnnotationView() {
  const navigate = useNavigate()
  const { domain, status, types, type, switchType, versions, version, switchVersion, retry } =
    useGtFrame()
  const selectedId = useViewerStore((s) => s.selectedId)
  const selectObject = useViewerStore((s) => s.selectObject)
  const gtPayload = useViewerStore((s) => s.gtPayload)
  const gtType = useViewerStore((s) => s.gtDomain?.type)
  const setGtLayoutDragging = useViewerStore((s) => s.setGtLayoutDragging)
  const imageOnly = useViewerStore((s) => s.imageOnly)

  // ===== 左栏宽度（可拖拽调节，复刻快速标注 .qa-resizer 交互）=====
  // null = 默认 32%（CSS var 回退）；数值 = 拖拽后的固定宽度。仅改 CSS 宽度，
  // 各画布/相机格靠自身 ResizeObserver 自动重绘，不触碰业务逻辑；不持久化（同 QA）。
  const [leftWidth, setLeftWidth] = useState<number | null>(null)
  const [resizing, setResizing] = useState(false)
  const mainRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null)

  const handleResizeStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    const leftEl = mainRef.current?.querySelector('.gt-left') as HTMLElement | null
    if (!leftEl) return
    dragRef.current = { startX: e.clientX, startWidth: leftEl.getBoundingClientRect().width }
    setResizing(true)
    // 拖拽期右栏 3D 冻结重绘（左栏宽仍实时），松手补一次
    setGtLayoutDragging(true)
  }, [setGtLayoutDragging])

  useEffect(() => {
    if (!resizing) return
    const onMove = (e: MouseEvent) => {
      const drag = dragRef.current
      const main = mainRef.current
      if (!drag || !main) return
      // 分隔条向右移 → 左栏变宽；clamp 到主区可用宽度的 [25%, 60%]（下限 240px）
      const next = drag.startWidth + (e.clientX - drag.startX)
      const max = main.clientWidth * 0.6
      const min = Math.max(240, main.clientWidth * 0.25)
      setLeftWidth(Math.min(max, Math.max(min, next)))
    }
    const onUp = () => {
      dragRef.current = null
      setResizing(false)
      setGtLayoutDragging(false)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      // 拖拽中卸载（路由切换）：兜底解除抑制态，避免重入 GT 时陈旧 true 冻结右栏
      if (dragRef.current) {
        dragRef.current = null
        setGtLayoutDragging(false)
      }
    }
  }, [resizing, setGtLayoutDragging])

  // 双击分隔条恢复默认宽度
  const handleResizeReset = useCallback(() => setLeftWidth(null), [])

  // 自动取消选中（设计 v5）：selectedId 不在当前帧可选 id → 清空（store action，非 React setState）
  useEffect(() => {
    if (selectedId && !resolvePlugin(gtType ?? '').selectableIds(gtPayload).includes(selectedId)) {
      selectObject(null)
    }
  }, [gtPayload, gtType, selectedId, selectObject])

  return (
    <div className="quick-annotate-view gt-view">
      <GtToolbar
        types={types}
        type={type}
        onSwitchType={switchType}
        versions={versions}
        version={version}
        onSwitchVersion={switchVersion}
      />

      {/* F1 目录级状态（设计 §4.9）：null=发现中 / empty=无数据 / error=可重试 */}
      {status === null && (
        <div className="gt-banner">正在发现 GT 目录…</div>
      )}
      {status?.kind === 'empty' && (
        <div className="gt-banner">
          <div>该 clip 无 GT 标注数据</div>
          <button type="button" className="gt-banner-btn" onClick={() => navigate('/')}>
            返回普通视图
          </button>
        </div>
      )}
      {status?.kind === 'error' && (
        <div className="gt-banner">
          <div>GT 目录加载失败</div>
          <button type="button" className="gt-banner-btn" onClick={retry}>
            重试
          </button>
        </div>
      )}

      {/* 主体 grid（ready）：左 = 相机焦点大图 + 六路网格，右 = 主 3D + 三视图横排。
          须同时校验本地 domain：store.gtStatus 跨路由持久化，重入时陈旧 'ready' 会先于
          本次发现完成触发挂载，随后 loading→ready 致子树卸载重挂（引擎/context 重复创建）。
          domain 为本次挂载的本地句柄（发现完成才非空），杜绝陈旧 ready 抢跑。 */}
      {status?.kind === 'ready' && domain && (
        <div
          className={`gt-main${resizing ? ' resizing' : ''}${imageOnly ? ' image-only' : ''}`}
          ref={mainRef}
          style={
            !imageOnly && leftWidth != null
              ? ({ '--gt-left-width': `${leftWidth}px` } as React.CSSProperties)
              : undefined
          }
        >
          <div className="gt-left">
            <GtCameraGrid />
            {/* 仅图片模式：GtMainView 已卸载，overlay（Info/属性面板）改挂左栏 relative 宿主 */}
            {imageOnly && <GtViewOverlay />}
          </div>
          {/* 宽度分隔条 + 右栏（主 3D + 三视图）：仅图片模式整体卸载（非 CSS 隐藏）——
              GtPcdLoader 随 GtMainView 销毁，后续帧不再拉取/预取/解析点云；
              leftWidth 状态保留，退出仅图片恢复拖拽宽度 */}
          {!imageOnly && (
            <>
              <div
                className="qa-resizer"
                role="separator"
                aria-orientation="vertical"
                title="拖拽调节宽度，双击恢复"
                onMouseDown={handleResizeStart}
                onDoubleClick={handleResizeReset}
              />
              <div className="gt-right">
                <div className="gt-main3d">
                  <GtMainView />
                </div>
                <div className="gt-three-view">
                  <GtThreeViewPanel />
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}

export default memo(GtAnnotationView)