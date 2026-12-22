/**
 * Clip v2 API 封装
 *
 * 职责：
 *   1. 统一的 fetch 封装（v2 clips 接口：versions / profiles / index / member / members）
 *   2. BIMG 二进制批量响应解析
 *   3. 成员句柄拆分与 URL 构建
 *
 * @module services/api
 */

import type {
  ClipBySourceRefInfo,
  DataSource,
  DatasetClipPage,
  DatasetClipStatus,
  DatasetIndex,
  DatasetVersion,
  ProfilesResult,
  TagCategoriesResult,
  TagInfo,
  TreeNode,
  VersionInfo,
} from '../types'
import { fetchMemberBytesDirect, isBosClipRoot } from './bosDirect'
import type { BosPriority } from './bosGate'
import { fetchLabelMemberBytesDirect } from './labelDirect'

const API_BASE = `${import.meta.env.VITE_API_BASE ?? ''}/admin-api/data/viz`

/**
 * BOS 直连开关：'true' 时图片/点云数据由浏览器直连 BOS（预签名 + Range GET），
 * Java 不再经手字节流。仅对 bos:/ 数据源生效，本地数据源自动走旧接口降级。
 */
export const BOS_DIRECT_MEMBERS = import.meta.env.VITE_BOS_DIRECT_MEMBERS === 'true'

/** 后端 CommonResult 包装结构（adc-data-management 统一响应） */
interface CommonResult<T> {
  code: number
  data: T
  msg: string
}

/**
 * 统一 JSON 请求 + CommonResult 解包
 *
 * 二进制接口（member / members / file）不走此函数，
 * 后端对二进制端点返回真实 HTTP 状态码，前端用 resp.ok 判断即可。
 */
async function fetchCommon<T>(url: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(url, init)
  const body = (await resp.json().catch(() => ({}))) as Partial<CommonResult<T>>
  if (!resp.ok || body.code !== 0) {
    throw new Error(body.msg || `请求失败: ${resp.status}`)
  }
  return body.data as T
}

/**
 * 解析 BIMG 二进制响应为各帧字节
 *
 * 二进制格式：
 *   [4B magic "BIMG"][4B frame_count]
 *   [frame0: 4B length + N bytes][frame1: 4B length + N bytes]...
 *   失败帧 length=0（解析为 byteLength 0）
 *
 * @param arrayBuffer 后端返回的 BIMG 负载
 * @returns 与后端 refs 同序的各帧字节（失败帧为 0 长度 Uint8Array）
 */
function parseBimgFrames(arrayBuffer: ArrayBuffer): Uint8Array<ArrayBuffer>[] {
  const view = new DataView(arrayBuffer)

  let offset = 0
  const magic = view.getUint32(offset); offset += 4
  if (magic !== 0x42494d47) { // "BIMG"
    throw new Error('批量响应 magic 不匹配')
  }
  const frameCount = view.getUint32(offset); offset += 4

  // 读取每帧 length 表
  const lengths: number[] = new Array(frameCount)
  for (let i = 0; i < frameCount; i++) {
    lengths[i] = view.getUint32(offset)
    offset += 4
  }

  // 按 length 切分各帧字节（视图，无拷贝；类型保持 ArrayBuffer 特化供 Blob 使用）
  const frames: Uint8Array<ArrayBuffer>[] = new Array(frameCount)
  for (let i = 0; i < frameCount; i++) {
    const length = lengths[i]
    frames[i] = length === 0 ? new Uint8Array(0) : new Uint8Array(arrayBuffer, offset, length)
    offset += length
  }
  return frames
}

// ---------------------------------------------------------------------------
// Clip v2 接口
// ---------------------------------------------------------------------------

/**
 * 拆分成员句柄（后端约定为 `${tarRelPath}#${frameId}`）
 *
 * @param ref 形如 `parsed/xxx/payload.tar#frame-0001` 的成员句柄
 * @returns tar 相对路径与 frame_id
 */
