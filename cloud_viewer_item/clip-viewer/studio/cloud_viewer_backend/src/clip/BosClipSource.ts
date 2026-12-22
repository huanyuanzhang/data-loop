/**
 * BOS Clip 数据源实现（ClipSource 的 BOS 版本，P2）
 *
 * 与 LocalClipSource 对称，向上层提供同一套"逻辑数据集视图"，
 * 区别仅在于"读 JSON"走 bosFetch、"读成员字节"走签名 Range GET。
 *
 * clipRoot 形如：bos:/bucket/clips/.../clip_xxx
 * 数据组织结构与本地一致：clip_standardization/<version>/...
 *
 * @module clip/BosClipSource
 */

import { bosFetch, bosRangeBytes, parseBosUri, bosListDirs, bosReadJsonSafe } from '../bos/bosRange.js'

import { NotFoundError } from '../types/index.js'
import type { DatasetIndex } from '../types/index.js'
import { logger } from '../utils/logger.js'
import { buildClipIndex, profilesFromManifest, type JsonReader } from './buildDatasetIndex.js'
import { memberContentType, parseTarIndexBuffer } from './tarMember.js'
import { fetchInSegments, type RangePiece } from './segmentedFetch.js'
import type {
  ClipSource,
  MemberBulkResult,
  MemberBytes,
  MemberRef,
  ProfilesResult,
  TarMemberEntry,
  VersionInfo,
} from './types.js'

/** index.parquet 缓存上限（每个 payload.tar 一个条目） */
const MAX_INDEX_CACHE = 64

type JsonObject = Record<string, unknown>

export class BosClipSource implements ClipSource {
  readonly kind = 'bos' as const

  /** parquet 索引缓存：key = `${bucket}/${tarKey}`（相对 version 目录） */
  private readonly indexCache = new Map<string, Promise<Map<string, TarMemberEntry>>>()

  // -------------------------------------------------------------------------
  // 版本 / profile
  // -------------------------------------------------------------------------

  async listVersions(clipRoot: string): Promise<VersionInfo[]> {
    const { bucket, key } = parseBosUri(clipRoot)
    const stdKey = `${key}/clip_standardization`

    const dirs = await bosListDirs(bucket, `${stdKey}/`)
    const versions = dirs
      .map((d) => d.replace(/\/+$/, '').split('/').pop() ?? '')
      .filter((n) => n && n !== 'fingerprints')

    const latest = await bosReadJsonSafe(bucket, `${stdKey}/latest.json`)

    // 与本地一致：目录与 latest.json 均缺失时视为路径错误，而非静默返回空列表
    if (versions.length === 0 && !latest) {
      throw new NotFoundError('clip_standardization 目录')
    }

    return versions.map((name) => ({
      name,
      path: `clip_standardization/${name}`,
      isLatest: name === String(latest?.version ?? ''),
    }))
  }

  async listProfiles(clipRoot: string, version: string): Promise<ProfilesResult> {
    const { bucket, key } = parseBosUri(clipRoot)
    const manifest = await bosReadJsonSafe(
      bucket,
      `${key}/clip_standardization/${version}/clip_manifest.json`,
    )
    return profilesFromManifest(manifest)
  }

  // -------------------------------------------------------------------------
  // 数据集索引
  // -------------------------------------------------------------------------

  async readIndex(clipRoot: string, version: string, profile: string): Promise<DatasetIndex> {
    const { bucket, key } = parseBosUri(clipRoot)
    const versionKey = `${key}/clip_standardization/${version}`

    const readJson: JsonReader = (relPath) => bosReadJsonSafe(bucket, `${versionKey}/${relPath}`)
    const fixedCalib = await this.readFixedCalib(bucket, key)
    return buildClipIndex(readJson, version, profile, fixedCalib)
  }

  /**
   * 读取 clipRoot 级标定修复文件 `<clipRoot>/calibration_fix/calib.json`
   *
   * 对整个 clip 的所有版本生效，优先级高于版本自带标定。
   * 严格模式：仅 404（文件不存在）返回 null 回退现有标定链条；
   * 文件存在但非法 JSON / 其他读取失败一律抛错，避免损坏的修复标定被静默忽略。
   */
  private async readFixedCalib(bucket: string, clipKey: string): Promise<JsonObject | null> {
    const fixKey = `${clipKey}/calibration_fix/calib.json`
    const res = await bosFetch(bucket, fixKey)
    if (res.status === 404) return null
    if (!res.ok) {
      throw new Error(`calibration_fix/calib.json 读取失败 (HTTP ${res.status}): ${fixKey}`)
    }
    try {
      return (await res.json()) as JsonObject
    } catch {
      throw new Error(`calibration_fix/calib.json 不是合法 JSON: ${fixKey}`)
    }
  }

