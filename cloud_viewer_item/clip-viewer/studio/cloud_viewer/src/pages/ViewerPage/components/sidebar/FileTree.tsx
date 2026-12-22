import { memo, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { ChevronsDownUp, ChevronsUpDown, ListChecks, RefreshCw } from 'lucide-react'
import type { TreeNode } from '../../../../types'
import { buildFileUrl, downloadZip } from '../../../../services/api'
import { showToast } from '../../../../components/ui/Toast'
import { formatBytes, resolvePlugin } from '../preview/registry'
import SegmentedControl from '../operation/ui/SegmentedControl'

/** 资源面板 Tab：资源文件 / Topics / Labels（GT 态第二 tab 由 Topics 改 Labels，设计 §3.1） */
type ResourceTab = 'files' | 'topic' | 'labels'

/** 资源面板页签选项（SegmentedControl light/sm，与快速标注 title 条 3D/2D 切换同款语言） */
const RESOURCE_TAB_OPTIONS: ReadonlyArray<{ id: ResourceTab; label: string }> = [
  { id: 'files', label: '资源文件' },
  { id: 'topic', label: 'Topics' },
]

/** GT 态页签选项：第二 tab 为 Labels（对象列表），与 Topics 互斥（由 showLabelsTab 优先选择） */
const LABELS_TAB_OPTIONS: ReadonlyArray<{ id: ResourceTab; label: string }> = [
  { id: 'files', label: '资源文件' },
  { id: 'labels', label: 'Labels' },
]

/** 文件类型徽章映射（kind → 短标签） */
function fileGlyph(path: string): { label: string; tone: string } {
  const p = resolvePlugin(path)
  const map: Record<string, string> = {
    image: 'IMG',
    json: 'JSON',
    csv: 'CSV',
    pcd: 'PCD',
    text: 'TXT',
    binary: 'BIN',
  }
  return { label: map[p.kind] ?? 'FILE', tone: p.tone }
}

/** 展开选中集合为文件清单（目录递归收集，Set 天然去重目录与其子文件的重叠） */
function expandSelection(roots: TreeNode[], selected: ReadonlySet<string>): { count: number; bytes: number } {
  const files = new Set<string>()
  const sizeOf = new Map<string, number>()
  const walk = (node: TreeNode) => {
    if (node.type === 'file') {
      files.add(node.path)
      sizeOf.set(node.path, node.size ?? 0)
      return
    }
    node.children?.forEach(walk)
  }
  const byPath = new Map<string, TreeNode>()
  const index = (node: TreeNode) => {
    byPath.set(node.path, node)
    node.children?.forEach(index)
  }
  roots.forEach(index)
  for (const p of selected) {
    const node = byPath.get(p)
    if (node) walk(node)
  }
  let bytes = 0
  for (const f of files) bytes += sizeOf.get(f) ?? 0
  return { count: files.size, bytes }
}

/** 收集全部目录节点路径（供「全部折叠/展开」覆写使用） */
function collectDirPaths(roots: TreeNode[]): Set<string> {
  const dirs = new Set<string>()
  const walk = (node: TreeNode) => {
    if (node.type !== 'dir') return
    dirs.add(node.path)
    node.children?.forEach(walk)
  }
  roots.forEach(walk)
  return dirs
}

/** 统计当前处于展开态的目录数（覆写值优先，未覆写按默认规则「深度 < 2 展开」） */
function countOpenDirs(
  roots: TreeNode[],
  globalOpen: boolean | undefined,
  manualOpen: ReadonlySet<string>,
  manualClosed: ReadonlySet<string>,
): number {
  let count = 0
  const walk = (node: TreeNode, depth: number) => {
    if (node.type !== 'dir') return
    const open = globalOpen ?? (manualOpen.has(node.path) || (depth < 2 && !manualClosed.has(node.path)))
    if (open) count += 1
    node.children?.forEach((c) => walk(c, depth + 1))
  }
  roots.forEach((n) => walk(n, 0))
  return count
}

function NodeRow({
  node,
  depth,
  clipRoot,
  selectedFile,
  onSelectFile,
  selectMode,
  selectedPaths,
  onToggleCheck,
  globalOpen,
  manualOpen,
  manualClosed,
  onToggleDir,
}: {
  node: TreeNode
  depth: number
  clipRoot: string
  selectedFile: string | null
  onSelectFile: (path: string) => void
  /** 多选模式：行首显示复选框，点击行 = 切换选中（不触发预览/展开） */
  selectMode: boolean
  /** 勾选中的节点路径集合（目录与文件均可为勾选项） */
  selectedPaths: ReadonlySet<string>
  onToggleCheck: (path: string) => void
  /** 全局折叠/展开覆写值（一键操作设置；手动操作单目录后回退为 undefined） */
  globalOpen: boolean | undefined
  /** 手动展开过的目录（覆盖默认规则） */
  manualOpen: ReadonlySet<string>
  /** 手动折叠过的目录（覆盖默认规则） */
  manualClosed: ReadonlySet<string>
  /** 目录展开/折叠切换（由父级统一维护展开状态，供一键全部折叠/展开） */
  onToggleDir: (path: string, nextOpen: boolean) => void
}) {
  // 展开态派生：全局覆写 > 手动集合 > 默认规则（深度 < 2 展开）
  const isDir = node.type === 'dir'
  const open = globalOpen ?? (manualOpen.has(node.path) || (depth < 2 && !manualClosed.has(node.path)))
  const active = !isDir && selectedFile === node.path
  const glyph = !isDir ? fileGlyph(node.path) : null

  return (
    <div className="tree-node">
      <div
        className={`tree-row ${isDir ? 'dir' : 'file'} ${active ? 'active' : ''}`}
        style={{ paddingLeft: 8 + depth * 14 }}
        onClick={() => {
          if (selectMode) {
            onToggleCheck(node.path)
            return
          }
          if (isDir) onToggleDir(node.path, !open)
          else onSelectFile(node.path)
        }}
        title={isDir ? node.path : `${node.path} · 点击预览`}
      >
        {selectMode ? (
          <span className={`tree-check${selectedPaths.has(node.path) ? ' on' : ''}`} aria-hidden="true" />
        ) : null}
        <span className="tree-icon">
          {isDir ? (open ? '▾' : '▸') : null}
          {!isDir && glyph ? (
            <span className={`tree-badge tone-${glyph.tone}`}>{glyph.label}</span>
          ) : null}
        </span>
        <span className="tree-name">{node.name}</span>
        {!isDir && <span className="tree-size">{formatBytes(node.size)}</span>}
        {/* 文件：常驻单文件下载；目录：hover 浮现整目录打包下载（多选模式下均隐藏，避免与勾选混淆） */}
        {!selectMode && !isDir && (
          <a
            className="tree-dl"
            href={buildFileUrl(clipRoot, node.path, true)}
            download={node.name}
            onClick={(e) => e.stopPropagation()}
            title="下载"
          >
            ↓
          </a>
        )}
        {!selectMode && isDir && (
          <button
            type="button"
            className="tree-dl tree-dl-dir"
            onClick={(e) => {
              e.stopPropagation()
              downloadZip(clipRoot, [node.path], (msg) => showToast(msg, 6000))
            }}
            title="打包下载整个目录"
          >
            ↓
          </button>
        )}
      </div>
      {isDir &&
        open &&
        node.children?.map((c) => (
          <NodeRow
            key={c.path}
            node={c}
            depth={depth + 1}
            clipRoot={clipRoot}
            selectedFile={selectedFile}
            onSelectFile={onSelectFile}
            selectMode={selectMode}
            selectedPaths={selectedPaths}
            onToggleCheck={onToggleCheck}
            globalOpen={globalOpen}
            manualOpen={manualOpen}
            manualClosed={manualClosed}
            onToggleDir={onToggleDir}
          />
        ))}
    </div>
  )
}

export const FileTree = memo(function FileTree({
  clipRoot,
  roots,
  selectedFile,
  onSelectFile,
  showTopicTab = false,
  showLabelsTab = false,
  resourceTab = 'files',
  onResourceTabChange,
  topicListPanel = null,
  labelsPanel = null,
  onRefresh,
  refreshing = false,
}: {
  clipRoot: string
  roots: TreeNode[]
  selectedFile: string | null
  onSelectFile: (path: string) => void
  /** 是否显示 Topics tab（仅快速标注视图） */
  showTopicTab?: boolean
  /** 是否显示 Labels tab（GT 态；优先于 showTopicTab，第二 tab 由 Topics 改 Labels） */
  showLabelsTab?: boolean
  /** 当前激活的 Tab */
  resourceTab?: ResourceTab
  /** Tab 切换回调 */
  onResourceTabChange?: (tab: ResourceTab) => void
  /** Topics tab 内容（由 DataSidebar 注入） */
  topicListPanel?: ReactNode
  /** Labels tab 内容（GT 对象列表，由 DataSidebar 注入） */
  labelsPanel?: ReactNode
  /** 刷新回调（刷新目标由父级按当前激活 Tab 决定） */
  onRefresh?: () => void
  /** 刷新进行中（图标自旋 + 禁用防重入） */
  refreshing?: boolean
}) {
  // ===== 批量下载多选模式（状态完全内聚，不影响任何父组件行为） =====
  const [selectMode, setSelectMode] = useState(false)
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set())

  // ===== 目录展开状态（父级统一维护，供一键全部折叠/展开）=====
  // 派生优先级：全局覆写（一键操作）> 手动集合 > 默认规则（深度 < 2 展开）
  const [globalOpen, setGlobalOpen] = useState<boolean | undefined>(undefined)
  const [manualOpen, setManualOpen] = useState<ReadonlySet<string>>(new Set())
  const [manualClosed, setManualClosed] = useState<ReadonlySet<string>>(new Set())

  // 切换 clip / 刷新后重置展开状态，避免跨数据集残留
  useEffect(() => {
    setGlobalOpen(undefined)
    setManualOpen(new Set())
    setManualClosed(new Set())
  }, [roots])

  const allDirPaths = useMemo(() => collectDirPaths(roots), [roots])
  const openDirCount = useMemo(
    () => countOpenDirs(roots, globalOpen, manualOpen, manualClosed),
    [roots, globalOpen, manualOpen, manualClosed],
  )

  /** 单目录手动折叠/展开：清除全局覆写，落库到手动集合 */
  const toggleDir = (path: string, nextOpen: boolean) => {
    setGlobalOpen(undefined)
    setManualOpen((prev) => {
      const next = new Set(prev)
      if (nextOpen) next.add(path)
      else next.delete(path)
      return next
    })
    setManualClosed((prev) => {
      const next = new Set(prev)
      if (nextOpen) next.delete(path)
      else next.add(path)
      return next
    })
  }

  /** 一键全部折叠/展开（有展开目录 → 全部折叠；否则全部展开） */
  const toggleCollapseAll = () => {
    if (openDirCount > 0) {
      setGlobalOpen(false)
      setManualOpen(new Set())
      setManualClosed(allDirPaths)
    } else {
      setGlobalOpen(true)
      setManualOpen(allDirPaths)
      setManualClosed(new Set())
    }
  }

  // 切换 clip / 退出多选时清空勾选，避免跨 clip 残留脏选择
  const enterSelectMode = () => setSelectMode(true)
  const exitSelectMode = () => {
    setSelectMode(false)
    setChecked(new Set())
  }
  const toggleCheck = (path: string) => {
    setChecked((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }

  // 勾选集合展开后的文件数与总大小（目录递归；用于操作条展示）
  const selection = useMemo(
    () => expandSelection(roots, checked),
    [roots, checked],
  )

  const handleBatchDownload = () => {
    if (checked.size === 0) return
    downloadZip(clipRoot, [...checked], (msg) => showToast(msg, 6000))
    showToast(`正在打包 ${selection.count} 个文件（${formatBytes(selection.bytes)}）…`)
    exitSelectMode()
  }

  // Topics tab / 非资源文件 tab 下隐藏多选入口（仅资源文件树可批量下载）
  const filesActive = resourceTab === 'files'

  // 页签可见性：GT 态（showLabelsTab）优先 → 资源文件/Labels；否则快速标注 → 资源文件/Topics
  const showTabs = showTopicTab || showLabelsTab
  const tabOptions = showLabelsTab ? LABELS_TAB_OPTIONS : RESOURCE_TAB_OPTIONS
  // 刷新按钮提示文案随激活 tab 变化（Labels = 重拉当前帧 GT；Topics = 刷新列表；其余 = 目录树）
  const refreshTitle =
    resourceTab === 'labels' && showLabelsTab
      ? '刷新 GT 对象列表'
      : resourceTab === 'topic' && showTopicTab
        ? '刷新 Topics 列表'
        : '刷新目录树'

  return (
    <div className="file-tree">
      <div className="tree-head">
        {/* 左侧：页签切换（双页签 = 胶囊分段控件；单页签无可切换项，退回静态小节标题） */}
        {showTabs ? (
          <SegmentedControl
            options={tabOptions}
            value={resourceTab}
            onChange={(tab) => onResourceTabChange?.(tab)}
            variant="light"
            size="sm"
          />
        ) : (
          <h3>资源文件</h3>
        )}
        {/* 右侧：全部折叠/展开 + 多选下载切换 + 刷新按钮 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          {filesActive && allDirPaths.size > 0 ? (
            <button
              type="button"
              className="tree-refresh-btn"
              onClick={toggleCollapseAll}
              title={openDirCount > 0 ? '全部折叠' : '全部展开'}
              aria-pressed={openDirCount === 0}
            >
              {openDirCount > 0 ? <ChevronsDownUp strokeWidth={2} /> : <ChevronsUpDown strokeWidth={2} />}
            </button>
          ) : null}
          {filesActive ? (
            <button
              type="button"
              className={`tree-refresh-btn${selectMode ? ' tree-refresh-btn-active' : ''}`}
              onClick={() => (selectMode ? exitSelectMode() : enterSelectMode())}
              title={selectMode ? '退出批量选择' : '批量选择下载'}
              aria-pressed={selectMode}
            >
              <ListChecks strokeWidth={2} />
            </button>
          ) : null}
          <button
            type="button"
            className="tree-refresh-btn"
            data-busy={refreshing ? 'true' : undefined}
            disabled={refreshing}
            onClick={() => onRefresh?.()}
            title={refreshTitle}
            aria-label={refreshTitle}
          >
            <RefreshCw strokeWidth={2} />
          </button>
        </div>
      </div>
      <div className="tree-scroll">
        {resourceTab === 'labels' && showLabelsTab
          ? labelsPanel
          : resourceTab === 'topic' && showTopicTab
            ? topicListPanel
            : roots.map((n) => (
              <NodeRow
                key={n.path}
                node={n}
                depth={0}
                clipRoot={clipRoot}
                selectedFile={selectedFile}
                onSelectFile={onSelectFile}
                selectMode={selectMode && filesActive}
                selectedPaths={checked}
                onToggleCheck={toggleCheck}
                globalOpen={globalOpen}
                manualOpen={manualOpen}
                manualClosed={manualClosed}
                onToggleDir={toggleDir}
              />
            ))}
      </div>
      {/* 批量下载操作条：仅多选模式且有勾选时浮现（固定于树底部，不改变上方布局） */}
      {selectMode && filesActive && checked.size > 0 ? (
        <div className="tree-batch-bar">
          <span className="tree-batch-bar-info">
            已选 {selection.count} 个文件 · {formatBytes(selection.bytes)}
          </span>
          <div className="tree-batch-bar-actions">
            <button type="button" className="tree-batch-bar-btn ghost" onClick={exitSelectMode}>
              取消
            </button>
            <button type="button" className="tree-batch-bar-btn primary" onClick={handleBatchDownload}>
              打包下载
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
})