/**
 * externalGt —— 本地无 GT 时的兜底解析（设计定稿：白名单门控 + gtPath → bos:/ + 外部代理取树）
 *
 * <p>触发前提：仅当本地 {@link GtFrameLoader.discoverVersions} 判定 empty（确认无 GT）时由
 * useGtFrame 调用；ready 用本地、error 走现有重试，均不触发本模块。
 *
 * <p>白名单门控（三条同时满足才取 GT，缺一不可）：
 *   ① 接口 code===0 且 data.list 非空；
 *   ② 记录 projectCode 精确等于 "tan_3d" / "autolabel_od" / "three_d_fusion" 之一（区分大小写，不做前缀/模糊匹配）；
 *   ③ 该记录 gtPath 规整后非空（trim + 去首尾反引号）。
 * 取 list 中第一条满足 ②③ 的记录；任一不满足 → miss（真正无 GT）。
 * 接口失败（网络异常 / code!==0）→ error（可重试，区别于 miss）。
 *
 * <p>取数通道：gtPath 是目录前缀 URL（.../label_result）且签名绑定原请求，原样 GET 会 404，
 * 必须解析出 bucket + key 前缀合成 `bos:/bucket/prefix`，走现有后端代理（fetchTree / buildFileUrl）
 * 跨桶读取。组织段（bodeng / deepway …）从 URL 解析，严禁硬编码。
 * 外部树为扁平 {ts}.json 文件，合成 gt/{projectCode}/{gtVersion}/ 层级喂 discoverVersions；
 * 文件节点 path 保留外部真实相对路径，供后端代理定位。
 *
 * @module pages/GtAnnotationPage/gt/externalGt
 */

import type { TreeNode } from '../../../types'
import { fetchTree } from '../../../services/api'

/** 兜底接口 base（/admin-api/data-label，鉴权头由 main.tsx 全局 fetch 补丁注入） */
const LABEL_API_BASE = `${import.meta.env.VITE_API_BASE ?? ''}/admin-api/data-label`

/** projectCode 白名单（精确字符串，区分大小写；仅这三者之一才允许取外部 GT） */
const PROJECT_WHITELIST: ReadonlySet<string> = new Set(['tan_3d', 'autolabel_od', 'three_d_fusion'])

/** gtVersion 缺省兜底版本名（接口 gtVersion=null 时用于合成目录层级） */
const FALLBACK_VERSION = 'remote'

/** batch-clip/page 单条记录（仅取门控/解析所需字段，其余透传忽略） */
interface BatchClipRecord {
  clipNo?: string
  projectCode?: string
  gtVersion?: string | null
  gtPath?: string | null
}

/** 外部 GT 解析结果：hit 命中可取数 / miss 真正无 GT / error 接口或取树失败可重试 */
export type ExternalGtResolution =
  | { kind: 'hit'; bosRoot: string; treeRoots: TreeNode[]; type: string; version: string }
  | { kind: 'miss' }
  | { kind: 'error' }

/** abort 判定（取消不计失败） */
function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError'
}

/** gtPath 边界规整：trim + 去首尾反引号包裹（接口/粘贴可能带 ` 包裹），非字符串 → '' */
function normalizeGtPath(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  let s = raw.trim()
  if (s.length >= 2 && s.startsWith('`') && s.endsWith('`')) s = s.slice(1, -1).trim()
  return s
}

/**
 * gtPath URL → `bos:/bucket/keyPrefix`（目录前缀，去首尾斜杠）。
 * bucket = hostname 首段；prefix = pathname 去 leading/trailing '/' 再剥离开头 `v1/`
 * （/v1/ 是 BOS API 版本前缀而非对象 key，与后端 clip_addr 约定一致；保留会静默取到空树）。
 * 非法 URL → null。组织段保留在 prefix 中（从 URL 解析，不硬编码）。
 */
