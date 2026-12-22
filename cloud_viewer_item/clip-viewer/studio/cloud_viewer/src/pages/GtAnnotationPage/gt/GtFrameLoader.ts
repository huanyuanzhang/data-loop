/**
 * GtFrameLoader —— GT 目录发现 + 逐帧 JSON 加载（纯类，入参注入，无 React；设计 §4 / M1-10）
 *
 * <p>目录发现复用已加载 treeRoots 遍历 gt/{type}/{version}/（§9.1：零新端点、零 STS LIST）。
 * 帧容器解析（resolveFrameFiles）：平铺快路径保 legacy；否则 manifest.json 标记下探
 * （GT_HDMAP_V4 子目录布局），clips_manifest.json 标记的 BEV 产物子树整棵排除。
 * 类型 = gt 下全部子目录（three_d_fusion / autolabel_od / odd / leader_car …），
 * 类型与版本均按目录树序取出不排序；无有效对齐帧的类型 / 版本过滤。
 * JSON 读取：本地 → buildFileUrl + fetch；BOS → bosRequest GET（STS 直连）；
 * external（外部标注桶兜底）→ 强制 buildFileUrl 后端代理跨桶（前端无该桶 STS 凭证）。
 * LRU 容量 20 + ±2 关键帧预取 + 版本号 epoch 竞态防护。
 * 缓存 / 在途 / 域 / 文件映射键全部 `${type}/${version}` 命名空间（跨类型隔离）。
 *
 * <p>失败处理（设计 §4.9）：F1 目录级区分 empty/error；F2 网络重试 1 次、损坏 0 次；
 * F4 逐帧 try/catch 隔离（损坏帧 objects=[] + failedFrames 哨兵，不阻塞播放）。
 * abort（epoch bump / dispose）忽略不计失败。failedFrames 随 switchVersion / dispose 清空。
 *
 * @module pages/GtAnnotationPage/gt/GtFrameLoader
 */

import type { DataSource, FrameInfo, TreeNode } from '../../../types'
import { buildFileUrl } from '../../../services/api'
import { bosRequest } from '../../../services/annotationBosApi'
import { isBosClipRoot } from '../../../services/bosDirect'
import type { BosPriority } from '../../../services/bosGate'
import { alignGtDomain, ordinalToReal, parseGtFileName, type GtDomain } from './GtFrameAligner'
import { EMPTY_PAYLOAD, resolvePlugin, type GtFramePayload } from './gtPluginRegistry'

/** 加载器入参（clipRoot + 数据源 + 已加载文件树 + 帧列表） */
export interface GtLoaderDeps {
  clipRoot: string
  source: DataSource
  treeRoots: TreeNode[]
  frames: FrameInfo[]
  /** 帧级失败回调（F3 surfacing；failedFrames 标记后调用；abort / 陈旧结果不调用） */
  onFrameFailed?: (realIndex: number) => void
  /** 外部标注桶兜底模式：true 时即使 clipRoot 为 bos:/ 也强制走后端代理（前端无该桶 STS 凭证） */
  external?: boolean
}

/** 单个 GT 类型（gt 子目录名 + 其有效版本清单，目录树序） */
export interface GtTypeInfo {
  type: string
  versions: string[]
}

/** 目录发现结果（F1：ready 有类型 / empty 无数据不可重试 / error 可重试） */
export type GtDiscoverResult =
  | { kind: 'ready'; types: GtTypeInfo[] }
  | { kind: 'empty' }
  | { kind: 'error'; retryable: true }

/** 目录级状态（hook 对外；ready 携带当前类型版本清单） */
export type GtDirStatus =
  | { kind: 'ready'; versions: string[] }
  | { kind: 'empty' }
  | { kind: 'error'; retryable: true }

/** JSON LRU 容量（廉价小 JSON → 80，连点远距回退命中友好，减少重复请求） */
const LRU_CAPACITY = 80
/** 预取窗口 ±2 关键帧（设计 M6） */
const PREFETCH_WINDOW = 2
/** 单帧加载超时（ms）：超时 → 失败哨兵 + timeout 归因（不阻塞播放门控） */
const LOAD_TIMEOUT_MS = 10_000
/** 超时 race 哨兵错误消息（区分网络失败 / 超时） */
const TIMEOUT_MSG = 'GT_JSON_TIMEOUT'
/** 超时可重试预算：首次超时不哨兵，退避重试至多 2 次，耗尽才永久失败（排队超时非真失败） */
const MAX_TIMEOUT_RETRY = 2
const GT_DIR = 'gt'
/** 帧容器标记文件（GT_HDMAP_V4 等带 manifest 的格式：manifest 所在目录 = 帧容器） */
const MANIFEST_FILE = 'manifest.json'
/** BEV 产物容器标记文件（clips_200x100 等全局 BEV 产物目录含此文件，整棵子树排除） */
const CLIPS_MANIFEST_FILE = 'clips_manifest.json'
/** 帧容器下探深度上限（version 根 → 子目录 → 孙目录；防深树遍历失控） */
const CONTAINER_MAX_DEPTH = 3

