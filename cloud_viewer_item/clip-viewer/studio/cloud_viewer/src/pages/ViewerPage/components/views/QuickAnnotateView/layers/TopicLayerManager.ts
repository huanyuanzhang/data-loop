/**
 * Topic Layer 管理器
 *
 * <p>负责活跃 Layer 的生命周期编排：创建 / 销毁 / 逐帧更新。
 *
 * <h3>核心职责</h3>
 * <ol>
 *   <li>{@link setActiveLayers}：对比新旧 layerIds，创建新增的 Layer、销毁移除的</li>
 *   <li>{@link updateFrame}：并发预取所有活跃 Layer 的 topic 帧数据，再调用各 Layer 的 updateFrame</li>
 *   <li>{@link dispose}：销毁所有活跃 Layer（切 clip / 切视图时）</li>
 * </ol>
 *
 * <h3>并发模型</h3>
 * <p>{@link updateFrame} 内部用 Promise.all 并发预取所有 topic 帧数据（走
 * {@link TopicFrameCache}，含 LRU + Promise 单飞）。
 * 预取完成后同步调用各 Layer 的 updateFrame（three.js 限制：主线程操作）。
 *
 * <h3>竞态防护</h3>
 * <p>切 clip / seek 时旧帧请求可能仍在途，{@link updateFrame} 内部用 frameId 标记 + cancelled 标志：
 * 若当前帧已变更，前一次 updateFrame 的副作用（修改 Object3D）会被跳过。
 *
 * @module QuickAnnotateView/layers/TopicLayerManager
 */

import type { LayerContext, LayerFrameData, TopicLayer } from './types'
import { topicLayerRegistry } from './TopicLayerRegistry'

/**
 * 更新顺序优先的 Layer（写入跨 Layer 共享状态的必须先执行）。
 *
 * <p>头车层把覆盖的感知障碍物 id 写入 ctx.suppressedObstacleIds，
 * 障碍物层读取该集合跳过重复渲染——若顺序颠倒（如用户反复开关图层导致
 * activeLayers Map 插入顺序变化），抑制集合为空，同一目标会被双重绘制。
 */
const SUPPRESSING_LAYER_IDS = new Set(['prediction_lead_vehicle'])

/**
 * Layer 管理器
 *
 * <p>一个 AnnotationCanvas 实例对应一个 Manager。Manager 不持有 scene 引用，
 * scene 由调用方通过 {@link LayerContext} 注入。
 */
export class TopicLayerManager {
  /** 当前活跃的 Layer 实例（layerId → instance） */
  private activeLayers = new Map<string, TopicLayer>()
  /** 上一帧的 frameId（用于检测帧变更） */
  private lastFrameId: string | null = null
  /** 上一帧的帧序号（用于连续播放检测：+1 时缺数据通道保留上一帧画面） */
  private lastFrameIndex: number | null = null
  /** Manager 是否已 dispose */
  private disposed = false

  /**
   * 设置当前可见的 Layer 集合（由 UI 调用）
   *
   * <p>对比新旧 layerIds：
   * <ul>
   *   <li>新增的 layerId：从 Registry 创建实例，调用 init</li>
   *   <li>移除的 layerId：调用 dispose 销毁实例</li>
   *   <li>共有的 layerId：保留实例不动</li>
   * </ul>
   *
   * @param layerIds 期望激活的 layerId 集合
   * @param ctx 运行时上下文（用于 init / dispose）
   */
  setActiveLayers(layerIds: string[], ctx: LayerContext): void {
    if (this.disposed) return

    const targetSet = new Set(layerIds)

    // 1. 销毁不再需要的 Layer
    for (const [layerId, layer] of this.activeLayers) {
      if (!targetSet.has(layerId)) {
        try {
          layer.dispose(ctx)
        } catch (e) {
        }
        this.activeLayers.delete(layerId)
      }
    }

    // 2. 创建新增的 Layer
    for (const layerId of layerIds) {
      if (this.activeLayers.has(layerId)) continue
      const layer = topicLayerRegistry.create(layerId)
      if (!layer) {
        continue
      }
      try {
        layer.init(ctx)
        this.activeLayers.set(layerId, layer)
      } catch (e) {
      }
    }
  }

