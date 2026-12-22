/**
 * PointCloudPanel - 点云视图面板（clip-viewer .pcd-panel）
 *
 * 布局：
 *   ┌─ .panel-title ────────────────────────────┐
 *   │ 三维点云 326,364pts · 高度着色/强度着色 · 雷达选择 │
 *   │                            低 [███] 高       │ ← .color-legend
 *   ├─────────────────────────────────────────────┤
 *   │                                             │
 *   │           .pcd-canvas                       │
 *   │           深色背景 + 3D 点云视图              │
 *   │           （Three.js 渲染）                  │
 *   │                                             │
 *   └─────────────────────────────────────────────┘
 *
 * header 两个下拉（视觉一致，均复用侧栏 side-select-menu）：
 *   - 着色模式（单选）：高度着色 / 强度着色
 *   - 雷达选择（多选）：勾选哪些 lidar 路，点云区即显示哪几路点云
 *   - 收起态为文字 + 常显小箭头，点击展开；选中后收起并回写文字
 *
 * 遵循 React best practices:
 *   - rerender-memo: memo 包裹
 *   - rendering-hoist-jsx: 静态 JSX 提取
 *   - client-event-listeners: 点击外部关闭用单一全局监听
 *   - rerender-functional-setstate: setOpen 函数式更新
 */

import { memo, type ReactNode } from 'react'
import MultiPointCloudViewer, { type PointCloudItem } from '../../../../components/MultiPointCloudViewer'
import { ColorModeDropdown, LidarSelectDropdown } from '../../../../components/PointCloudDropdowns'
import { COLOR_MODE_LABEL } from '../../../../components/pointCloudColorModes'
import ClipSourceMeta from '../../../../components/ClipSourceMeta'
import { ColorModeEnum } from '../../../../engine/types'
import type { LidarInfo } from '../../../../types'
import type { AnnotationPoint } from '../../../../utils/projection'
import Toggle from '../operation/ui/Toggle'

interface PointCloudPanelProps {
  /** 待加载的多路点云列表 */
  urls: PointCloudItem[]
  /** 着色模式 */
  colorMode: ColorModeEnum
  /** 点大小 */
  pointSize: number
  /** 重置视角触发 key */
  resetViewKey: number
  /** 总点数 */
  totalPoints: number
  /** 加载完成回调 */
  onLoadComplete?: (info: { totalPoints: number }) => void
  /** 加载状态回调 */
  onLoadingChange?: (loading: boolean) => void
  /** 着色模式切换回调（提供时 header 展示可交互下拉） */
  onColorModeChange?: (colorMode: ColorModeEnum) => void
  /** 是否渲染顶部 header（PointView 顶部横贯 header 场景传 false，默认 true） */
  showHeader?: boolean
  /** 标注模式开关（透传给 3D 引擎） */
  annotationEnabled?: boolean
  /** 完成一条标注折线回调（esc 结束，透传给 3D 引擎） */
  onAnnotationLineComplete?: (points: AnnotationPoint[]) => void
  /** 删除一条标注折线回调（入参为线序号，透传给 3D 引擎） */
  onAnnotationLineRemove?: (index: number) => void
  /** 平移一条标注折线回调（入参为线序号与移动后顶点，透传给 3D 引擎） */
  onAnnotationLineMove?: (index: number, points: AnnotationPoint[]) => void
}

/**
 * 点云 header（.panel-title 内容）
 *
 * 抽出为命名导出，供以下两处复用：
 *   - PointCloudPanel 内部（默认顶部标题栏）
 *   - PointView 顶部横贯整个卡片的 header（showHeader=false 时由外部渲染）
 *
 * 传入 onColorModeChange 时，渲染着色单选下拉（共享 ColorModeDropdown）；
 * 传入 onToggleLidar 时，渲染雷达多选下拉（共享 LidarSelectDropdown，样式一致）。
 * 两个下拉亦供 GT 标注 title 条（GtToolbar）复用。
 */