/** 镜像 useFramePlayer：abort 不计失败 */
function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError'
}

/**
 * 帧容器解析（不写死目录名，纯树结构驱动，零网络）：
 * ① 平铺快路径：version 根直接子文件含合法 GT 文件名 → 原样返回（legacy 布局零差）；
 * ② 否则深度受限 BFS 下探：含 manifest.json 的子目录 = 帧容器，取其合法 GT 文件；
 *    含 clips_manifest.json 的子树（全局 BEV 产物，如 clips_200x100）整棵排除。
 * 树序确定性：BFS 按 children 序入队，多容器取首个有效者。
 */
function resolveFrameFiles(versionNode: TreeNode): TreeNode[] {
  const isGtFile = (n: TreeNode): boolean => n.type === 'file' && parseGtFileName(n.name) !== null
  const flat = (versionNode.children ?? []).filter(isGtFile)
  if (flat.length > 0) return flat
  const queue: Array<{ node: TreeNode; depth: number }> = [{ node: versionNode, depth: 0 }]
  while (queue.length > 0) {
    const { node, depth } = queue.shift() as { node: TreeNode; depth: number }
    if (depth >= CONTAINER_MAX_DEPTH) continue
    for (const child of node.children ?? []) {
      if (child.type !== 'dir') continue
      const kids = child.children ?? []
      if (kids.some((k) => k.type === 'file' && k.name === CLIPS_MANIFEST_FILE)) continue
      if (kids.some((k) => k.type === 'file' && k.name === MANIFEST_FILE)) {
        const files = kids.filter(isGtFile)
        if (files.length > 0) return files
      }
      queue.push({ node: child, depth: depth + 1 })
    }
  }
  return []
}

export class GtFrameLoader {
  private readonly deps: GtLoaderDeps
  /** JSON LRU（键 = type/version:realIndex；插入序 = 近期序） */
  private readonly lru = new Map<string, GtFramePayload>()
  /** 在途请求去重（键 → promise） */
  private readonly inflight = new Map<string, Promise<GtFramePayload>>()
  /** 在途 AbortController（本地 fetch 可中断；BOS 靠 epoch 丢弃陈旧结果） */
  private readonly controllers = new Map<string, AbortController>()
  /** 各类型版本对齐域（discoverVersions 时构建，switchVersion 保留；键 = type/version） */
  private readonly domains = new Map<string, GtDomain>()
  /** 各类型版本 真实索引 → 文件相对路径（键 = type/version） */
  private readonly versionFiles = new Map<string, Map<number, string>>()
  /** 各类型有效版本清单（目录树序；键 = type） */
  private readonly typeVersions = new Map<string, string[]>()
  /** 版本号 epoch：switchVersion / dispose 递增，陈旧在途结果丢弃 */
  private epoch = 0
  /** 导航代际：beginNavigation（手动 seek）递增，独立于版本 epoch；旧代际在途 abort + 丢弃 */
  private navGeneration = 0
  private disposed = false

  /** 失败帧哨兵（镜像 useFramePlayer；标记不循环重试、不阻塞；切版本 / dispose 清空） */
  readonly failedFrames = new Set<number>()
  /** 失败归因（realIndex → fail/timeout；与 failedFrames 同生命周期） */
  readonly failReasons = new Map<number, 'fail' | 'timeout'>()
  /** 超时重试计数（realIndex → 已重试次数；可重试超时不进 failedFrames，预算耗尽才哨兵） */
  private readonly timeoutRetries = new Map<number, number>()

  constructor(deps: GtLoaderDeps) {
    this.deps = deps
  }

