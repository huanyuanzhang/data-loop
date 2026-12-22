/**
 * DataSidebar - 左栏数据控制面板（clip-viewer 风格）
 *
 * 布局（clip-viewer .side-section 结构）：
 *   ┌───────────────────┐
 *   │ 打开路径            │ ← side-section (border-bottom)
 *   │ [路径输入框][加载]  │
 *   ├───────────────────┤
 *   │ 版本               │ ← side-section（下拉）
 *   ├───────────────────┤
 *   │ Profile            │ ← side-section（下拉 + 标定附属行）
 *   ├───────────────────┤
 *   │ [300 帧][3 雷达]    │ ← side-section (统计)
 *   └───────────────────┘
 *
 * 设计：
 *   - 300px 宽，毛玻璃半透明白底
 *   - 各 section 用 .side-section 类（padding 16px 14px 12px + border-bottom）
 *   - 接口错误统一走顶部居中 Toast（见 components/ui/Toast），侧栏不展示错误条
 *
 * v2 数据链路：路径 → 版本 → Profile（替代旧「数据 Clip」数据集下拉）
 *
 * Topic Tab 显示规则：仅当当前为快速标注视图（store.viewMode === 'quick'）时，
 * FileTree 标题栏显示「资源文件 / Topics」双 tab；非快速标注视图只显示「资源文件」。
 *
 * 遵循 React best practices:
 *   - rerender-memo: memo 包裹
 *   - rendering-hoist-jsx: 静态 JSX 提取
 *   - rendering-conditional-render: 用三元而非 &&
 */

import { memo, useCallback, useState } from 'react'
import type { ReactNode } from 'react'
import type { DataSourceInputType } from '../../../../types'
import { useViewerStore } from '../../../../store/useViewerStore'
import DataSourceSection from './DataSourceSection'
import SelectSection from './SelectSection'
import CalibSection from './CalibSection'
import StatsCards from './StatsCards'
import { FileTree } from './FileTree'
import TopicListPanel from '../views/QuickAnnotateView/TopicListPanel'

/** 资源面板 Tab：资源文件 / Topics / Labels（GT 态第二 tab，设计 §3.1） */
type ResourceTab = 'files' | 'topic' | 'labels'

interface DataSidebarProps {
  /** 是否为 label 数据源入口（隐藏路径/版本/Profile/文件树，仅展示统计） */
  isLabel?: boolean
  /** 当前 clip 根路径 */
  rootPath: string
  /** 数据来源初始输入类型（dataset 跳转入口显式指定；缺省按值推断） */
  sourceType?: DataSourceInputType
  /** 数据来源初始输入值（dataset 入口 = dataset_no；standard/默认 = clipRoot） */
  sourceInitialValue?: string
  /** 数据来源输入框只读（dataset 跳转入口） */
  sourceReadonly?: boolean
  /** 对齐帧数 */
  frameCount: number
  /** 雷达数 */
  lidarCount: number
  /** 数据来源获取回调（队列层统一处理：PingCode 查询 / 路径入队） */
  onSourceFetch: (type: DataSourceInputType, values: string[]) => void
  /** 是否正在获取队列 */
  sourceFetching: boolean
  /** Clip 切换条（多 clip 队列；渲染在数据输入框下方，队列为空时不渲染） */
  clipBar?: ReactNode
  /** 版本切换回调 */
  onVersionChange: (version: string) => void
  /** Profile 切换回调 */
  onProfileChange: (profile: string) => void
  /** 当前生效的自定义标定文件名（null = 默认标定；仅 clip 链路展示） */
  calibFileName: string | null
  /** 标定切换回调：自定义传 (解析对象, 文件名)；回默认传 (null, null) */
  onCalibChange: (data: Record<string, unknown> | null, fileName: string | null) => void
  /** 选中物理文件回调（弹出预览） */
  onSelectFile: (path: string) => void
  /** 刷新目录树（重新请求物理文件树） */
  onRefreshTree: () => void
  /** 是否显示 Labels tab（GT 路由态；第二 tab 由 Topics 改 Labels，优先于 Topics） */
  showLabelsTab?: boolean
  /** Labels tab 内容（GT 对象列表，由 ViewerPage 注入；类比 topicListPanel） */
  labelsPanel?: ReactNode
}

/**
 * 左栏数据控制面板（clip-viewer 风格）
 */
