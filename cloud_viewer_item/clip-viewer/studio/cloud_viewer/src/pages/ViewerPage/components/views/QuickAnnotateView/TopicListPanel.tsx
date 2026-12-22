/**
 * Topic 列表面板（资源面板的 Topic Tab 内容）
 *
 * <p>从后端 {@link fetchTopicList} 加载 clip 所有 topic，按目录层级树形展示：
 * <ul>
 *   <li>默认 4 路 topic（有对应 Layer）显示眼睛按钮，默认可见可切换</li>
 *   <li>其他 topic 仅列出，无眼睛按钮</li>
 * </ul>
 *
 * <h3>设计</h3>
 * <ul>
 *   <li>用 {@link useTopicVisibility} 消费 Context，不直接持有状态</li>
 *   <li>眼睛按钮触发 {@link TopicVisibilityActions.toggleTopic}</li>
 *   <li>topic 列表用 {@link useEffect} 加载，依赖 clipRoot + version</li>
 *   <li>外壳（标题栏 + tree-scroll）由 {@link FileTree} 提供，本组件只输出列表内容</li>
 * </ul>
 *
 * <p>// @vercel-composition-patterns/state-context-interface: UI 只依赖 Context 接口
 * <p>// @vercel-react-best-practices/rerender-memo: memo 包裹避免父级重渲染连带
 * <p>// @vercel-react-best-practices/rendering-conditional-render: 用三元而非 &&
 *
 * @module QuickAnnotateView/TopicListPanel
 */

import { memo, useEffect, useState } from 'react'
import { fetchTopicList } from '@/services/topicData'
import type { TopicInfo } from '@/services/topicData'
import { showToast } from '@/components/ui/Toast'
import { topicLayerRegistry } from './layers'
import type { NamespaceMeta } from './layers'
import { namespaceKey, useTopicVisibility } from './TopicVisibilityContext'

/**
 * 眼睛图标（SVG，path 原样拷贝自 lichtblick VisibilityToggle.tsx）
 *
 * <p>visible=true → 带瞳孔的眼睛（蓝色）
 * <p>visible=false → 灰色眼睛（无瞳孔，表示隐藏）
 * <p>原项目用 MUI SvgIcon 包装，本项目未引入 MUI，直接用原生 svg，path d 保持一致。
 */
function EyeIcon({ visible }: { visible: boolean }) {
  if (visible) {
    // 带瞳孔的眼睛（可见态）
    return (
      <svg fontSize="small" viewBox="0 0 16 16" width="14" height="14" style={{ color: '#1e80ff' }} aria-hidden>
        <g fill="currentColor">
          <path
            d="M8 10c1.105 0 2-.895 2-2 0-1.105-.895-2-2-2-1.104 0-2 .895-2 2 0 1.105.896 2 2 2z"
            fillRule="nonzero"
          />
          <path
            d="M8 4c2.878 0 5.378 1.621 6.635 4-1.257 2.379-3.757 4-6.635 4-2.878 0-5.377-1.621-6.635-4C2.623 5.621 5.122 4 8 4zm0 7c-2.3 0-4.322-1.194-5.478-3C3.678 6.194 5.7 5 8 5c2.3 0 4.322 1.194 5.479 3C12.322 9.806 10.3 11 8 11z"
            fillRule="evenodd"
          />
        </g>
      </svg>
    )
  }
  // 无瞳孔的灰色眼睛（隐藏态）
  return (
    <svg fontSize="small" viewBox="0 0 16 16" width="14" height="14" style={{ color: '#999' }} aria-hidden>
      <path
        fill="currentColor"
        d="M13.508 7.801c.556-.527 1.036-1.134 1.422-1.801h-1.185C12.48 7.814 10.378 9 8 9 5.622 9 3.52 7.814 2.254 6H1.07c.386.667.866 1.274 1.421 1.801L.896 9.396l.708.707L3.26 8.446c.71.523 1.511.932 2.374 1.199l-.617 2.221.964.268.626-2.255C7.06 9.96 7.525 10 8 10c.475 0 .94-.041 1.392-.12l.626 2.254.964-.268-.617-2.221c.863-.267 1.663-.676 2.374-1.2l1.657 1.658.708-.707-1.595-1.595z"
        fillRule="nonzero"
      />
    </svg>
  )
}

interface TopicListPanelProps {
  /** clip 根路径 */
  clipRoot: string
  /** 版本目录名 */
  version: string
  /** 刷新序号（递增即重新拉取列表，由父级刷新按钮驱动） */
  refreshKey?: number
  /** 加载状态变更上报（供标题栏刷新图标自旋） */
  onLoadingChange?: (loading: boolean) => void
}

