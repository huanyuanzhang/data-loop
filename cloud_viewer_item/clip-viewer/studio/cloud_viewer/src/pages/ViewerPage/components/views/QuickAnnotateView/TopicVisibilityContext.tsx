/**
 * Topic 可见性 Context（Provider + 接口）
 *
 * <p>定义通用接口让 UI 与状态实现解耦：
 * <ul>
 *   <li>state —— 当前可见 topic 集合、对应激活的 layerId 集合</li>
 *   <li>actions —— toggleTopic / resetToDefault</li>
 *   <li>meta —— 默认可见 topic 清单、topicPath → layerId 映射</li>
 * </ul>
 *
 * <h3>设计来源</h3>
 * <p>遵循 {@code @vercel-composition-patterns/state-context-interface}：
 * <ul>
 *   <li>Provider 是唯一知道状态如何管理的地方</li>
 *   <li>UI 组件只依赖 context 接口，不依赖具体状态实现</li>
 *   <li>未来切换到 Zustand/URL 状态时只需替换 Provider 内部实现</li>
 * </ul>
 *
 * <h3>topicPath → layerId 映射</h3>
 * <p>从 {@link topicLayerRegistry} 反向构建：
 * 一个 layerId 可订阅多个 topic（如 ego_model 订阅 localization/output + hmi/vehicle_config），
 * 反向映射时这些 topic 都指向同一 layerId。
 * 没有对应 Layer 的 topic 无 layerId，UI 不显示眼睛图标。
 *
 * @module QuickAnnotateView/TopicVisibilityContext
 */

import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { topicLayerRegistry } from './layers'

/**
 * namespace 显隐状态键：'{layerId}:{nsId}'（如 'em_lanes:left_boundary'）。
 * 集合内存放「被隐藏」的分项；未出现的分项视为可见（默认）。
 */
export type NamespaceKey = string

/** 构造 namespace 显隐状态键 */
export function namespaceKey(layerId: string, nsId: string): NamespaceKey {
  return `${layerId}:${nsId}`
}

/** 通用接口：状态 */
interface TopicVisibilityState {
  /** 当前用户显式开启可见的 topicPath 集合（默认 4 路 topic） */
  visibleTopics: ReadonlySet<string>
  /** 由 visibleTopics 推导出的当前激活 layerId 集合 */
  activeLayers: ReadonlySet<string>
  /** 被隐藏的 namespace 分项集合（'{layerId}:{nsId}'，未出现 = 可见） */
  hiddenNamespaces: ReadonlySet<NamespaceKey>
}

/** 通用接口：动作 */
interface TopicVisibilityActions {
  /** 切换某 topic 的可见性（若有对应 layerId 则联动 layer 激活状态） */
  toggleTopic: (topicPath: string) => void
  /** 切换某 Layer 的 namespace 分项显隐（对齐 lichtblick namespace 显隐） */
  toggleNamespace: (layerId: string, nsId: string) => void
  /** 重置为默认可见集合 */
  resetToDefault: () => void
}

/** 通用接口：元信息 */
interface TopicVisibilityMeta {
  /** 默认可见的 topicPath 清单（来自 Registry 的 defaultVisible=true Layer） */
  defaultTopics: readonly string[]
  /** topicPath → layerId 映射（有对应 Layer 的 topic 才有眼睛） */
  topicToLayer: ReadonlyMap<string, string>
  /** 当前 clip 是否有可见 topic（用于判断是否启用 Topic Tab） */
  hasDefaultTopics: boolean
}

/** Context 值：state + actions + meta */
export interface TopicVisibilityContextValue {
  state: TopicVisibilityState
  actions: TopicVisibilityActions
  meta: TopicVisibilityMeta
}

const TopicVisibilityContext = createContext<TopicVisibilityContextValue | null>(null)