  /**
   * 逐帧更新：并发预取所有 Layer 的 topic 帧数据，再调用各 Layer 的 updateFrame
   *
   * <p>调用时机：AnnotationCanvas 的渲染循环（10Hz 播放 / seek / 用户操作）。
   *
   * <h3>句柄寻址（/clips/index topics 白名单模式）</h3>
   * <p>ctx.topicHandles 为当前帧的对齐句柄（通道 → '路径#frameId'）：
   * <ul>
   *   <li>句柄存在：用句柄内的 frameId 精确查询（标准化对齐行，与同帧图片天然对齐）</li>
   *   <li>句柄缺失：该帧该通道无对齐数据 → 不请求，标记无数据</li>
   *   <li>ctx.topicHandles 为 null（兜底/旧索引）：按帧时间戳查询（后端最近邻）</li>
   * </ul>
   *
   * <h3>缺数据语义</h3>
   * <ul>
   *   <li>连续播放（frameIndex === 上一帧+1）：无数据通道加入 retainedTopics，
   *       Layer 不重绘，保留上一帧画面（避免闪烁）</li>
   *   <li>seek 跳转：无数据通道清空（避免陈旧数据与点云错位造成误导）</li>
   * </ul>
   *
   * <p>并发预取使用 Promise.all，避免 topic 间串行 waterfall：
   * // @vercel-react-best-practices/async-parallel
   *
   * @param ctx 运行时上下文（frameId 为当前帧）
   * @returns Promise（预取完成后 resolve；Layer 的 updateFrame 同步执行）
   */
  async updateFrame(ctx: LayerContext): Promise<void> {
    if (this.disposed || this.activeLayers.size === 0) return

    // 1. 收集所有活跃 Layer 订阅的 topic 通道（去重）
    const topicSet = new Set<string>()
    for (const layer of this.activeLayers.values()) {
      for (const topic of layer.topics) {
        topicSet.add(topic)
      }
    }
    if (topicSet.size === 0) return

    // 2. 竞态防护：当前帧标记 + 连续播放检测
    const currentFrameId = ctx.frameId
    this.lastFrameId = currentFrameId
    const sequential =
      this.lastFrameIndex !== null && ctx.frameIndex === this.lastFrameIndex + 1
    this.lastFrameIndex = ctx.frameIndex

    // 3. 按句柄分发查询：有句柄用句柄内精确 frameId（标准化对齐行）；
    //    句柄缺失（低频 topic 该帧无对齐行，如首帧的 hmi/vehicle_config）→
    //    退化为当前帧时间戳最近邻兜底查询，与项目对齐策略「找不到取最近邻」一致
    //    （修复首帧拿不到 vehicle_config 导致自车显示默认乘用车盒子的问题）
    const frameData: LayerFrameData = new Map()
    const retainedTopics = new Set<string>()
    const fetchPromises: Promise<void>[] = []
    for (const topicPath of topicSet) {
      const handle = ctx.topicHandles != null ? ctx.topicHandles.get(topicPath) : undefined
      const hashIdx = handle ? handle.lastIndexOf('#') : -1
      const queryFrameId =
        handle && hashIdx >= 0 ? handle.slice(hashIdx + 1) || ctx.frameId : ctx.frameId
      fetchPromises.push(
        ctx.topicFrameCache
          .get(ctx.clipRoot, ctx.version, topicPath, queryFrameId, ctx.signal)
          .then((frame) => {
            // 竞态：若帧已变更，丢弃这次结果
            if (this.lastFrameId !== currentFrameId) return
            frameData.set(topicPath, frame)
            // 整路无数据：连续播放保留上一帧画面（避免闪烁）
            if (!frame && sequential) retainedTopics.add(topicPath)
          })
          .catch(() => {
            if (ctx.signal?.aborted) return
            // 失败的 topic 标记为 null；连续播放时保留上一帧画面（避免闪烁）
            if (this.lastFrameId === currentFrameId) {
              frameData.set(topicPath, null)
              if (sequential) retainedTopics.add(topicPath)
            }
          }),
      )
    }
    await Promise.all(fetchPromises)

    // 4. 帧已变更：跳过本次渲染（新的 updateFrame 会接管）
    if (this.lastFrameId !== currentFrameId || this.disposed) return

    // 5. 同步调用各 Layer 的 updateFrame（three.js 主线程操作）。
    //    顺序确定性：写共享抑制集合的层（头车）恒先于其他层，
    //    不受 activeLayers Map 插入顺序（用户开关图层）影响；
    //    每帧新建抑制集合与盒体列表，避免跨帧残留。
    const frameCtx: LayerContext = {
      ...ctx,
      suppressedObstacleIds: new Set<number>(),
      leadBoxes: [],
    }
    const layers = Array.from(this.activeLayers.values()).sort((a, b) => {
      const aFirst = SUPPRESSING_LAYER_IDS.has(a.layerId) ? 0 : 1
      const bFirst = SUPPRESSING_LAYER_IDS.has(b.layerId) ? 0 : 1
      return aFirst - bFirst
    })
    for (const layer of layers) {
      try {
        layer.updateFrame(frameData, frameCtx, retainedTopics)
      } catch {
      }
    }
  }

