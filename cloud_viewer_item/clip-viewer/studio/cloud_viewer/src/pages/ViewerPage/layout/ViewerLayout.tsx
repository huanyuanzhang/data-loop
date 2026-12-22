/**
 * ViewerLayout - 点云查看页面布局骨架（clip-viewer 风格）
 *
 * 布局结构（对齐设计图三栏：左可拖 / 中 flex / 右可拖）：
 *   ┌──────────────────────────────────────────────────────────┐
 *   │ NavBar（顶部品牌栏，56px，毛玻璃）                          │
 *   ├───────────┬───────────────────────────────┬──────────────┤
 *   │           │  FrameToolbar（帧切换 + 视图 tabs）│  标签结果     │
 *   │ DataSidebar│ ┌───────────────────────────┐ │  (工作台)     │
 *   │ (左栏·可拖)│ │  workspace（随 viewMode）    │ │  (右栏·可拖)  │
 *   │ 路径/数据集 │ │   九宫格 / 主画面 / 点云      │ │              │
 *   │ 统计/对齐  │ └───────────────────────────┘ │              │
 *   │           │  timeline（底部播放帧）          │              │
 *   └──┬────────┴───────────────────────────────┴──────┬───────┘
 *      ↑ Resizer（左栏宽度可拖拽）                  ↑ Resizer（右栏）
 *
 * 面板收起（对齐 IDE 侧栏交互）：
 *   - 展开态：面板内缘垂直居中处有竖条拉手（PanelHandle），点击收起
 *   - 收起态：面板 width→0 完全隐藏，主工作区对应边缘出现悬浮展开按钮
 *     （ExpandButton，垂直居中），点击展开恢复
 *   - 拖拽与折叠互不干扰，拖拽期间禁用宽度过渡动画防拖影
 *
 * workspace 随 viewMode 切换内容，由 ViewerPage 组装后通过 slot 注入。
 *
 * 遵循 React best practices:
 *   - rerender-functional-setstate: 用 functional update 创建稳定回调
 *   - rerender-memo: Resizer 用 memo 包裹
 *
 * @module pages/ViewerPage/layout/ViewerLayout
 */

import { memo, useState, useCallback } from 'react'
import type { ReactNode } from 'react'

import Resizer from './Resizer'
import { PanelHandle, ExpandButton } from './PanelControls'
import FocusToolbar from '../components/toolbar/FocusToolbar'

interface ViewerLayoutProps {
  /** 顶部品牌栏 */
  navBar: ReactNode
  /** 左栏数据控制面板 */
  dataSidebar: ReactNode
  /** 主区顶部帧控制工具栏 */
  frameToolbar: ReactNode
  /** 主区中部工作区（随 viewMode 切换：九宫格 / 主画面 / 点云） */
  workspace: ReactNode
  /** 底部播放帧时间轴 */
  timeline: ReactNode
  /** 右栏标签结果（占位） */
  tagPanel?: ReactNode
  /** 沉浸模式：隐藏标题栏 / 左栏 / 右栏工作台，最大化主视区 */
  focusMode?: boolean
  /** 强制右栏收起（GT 路由态）：仅右栏宽度归零保持挂载，左栏/标题栏不受影响 */
  forceRightCollapsed?: boolean
}

/** 右栏初始宽度（px），对齐设计图 .shell 第三栏 350px */
const RIGHT_INIT = 350
/** 右栏最小/最大宽度限制 */
const RIGHT_MIN = 280
const RIGHT_MAX = 620

/** 左栏初始宽度（px） */
const LEFT_INIT = 358
/** 最小/最大宽度限制 */
const MIN_WIDTH = 220
const MAX_WIDTH = 560

/** 收起/展开宽度过渡时长（ms），拖拽期间置 0 */
const PANEL_TRANSITION = 'width 200ms var(--ease)'

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}

/**
 * 布局骨架
 *
 * 主体结构：左栏（可拖拽 + 可收起）+ 主工作区（toolbar / workspace / timeline 三段）
 * + 右栏工作台（可拖拽 + 可收起）。
 * workspace 由父级根据 viewMode 组装后注入。
 */