export function PointCloudHeader({
  totalPoints,
  colorMode,
  onColorModeChange,
  lidars = [],
  selectedLidarIds = new Set<string>(),
  onToggleLidar,
  onToggleAllLidar,
  annotationEnabled = false,
  onToggleAnnotation,
  clipNo,
  clipRoot,
  pingCode,
  statusSwitch,
}: {
  totalPoints: number
  colorMode: ColorModeEnum
  onColorModeChange?: (colorMode: ColorModeEnum) => void
  lidars?: LidarInfo[]
  selectedLidarIds?: ReadonlySet<string>
  onToggleLidar?: (lidarId: string) => void
  /** 可选：雷达全选/全取消回调（传入时下拉顶部渲染「全部」行） */
  onToggleAllLidar?: (selectAll: boolean) => void
  annotationEnabled?: boolean
  onToggleAnnotation?: () => void
  /** clip 编号（header 元信息；path 入口为空） */
  clipNo?: string
  /** clip 根路径（header 元信息 BOS 地址） */
  clipRoot?: string
  /** PingCode 编号（header 元信息徽章；为空不展示） */
  pingCode?: string
  /** clip 状态开关插槽（dataset 入口；header 右端渲染，与点云加载无关恒渲染） */
  statusSwitch?: ReactNode
}) {
  const hasData = totalPoints > 0
  // 高度模式用 cyan→yellow→red 渐变；其余（含强度）用 JET 彩虹
  const legendBarClass = colorMode === ColorModeEnum.HEIGHT ? 'legend-bar height' : 'legend-bar'

  const interactiveColor = typeof onColorModeChange === 'function'
  const interactiveLidar = typeof onToggleLidar === 'function' && lidars.length > 0

  return (
    <div className="panel-title point-cloud-header">
      <span>三维点云</span>
      <ClipSourceMeta clipNo={clipNo} clipRoot={clipRoot} pingCode={pingCode} />

      {hasData ? (
        <>
          {/* 着色模式（单选）：可交互时渲染共享下拉，否则保持静态文字 */}
          {interactiveColor ? (
            <ColorModeDropdown colorMode={colorMode} onChange={onColorModeChange} />
          ) : (
            <span className="muted" style={{ color: 'hsl(var(--primary))' }}>
              {COLOR_MODE_LABEL[colorMode]}
            </span>
          )}

          {/* 雷达选择（多选）：共享下拉，样式与着色下拉一致 */}
          {interactiveLidar && (
            <>
              <span className="muted">·</span>
              <LidarSelectDropdown
                lidars={lidars}
                selectedLidarIds={selectedLidarIds}
                onToggle={onToggleLidar}
                onToggleAll={onToggleAllLidar}
              />
            </>
          )}

          {/* 右侧颜色条图例（.color-legend 自动 margin-left: auto）；纯白无渐变仅隐藏内容，
              外壳恒挂载保留右对齐锚点（标注开关位置不漂移） */}
          <div className="color-legend">
            {colorMode !== ColorModeEnum.WHITE && (
              <>
                <span className="legend-lo">低</span>
                <div className={legendBarClass} />
                <span className="legend-hi">高</span>
              </>
            )}
          </div>

          {/* 标注开关（图例右侧）：开启后双击点云 canvas 画线，投影到参考相机检测标定 */}
          {typeof onToggleAnnotation === 'function' && (
            <div className="inline-flex items-center gap-1.5">
              <span className="muted">标注</span>
              <Toggle checked={annotationEnabled} onChange={onToggleAnnotation} />
            </div>
          )}
        </>
      ) : (
        <span className="muted">等待加载</span>
      )}
      {statusSwitch && (
        <span className={`clip-status-slot${hasData ? '' : ' push-right'}`}>{statusSwitch}</span>
      )}
    </div>
  )
}

/**
 * 点云视图面板（clip-viewer .pcd-panel）
 */
function PointCloudPanel({
  urls,
  colorMode,
  pointSize,
  resetViewKey,
  totalPoints,
  onLoadComplete,
  onLoadingChange,
  onColorModeChange,
  showHeader = true,
  annotationEnabled,
  onAnnotationLineComplete,
  onAnnotationLineRemove,
  onAnnotationLineMove,
}: PointCloudPanelProps) {
  return (
    <aside className="pcd-panel">
      {/* 标题栏（默认渲染；PointView 顶部横贯 header 场景传 showHeader=false 隐藏） */}
      {showHeader && (
        <PointCloudHeader
          totalPoints={totalPoints}
          colorMode={colorMode}
          onColorModeChange={onColorModeChange}
        />
      )}

      {/* 点云视图区域（.pcd-canvas 深色背景，始终挂载） */}
      <div className="pcd-canvas">
        <MultiPointCloudViewer
          urls={urls}
          colorMode={colorMode}
          pointSize={pointSize}
          resetViewKey={resetViewKey}
          onLoadComplete={onLoadComplete}
          onLoadingChange={onLoadingChange}
          annotationEnabled={annotationEnabled ?? false}
          onAnnotationLineComplete={onAnnotationLineComplete}
          onAnnotationLineRemove={onAnnotationLineRemove}
          onAnnotationLineMove={onAnnotationLineMove}
        />
      </div>
    </aside>
  )
}

export default memo(PointCloudPanel)