  /**
   * 应用 namespace 分项显隐（对齐 lichtblick TopicMarkers namespace 显隐）
   *
   * <p>调用时机：用户切换分项开关后（由 AnnotationCanvas 传入最新的
   * hiddenNamespaces 集合）。只作用于实现了 {@link TopicLayer.setNamespaceVisible}
   * 的 Layer。
   *
   * <p>显隐判定（XOR，兼容 defaultVisible=true/false）：
   * {@code visible = ns.defaultVisible !== hiddenNamespaces.has(key)}。
   * 即集合存放「用户切换偏离默认」的分项，{@code resetToDefault} 清空即恢复默认。
   * 当前所有分项 defaultVisible=true，故等价于「在集合中 = 隐藏」。
   *
   * @param hiddenNamespaces '{layerId}:{nsId}' 键集合
   */
  applyNamespaceVisibility(hiddenNamespaces: ReadonlySet<string>): void {
    if (this.disposed) return
    for (const [layerId, layer] of this.activeLayers) {
      if (typeof layer.setNamespaceVisible !== 'function') continue
      const meta = topicLayerRegistry.getMeta(layerId)
      for (const ns of meta?.namespaces ?? []) {
        const visible = ns.defaultVisible !== hiddenNamespaces.has(`${layerId}:${ns.id}`)
        layer.setNamespaceVisible(ns.id, visible)
      }
    }
  }

  /**
   * 销毁所有活跃 Layer（切 clip / 切视图时调用）
   *
   * <p>调用后 Manager 不再可用，需重新 new 一个实例。
   */
  dispose(ctx: LayerContext): void {
    if (this.disposed) return
    this.disposed = true
    for (const layer of this.activeLayers.values()) {
      try {
        layer.dispose(ctx)
      } catch {
      }
    }
    this.activeLayers.clear()
    this.lastFrameId = null
    this.lastFrameIndex = null
  }

  /** 当前活跃 Layer 数量（监控用） */
  get activeCount(): number {
    return this.activeLayers.size
  }

  /** 按 layerId 获取活跃 Layer 实例（供误检标注订阅障碍物快照） */
  getLayer(layerId: string): TopicLayer | null {
    return this.activeLayers.get(layerId) ?? null
  }

  /** 当前活跃的 layerId 列表（供 UI 反查） */
  getActiveLayerIds(): string[] {
    return Array.from(this.activeLayers.keys())
  }
}
