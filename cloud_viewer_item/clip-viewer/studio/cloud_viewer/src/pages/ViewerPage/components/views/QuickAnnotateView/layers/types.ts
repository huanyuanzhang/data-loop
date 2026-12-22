/**
 * Topic Layer 架构类型定义
 *
 * <p>定义可插拔 Layer 的接口契约，让画布本身不感知具体 topic 名。
 * 新增一路 topic 只需：写一个 TopicLayer 实现 + 在 Registry 注册一行。
 *
 * <h3>核心抽象</h3>
 * <ul>
 *   <li>{@link TopicLayer} —— Strategy 接口：每路 topic 一个实现</li>
 *   <li>{@link LayerContext} —— 依赖注入容器：scene / cache / 当前帧信息</li>
 *   <li>{@link LayerFrameData} —— 单帧数据载荷：topicPath → TopicFrame | null</li>
 * </ul>
 *
 * @module QuickAnnotateView/layers/types
 */

import type * as THREE from 'three'
import type { TopicFrame, TopicFrameCache } from '@/services/topicData'

/**
 * Layer 运行时上下文（依赖注入容器）
 *
 * <p>每次 {@link TopicLayer.updateFrame} 调用时由
 * {@link TopicLayerManager} 构造并传入，Layer 内部不持有状态引用。
 */
export interface LayerContext {
  /** three.js 场景（由 AnnotationCanvas 提供单例） */
  scene: THREE.Scene
  /** topic 帧缓存（与后端通信的统一入口，含 LRU + Promise 单飞） */
  topicFrameCache: TopicFrameCache
  /** clip 根路径（本地绝对路径 或 bos:/bucket/key） */
  clipRoot: string
  /** 版本目录名 */
  version: string
  /** 当前帧的 frame_id（lidar 时间戳字符串） */
  frameId: string
  /**
   * 当前帧的对齐 topic 句柄：通道 → '路径#frameId'（/clips/index 句柄模式）。
   * 句柄内的 frameId 为标准化对齐后的精确行，与同帧图片/点云天然对齐。
   * 通道缺失 = 该帧该路无对齐数据。
   * null = 兜底模式（索引无 topics 字段 / label 数据源），按帧时间戳查询（后端最近邻）。
   */
  topicHandles: ReadonlyMap<string, string> | null
  /** 当前帧序号（连续播放检测：frameIndex === 上一帧+1 时缺数据通道保留上一帧画面） */
  frameIndex: number
  /**
   * 跨 Layer 共享的障碍物抑制集合（每帧由 Manager 新建并注入）。
   *
   * <p>头车层（PredictionLeadVehicleLayer）写入其覆盖的感知障碍物 id
   * （整车的 perception id），障碍物层（EmObstaclesLayer）据此跳过渲染，
   * 避免同一目标被两个 Layer 重复绘制。
   * 生效前提：头车层的 updateFrame 先于障碍物层执行（见 TopicLayerManager）。
   */
  suppressedObstacleIds?: Set<number>
  /**
   * 头车渲染盒体列表（每帧由头车层写入，障碍物层读取做空间包含抑制）。
   *
   * <p>背景：感知会把铰接货车拆成多个粒度的目标（整车 + 挂车分段等），
   * 仅按整车 id 抑制不够——分段目标（如半挂车的挂车碎片）仍会被障碍物层
   * 画在头车渲染的盒体内部，产生「车头里多一个长方体」。
   *
   * <p>通用规则（不依赖任何特定 id/字段）：障碍物几何中心落在任一头车盒体内
   * → 视为同一物理目标的重叠渲染，跳过。真实世界中同一空间不存在两个物体，误伤极低。
   */
  leadBoxes?: LeadBoxRect[]
  /** 取消信号（切 clip / seek 时由上层传入） */
  signal?: AbortSignal
}

/** 头车渲染盒体的 2D 投影矩形（自车坐标系，供空间包含判定） */
export interface LeadBoxRect {
  x: number
  y: number
  theta: number
  length: number
  width: number
}

/**
 * 单帧数据载荷：topicPath → 当前帧 payload
 *
 * <p>由 {@link TopicLayerManager.updateFrame} 在调用各 Layer 前并发拉取后填充。
 * value 为 null 表示该 topic 无数据（parquet 不存在 / 帧缺失）。
 */
export type LayerFrameData = Map<string, TopicFrame | null>