export function splitMemberRef(ref: string): { tar: string; frame: string } {
  const idx = ref.lastIndexOf('#')
  if (idx < 0) return { tar: ref, frame: '' }
  return { tar: ref.slice(0, idx), frame: ref.slice(idx + 1) }
}

/** 列出 clip_standardization 下所有版本 */
export async function fetchVersions(clipRoot: string): Promise<VersionInfo[]> {
  return fetchCommon<VersionInfo[]>(`${API_BASE}/clips/versions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clipRoot }),
  })
}

/** 列出某版本的对齐 profile（含 primary） */
export async function fetchProfiles(
  clipRoot: string,
  version: string,
): Promise<ProfilesResult> {
  return fetchCommon<ProfilesResult>(`${API_BASE}/clips/profiles`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clipRoot, version }),
  })
}

// ---------------------------------------------------------------------------
// clip/list-by-source-refs：PingCode → clip 队列查询（后端 @PermitAll 原生接口）
// ---------------------------------------------------------------------------

/**
 * clip 查询接口 base（注意前缀是 /admin-api/data/clip，区别于 viz 的 API_BASE）。
 *
 * 该接口为 adc-data-management 自身端点（@PermitAll + @TenantIgnore，查本工程库），
 * 不经网关、不依赖 adc-data-mining，本地/测试/生产环境均可用。
 */
const CLIP_API_BASE = `${import.meta.env.VITE_API_BASE ?? ''}/admin-api/data/clip`

/**
 * 按 PingCode ID 批量查询 clip（POST /admin-api/data/clip/list-by-source-refs）
 *
 * 响应为 CommonResult<List<ClipBySourceRefRespVO>>：data 直接是数组。
 * 注意：后端不按处理状态过滤，**STANDARDIZED 过滤由前端完成**（调用方职责）。
 *
 * @param pingcodes PingCode ID 列表（单次上限 1000）
 * @param signal AbortSignal：新一次获取时中断旧请求，防竞态
 */
export async function fetchClipsBySourceRefs(
  pingcodes: string[],
  signal?: AbortSignal,
): Promise<ClipBySourceRefInfo[]> {
  return fetchCommon<ClipBySourceRefInfo[]>(`${CLIP_API_BASE}/list-by-source-refs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pingCodeNoList: pingcodes }),
    signal,
  })
}

// ---------------------------------------------------------------------------
// clip/annotation/callback：fz_quick_label 标注状态回传（通知数据管理平台登记 GT 产物）
// ---------------------------------------------------------------------------

/** 标注状态回传单条（接口文档：fz_quick_label_clipview） */
export interface AnnotationCallbackItem {
  /** Clip 业务编号，如 clip_E2521_1042_20260714_20260714112200123_20260714112300456 */
  clipNo: string
  /** 任务类型编码，固定 fz_quick_label */
  taskType: string
  /** 标注状态：1=标注中 2=已验收（本项目固定 2） */
  labelStatus: number
  /** GT 版本，如 V1（labelStatus=2 必传；对应归档目录 v1/） */
  gtVersion?: string
  /** GT 目录完整路径（labelStatus=2 必传），如 bos:/.../gt/fz_quick_label/v1/ */
  gtPath?: string
}

/**
 * 标注状态回传（POST /admin-api/data/clip/annotation/callback）
 *
 * fz_quick_label 标注提交生成后通知数据管理平台，经 MQ 登记 GT 产物。
 * 接口 @PermitAll 免登录、无需租户头；重复回传幂等（同版本/路径仅更新 size_bytes）。
 *
 * @param items 回传条目（批量数组）
 * @returns 平台是否受理（单条 clip 失败平台仅记日志，不影响返回）
 */