/** 树形节点：目录或叶子 */
interface TopicTreeNode {
  /** 节点名（最后一段） */
  name: string
  /** 完整路径（如 perception/em/obstacles） */
  path: string
  /** 是否目录 */
  isDir: boolean
  /** 子节点（仅目录） */
  children?: TopicTreeNode[]
  /** 叶子节点的 topic 信息（仅叶子） */
  topicInfo?: TopicInfo
  /** 是否默认可见（有对应 Layer 才会有眼睛） */
  hasLayer: boolean
}

/** 把扁平 TopicInfo[] 转成树形结构 */
function buildTopicTree(topics: TopicInfo[], topicToLayer: ReadonlyMap<string, string>): TopicTreeNode[] {
  const root: TopicTreeNode = { name: '', path: '', isDir: true, children: [], hasLayer: false }

  for (const topic of topics) {
    const segments = topic.channel.split('/').filter(Boolean)
    let current = root
    let pathAcc = ''
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i]
      pathAcc = pathAcc ? `${pathAcc}/${seg}` : seg
      const isLeaf = i === segments.length - 1
      if (isLeaf) {
        current.children!.push({
          name: seg,
          path: pathAcc,
          isDir: false,
          topicInfo: topic,
          hasLayer: topicToLayer.has(pathAcc),
        })
      } else {
        let next = current.children!.find((c) => c.isDir && c.name === seg)
        if (!next) {
          next = { name: seg, path: pathAcc, isDir: true, children: [], hasLayer: false }
          current.children!.push(next)
        }
        current = next
      }
    }
  }

  // 递归排序：目录在前，叶子在后；同类型按 name 字母序
  const sortNode = (node: TopicTreeNode) => {
    if (!node.children) return
    node.children.sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1
      return a.name.localeCompare(b.name)
    })
    node.children.forEach(sortNode)
  }
  sortNode(root)
  return root.children ?? []
}

/** 查询 topic 对应 Layer 的 namespace 分项元信息（无 Layer / 无分项返回空数组） */
function getNamespacesForTopic(
  topicPath: string,
  topicToLayer: ReadonlyMap<string, string>,
): { layerId: string; namespaces: readonly NamespaceMeta[] } | null {
  const layerId = topicToLayer.get(topicPath)
  if (!layerId) return null
  const meta = topicLayerRegistry.getMeta(layerId)
  if (!meta?.namespaces || meta.namespaces.length === 0) return null
  return { layerId, namespaces: meta.namespaces }
}

/** 单个叶子 topic 行（含眼睛按钮 + namespace 分项子行） */
function TopicLeafRow({ node, depth, visible, hiddenNamespaces, topicToLayer, onToggle, onToggleNamespace }: {
  node: TopicTreeNode
  depth: number
  visible: boolean
  hiddenNamespaces: ReadonlySet<string>
  topicToLayer: ReadonlyMap<string, string>
  onToggle: (topicPath: string) => void
  onToggleNamespace: (layerId: string, nsId: string) => void
}) {
  const nsInfo = node.hasLayer ? getNamespacesForTopic(node.path, topicToLayer) : null
  // 缩进公式与目录行（及「资源文件」树）一致：8 + depth * 14
  const indent = 8 + depth * 14
  return (
    <>
      <div
        className="tree-row file"
        style={{ paddingLeft: indent }}
        title={node.topicInfo ? `${node.path} · ${node.topicInfo.messageType ?? ''} · ${node.topicInfo.rows} 行` : node.path}
      >
        <span className="tree-icon">
          <span className="tree-badge tone-blue">TPC</span>
        </span>
        <span className="tree-name">{node.name}</span>
        {node.topicInfo ? <span className="tree-size">{node.topicInfo.rows} 行</span> : null}
        {node.hasLayer ? (
          <button
            type="button"
            className={`tree-dl ${visible ? 'on' : 'off'}`}
            onClick={() => onToggle(node.path)}
            title={visible ? '点击隐藏' : '点击显示'}
            aria-label={visible ? '隐藏此 topic' : '显示此 topic'}
            style={{ display: 'inline-flex', alignItems: 'center', padding: '2px', lineHeight: 1, background: 'none', border: 'none' }}
          >
            <EyeIcon visible={visible} />
          </button>
        ) : null}
      </div>
      {/* namespace 分项子行（对齐 lichtblick settings tree：topic 行下展开各分项眼睛开关） */}
      {nsInfo && visible
        ? nsInfo.namespaces.map((ns) => {
            const nsVisible = ns.defaultVisible !== hiddenNamespaces.has(namespaceKey(nsInfo.layerId, ns.id))
            return (
              <div
                key={ns.id}
                className="tree-row file"
                title={`${ns.label}（${node.path} 分项）`}
                style={{ paddingLeft: indent + 14 }}
              >
                <span className="tree-name">{ns.label}</span>
                <button
                  type="button"
                  className={`tree-dl ${nsVisible ? 'on' : 'off'}`}
                  onClick={() => onToggleNamespace(nsInfo.layerId, ns.id)}
                  title={nsVisible ? '点击隐藏' : '点击显示'}
                  aria-label={nsVisible ? `隐藏${ns.label}` : `显示${ns.label}`}
                  style={{ display: 'inline-flex', alignItems: 'center', padding: '2px', lineHeight: 1, background: 'none', border: 'none' }}
                >
                  <EyeIcon visible={nsVisible} />
                </button>
              </div>
            )
          })
        : null}
    </>
  )
}