/**
 * Namespace 元信息（对齐 lichtblick TopicMarkers 的 namespace 显隐机制）
 *
 * <p>一个 Layer 可把渲染元素拆分为多个 namespace（如 lanes 的 lane_mark /
 * lane_center / left_boundary / right_boundary），每个 namespace 独立显隐。
 * 后续新增分项只需在 Registry 元信息与 Layer 渲染分支各加一项，架构不变。
 */
export interface NamespaceMeta {
  /** namespace 唯一标识，如 'lane_mark' */
  id: string
  /** UI 展示名，如 '车道标线' */
  label: string
  /** 默认是否可见 */
  defaultVisible: boolean
}

/**
 * Topic Layer 接口（Strategy 模式）
 *
 * <p>每个实现对应一路或一组 topic 的渲染逻辑。
 * 实现类应是**无状态**的：所有运行时数据通过 {@link TopicLayer.init} 注入 scene 时持有，
 * 帧数据通过 {@link TopicLayer.updateFrame} 注入。
 *
 * <h3>生命周期</h3>
 * <ol>
 *   <li>{@link init}：Layer 被启用时调用一次，向 scene 添加自己的 Object3D</li>
 *   <li>{@link updateFrame}：每帧由 Manager 调用，更新自己的 Object3D（位置/朝向/几何）</li>
 *   <li>{@link dispose}：Layer 被禁用或画布销毁时调用，从 scene 移除并释放资源</li>
 * </ol>
 *
 * <h3>线程模型</h3>
 * <p>所有方法均在主线程调用（three.js 限制），updateFrame 内部不得发 fetch 请求，
 * 数据已在 LayerFrameData 中就绪（由 Manager 异步预取）。
 */
export interface TopicLayer {
  /** Layer 唯一标识，如 'ego_model' / 'em_obstacles' / 'em_lanes' */
  readonly layerId: string
  /** 订阅的 topic 通道列表，Manager 按此列表预取帧数据 */
  readonly topics: readonly string[]
  /** 默认是否可见（用户未显式设置时） */
  readonly defaultVisible: boolean

  /**
   * 可选：本 Layer 的 namespace 分项列表（对齐 lichtblick 按元素细分显隐机制）
   *
   * <p>返回空数组或不实现表示无分项（整体显隐即可，如 ego_model）。
   * 每个分项对应 Layer 内部一个独立 Object3D 分组，可单独显隐。
   */
  namespaces?(): readonly NamespaceMeta[]

  /**
   * 可选：设置某个 namespace 分项的显隐（即时生效，不重建几何）
   *
   * <p>由 Manager 在用户切换分项开关时调用。未声明的 nsId 应忽略。
   */
  setNamespaceVisible?(nsId: string, visible: boolean): void

  /**
   * 初始化：向 scene 添加自己的 Object3D
   *
   * <p>调用时机：Layer 被加入 activeLayers 时（用户启用 / 默认可见）。
   * 实现应创建自己的 Object3D 树并加入 scene，但不读取任何 topic 数据——
   * 数据加载在 updateFrame 中进行。
   */
  init(ctx: LayerContext): void

  /**
   * 帧更新：按当前 frame_id 更新 Object3D 的位置/朝向/几何
   *
   * <p>调用时机：Manager 在预取所有 Layer 的 topic 帧数据后，对每个活跃 Layer 调用。
   * 实现从 frameData 读取自己订阅的 topic payload，转换成 Three.js Object3D 变换。
   *
   * <p>缺数据语义（由 Manager 统一判定后传入）：
   * <ul>
   *   <li>topic 在 {@code retainedTopics} 中：连续播放中该路无对齐数据 →
   *       不重绘，保留上一帧画面（避免闪烁）</li>
   *   <li>topic 不在且值为 null：seek 跳转后无数据 → 清空该路渲染
   *       （避免陈旧数据与点云错位造成误导）</li>
   * </ul>
   *
   * @param frameData 当前帧各 topic 的 payload（key 为 topicPath，value 为 null 表示无数据）
   * @param ctx 运行时上下文（含 scene / frameId 等）
   * @param retainedTopics 无数据但需保留上一帧的通道集合（连续播放放行）
   */
  updateFrame(
    frameData: LayerFrameData,
    ctx: LayerContext,
    retainedTopics?: ReadonlySet<string>,
  ): void

  /**
   * 清理：从 scene 移除所有 Object3D 并释放资源
   *
   * <p>调用时机：Layer 被禁用 / 画布销毁 / 切 clip 时。
   * 实现必须保证调用后 scene 中不再有本 Layer 添加的 Object3D。
   */
  dispose(ctx: LayerContext): void
}