export async function postAnnotationCallback(items: AnnotationCallbackItem[]): Promise<boolean> {
  return fetchCommon<boolean>(`${CLIP_API_BASE}/annotation/callback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(items),
  })
}

// ---------------------------------------------------------------------------
// clip/gt/revoke：fz_quick_label GT 产物撤销（标注结果删除后通知数据管理平台废弃产物）
// ---------------------------------------------------------------------------

/** GT 产物撤销请求体（接口文档：/admin-api/data/clip/gt/revoke） */
export interface GtRevokeItem {
  /** Clip 业务编号，如 clip_E2520_0038 */
  clipNo: string
  /** 标注任务类型（GT 产物 artifact_name，同时是 label_status 的 jsonb key），固定 fz_quick_label；须在 Nacos 白名单内 */
  taskType: string
  /** GT 版本（与产物 producer_version 大小写不敏感匹配），如 V1（对应归档目录 v1/） */
  gtVersion: string
}

/**
 * 撤销 GT 产物（POST /admin-api/data/clip/gt/revoke）
 *
 * 标注结果删除并同步 BOS、归档重建完成后调用，将匹配版本的 AVAILABLE GT 产物置为
 * DEPRECATED，并删除 label_status 中对应任务类型明细。是 annotation/callback 登记产物的逆操作。
 *
 * @param item 撤销请求（clipNo + taskType + gtVersion）
 * @returns 实际被置为废弃的产物条数（正常 0 或 1；0 = clip 不存在/无可用产物/版本不匹配/已撤销）
 */
export async function revokeAnnotationGt(item: GtRevokeItem): Promise<number> {
  return fetchCommon<number>(`${CLIP_API_BASE}/gt/revoke`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(item),
  })
}

// ---------------------------------------------------------------------------
// dataset/clips：Dataset 版本 → clip 队列游标分页查询（后端 @PermitAll 原生接口）
// ---------------------------------------------------------------------------

/**
 * dataset 查询接口 base（前缀 /admin-api/data/dataset，区别于 viz 与 clip）。
 *
 * 该接口为网关白名单端点（@PermitAll + @TenantIgnore）：
 * 网关层要求必传请求头 `tenant-id`（后端应用层忽略），由 main.tsx fetch 补丁统一注入当前租户。
 */
const DATASET_API_BASE = `${import.meta.env.VITE_API_BASE ?? ''}/admin-api/data/dataset`

/** Dataset clip 查询默认每页条数（需求约定：数据量大，小页翻页） */
export const DATASET_CLIPS_PAGE_SIZE = 15

/**
 * 游标分页查询数据集版本下的 clips（GET /admin-api/data/dataset/clips）
 *
 * 游标为上一批最后一条的 itemId（后端按 `itemId > cursor` 向后取）；
 * 响应 `nextCursor` 为 null 表示已取完全部数据。
 *
 * @param datasetNo 数据集编号
 * @param versionNo 数据集版本号（版本游标），如 `V1`（原样透传，大小写敏感）
 * @param opts 查询选项：
 *   - cursor 下一页游标（首页不传）
 *   - limit 每页条数（默认 15）
 *   - addedOnly 版本增量（默认 true，始终显式发送）：true = 仅本版本相对上一版本新增的数据；
 *     false = 截至本版本全部数据的并集（已去重）
 *   - status 状态过滤（AVAILABLE / UNAVAILABLE）；空/缺省 = 不发送该参数（查全部）
 *   - signal AbortSignal：翻页/重新获取时中断旧请求，防竞态
 */
export async function fetchDatasetClips(
  datasetNo: string,
  versionNo: string,
  opts: {
    cursor?: number
    limit?: number
    addedOnly?: boolean
    status?: DatasetClipStatus | ''
    signal?: AbortSignal
  } = {},
): Promise<DatasetClipPage> {
  const { cursor, limit = DATASET_CLIPS_PAGE_SIZE, addedOnly = true, status, signal } = opts
  const params = new URLSearchParams({ datasetNo, versionNo, limit: String(limit) })
  if (cursor != null) params.set('cursor', String(cursor))
  params.set('addedOnly', String(addedOnly))
  if (status) params.set('status', status)
  return fetchCommon<DatasetClipPage>(`${DATASET_API_BASE}/clips?${params.toString()}`, {
    method: 'GET',
    signal,
  })
}

/**
 * 查询数据集版本列表（GET /admin-api/data/dataset/versions）
 *
 * 供 clip 下拉头部「版本下拉」展示；versionNo 原样透传，禁止改动大小写。
 *
 * @param datasetId 数据集 ID（跳转参数 datasetId，原样透传）
 * @param signal AbortSignal：卸载时中断在途请求
 */
export async function fetchDatasetVersions(
  datasetId: string,
  signal?: AbortSignal,
): Promise<DatasetVersion[]> {
  const params = new URLSearchParams({ datasetId })
  return fetchCommon<DatasetVersion[]>(`${DATASET_API_BASE}/versions?${params.toString()}`, {
    method: 'GET',
    signal,
  })
}

/**
 * 修改数据集条目状态（POST /admin-api/data/dataset/items/update-status）
 *
 * clipId = dataset/clips 列表返回的 clipId（dm_clip 主键）；itemId 仅作状态补丁匹配键。
 * 鉴权头（tenant-id / Authorization）由 main.tsx 全局 fetch 补丁注入。
 *
 * @returns 受影响行数（0 = 未命中：条目不存在或已删除）
 */
export async function updateDatasetItemStatus(params: {
  datasetId: number
  clipId: number
  status: DatasetClipStatus
}): Promise<number> {
  return fetchCommon<number>(`${DATASET_API_BASE}/items/update-status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  })
}

