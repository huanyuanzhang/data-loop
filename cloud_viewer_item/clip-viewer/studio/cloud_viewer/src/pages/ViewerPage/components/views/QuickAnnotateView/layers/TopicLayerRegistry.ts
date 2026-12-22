/**
 * Topic Layer 注册表
 *
 * <p>维护 {@code layerId → factory} 映射，让画布主组件不感知具体 Layer 类型。
 *
 * <h3>使用方式</h3>
 * <ol>
 *   <li>启动时调用 {@link registerDefaultLayers} 注册默认 3 路 Layer</li>
 *   <li>UI 通过 {@link listLayerIds} 获取可选 Layer 列表</li>
 *   <li>Manager 通过 {@link create} 创建 Layer 实例</li>
 *   <li>新增一路 topic：写 Layer 实现 + 在此注册一行</li>
 * </ol>
 *
 * <p>第 3 步骨架阶段：registerDefaultLayers 只注册元信息（topics/defaultVisible），
 * factory 暂时返回空实现占位 Layer。第 4 步实现真实 Layer 类后替换 factory。
 *
 * @module QuickAnnotateView/layers/TopicLayerRegistry
 */

import type { NamespaceMeta, TopicLayer } from './types'

/** Layer 工厂函数（懒构造，避免启动时实例化所有 Layer） */
type LayerFactory = () => TopicLayer

/** Layer 元信息（供 UI 列表展示，无需实例化 Layer） */
interface LayerMeta {
  /** Layer 订阅的 topic 通道列表 */
  topics: readonly string[]
  /** 默认是否可见 */
  defaultVisible: boolean
  /**
   * namespace 分项（对齐 lichtblick TopicMarkers 按元素细分显隐机制）。
   * 空数组 = 无分项，整体显隐（如 ego_model）。
   */
  namespaces?: readonly NamespaceMeta[]
}

/**
 * Topic Layer 注册表
 */
class TopicLayerRegistry {
  private factories = new Map<string, LayerFactory>()
  private metas = new Map<string, LayerMeta>()

  /** 注册 Layer（重复注册覆盖） */
  register(layerId: string, factory: LayerFactory, meta: LayerMeta): void {
    this.factories.set(layerId, factory)
    this.metas.set(layerId, meta)
  }

  /** 仅注册元信息（factory 待第 4 步实现 Layer 后通过 updateFactory 替换） */
  registerMeta(layerId: string, meta: LayerMeta): void {
    this.metas.set(layerId, meta)
  }

  /** 更新已注册 Layer 的 factory（第 4 步实现 Layer 类后调用） */
  updateFactory(layerId: string, factory: LayerFactory): void {
    if (!this.metas.has(layerId)) {
      console.warn(`[TopicLayerRegistry] updateFactory 未注册 layerId: ${layerId}`)
      return
    }
    this.factories.set(layerId, factory)
  }

  /** 创建 Layer 实例（未注册或未提供 factory 返回 null） */
  create(layerId: string): TopicLayer | null {
    const factory = this.factories.get(layerId)
    if (!factory) return null
    return factory()
  }

  /** 列出所有已注册元信息的 layerId */
  listLayerIds(): string[] {
    return Array.from(this.metas.keys())
  }

  /** 获取 Layer 元信息（订阅的 topic / 默认可见性） */
  getMeta(layerId: string): LayerMeta | null {
    return this.metas.get(layerId) ?? null
  }

  /** 清空注册表（测试用） */
  clear(): void {
    this.factories.clear()
    this.metas.clear()
  }
}

/** 全局注册表单例 */
export const topicLayerRegistry = new TopicLayerRegistry()

/**
 * 默认 Layer 的元信息
 *
 * <p>第 3 步骨架阶段只注册元信息，factory 由第 4 步实现 Layer 类后通过
 * {@link topicLayerRegistry.updateFactory} 注入。
 *
 * <p>namespace 分项对齐 lichtblick emLanesConverter 的输出分组
 * （lane_mark / lane_center / left_boundary / right_boundary）。
 */
const DEFAULT_LAYERS_META: Record<string, LayerMeta> = {
  ego_model: {
    // 订阅 vehicle_config（尺寸+towing 标记）+ lidar_trailer_detection（挂车转向角度）
    // 参考 lichtblick EgoVehicles：handleVehicleConfig + handleTrailerDetection
    topics: ['localization/output', 'hmi/vehicle_config', 'perception/em/inner/lidar_trailer_detection'],
    defaultVisible: true,
  },
  em_obstacles: {
    topics: ['perception/em/obstacles'],
    defaultVisible: true,
    namespaces: [
      { id: 'velocity', label: '速度箭头', defaultVisible: true },
      { id: 'label', label: '类型标签', defaultVisible: true },
    ],
  },
  prediction_lead_vehicle: {
    // 头车（含铰接挂车）：渲染车头+货身两段盒体，并抑制 em obstacles 中的重复整车目标
    topics: ['perception/em/predictionleadervehicle'],
    defaultVisible: true,
  },
  em_lanes: {
    topics: ['perception/em/lanes'],
    defaultVisible: true,
    namespaces: [
      { id: 'lane_mark', label: '车道标线', defaultVisible: true },
      { id: 'lane_center', label: '中心线', defaultVisible: true },
      { id: 'left_boundary', label: '左边界', defaultVisible: true },
      { id: 'right_boundary', label: '右边界', defaultVisible: true },
    ],
  },
}

/**
 * 注册默认 3 路 Layer 元信息
 *
 * <p>由 {@link index.ts} 顶层调用，确保画布初始化前元信息已注册。
 * 第 4 步实现 Layer 类后，调用 {@link topicLayerRegistry.updateFactory} 注入工厂。
 */
export function registerDefaultLayers(): void {
  if (topicLayerRegistry.listLayerIds().length > 0) return
  for (const [layerId, meta] of Object.entries(DEFAULT_LAYERS_META)) {
    topicLayerRegistry.registerMeta(layerId, meta)
  }
}

/**
 * 收集所有默认 Layer 订阅的 topic 通道并集（纯数据函数，无副作用）
 *
 * <p>单一事实来源：{@link DEFAULT_LAYERS_META}。供 /clips/index 的 topics
 * 白名单与播放门控使用，避免在各处重复硬编码通道列表。
 */
export function collectDefaultTopicChannels(): string[] {
  const channels = new Set<string>()
  for (const meta of Object.values(DEFAULT_LAYERS_META)) {
    for (const topic of meta.topics) channels.add(topic)
  }
  return Array.from(channels)
}
