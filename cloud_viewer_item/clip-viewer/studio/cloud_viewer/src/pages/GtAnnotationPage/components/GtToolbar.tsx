/**
 * GtToolbar —— GT 视图 title 条（设计 §3.1 / M1-13）
 *
 * <p>左组：返回 + 「GT 标注」+ 竖线 + 关键帧域 Pager（← 序数 k/N →）+ 着色/雷达下拉 + clip 来源元信息（ClipSourceMeta）；
 * 右组：GT 类型 + 标注版本选择（GtSelect 自定义下拉，恒向下展开）
 * + 点云着色/雷达选择（与主页面点云模块共享下拉）
 * + 标签/全部2D 显隐开关（GT框显隐移至点云右上角眼睛按钮）+ 竖线 + 沉浸开关。GT 态壳层头部工具栏整行隐藏，
 * 返回/Pager/沉浸并入本条；播放/步进回调经 engines.gtPlayback 复用 ViewerPage
 * 包装句柄（次相机编排/播放锁/末帧重播，与底部播放条语义一致）。
 * 显隐开关 selector 订阅 store.gt（单一事实源，与 M2 框渲染/标签/2D 共享同一开关）；
 * 着色/雷达 selector 订阅 store.pointCloud（与主页面点云模块同源，GtMainView 消费同字段）。
 *
 * @module pages/GtAnnotationPage/components/GtToolbar
 */

import { memo } from 'react'

import { useNavigate } from 'react-router-dom'

import ClipSourceMeta from '../../../components/ClipSourceMeta'
import { ColorModeDropdown, LidarSelectDropdown } from '../../../components/PointCloudDropdowns'
import { useViewerStore, useViewerEngines } from '../../../store/useViewerStore'
import type { GtShowKey } from '../../../store/slices/gtSlice'
import {
  Pager,
  FocusModeButton,
  GtBackButton,
} from '../../ViewerPage/components/toolbar/FrameToolbar'
import GtSelect from './GtSelect'
import GtRegionPanel from './GtRegionPanel'

interface GtToolbarProps {
  /** GT 类型清单（gt 子目录名，目录树序） */
  types: string[]
  /** 当前选中类型（'' = 无） */
  type: string
  /** 切换 GT 类型（§4.8） */
  onSwitchType: (type: string) => void
  /** GT 标注版本清单（当前类型下，目录树序） */
  versions: string[]
  /** 当前选中版本（'' = 无） */
  version: string
  /** 切换标注版本（§4.8） */
  onSwitchVersion: (version: string) => void
}

/** 显隐开关定义（键 → 文案；store.gt 同名字段） */
const SHOW_TOGGLES: ReadonlyArray<{ key: GtShowKey; label: string; title: string }> = [
  { key: 'showLabels', label: '标签', title: '显示/隐藏框标签（#id 类别）' },
  { key: 'showAll2d', label: '投影', title: '六路相机显示全部 GT 2D 框（默认仅选中物体）' },
  { key: 'showGt2d', label: '2d', title: '相机图片显示真实 2D 标注框（objects_2d，独立于投影）' },
]