  /**
   * 目录发现：遍历 treeRoots gt/{type}/{version}/ 得类型 + 版本清单 + 逐版本对齐域。
   * 帧文件经 resolveFrameFiles 容器解析（平铺快路径 / manifest 标记下探，排除 BEV 产物子树）。
   * 类型 / 版本按目录树序（不排序）；无有效对齐帧的版本 / 类型过滤。
   *
   * <p>F1：treeRoots 为空（树未就绪 / 加载失败）→ error 可重试；
   * 树非空但无 gt/ 或 0 有效文件 → empty 不可重试（不误报无数据）。
   */
  async discoverVersions(): Promise<GtDiscoverResult> {
    if (this.disposed) return { kind: 'error', retryable: true }
    const roots = this.deps.treeRoots
    const gtNode = roots.find((n) => n.type === 'dir' && n.name === GT_DIR)
    if (!gtNode) {
      return roots.length === 0 ? { kind: 'error', retryable: true } : { kind: 'empty' }
    }
    if (!gtNode.children) return { kind: 'empty' }

    this.domains.clear()
    this.versionFiles.clear()
    this.typeVersions.clear()
    const types: GtTypeInfo[] = []
    for (const typeNode of gtNode.children) {
      if (typeNode.type !== 'dir' || !typeNode.children) continue
      const versions: string[] = []
      for (const versionNode of typeNode.children) {
        if (versionNode.type !== 'dir') continue
        const files = resolveFrameFiles(versionNode)
        if (files.length === 0) continue
        const domain = alignGtDomain(
          files.map((f) => f.name),
          this.deps.frames,
          resolvePlugin(typeNode.name).align,
        )
        if (domain.kfIndices.length === 0) continue
        const ns = `${typeNode.name}/${versionNode.name}`
        this.domains.set(ns, domain)
        const idxToPath = new Map<number, string>()
        for (const f of files) {
          const parsed = parseGtFileName(f.name)
          if (!parsed) continue
          const idx = domain.tsToIndex.get(parsed.ts)
          if (idx !== undefined) idxToPath.set(idx, f.path)
        }
        this.versionFiles.set(ns, idxToPath)
        versions.push(versionNode.name)
      }
      if (versions.length === 0) continue
      this.typeVersions.set(typeNode.name, versions)
      types.push({ type: typeNode.name, versions })
    }
    if (types.length === 0) return { kind: 'empty' }
    return { kind: 'ready', types }
  }

  /** 取指定类型版本对齐域（discoverVersions 后可用；未知 → null） */
  getDomain(type: string, version: string): GtDomain | null {
    return this.domains.get(`${type}/${version}`) ?? null
  }

  /** 取指定类型有效版本清单（目录树序；未知类型 → []） */
  getVersions(type: string): string[] {
    return this.typeVersions.get(type) ?? []
  }

  /**
   * 原始文件 fetch（v18 P1 资产复用：avm bev_lut.npz 等）。
   * 数据源分支同 GT JSON（本地 buildFileUrl / BOS STS / external 代理）；
   * 无重试 / 无解析 / 不入 LRU（资产缓存归插件 assets.ensure 管）。
   */
  fetchAsset(path: string, signal?: AbortSignal, priority: BosPriority = 'gt'): Promise<Response> {
    return this.rawFetch(path, signal, priority)
  }

  /**
   * 加载单帧 GT 对象（LRU 命中零请求；失败哨兵不循环重试；非关键帧 / 无文件 → []）。
   *
   * <p>F2 网络重试 1 / 损坏 0；F4 逐帧隔离；失败 → failedFrames + []（不抛、不阻塞）。
   * epoch 变更（switchVersion / dispose）→ 陈旧结果丢弃返回 []。
   */
  async loadFrame(
    type: string,
    version: string,
    realIndex: number,
    priority: BosPriority = 'gt',
  ): Promise<GtFramePayload> {
    if (this.disposed) return EMPTY_PAYLOAD
    const key = `${type}/${version}:${realIndex}`
    const cached = this.lru.get(key)
    if (cached) {
      this.putLru(key, cached)
      return cached
    }
    if (this.failedFrames.has(realIndex)) return EMPTY_PAYLOAD
    const existing = this.inflight.get(key)
    if (existing) return existing

    const path = this.versionFiles.get(`${type}/${version}`)?.get(realIndex)
    if (!path) return EMPTY_PAYLOAD

    const epoch = this.epoch
    const navGen = this.navGeneration
    const controller = new AbortController()
    this.controllers.set(key, controller)
    const promise = this.fetchFrame(
      type,
      version,
      realIndex,
      path,
      controller.signal,
      epoch,
      navGen,
      priority,
    ).finally(() => {
      // 条件清理：beginNavigation / switchVersion 已清表并可能启动同键新请求，
      // 旧 promise 落定不得误删新条目
      if (this.inflight.get(key) === promise) this.inflight.delete(key)
      if (this.controllers.get(key) === controller) this.controllers.delete(key)
    })
    this.inflight.set(key, promise)
    return promise
  }