function parseGtPathToBosRoot(gtPath: string): string | null {
  try {
    const url = new URL(gtPath)
    const bucket = url.hostname.split('.')[0]
    const prefix = url.pathname
      .replace(/^\/+/, '')
      .replace(/\/+$/, '')
      .replace(/^v1\//, '')
    if (!bucket || !prefix) return null
    return `bos:/${bucket}/${prefix}`
  } catch {
    return null
  }
}

/** 合成 gt/{type}/{version}/ 层级（文件节点保留外部真实 path，供后端代理定位） */
function synthesizeGtTree(type: string, version: string, files: TreeNode[]): TreeNode[] {
  return [
    {
      name: 'gt',
      path: 'gt',
      type: 'dir',
      children: [
        {
          name: type,
          path: `gt/${type}`,
          type: 'dir',
          children: [
            {
              name: version,
              path: `gt/${type}/${version}`,
              type: 'dir',
              children: files,
            },
          ],
        },
      ],
    },
  ]
}

/** POST /admin-api/data-label/batch-clip/page（固定 statuses=["REFLOWED"]，clipNos=[当前clipNo]） */
async function fetchBatchClipPage(clipNo: string, signal?: AbortSignal): Promise<BatchClipRecord[]> {
  const resp = await fetch(`${LABEL_API_BASE}/batch-clip/page`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      pageNo: 1,
      pageSize: 10,
      requirementName: '',
      taskName: '',
      projectName: '',
      batchNo: '',
      clipNos: [clipNo],
      pingCodeNos: [],
      statuses: ['REFLOWED'],
    }),
    signal,
  })
  const body = (await resp.json().catch(() => ({}))) as {
    code?: number
    msg?: string
    data?: { list?: BatchClipRecord[] }
  }
  if (!resp.ok || body.code !== 0) {
    throw new Error(body.msg || `batch-clip 查询失败: ${resp.status}`)
  }
  return body.data?.list ?? []
}

/**
 * 兜底接口 clipNo 解析：优先 header.clipNo（队列 / 路径入口由 ViewerPage 写入）；
 * label 入口无 clip 队列、header.clipNo 恒空 → 取 clipRoot 末段（clip 目录名即 clipNo，
 * 经真实 label/index 实测：clip_addr 末段与 rawUrl 倒数第二段均等于 clipNo）。
 * 推导不出 → undefined（不触发兜底；查不到时接口 list 空 → miss → 无 GT，fail-safe）。
 */
export function resolveFallbackClipNo(
  headerClipNo: string | undefined,
  sourceKind: string | undefined,
  clipRoot: string,
): string | undefined {
  if (headerClipNo) return headerClipNo
  if (sourceKind !== 'label' || !clipRoot) return undefined
  return clipRoot.replace(/\/+$/, '').split('/').pop() || undefined
}

/**
 * 解析外部 GT（仅本地 empty 时调用）。
 *
 * <p>门控顺序：接口成功 → list 中找第一条 projectCode∈白名单 且 gtPath 规整非空 →
 * 解析 bos:/ → 后端代理取外部树 → 合成 gt 层级。任一环节不满足按 miss/error 返回。
 *
 * @param clipNo 当前 clip 编号（store.header.clipNo）
 * @param signal AbortSignal：卸载/重入时中断接口请求（取树无 signal，结果由调用方 cancelled 丢弃）
 */
export async function resolveExternalGt(
  clipNo: string,
  signal?: AbortSignal,
): Promise<ExternalGtResolution> {
  let list: BatchClipRecord[]
  try {
    list = await fetchBatchClipPage(clipNo, signal)
  } catch (err) {
    if (isAbortError(err)) return { kind: 'miss' }
    console.warn('[GT-EXT] batch-clip 查询失败 → error 可重试', { clipNo, err: String(err) })
    return { kind: 'error' }
  }

  // 白名单门控：① list 非空（find 前提）② projectCode 精确命中 ③ gtPath 规整非空，三条同时
  const record = list.find((r) => {
    const code = r.projectCode
    const path = normalizeGtPath(r.gtPath)
    return typeof code === 'string' && PROJECT_WHITELIST.has(code) && path.length > 0
  })
  if (!record) {
    console.info('[GT-EXT] 未命中白名单或无 gtPath → 判定真正无 GT', {
      clipNo,
      listSize: list.length,
      projectCodes: list.map((r) => r.projectCode),
    })
    return { kind: 'miss' }
  }

  const gtPath = normalizeGtPath(record.gtPath)
  const bosRoot = parseGtPathToBosRoot(gtPath)
  if (!bosRoot) {
    console.warn('[GT-EXT] gtPath 解析 bos:/ 失败 → 判定无 GT', { clipNo, gtPath })
    return { kind: 'miss' }
  }

  let externalTree: TreeNode[]
  try {
    externalTree = await fetchTree(bosRoot)
  } catch (err) {
    if (isAbortError(err)) return { kind: 'miss' }
    console.warn('[GT-EXT] 外部 GT 目录树拉取失败 → error 可重试', { bosRoot, err: String(err) })
    return { kind: 'error' }
  }

  const type = record.projectCode as string
  const version = record.gtVersion?.trim() || FALLBACK_VERSION
  const treeRoots = synthesizeGtTree(type, version, externalTree)
  console.info('[GT-EXT] 命中外部 GT → 合成目录喂 loader', {
    clipNo,
    type,
    version,
    bosRoot,
    fileCount: externalTree.length,
  })
  return { kind: 'hit', bosRoot, treeRoots, type, version }
}