/**
 * 获取某版本 + profile 的完整数据集索引
 *
 * @param topics 需在 frames[].topics 携带对齐句柄的 topic 通道白名单
 *   （标准化对齐后的精确行句柄，与同帧图片/点云天然对齐；缺省不收集）
 * @param signal AbortSignal：切换 profile/clip 时中断旧索引请求，
 *   避免新旧请求并发占用同域连接，阻塞新 profile 的数据加载
 * @param calibOverride 自定义标定 JSON 对象（标准结构或 hardware_config 结构，
 *   后端归一化后覆盖当前索引用标定；缺省读 clip 自带标定）
 */
export async function fetchClipIndex(
  clipRoot: string,
  version: string,
  profile: string,
  topics?: readonly string[],
  signal?: AbortSignal,
  calibOverride?: Record<string, unknown>,
): Promise<DatasetIndex> {
  return fetchCommon<DatasetIndex>(`${API_BASE}/clips/index`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      clipRoot,
      version,
      profile,
      topics,
      ...(calibOverride != null ? { calibOverride } : {}),
    }),
    signal,
  })
}

/**
 * 构建单个 TAR 成员字节的 URL（GET /admin-api/data/viz/clips/member）
 *
 * 返回图片或 PCD 的原始字节，Content-Type 由后端依据扩展名设置。
 */
export function buildMemberUrl(
  clipRoot: string,
  version: string,
  tar: string,
  frame: string,
  height?: number,
): string {
  const params = new URLSearchParams({ clipRoot, version, tar, frame })
  if (height && height > 0) params.set('height', String(height))
  return `${API_BASE}/clips/member?${params.toString()}`
}

/** 批量成员引用（tar + frame 两段，与后端 MemberRef 对齐） */
export interface MemberRefInput {
  tar: string
  frame: string
}

/**
 * 批量读取成员字节（POST /api/clips/members）
 *
 * 后端按 tar 分组分段归并 Range GET，图片按 height 压缩为 WebP 后按 BIMG 打包（height 缺省 150p）。
 * 返回与 refs 同序的压缩字节；失败帧为 null（对应后端 length=0）。
 *
 * 注意：此函数返回的是**压缩后的**字节（BIMG 协议打包），不是 TAR 成员原始字节。
 * 如需单个原图请走 `buildMemberUrl` + `fetch(GET /clips/member)`（4K 原图，无压缩）。
 *
 * @param clipRoot clip 根路径（本地绝对路径 或 bos:/bucket/key）
 * @param version 版本目录名
 * @param refs 成员引用数组（建议 ≤ 50，后端有硬上限）
 * @param signal AbortSignal
 */