  // -------------------------------------------------------------------------
  // 成员字节读取
  // -------------------------------------------------------------------------

  async readMemberBytes(
    clipRoot: string,
    version: string,
    tarRelPath: string,
    frameId: string,
  ): Promise<MemberBytes> {
    const { bucket, key } = parseBosUri(clipRoot)
    const tarKey = `${key}/clip_standardization/${version}/${tarRelPath}`

    const index = await this.loadIndex(bucket, tarKey)
    const entry = index.get(String(frameId))
    if (!entry) {
      throw new NotFoundError(`TAR 成员 (${tarRelPath}#${frameId})`)
    }

    // 只 Range GET 拉取成员的 [start, start+size) 字节段，避免整包下载
    const buf = await bosRangeBytes(bucket, tarKey, entry.start, entry.start + entry.size - 1)

    return { buf, contentType: memberContentType(entry.logicalPath) }
  }

  async readMembers(
    clipRoot: string,
    version: string,
    refs: MemberRef[],
  ): Promise<MemberBulkResult> {
    const { bucket, key } = parseBosUri(clipRoot)
    const result: MemberBulkResult = new Array(refs.length).fill(null)

    // 按 tar 分组（refs 可能跨多个 payload.tar，如切相机/混合传感器）
    const groups = new Map<string, Array<{ idx: number; frame: string }>>()
    refs.forEach((ref, idx) => {
      if (!ref?.tar || !ref?.frame) return
      const arr = groups.get(ref.tar) ?? []
      arr.push({ idx, frame: ref.frame })
      groups.set(ref.tar, arr)
    })

    for (const [tarRelPath, items] of groups) {
      const tarKey = `${key}/clip_standardization/${version}/${tarRelPath}`
      const index = await this.loadIndex(bucket, tarKey)

      // 逐帧解析偏移；查不到索引的帧保持 null（对应结果槽位）
      const pieces: RangePiece[] = []
      const itemIdx: number[] = []
      const logicalPaths: string[] = []
      items.forEach((item, i) => {
        const entry = index.get(String(item.frame))
        if (!entry) return
        pieces.push({ start: entry.start, size: entry.size, bytes: null })
        itemIdx.push(i)
        logicalPaths.push(entry.logicalPath)
      })

      if (pieces.length === 0) continue

      // 分段归并 + 段间并发 Range GET（复用纯逻辑，注入 BOS 读取器）
      await fetchInSegments(pieces, (s, e) => bosRangeBytes(bucket, tarKey, s, e - 1))

      for (let i = 0; i < pieces.length; i++) {
        const p = pieces[i]
        if (!p.bytes) continue
        result[items[itemIdx[i]].idx] = {
          buf: p.bytes,
          contentType: memberContentType(logicalPaths[i]),
        }
      }
    }

    return result
  }

  // -------------------------------------------------------------------------
  // 私有：parquet 索引加载（LRU + 并发去重）
  // -------------------------------------------------------------------------

  private loadIndex(bucket: string, tarKey: string): Promise<Map<string, TarMemberEntry>> {
    const id = `${bucket}/${tarKey}`

    const existing = this.indexCache.get(id)
    if (existing) return existing

    const task = this.parseIndex(bucket, tarKey)
    this.rememberIndex(id, task)
    // 失败时仅在缓存值仍为该 task 时清除，避免误删 LRU 淘汰后重新缓存的新条目
    task.catch(() => {
      if (this.indexCache.get(id) === task) this.indexCache.delete(id)
    })
    return task
  }

  private rememberIndex(id: string, task: Promise<Map<string, TarMemberEntry>>): void {
    this.indexCache.set(id, task)
    while (this.indexCache.size > MAX_INDEX_CACHE) {
      const first = this.indexCache.keys().next().value
      if (!first) break
      this.indexCache.delete(first)
    }
  }

  private async parseIndex(
    bucket: string,
    tarKey: string,
  ): Promise<Map<string, TarMemberEntry>> {
    const indexKey = tarKey.replace(/payload\.tar$/, 'index.parquet')
    if (indexKey === tarKey) {
      throw new Error(`hybrid TAR 路径必须以 payload.tar 结尾: ${tarKey}`)
    }

    const started = performance.now()
    const res = await bosFetch(bucket, indexKey)
    if (!res.ok) throw new Error(`BOS 索引读取失败 (${res.status}): ${indexKey}`)

    const index = await parseTarIndexBuffer(await res.arrayBuffer())
    if (index.size === 0) {
      throw new Error(`BOS index.parquet 不含有效 TAR 偏移: ${indexKey}`)
    }

    logger.debug(
      { key: indexKey, members: index.size, ms: Math.round(performance.now() - started) },
      'BOS TAR 索引已加载',
    )
    return index
  }
}