  /** ±window 关键帧预取（fire-and-forget；命中 / 失败 / 在途跳过；边缘钳位；prefetch 优先级受限） */
  prefetch(
    type: string,
    version: string,
    centerOrdinal: number,
    window: number = PREFETCH_WINDOW,
  ): void {
    if (this.disposed) return
    const domain = this.domains.get(`${type}/${version}`)
    if (!domain) return
    const len = domain.kfIndices.length
    for (let d = -window; d <= window; d++) {
      const ord = centerOrdinal + d
      if (ord < 0 || ord >= len) continue
      const realIndex = ordinalToReal(domain, ord)
      const key = `${type}/${version}:${realIndex}`
      if (this.lru.has(key) || this.failedFrames.has(realIndex) || this.inflight.has(key)) continue
      void this.loadFrame(type, version, realIndex, 'prefetch')
    }
  }

  /**
   * 导航代际推进（手动 seek 调用；播放态不调用，门控语义不变）：
   * abort 全部旧代际在途请求释放连接 + 清在途表；随后当前帧 load 属新代际。
   * LRU / 哨兵 / 域保留（导航非版本切换，命中仍有效）。
   */
  beginNavigation(): void {
    this.navGeneration++
    for (const controller of this.controllers.values()) controller.abort()
    this.controllers.clear()
    this.inflight.clear()
  }

  /**
   * 同步就绪谓词（播放门控用，零网络）：LRU 命中 / 失败哨兵 / 非关键帧无文件 → 就绪；
   * 有文件但未命中且未失败（在途 / 未启动）→ 未就绪。
   */
  isReady(type: string, version: string, realIndex: number): boolean {
    const key = `${type}/${version}:${realIndex}`
    if (this.lru.has(key) || this.failedFrames.has(realIndex)) return true
    return !this.versionFiles.get(`${type}/${version}`)?.get(realIndex)
  }

  /** 同步失败谓词（跳帧用）：命中失败哨兵 → 该帧不可播 */
  isFailed(realIndex: number): boolean {
    return this.failedFrames.has(realIndex)
  }

  /**
   * 切换标注类型 / 版本（设计 §4.8 选择性失效）：JSON LRU 清空 + epoch bump（取消旧在途）
   * + failedFrames 清空；对齐域 / PCD / 相机缓存保留（不在本加载器）。
   */
  switchVersion(type: string, version: string): void {
    this.epoch++
    const keepPrefix = `${type}/${version}:`
    for (const [key, controller] of this.controllers) {
      if (!key.startsWith(keepPrefix)) controller.abort()
    }
    this.controllers.clear()
    this.inflight.clear()
    this.lru.clear()
    this.failedFrames.clear()
    this.failReasons.clear()
    this.timeoutRetries.clear()
  }

  /** 卸载：取消在途 + 清 LRU / 域 / 哨兵 */
  dispose(): void {
    this.disposed = true
    this.epoch++
    for (const controller of this.controllers.values()) controller.abort()
    this.controllers.clear()
    this.inflight.clear()
    this.lru.clear()
    this.failedFrames.clear()
    this.failReasons.clear()
    this.timeoutRetries.clear()
    this.domains.clear()
    this.versionFiles.clear()
    this.typeVersions.clear()
  }

  // -----------------------------------------------------------------------
  // 内部
  // -----------------------------------------------------------------------