export async function fetchMemberBytes(
  clipRoot: string,
  version: string,
  refs: MemberRefInput[],
  signal?: AbortSignal,
  raw = false,
  height?: number,
): Promise<Array<Uint8Array<ArrayBuffer> | null>> {
  if (refs.length === 0) return []

  const resp = await fetch(`${API_BASE}/clips/members`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clipRoot, version, refs, raw, height }),
    signal,
  })
  if (!resp.ok) {
    const err = (await resp.json().catch(() => ({}))) as { message?: string }
    throw new Error(err.message || `批量获取成员失败: ${resp.status}`)
  }

  const frames = parseBimgFrames(await resp.arrayBuffer())
  return frames.map((f) => (f.byteLength === 0 ? null : f))
}

/**
 * 将成员字节数组解码为 ImageBitmap（空帧/失败帧跳过）
 *
 * @param frames 与成员句柄同序的字节数组（BIMG 解析结果，失败项为 null）
 * @param resizeHeight 解码降采样高度（仅 BOS 直连场景使用：字节为原图，
 *   若不降采样 4K 原图解码后 ~33MB/帧，缓存会爆内存；后端代理路径已压 150p/480p，传 0/缺省即可）
 * @returns 解码成功帧的 Map<index, ImageBitmap>
 */
function decodeFramesToBitmaps(
  frames: Array<Uint8Array<ArrayBuffer> | null>,
  resizeHeight?: number,
): Promise<Map<number, ImageBitmap>> {
  const result = new Map<number, ImageBitmap>()
  const decodePromises: Promise<void>[] = []
  const options: ImageBitmapOptions = resizeHeight && resizeHeight > 0 ? { resizeHeight } : {}
  for (let i = 0; i < frames.length; i++) {
    const bytes = frames[i]
    if (!bytes) continue
    decodePromises.push(
      createImageBitmap(new Blob([bytes]), options)
        .then((bitmap) => {
          result.set(i, bitmap)
        })
        .catch((err) => console.warn(`[api] 第 ${i} 帧解码失败:`, err)),
    )
  }
  return Promise.all(decodePromises).then(() => result)
}

/**
 * 批量读取图片成员并解码为 ImageBitmap（POST /api/clips/members）
 *
 * 相比 fetchMemberBytes 多一步 createImageBitmap；仅用于图片帧。
 * raw=true 返回 TAR 原图；否则按 height 压缩为 WebP（height 缺省 150p）。
 * 返回 Map<refIndex, ImageBitmap>，失败/非图片帧不在 Map 中。
 */
export async function fetchMembers(
  clipRoot: string,
  version: string,
  refs: MemberRefInput[],
  signal?: AbortSignal,
  raw = false,
  height?: number,
): Promise<Map<number, ImageBitmap>> {
  const frames = await fetchMemberBytes(clipRoot, version, refs, signal, raw, height)
  return decodeFramesToBitmaps(frames)
}

// ---------------------------------------------------------------------------
// label 数据源接口
// ---------------------------------------------------------------------------

/** 获取 label 数据集的完整索引（POST /admin-api/data/viz/label/index） */
export async function fetchLabelIndex(rawUrl: string, signal?: AbortSignal): Promise<DatasetIndex> {
  return fetchCommon<DatasetIndex>(`${API_BASE}/label/index`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw: rawUrl }),
    signal,
  })
}

// ---------------------------------------------------------------------------
// 数据源统一封装（分支收敛于此，上层渲染/播放策略完全复用）
// ---------------------------------------------------------------------------

/**
 * 数据源无关的成员字节批量读取
 *
 * @param handles 帧内原始成员句柄（clip：`tar#frame`；label：`bos:/...` 路径）
 */
