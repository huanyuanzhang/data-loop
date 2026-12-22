/**
 * useOriginalCameraTars - 相机「原始 tar 路径」索引（焦点大图取真原图用）
 *
 * 背景：后端 /clips/index 在 clip 存在 viewer 预览目录时，会把相机句柄改写为
 * viewer/camera/<通道>/data.tar#frameId（低清预览，见 DatasetIndexBuilder）。
 * 原始 tar 路径只存在于对齐索引 aligned index.json 的 frames[].channels[].path
 * （相对 clip_standardization/<version>/），未随 DatasetIndex 下发。
 *
 * 本 hook 经 GET /clips/file（物理文件代理，无路径白名单）读取：
 *   1. clip_standardization/<version>/clip_manifest.json → profile 目录
 *      （优先 alignment_profiles[profile].relative_path，兜底 aligned/<profile>
 *      与 artifacts/aligned/<profile>，与后端探测顺序一致）
 *   2. <profileDir>/index.json → 逐帧解析 channels，建 cameraId → frameIndex → tar 路径
 *
 * 成员字节读取无需新接口：members / sign-members 对非 viewer/ 句柄一律基于
 * clip_standardization/<version>/ 解析（BosClipSource.resolveTarKey /
 * LocalClipSource.resolveTarPath 双路由），原始句柄 `path#frameId` 天然可用；
 * frameId 与预览句柄共用（后端对两种 tar 追加同一 frame_id）。
 *
 * 不假设 tar 路径逐帧不变：解析全部帧建二级映射，路径恒定与否均正确。
 * 结果按 clipRoot|version|profile 模块级缓存（含在途去重），切相机/重挂载不重复拉取。
 * 仅 clip 数据源生效；label 数据源句柄本就是原图直取，返回 null。
 *
 * @module hooks/useOriginalCameraTars
 */

import { useEffect, useState } from 'react'
import type { CameraInfo, ClipDataSource, DataSource, DatasetIndex } from '../types'
import { buildFileUrl } from '../services/api'

/** cameraId → (frameIndex → 原始 tar 相对路径，相对 clip_standardization/<version>/) */
export type OriginalTarIndex = Map<string, Map<number, string>>

/** 已完成结果缓存（null = 该 clip 无可用对齐索引，消费侧回退预览句柄） */
const cache = new Map<string, OriginalTarIndex | null>()
/** 在途请求去重（同 key 并发订阅共享同一 Promise） */
const inflight = new Map<string, Promise<OriginalTarIndex | null>>()

/** 诊断：模块实例 ID（HMR 热更新会产生新实例，用于识别跨实例缓存读写；确认后可移除） */
const MODULE_ID = Math.random().toString(36).slice(2, 8)

/** clip_manifest.json 最小结构（仅取 profile 目录声明） */
interface ClipManifest {
  alignment_profiles?: Record<string, { relative_path?: string }>
}

/** 对齐索引 index.json 最小结构（仅取逐帧通道 tar 路径） */
interface AlignedIndex {
  frames?: { channels?: Record<string, { path?: unknown }> }[]
}

/**
 * 经 /clips/file 读取 JSON 物理文件
 *
 * 该端点成功时返回裸文件字节（非 CommonResult 包装），失败返回真实 HTTP 状态码。
 * 404 返回 null（供候选目录探测）；其他失败抛错（不缓存，下次订阅重试）。
 */
async function fetchJsonFile<T>(clipRoot: string, rel: string): Promise<T | null> {
  const t0 = performance.now()
  const resp = await fetch(buildFileUrl(clipRoot, rel))
  // 诊断日志：逐请求观测（卡住=只有去无回；404=路径错；ms 大=BOS 代理慢）
  console.log(`[ORIG] 文件请求 status=${resp.status} ms=${Math.round(performance.now() - t0)} path=${rel}`)
  if (resp.status === 404) return null
  if (!resp.ok) throw new Error(`读取文件失败 (${resp.status}): ${rel}`)
  return (await resp.json()) as T
}