function DataSidebar({
  isLabel = false,
  rootPath,
  sourceType,
  sourceInitialValue,
  sourceReadonly = false,
  frameCount,
  lidarCount,
  onSourceFetch,
  sourceFetching,
  clipBar,
  onVersionChange,
  onProfileChange,
  calibFileName,
  onCalibChange,
  onSelectFile,
  onRefreshTree,
  showLabelsTab = false,
  labelsPanel = null,
}: DataSidebarProps) {
  // ===== 共享态（store selector 订阅；单一事实源）=====
  const versions = useViewerStore((s) => s.versions)
  const profiles = useViewerStore((s) => s.profiles)
  const selectedVersion = useViewerStore((s) => s.selectedVersion)
  const selectedProfile = useViewerStore((s) => s.selectedProfile)
  const treeRoots = useViewerStore((s) => s.treeRoots)
  const selectedFile = useViewerStore((s) => s.selectedFile)
  const treeRefreshing = useViewerStore((s) => s.treeRefreshing)
  // Topic Tab 仅快速标注视图显示（viewMode 派生）；GT 态（showLabelsTab）优先 → 第二 tab 改 Labels
  const showTopicTab = useViewerStore((s) => s.viewMode === 'quick') && !showLabelsTab
  // Labels 刷新：store action 递增 nonce → useGtFrame 重拉当前帧 GT（类比 topicRefreshKey）
  const requestGtRefresh = useViewerStore((s) => s.requestGtRefresh)
  // GT 目录发现/加载中（Labels 页签刷新图标自旋依据）
  const gtLoading = useViewerStore((s) => s.gtStatus === 'loading')

  const versionOptions = versions.map((v) => ({
    value: v.name,
    label: v.name,
    meta: v.isLatest ? '最新' : undefined,
  }))
  const profileOptions = profiles.map((p) => ({
    value: p.name,
    label: p.name,
    meta: `${p.frameCount} 帧`,
  }))

  // 资源面板 Tab 状态：默认 'files'
  // @vercel-react-best-practices/rerender-derived-state-no-effect: 派生状态在 render 中计算
  const [resourceTab, setResourceTab] = useState<ResourceTab>('files')
  // 派生激活 tab：GT 态仅 files/labels 合法、快速标注仅 files/topic 合法、其余强制 files；
  // 原始 resourceTab 保留不动 → 退出 GT / 切视图自动恢复上次合法 tab（越界值临时回退 files）
  const effectiveTab: ResourceTab = showLabelsTab
    ? resourceTab === 'labels' ? 'labels' : 'files'
    : showTopicTab
      ? resourceTab === 'topic' ? 'topic' : 'files'
      : 'files'

  // Topic 刷新：序号递增触发 TopicListPanel 重拉；加载态由其上报供标题栏图标自旋
  const [topicRefreshKey, setTopicRefreshKey] = useState(0)
  const [topicLoading, setTopicLoading] = useState(false)
  const handleTopicLoadingChange = useCallback((v: boolean) => setTopicLoading(v), [])

  // 刷新分发：Labels → 重拉当前帧 GT（store nonce）；Topics → 刷新 Topic 列表；否则 → 刷新物理文件树
  const handleRefresh =
    effectiveTab === 'labels'
      ? requestGtRefresh
      : effectiveTab === 'topic'
        ? () => setTopicRefreshKey((v) => v + 1)
        : onRefreshTree

  return (
    <aside
      className="flex h-full flex-col min-h-0"
      style={{
        backgroundColor: 'rgba(255, 255, 255, 0.72)',
        backdropFilter: 'blur(10px)',
        WebkitBackdropFilter: 'blur(10px)',
      }}
    >
      {/* 数据来源（类型下拉 + 批量 + 获取；label 入口无此区块）；
          Clip 切换条渲染在输入区 section 内部：输入框下方、分割线上方 */}
      {!isLabel && (
        <DataSourceSection
          initialValue={sourceInitialValue ?? rootPath}
          initialType={sourceType}
          inputReadonly={sourceReadonly}
          fetching={sourceFetching}
          onFetch={onSourceFetch}
          clipBar={clipBar}
        />
      )}

      {/* 版本选择（label 入口无版本） */}
      {!isLabel && (
        <SelectSection
          label="版本"
          options={versionOptions}
          value={selectedVersion}
          onChange={onVersionChange}
          disabled={versions.length === 0}
          placeholder="未加载版本"
        />
      )}

      {/* Profile 选择（label 入口无 profile）；标定附属行经 footer 并入本 section
          （方案 A-1：标定与 Profile 是同一次索引请求的相邻参数，合并后消除独立 section） */}
      {!isLabel && (
        <SelectSection
          label="Profile"
          options={profileOptions}
          value={selectedProfile}
          onChange={onProfileChange}
          disabled={profiles.length === 0}
          placeholder="未加载 Profile"
          footer={<CalibSection fileName={calibFileName} onChange={onCalibChange} />}
        />
      )}

      {/* 统计卡片 */}
      {frameCount > 0 && (
        <StatsCards frameCount={frameCount} lidarCount={lidarCount} />
      )}

      {/* 物理文件树 / Topic 列表（由 FileTree 统一管理标题栏 + 切换 + 内容）；
          label 数据源索引返回 clipRoot 后同样展示（Topic 页签因无版本不显示） */}
      {treeRoots.length > 0 ? (
        <FileTree
          clipRoot={rootPath}
          roots={treeRoots}
          selectedFile={selectedFile}
          onSelectFile={onSelectFile}
          showTopicTab={showTopicTab}
          showLabelsTab={showLabelsTab}
          resourceTab={effectiveTab}
          onResourceTabChange={setResourceTab}
          topicListPanel={
            <TopicListPanel
              clipRoot={rootPath}
              version={selectedVersion}
              refreshKey={topicRefreshKey}
              onLoadingChange={handleTopicLoadingChange}
            />
          }
          labelsPanel={labelsPanel}
          onRefresh={handleRefresh}
          refreshing={
            effectiveTab === 'topic'
              ? topicLoading
              : effectiveTab === 'labels'
                ? gtLoading
                : treeRefreshing
          }
        />
      ) : null}
    </aside>
  )
}

export default memo(DataSidebar)