  /** 单帧 fetch + 解析 + 缓存（epoch 守卫；10s 超时 race；失败 / 超时标记哨兵 + 归因） */
  private async fetchFrame(
    type: string,
    version: string,
    realIndex: number,
    path: string,
    signal: AbortSignal,
    epoch: number,
    navGen: number,
    priority: BosPriority,
  ): Promise<GtFramePayload> {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      // 合成 id 前缀 = 文件时间戳（跨帧不同 → 无 tracking_info 对象选中不跨帧保持）
      const idPrefix = parseGtFileName(path.split('/').pop() ?? '')?.ts ?? ''
      const fetchPromise = this.fetchWithRetry(type, path, signal, idPrefix, priority)
      // 超时 race 后落败分支的 rejection 需吞掉，避免 unhandledrejection
      fetchPromise.catch(() => {})
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(TIMEOUT_MSG)), LOAD_TIMEOUT_MS)
      })
      const payload = await Promise.race([fetchPromise, timeoutPromise])
      // 陈旧 / 已哨兵（超时后慢请求迟到）→ 丢弃，不回填缓存
      if (
        this.epoch !== epoch ||
        this.navGeneration !== navGen ||
        this.disposed ||
        this.failedFrames.has(realIndex)
      ) {
        return EMPTY_PAYLOAD
      }
      // 成功 → 清超时重试预算 + 归因（此前可重试超时残留）
      this.timeoutRetries.delete(realIndex)
      this.failReasons.delete(realIndex)
      this.putLru(`${type}/${version}:${realIndex}`, payload)
      return payload
    } catch (err) {
      if (
        isAbortError(err) ||
        this.epoch !== epoch ||
        this.navGeneration !== navGen ||
        this.disposed
      ) {
        return EMPTY_PAYLOAD
      }
      const timedOut = err instanceof Error && err.message === TIMEOUT_MSG
      const key = `${type}/${version}:${realIndex}`
      // 超时中断在途请求释放连接 + 闸门槽位（BOS 经 bosRequest signal 生效）
      if (timedOut) this.controllers.get(key)?.abort()
      if (timedOut) {
        // 排队超时非真失败：退避重试至预算耗尽才永久哨兵（连点下一帧空框根因修复）
        const retries = (this.timeoutRetries.get(realIndex) ?? 0) + 1
        if (retries > MAX_TIMEOUT_RETRY) {
          this.timeoutRetries.delete(realIndex)
          this.failedFrames.add(realIndex)
          this.failReasons.set(realIndex, 'timeout')
          console.warn('[GtFrameLoader] 帧加载失败(超时重试耗尽):', type, version, realIndex, err)
          this.deps.onFrameFailed?.(realIndex)
        } else {
          // 可重试：不进 failedFrames，保留 timeout 归因供调用方退避重试
          this.timeoutRetries.set(realIndex, retries)
          this.failReasons.set(realIndex, 'timeout')
        }
        return EMPTY_PAYLOAD
      }
      // 非超时（网络失败 / 损坏）→ 永久失败哨兵（原语义，不循环重试）
      this.failedFrames.add(realIndex)
      this.failReasons.set(realIndex, 'fail')
      console.warn('[GtFrameLoader] 帧加载失败:', type, version, realIndex, err)
      this.deps.onFrameFailed?.(realIndex)
      return EMPTY_PAYLOAD
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
  }

  /** F2：网络错误重试 1 次；损坏（JSON.parse / schema）0 重试；abort 透传 */
  private async fetchWithRetry(
    type: string,
    path: string,
    signal: AbortSignal,
    idPrefix: string,
    priority: BosPriority,
  ): Promise<GtFramePayload> {
    let resp: Response
    try {
      resp = await this.rawFetch(path, signal, priority)
      if (!resp.ok) throw new Error(`GT 读取失败: HTTP ${resp.status}`)
    } catch (err) {
      if (isAbortError(err)) throw err
      // 网络重试一次（仍败则透传 → 标记失败帧）
      resp = await this.rawFetch(path, signal, priority)
      if (!resp.ok) throw new Error(`GT 读取失败: HTTP ${resp.status}`, { cause: err })
    }
    // 解析 + 边界校验属损坏范畴，不重试
    const text = await resp.text()
    return resolvePlugin(type).parse(JSON.parse(text), idPrefix)
  }

  /** 数据源分支：BOS → bosRequest GET（STS 直连）；本地 / external → buildFileUrl + fetch（后端代理） */
  private rawFetch(path: string, signal: AbortSignal | undefined, priority: BosPriority): Promise<Response> {
    if (!this.deps.external && isBosClipRoot(this.deps.clipRoot)) {
      // 传入 signal：导航取消 / 超时 abort 可真正中断 BOS 在途请求释放连接
      return bosRequest(this.deps.clipRoot, 'GET', path, undefined, signal, priority)
    }
    return fetch(buildFileUrl(this.deps.clipRoot, path), { signal })
  }

  /** LRU 写入 + 近期序提升 + 容量淘汰 */
  private putLru(key: string, payload: GtFramePayload): void {
    this.lru.delete(key)
    this.lru.set(key, payload)
    while (this.lru.size > LRU_CAPACITY) {
      const oldest = this.lru.keys().next().value
      if (oldest === undefined) break
      this.lru.delete(oldest)
    }
  }
}