function ViewerLayout({
  navBar,
  dataSidebar,
  frameToolbar,
  workspace,
  timeline,
  tagPanel,
  focusMode = false,
  forceRightCollapsed = false,
}: ViewerLayoutProps) {
  const [leftWidth, setLeftWidth] = useState(LEFT_INIT)
  const [rightWidth, setRightWidth] = useState(RIGHT_INIT)
  const [leftCollapsed, setLeftCollapsed] = useState(false)
  const [rightCollapsed, setRightCollapsed] = useState(false)
  // 拖拽进行中：关闭宽度过渡动画，避免 dx 增量被 transition 延迟拖影
  const [dragging, setDragging] = useState(false)

  // functional setState → 稳定回调，无依赖（rerender-functional-setstate）
  const handleLeftResize = useCallback((dx: number) => {
    setLeftWidth((w) => clamp(w + dx, MIN_WIDTH, MAX_WIDTH))
  }, [])

  // 右栏拖拽在分隔条左侧进行，鼠标向右（dx>0）= 收窄，向左（dx<0）= 拉宽
  const handleRightResize = useCallback((dx: number) => {
    setRightWidth((w) => clamp(w - dx, RIGHT_MIN, RIGHT_MAX))
  }, [])

  const handleDraggingChange = useCallback((v: boolean) => setDragging(v), [])

  // 沉浸模式等效于两侧面板全部收起（复用收起的宽度过渡，视觉统一），
  // 但不渲染拉手/展开按钮——沉浸模式的唯一出口是工具栏按钮 / Esc
  const leftHidden = leftCollapsed || focusMode
  // forceRightCollapsed（GT 路由态）：仅右栏强制收起，不影响左栏/标题栏
  const rightHidden = rightCollapsed || focusMode || forceRightCollapsed

  const leftTransition = dragging && !leftHidden ? undefined : PANEL_TRANSITION
  const rightTransition = dragging && !rightHidden ? undefined : PANEL_TRANSITION

  return (
    <div className="anim-app-in flex h-full w-full flex-col">
      {/* 顶部品牌栏（沉浸模式隐藏，不占空间） */}
      {!focusMode && <div className="shrink-0">{navBar}</div>}

      {/* 主体：左栏 + 工作区 + 右栏工作台 */}
      <div className="flex min-h-0 flex-1">
        {/* 左栏：数据控制（可拖拽宽度 + 可收起；沉浸模式强制收起）
            注 1：不在此处加 border-r，分隔由紧邻的 Resizer 提供，避免双线叠加显得过黑
            注 2：沉浸/收起时保持挂载（宽度归零），避免卸载重置面板内部状态
            （如数据源输入框内容、工作台 Tab），且宽度过渡动画平滑 */}
        <aside
          className="anim-slide-in relative shrink-0 overflow-hidden"
          style={{ width: leftHidden ? 0 : leftWidth, transition: leftTransition }}
        >
          {/* 固定宽度内层：折叠动画期间内容不被压缩重排，视觉更平滑 */}
          <div style={{ width: leftWidth, height: '100%' }}>{dataSidebar}</div>

          {/* 收起拉手：吸附面板内缘，垂直居中 */}
          {!leftHidden && (
            <PanelHandle
              side="left"
              title="收起数据面板"
              onCollapse={() => setLeftCollapsed(true)}
            />
          )}
        </aside>

        {/* 左侧分隔条（左栏宽度可拖拽；收起/沉浸时隐藏） */}
        {!leftHidden && (
          <Resizer onResize={handleLeftResize} onDraggingChange={handleDraggingChange} />
        )}

        {/* 工作区：toolbar + workspace + timeline（relative 承载展开悬浮按钮） */}
        <main className="anim-fade-up relative flex min-w-0 flex-1 flex-col">
          {/* 左栏手动收起后：主区左缘展开按钮（垂直居中；沉浸模式不显示） */}
          {leftCollapsed && !focusMode && (
            <ExpandButton
              side="left"
              title="展开数据面板"
              onExpand={() => setLeftCollapsed(false)}
            />
          )}
          {/* 右栏手动收起后：主区右缘展开按钮（垂直居中；沉浸模式不显示） */}
          {tagPanel && rightCollapsed && !focusMode && !forceRightCollapsed && (
            <ExpandButton
              side="right"
              title="展开标签与标注工作台"
              onExpand={() => setRightCollapsed(false)}
            />
          )}

          {/* 帧控制工具栏：
              普通模式占位渲染；沉浸模式改用 FocusToolbar 悬浮呈现（默认收起为
              顶部胶囊拉手，鼠标移入展开），让画面区域获得整行高度；
              GT 态传 null（功能并入 GtToolbar title 条）→ 整块不渲染不留白 */}
          {frameToolbar != null &&
            (focusMode ? (
              <FocusToolbar>{frameToolbar}</FocusToolbar>
            ) : (
              <div className="shrink-0">{frameToolbar}</div>
            ))}

          {/* 中部工作区（随 viewMode 切换三视图） */}
          <div className="viz-workspace">{workspace}</div>

          {/* 底部播放帧时间轴 */}
          <div className="timeline shrink-0">{timeline}</div>
        </main>

        {/* 右侧分隔条（工作台宽度可拖拽；收起/沉浸时隐藏） */}
        {tagPanel && !rightHidden && (
          <Resizer onResize={handleRightResize} onDraggingChange={handleDraggingChange} />
        )}

        {/* 右栏：标签与标注工作台（可拖拽宽度 + 可收起；沉浸模式强制收起）
            注 1：.tag-panel 无 border-left，分隔由紧邻的 Resizer 提供，避免双线叠加
            注 2：与左栏同理，沉浸/收起保持挂载，宽度归零不卸载 */}
        {tagPanel && (
          <aside
            className="tag-panel anim-fade-up relative shrink-0 overflow-hidden"
            style={{ width: rightHidden ? 0 : rightWidth, transition: rightTransition }}
          >
            <div style={{ width: rightWidth, height: '100%' }}>{tagPanel}</div>

            {/* 收起拉手：吸附面板内缘（左缘），垂直居中 */}
            {!rightHidden && (
              <PanelHandle
                side="right"
                title="收起工作台"
                onCollapse={() => setRightCollapsed(true)}
              />
            )}
          </aside>
        )}
      </div>
    </div>
  )
}

export default memo(ViewerLayout)