export async function fetchMemberBytesBySource(
  source: DataSource,
  handles: string[],
  signal?: AbortSignal,
  raw = false,
  height?: number,
  priority: BosPriority = 'prefetch',
): Promise<Array<Uint8Array<ArrayBuffer> | null>> {
  if (source.kind === 'label') {
    // label 直连：签名 → 整对象 GET 拉取原图字节（后端代理 /label/members 有
    // ~300MB 单批峰值的 OOM 风险，已禁用；直连失败仅按失败帧处理 + Toast，禁止回退）
    return fetchLabelMemberBytesDirect(handles, signal)
  }
  // BOS 直连分流：开关开启且为 bos:/ 数据源时走预签名直连（原图字节，
  // 解码侧由 fetchMembersBySource 按 height 降采样以维持内存水位）。
  // 本地数据源 / 开关关闭时走旧接口（本地模式永远走此路径）。
  if (BOS_DIRECT_MEMBERS && isBosClipRoot(source.clipRoot)) {
    return fetchMemberBytesDirect(source.clipRoot, source.version, handles, signal, priority)
  }
  return fetchMemberBytes(source.clipRoot, source.version, handles.map(splitMemberRef), signal, raw, height)
}

/**
 * 数据源无关的单帧成员 URL（仅后端代理路径可用：手动本地流程与 standard clip 代理）
 *
 * label 直连模式下签名是异步的，无同步 URL 可构造（调用方已收敛为异步直连路径），
 * 此处返回空串占位，调用方不得消费。
 */
export function buildMemberUrlBySource(
  source: DataSource,
  handle: string,
  height?: number,
): string {
  if (source.kind === 'label') {
    return ''
  }
  const { tar, frame } = splitMemberRef(handle)
  return buildMemberUrl(source.clipRoot, source.version, tar, frame, height)
}

/** 数据源无关的批量取图 + ImageBitmap 解码 */
export async function fetchMembersBySource(
  source: DataSource,
  handles: string[],
  signal?: AbortSignal,
  raw = false,
  height?: number,
  priority: BosPriority = 'prefetch',
): Promise<Map<number, ImageBitmap>> {
  const frames = await fetchMemberBytesBySource(source, handles, signal, raw, height, priority)
  // 直连字节为原图，解码时按 height 降采样（对齐后端代理路径的压缩效果）：
  // clip 直连受开关约束；label 天然直连，4K 原图不降采样单帧位图 ~33MB 会撑爆浏览器
  const direct =
    (BOS_DIRECT_MEMBERS && source.kind === 'clip' && isBosClipRoot(source.clipRoot)) ||
    source.kind === 'label'
  return decodeFramesToBitmaps(frames, direct ? height : undefined)
}

// ---------------------------------------------------------------------------
// 物理文件树接口
// ---------------------------------------------------------------------------

/** 获取 clipRoot 下的物理文件树（GET /admin-api/data/viz/clips/tree） */
export async function fetchTree(clipRoot: string): Promise<TreeNode[]> {
  const params = new URLSearchParams({ clipRoot })
  return fetchCommon<TreeNode[]>(`${API_BASE}/clips/tree?${params.toString()}`)
}

/**
 * 构建物理文件的读取/下载 URL（GET /admin-api/data/viz/clips/file）
 *
 * @param clipRoot clip 根路径（本地绝对路径 或 bos:/bucket/key）
 * @param path 相对 clipRoot 的文件路径（TreeNode.path）
 * @param download 是否触发下载（Content-Disposition: attachment）
 */
export function buildFileUrl(clipRoot: string, path: string, download = false): string {
  const params = new URLSearchParams({ clipRoot, path })
  if (download) params.set('download', '1')
  return `${API_BASE}/clips/file?${params.toString()}`
}

/**
 * 批量打包下载（POST /admin-api/data/viz/clips/download-zip，后端流式 zip）
 *
 * 用隐藏表单 + 隐藏 iframe 提交（而非 fetch）：成功时浏览器原生接管下载流
 * （直接进下载栏，zip 字节不经过 JS 内存）；后端校验失败返回 JSON 错误时，
 * 响应落在 iframe 内被轮询读取并 toast 提示，主页面不跳转。
 *
 * @param clipRoot clip 根路径（本地绝对路径 或 bos:/bucket/key）
 * @param paths 相对 clipRoot 的文件/目录路径列表（目录由后端自动递归展开）
 * @param onError 后端校验失败（超限/路径不存在等）时的提示回调
 */