function GtToolbar({ types, type, onSwitchType, versions, version, onSwitchVersion }: GtToolbarProps) {
  const navigate = useNavigate()
  // engines 恒等稳定（registerEngines 原地更新不触发订阅）：调用时读 gtPlayback 最新句柄，
  // 禁 render 期解构句柄（GT 域加载后重注册会换对象，解构捕获致 stale closure → seek no-op）
  const engines = useViewerEngines()
  // clip 来源元信息（与快速标注同源 store.header；GT 态 ViewerPage 常驻不清空）
  const header = useViewerStore((s) => s.header)

  // 显隐开关窄 selector 订阅（单一事实源 store.gt）
  const showBoxes = useViewerStore((s) => s.showBoxes)
  const showLabels = useViewerStore((s) => s.showLabels)
  const showAll2d = useViewerStore((s) => s.showAll2d)
  const showGt2d = useViewerStore((s) => s.showGt2d)
  const toggleShow = useViewerStore((s) => s.toggleShow)
  const showState: Record<GtShowKey, boolean> = { showBoxes, showLabels, showAll2d, showGt2d }
  const imageOnly = useViewerStore((s) => s.imageOnly)
  const toggleImageOnly = useViewerStore((s) => s.toggleImageOnly)

  // 点云着色/雷达窄 selector 订阅（单一事实源 store.pointCloud，与主页面点云模块同源）
  const colorMode = useViewerStore((s) => s.colorMode)
  const setColorMode = useViewerStore((s) => s.setColorMode)
  const selectedLidarIds = useViewerStore((s) => s.selectedLidarIds)
  const toggleLidar = useViewerStore((s) => s.toggleLidar)
  const setSelectedLidarIds = useViewerStore((s) => s.setSelectedLidarIds)
  const datasetIndex = useViewerStore((s) => s.datasetIndex)
  // lidar 列表派生自 datasetIndex（render 中计算，避免 selector 返回新数组；同 PointView 范式）
  const lidars = datasetIndex?.lidars ?? []

  // Pager 序数域（与 ViewerPage 同式）：序数 = currentFrameIndex 在 kfIndices 的索引
  const isPlaying = useViewerStore((s) => s.isPlaying)
  const currentFrameIndex = useViewerStore((s) => s.currentFrameIndex)
  const kfIndices = useViewerStore((s) => s.gtDomain?.kfIndices)
  const focusMode = useViewerStore((s) => s.focusMode)
  const toggleFocus = useViewerStore((s) => s.toggleFocus)
  const kfTotal = kfIndices?.length ?? 0
  const ordinal = kfIndices ? Math.max(0, kfIndices.indexOf(currentFrameIndex)) : 0

  return (
    <div className="panel-title gt-title">
      {/* 返回普通视图（退出保留帧索引，壳层统一处理） */}
      <GtBackButton onClick={() => navigate('/')} />
      <span>GT 标注</span>

      <span className="gt-title-sep" aria-hidden="true" />

      {/* 关键帧域 Pager（±1 = 序数 ±1；首/末禁用；无播放钮，播放在底部条） */}
      <Pager
        currentFrame={ordinal}
        totalFrames={kfTotal}
        isPlaying={isPlaying}
        onTogglePlay={() => engines.gtPlayback?.togglePlay()}
        onSeek={(o) => engines.gtPlayback?.seekOrdinal(o)}
      />

      <span className="gt-title-sep" aria-hidden="true" />

      {/* 点云着色（单选）/ 雷达选择（多选）：与主页面点云模块共享下拉组件（Pager 后） */}
      <ColorModeDropdown colorMode={colorMode} onChange={setColorMode} />
      {lidars.length > 0 && (
        <LidarSelectDropdown
          lidars={lidars}
          selectedLidarIds={selectedLidarIds}
          onToggle={toggleLidar}
          onToggleAll={(selectAll) =>
            setSelectedLidarIds(selectAll ? new Set(lidars.map((l) => l.id)) : new Set())
          }
        />
      )}
      {/* clip 来源元信息（clipNo/BOS/PingCode，复用快速标注共用组件；置于 lidar 下拉右侧，宽度紧张自动收缩/隐藏） */}
      <ClipSourceMeta clipNo={header.clipNo} clipRoot={header.clipRoot} pingCode={header.pingCode} />

      <div className="gt-title-controls">
        {/* GT 类型选择（gt 子目录；自定义下拉恒向下展开） */}
        <span className="gt-version">
          类型
          <GtSelect value={type} options={types} placeholder="无类型" onChange={onSwitchType} />
        </span>

        {/* 标注版本选择（当前类型下版本目录；无版本时禁用） */}
        <span className="gt-version">
          <GtSelect
            value={version}
            options={versions}
            placeholder="无版本"
            onChange={onSwitchVersion}
          />
        </span>

        {/* 自车区域配置（下拉面板：矩形/圆形地面线框，全局持久化） */}
        <GtRegionPanel />

        {/* 显隐开关（激活态高亮，同 qa-title 网格开关范式） */}
        {SHOW_TOGGLES.map(({ key, label, title }) => (
          <button
            key={key}
            type="button"
            title={title}
            aria-pressed={showState[key]}
            className={`gt-toggle${showState[key] ? ' active' : ''}`}
            onClick={() => toggleShow(key)}
          >
            {label}
          </button>
        ))}

        {/* 仅图片模式：卸载点云/三视图（停止点云加载），相机图片铺满；线段类 GT 无需点云 */}
        <button
          type="button"
          title={imageOnly ? '恢复点云视图' : '隐藏点云与三视图，仅展示相机图片'}
          aria-pressed={imageOnly}
          className={`gt-toggle${imageOnly ? ' active' : ''}`}
          onClick={toggleImageOnly}
        >
          仅图片
        </button>

        <span className="gt-title-sep" aria-hidden="true" />

        {/* 沉浸开关（头部隐藏后 GT 态唯一沉浸入口，Esc 亦可退出） */}
        <FocusModeButton active={focusMode} onToggle={toggleFocus} />
      </div>
    </div>
  )
}

export default memo(GtToolbar)