/** 拉取并解析对齐索引，建 cameraId → frameIndex → 原始 tar 路径映射 */
async function loadOriginalTars(
  source: ClipDataSource,
  cameras: CameraInfo[],
): Promise<OriginalTarIndex | null> {
  // 诊断日志（统一 [ORIG] 前缀 + 纯字符串，便于过滤复制；确认后可移除）
  const started = performance.now()
  console.log(`[ORIG] 索引加载开始 version=${source.version} profile=${source.profile} clipRoot=${source.clipRoot}`)
  const versionRel = `clip_standardization/${source.version}`

  // profile 目录：与后端 DatasetIndexBuilder 相同的声明优先 + 双兜底探测
  const manifest = await fetchJsonFile<ClipManifest>(
    source.clipRoot,
    `${versionRel}/clip_manifest.json`,
  )
  const declared = manifest?.alignment_profiles?.[source.profile]?.relative_path ?? ''
  const candidates = declared
    ? [declared]
    : [`aligned/${source.profile}`, `artifacts/aligned/${source.profile}`]

  let aligned: AlignedIndex | null = null
  let hitBase = ''
  for (const base of candidates) {
    const idx = await fetchJsonFile<AlignedIndex>(
      source.clipRoot,
      `${versionRel}/${base}/index.json`,
    )
    if (idx && Array.isArray(idx.frames)) {
      aligned = idx
      hitBase = base
      break
    }
  }
  if (!aligned?.frames) {
    console.log(`[ORIG] 对齐索引不可用(回退预览) candidates=${candidates.join(' | ')}`)
    return null
  }
  console.log(`[ORIG] 对齐索引命中 dir=${hitBase} declared=${declared || '(未声明)'} frames=${aligned.frames.length}`)

  // 通道名 → cameraId（后端 CameraInfoVO 的 sensorKey 即 channelName）
  const channelToId = new Map<string, string>()
  for (const cam of cameras) channelToId.set(cam.sensorKey, cam.id)

  const result: OriginalTarIndex = new Map()
  aligned.frames.forEach((rf, frameIndex) => {
    const channels = rf?.channels
    if (!channels) return
    for (const [channelName, ch] of Object.entries(channels)) {
      const camId = channelToId.get(channelName)
      if (!camId) continue
      const path = ch?.path
      // 与后端一致：仅 .tar 成员句柄有效；frame_id 为空的通道后端不生成预览句柄，
      // 消费侧自然跳过，此处无需重复校验
      if (typeof path !== 'string' || !path.endsWith('.tar')) continue
      let perFrame = result.get(camId)
      if (!perFrame) {
        perFrame = new Map()
        result.set(camId, perFrame)
      }
      perFrame.set(frameIndex, path)
    }
  })
  if (result.size === 0) {
    console.log(`[ORIG] 通道零匹配(回退预览) alignedChannels=${Object.keys(aligned.frames[0]?.channels ?? {}).join(',')} sensorKeys=${cameras.map((c) => c.sensorKey).join(',')}`)
    return null
  }
  // 逐相机摘要：distinctPaths>1 = tar 路径逐帧变化（二级映射设计已覆盖该情形）
  for (const [camId, perFrame] of result) {
    console.log(`[ORIG] 相机映射 cam=${camId} frames=${perFrame.size} distinctPaths=${new Set(perFrame.values()).size} sample=${perFrame.values().next().value ?? ''}`)
  }
  console.log(`[ORIG] 索引构建完成 ms=${Math.round(performance.now() - started)} matched=${result.size}/${cameras.length}`)
  return result
}

/**
 * 订阅当前 clip 的原始相机 tar 索引
 *
 * 返回 null 表示未加载/加载失败/非 clip 数据源——消费侧（useCurrentFrames）
 * 回退预览句柄，保证不白屏。source/索引切换时返回值经 key 派生立即作废，
 * 避免旧 clip 的映射被新帧消费。
 */
export function useOriginalCameraTars(
  source: DataSource | null,
  datasetIndex: DatasetIndex | null,
): OriginalTarIndex | null {
  // React Compiler 退出指令：本 hook 在 render 期读模块级可变 Map（cache），
  // 编译器按 [key] 记忆化会缓存首次的 null（Map 内容变化对其不可见）→ 必须跳过记忆化
  "use no memo";
  // 缓存为模块级外部存储：render 直接按 key 读取（切换数据源即天然作废旧值），
  // 异步加载完成仅 bump 版本号触发重渲染，不在 effect 内同步 setState
  const [, setVersion] = useState(0)

  const key =
    source && source.kind === 'clip' && datasetIndex
      ? `${source.clipRoot}|${source.version}|${source.profile}`
      : ''

  useEffect(() => {
    // 诊断日志：effect 执行观测（key空=静默早退原因；cached/inflight=缓存与在途状态）
    console.log(`[ORIG] hook效应 key=${key || '(空)'} cached=${key ? cache.has(key) : '-'} inflight=${key ? inflight.has(key) : '-'}`)
    if (!key || !source || source.kind !== 'clip' || !datasetIndex) return
    if (cache.has(key)) {
      console.log(`[ORIG] 缓存命中 cameras=${cache.get(key)?.size ?? 0} key=${key}`)
      return
    }

    let cancelled = false
    let pending = inflight.get(key)
    if (!pending) {
      pending = loadOriginalTars(source, datasetIndex.cameras)
      inflight.set(key, pending)
    }
    pending.then(
      (result) => {
        cache.set(key, result)
        inflight.delete(key)
        // 诊断日志：写入后立即回读，验证缓存落盘（getAfter 应等于 resultSet）
        console.log(`[ORIG] 缓存写入 mid=${MODULE_ID} resultSet=${result === null ? 'null' : result.size} hasAfter=${cache.has(key)} getAfter=${cache.get(key) === null ? 'null' : cache.get(key)?.size ?? 'undef'} cacheSize=${cache.size} keyTail=${key.slice(-30)}`)
        // 诊断日志：cancelled=true 表示通知被 effect 清理取消（重渲染链断点观测）
        console.log(`[ORIG] 索引就绪 mid=${MODULE_ID} cameras=${result?.size ?? 0} cancelled=${cancelled}`)
        if (!cancelled) setVersion((v) => v + 1)
      },
      (err) => {
        // 网络/解析失败不缓存：下次订阅（重挂载/切回）自动重试
        inflight.delete(key)
        console.log(`[ORIG] 索引加载失败(回退预览,不缓存) err=${err instanceof Error ? err.message : String(err)}`)
      },
    )
    return () => {
      cancelled = true
    }
  }, [key, source, datasetIndex])

  const ret = key ? (cache.get(key) ?? null) : null
  // 诊断日志：仅缓存未命中时输出（加载完成后正常即静默；就绪后仍持续输出=跨实例/未命中证据）
  if (key && !ret) {
    const v = cache.get(key)
    console.log(`[ORIG] hook返回未命中 mid=${MODULE_ID} cached=${cache.has(key)} valueType=${v === null ? 'null' : v === undefined ? 'undef' : typeof v} cacheSize=${cache.size} keyTail=${key.slice(-30)}`)
  }
  return ret
}