/** 递归渲染树节点 */
function TopicNode({ node, depth, visibleTopics, hiddenNamespaces, topicToLayer, onToggle, onToggleNamespace }: {
  node: TopicTreeNode
  depth: number
  visibleTopics: ReadonlySet<string>
  hiddenNamespaces: ReadonlySet<string>
  topicToLayer: ReadonlyMap<string, string>
  onToggle: (topicPath: string) => void
  onToggleNamespace: (layerId: string, nsId: string) => void
}) {
  // 目录折叠状态：默认展开（与 FileTree.NodeRow 一致 depth<2 展开）
  const [open, setOpen] = useState(depth < 2)
  if (!node.isDir) {
    return (
      <TopicLeafRow
        node={node}
        depth={depth}
        visible={visibleTopics.has(node.path)}
        hiddenNamespaces={hiddenNamespaces}
        topicToLayer={topicToLayer}
        onToggle={onToggle}
        onToggleNamespace={onToggleNamespace}
      />
    )
  }
  return (
    <div className="tree-node">
      <div
        className="tree-row dir"
        style={{ paddingLeft: 8 + depth * 14, cursor: 'pointer' }}
        title={node.path}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="tree-icon">{open ? '▾' : '▸'}</span>
        <span className="tree-name">{node.name}</span>
      </div>
      {open
        ? node.children?.map((c) => (
            <TopicNode
              key={c.path}
              node={c}
              depth={depth + 1}
              visibleTopics={visibleTopics}
              hiddenNamespaces={hiddenNamespaces}
              topicToLayer={topicToLayer}
              onToggle={onToggle}
              onToggleNamespace={onToggleNamespace}
            />
          ))
        : null}
    </div>
  )
}

function TopicListPanel({ clipRoot, version, refreshKey = 0, onLoadingChange }: TopicListPanelProps) {
  const { state, actions, meta } = useTopicVisibility()
  const [topics, setTopics] = useState<TopicInfo[]>([])
  const [loading, setLoading] = useState(false)

  // 加载 topic 列表（依赖 clipRoot + version；refreshKey 递增即手动刷新重拉）
  useEffect(() => {
    if (!clipRoot || !version) return
    const controller = new AbortController()
    setLoading(true)
    onLoadingChange?.(true)
    fetchTopicList(clipRoot, version, controller.signal)
      .then((list) => {
        if (!controller.signal.aborted) {
          setTopics(list)
          setLoading(false)
          onLoadingChange?.(false)
        }
      })
      .catch((e) => {
        if (controller.signal.aborted) return
        // 错误统一走顶部居中 Toast（与 PingCode 查询等接口错误展示一致）
        showToast(`Topic 列表加载失败：${e?.message ?? '未知错误'}`, 6000)
        setLoading(false)
        onLoadingChange?.(false)
      })
    return () => controller.abort()
  }, [clipRoot, version, refreshKey, onLoadingChange])

  const tree = buildTopicTree(topics, meta.topicToLayer)

  return (
    <>
      {loading ? (
        <div className="tree-skeleton" aria-hidden="true">
          {/* 微光骨架屏：宽度错落模拟树形层级，替代文字加载提示 */}
          <div className="sk-row" style={{ width: '62%' }} />
          <div className="sk-row" style={{ width: '48%', marginLeft: 14 }} />
          <div className="sk-row" style={{ width: '56%', marginLeft: 28 }} />
          <div className="sk-row" style={{ width: '40%', marginLeft: 14 }} />
          <div className="sk-row" style={{ width: '66%' }} />
          <div className="sk-row" style={{ width: '52%', marginLeft: 14 }} />
        </div>
      ) : null}
      {!loading && topics.length === 0 ? (
        <div className="tree-hint">无 topic 数据</div>
      ) : null}
      {!loading
        ? tree.map((n) => (
            <TopicNode
              key={n.path}
              node={n}
              depth={0}
              visibleTopics={state.visibleTopics}
              hiddenNamespaces={state.hiddenNamespaces}
              topicToLayer={meta.topicToLayer}
              onToggle={actions.toggleTopic}
              onToggleNamespace={actions.toggleNamespace}
            />
          ))
        : null}
    </>
  )
}

export default memo(TopicListPanel)