/** 构建反向映射：topicPath → layerId（Registry 内所有 Layer 的 topics 累积） */
function buildTopicToLayerMap(): Map<string, string> {
  const map = new Map<string, string>()
  for (const layerId of topicLayerRegistry.listLayerIds()) {
    const meta = topicLayerRegistry.getMeta(layerId)
    if (!meta) continue
    for (const topic of meta.topics) {
      map.set(topic, layerId)
    }
  }
  return map
}

/** 构建默认可见 topic 清单（defaultVisible=true 的 Layer 订阅的所有 topic） */
function buildDefaultTopics(): string[] {
  const result: string[] = []
  for (const layerId of topicLayerRegistry.listLayerIds()) {
    const meta = topicLayerRegistry.getMeta(layerId)
    if (meta?.defaultVisible) {
      result.push(...meta.topics)
    }
  }
  return result
}

interface TopicVisibilityProviderProps {
  children: ReactNode
}

/**
 * Provider：唯一知道状态如何管理的地方
 *
 * <p>当前用 useState 实现，未来可替换为 Zustand/URL 状态而无需改 UI 组件。
 *
 * <p>// @vercel-composition-patterns/state-decouple-implementation
 * <p>// @vercel-composition-patterns/state-context-interface
 */
export function TopicVisibilityProvider({ children }: TopicVisibilityProviderProps) {
  // meta 是静态的（Registry 在模块加载时已注册），useMemo 缓存
  const meta = useMemo<TopicVisibilityMeta>(() => {
    const topicToLayer = buildTopicToLayerMap()
    const defaultTopics = buildDefaultTopics()
    return {
      defaultTopics,
      topicToLayer,
      hasDefaultTopics: defaultTopics.length > 0,
    }
  }, [])

  // state：默认可见 = meta.defaultTopics；namespace 分项默认全部可见（空集合）
  const [visibleTopics, setVisibleTopics] = useState<Set<string>>(
    () => new Set(meta.defaultTopics),
  )
  const [hiddenNamespaces, setHiddenNamespaces] = useState<Set<NamespaceKey>>(
    () => new Set(),
  )

  // 派生状态：visibleTopics → activeLayers（在 render 中计算，不用 effect）
  // @vercel-react-best-practices/rerender-derived-state-no-effect
  const activeLayers = useMemo<Set<string>>(() => {
    const layers = new Set<string>()
    for (const topic of visibleTopics) {
      const layerId = meta.topicToLayer.get(topic)
      if (layerId) layers.add(layerId)
    }
    return layers
  }, [visibleTopics, meta.topicToLayer])

  // actions：用 useCallback 创建稳定回调
  // @vercel-react-best-practices/rerender-functional-setstate
  const toggleTopic = useCallback(
    (topicPath: string) => {
      setVisibleTopics((prev) => {
        const next = new Set(prev)
        if (next.has(topicPath)) next.delete(topicPath)
        else next.add(topicPath)
        return next
      })
    },
    [],
  )

  const toggleNamespace = useCallback((layerId: string, nsId: string) => {
    const key = namespaceKey(layerId, nsId)
    setHiddenNamespaces((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }, [])

  const resetToDefault = useCallback(() => {
    setVisibleTopics(new Set(meta.defaultTopics))
    setHiddenNamespaces(new Set())
  }, [meta.defaultTopics])

  const value = useMemo<TopicVisibilityContextValue>(
    () => ({
      state: { visibleTopics, activeLayers, hiddenNamespaces },
      actions: { toggleTopic, toggleNamespace, resetToDefault },
      meta,
    }),
    [visibleTopics, activeLayers, hiddenNamespaces, toggleTopic, toggleNamespace, resetToDefault, meta],
  )

  return (
    <TopicVisibilityContext value={value}>{children}</TopicVisibilityContext>
  )
}

/** 消费 Context 的 hook */
export function useTopicVisibility(): TopicVisibilityContextValue {
  const ctx = useContext(TopicVisibilityContext)
  if (!ctx) {
    throw new Error('useTopicVisibility must be used within TopicVisibilityProvider')
  }
  return ctx
}