export function downloadZip(
  clipRoot: string,
  paths: readonly string[],
  onError?: (msg: string) => void,
): void {
  // 复用同一个隐藏 iframe：避免每次下载都在 body 里堆积节点
  let frame = document.getElementById('__zip_download_frame') as HTMLIFrameElement | null
  if (!frame) {
    frame = document.createElement('iframe')
    frame.id = '__zip_download_frame'
    frame.name = '__zip_download_frame'
    frame.style.display = 'none'
    document.body.appendChild(frame)
  }

  const form = document.createElement('form')
  form.method = 'POST'
  form.action = `${API_BASE}/clips/download-zip`
  form.target = frame.name
  form.style.display = 'none'
  const addField = (name: string, value: string) => {
    const input = document.createElement('input')
    input.type = 'hidden'
    input.name = name
    input.value = value
    form.appendChild(input)
  }
  // 表单绑定：后端 @RequestParam 按字段名收集；paths 以多个同名字段提交，
  // Spring 自动聚合为 List<String>（中文/特殊字符由表单编码处理）
  addField('clipRoot', clipRoot)
  for (const p of paths) {
    addField('paths', p)
  }
  document.body.appendChild(form)
  form.submit()
  form.remove()

  // 错误探测：校验失败时后端返回 JSON（iframe 同源可读）；成功则触发浏览器下载（轮询超时结束）。
  // 跨域（dev 反代等）下读 contentDocument 会抛 SecurityError → 视为下载已发起。
  let tries = 0
  const timer = window.setInterval(() => {
    tries += 1
    try {
      const doc = frame?.contentDocument
      const text = doc?.body?.textContent?.trim()
      if (text && text.startsWith('{')) {
        window.clearInterval(timer)
        try {
          const err = JSON.parse(text) as { msg?: string }
          onError?.(err.msg || '打包下载失败')
        } catch {
          onError?.('打包下载失败')
        }
        return
      }
    } catch {
      // 跨域不可读：下载流已在途，按成功处理
      window.clearInterval(timer)
      return
    }
    if (tries >= 30) {
      window.clearInterval(timer)
    }
  }, 300)
}

// ---------------------------------------------------------------------------
// admin 标签树接口（经后端代理 /admin-api/data/viz/admin/*，鉴权在后端注入）
// ---------------------------------------------------------------------------

/** 获取标签分类节点（POST /admin-api/data/viz/admin/tag-tree/nodes） */
export async function fetchTagCategories(
  parentCategoryCode = '',
): Promise<TagCategoriesResult> {
  const resp = await fetch(`${API_BASE}/admin/tag-tree/nodes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      pageNo: 1,
      pageSize: 200,
      scope: 'ACTIVE',
      parentCategoryCode,
      keyword: '',
      tagTreeVersionCode: '',
    }),
  })
  const data = (await resp.json().catch(() => ({}))) as {
    code?: number
    msg?: string
    data?: TagCategoriesResult
  }
  if (data.code !== 0) {
    throw new Error(data.msg || '获取标签分类失败')
  }
  return (
    data.data ?? {
      tagTreeVersionCode: '',
      tagTreeVersionStatus: 0,
      editable: false,
      total: 0,
      categories: [],
    }
  )
}

/** 获取某分类下的标签（POST /admin-api/data/viz/admin/tag-tree/tags/page） */
export async function fetchTagsForCategory(categoryCode: string): Promise<TagInfo[]> {
  const resp = await fetch(`${API_BASE}/admin/tag-tree/tags/page`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      pageNo: 1,
      pageSize: 200,
      scope: 'CURRENT_CHANGE',
      categoryCode,
      keyword: '',
      valueType: '',
      status: 1,
      tagTreeVersionCode: '',
    }),
  })
  const data = (await resp.json().catch(() => ({}))) as {
    code?: number
    msg?: string
    data?: { total?: number; list?: TagInfo[] }
  }
  if (data.code !== 0) {
    throw new Error(data.msg || '获取标签失败')
  }
  return data.data?.list ?? []
}
