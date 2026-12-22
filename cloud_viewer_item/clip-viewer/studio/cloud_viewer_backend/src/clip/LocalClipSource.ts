/**
 * 本地 Clip 数据源实现
 *
 * clipRoot 为本地磁盘上的 clip 根目录（含 clip_standardization/）。
 * 通过异步 fs 读 JSON 元数据，parquet 索引解析 member 偏移后用
 * 文件描述符精确读取 payload.tar 的某个成员字节区间。
 *
 * 关键改进：
 *   - member 寻址改用 index.parquet 的 frame_id 列精确匹配，
 *     不再靠 "{name}/{frame_id}.{jpg|pcd}" 字符串拼接猜测扩展名。
 *   - 全部 IO 采用异步 fs（node:fs/promises），避免阻塞事件循环。
 *   - 传感器命名映射复用共享 registry（sensorRegistry.ts）。
 *
 * @module clip/LocalClipSource
 */

import { readFile, readdir, open } from 'node:fs/promises'
import { join } from 'node:path'

import { NotFoundError } from '../types/index.js'
import type { DatasetIndex } from '../types/index.js'
import { logger } from '../utils/logger.js'
import { buildClipIndex, profilesFromManifest, type JsonReader } from './buildDatasetIndex.js'
import { memberContentType, parseTarIndexBuffer } from './tarMember.js'
import type {
  ClipSource,
  MemberBulkResult,
  MemberBytes,
  MemberRef,
  ProfilesResult,
  TarMemberEntry,
  VersionInfo,
} from './types.js'

// ---------------------------------------------------------------------------
// 常量
// ---------------------------------------------------------------------------

/** index.parquet 缓存上限（每个 TAR 一个条目） */
const MAX_INDEX_CACHE = 64

// ---------------------------------------------------------------------------
// 本地 JSON / 目录结构定义
// ---------------------------------------------------------------------------

type JsonObject = Record<string, unknown>

export class LocalClipSource implements ClipSource {
  readonly kind = 'local' as const

  /** parquet 索引缓存：key = `${clipRoot}::${version}::${tarRelPath}` */
  private readonly tarIndexCache = new Map<string, Promise<Map<string, TarMemberEntry>>>()

  // -------------------------------------------------------------------------
  // 版本 / profile
  // -------------------------------------------------------------------------

  async listVersions(clipRoot: string): Promise<VersionInfo[]> {
    const stdDir = join(clipRoot, 'clip_standardization')

    let versions: string[]
    try {
      const entries = await readdir(stdDir, { withFileTypes: true })
      versions = entries
        .filter((e) => e.isDirectory() && e.name !== 'fingerprints')
        .map((e) => e.name)
    } catch {
      throw new NotFoundError('clip_standardization 目录')
    }

    const latest = await this.readJsonLocal<{ version?: string }>(join(stdDir, 'latest.json'))

    return versions.map((name) => ({
      name,
      path: `clip_standardization/${name}`,
      isLatest: name === latest?.version,
    }))
  }

  async listProfiles(clipRoot: string, version: string): Promise<ProfilesResult> {
    const manifest = await this.readManifest(clipRoot, version)
    return profilesFromManifest(manifest)
  }

  // -------------------------------------------------------------------------
  // 数据集索引
  // -------------------------------------------------------------------------

  async readIndex(
    clipRoot: string,
    version: string,
    profile: string,
  ): Promise<DatasetIndex> {
    const vd = this.versionDir(clipRoot, version)
    const readJson: JsonReader = (relPath) => this.readJsonLocal(join(vd, relPath))
    return buildClipIndex(readJson, version, profile)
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
    const index = await this.loadTarIndex(clipRoot, version, tarRelPath)
    const entry = index.get(String(frameId))
    if (!entry) {
      throw new NotFoundError(`TAR 成员 (${tarRelPath}#${frameId})`)
    }

    const tarPath = join(this.versionDir(clipRoot, version), tarRelPath)
    const buf = await readLocalRange(tarPath, entry.start, entry.size)

    return { buf, contentType: memberContentType(entry.logicalPath) }
  }

  async readMembers(
    clipRoot: string,
    version: string,
    refs: MemberRef[],
  ): Promise<MemberBulkResult> {
    // 本地 IO 快、无逐次往返开销，逐个读取即可；单帧失败不影响同批其他帧
    return Promise.all(
      refs.map(async (ref) => {
        try {
          return await this.readMemberBytes(clipRoot, version, ref.tar, ref.frame)
        } catch {
          return null
        }
      }),
    )
  }

  // -------------------------------------------------------------------------
  // 私有：路径
  // -------------------------------------------------------------------------

  private versionDir(clipRoot: string, version: string): string {
    return join(clipRoot, 'clip_standardization', version)
  }

  // -------------------------------------------------------------------------
  // 私有：JSON 读取
  // -------------------------------------------------------------------------

  private async readJsonLocal<T = JsonObject>(path: string): Promise<T | null> {
    try {
      return JSON.parse(await readFile(path, 'utf-8')) as T
    } catch (err) {
      logger.warn({ err, path }, '本地 JSON 读取失败')
      return null
    }
  }

  private readManifest(clipRoot: string, version: string): Promise<JsonObject | null> {
    return this.readJsonLocal(join(this.versionDir(clipRoot, version), 'clip_manifest.json'))
  }

  // -------------------------------------------------------------------------
  // 私有：parquet 索引加载（LRU + 并发去重）
  // -------------------------------------------------------------------------

  private loadTarIndex(
    clipRoot: string,
    version: string,
    tarRelPath: string,
  ): Promise<Map<string, TarMemberEntry>> {
    const id = `${clipRoot}::${version}::${tarRelPath}`

    const existing = this.tarIndexCache.get(id)
    if (existing) return existing

    const task = this.parseTarIndex(clipRoot, version, tarRelPath)
    this.rememberIndex(id, task)
    // 失败时仅在缓存值仍为该 task 时清除，避免误删 LRU 淘汰后重新缓存的新条目
    task.catch(() => {
      if (this.tarIndexCache.get(id) === task) this.tarIndexCache.delete(id)
    })
    return task
  }

  private rememberIndex(id: string, task: Promise<Map<string, TarMemberEntry>>): void {
    this.tarIndexCache.set(id, task)
    while (this.tarIndexCache.size > MAX_INDEX_CACHE) {
      const first = this.tarIndexCache.keys().next().value
      if (!first) break
      this.tarIndexCache.delete(first)
    }
  }

  private async parseTarIndex(
    clipRoot: string,
    version: string,
    tarRelPath: string,
  ): Promise<Map<string, TarMemberEntry>> {
    const indexRelPath = tarRelPath.replace(/payload\.tar$/, 'index.parquet')
    if (indexRelPath === tarRelPath) {
      throw new Error(`hybrid TAR 路径必须以 payload.tar 结尾: ${tarRelPath}`)
    }

    const parquetPath = join(this.versionDir(clipRoot, version), indexRelPath)

    const started = performance.now()
    const buf = await readFile(parquetPath)
    const arrayBuffer = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)

    const index = await parseTarIndexBuffer(arrayBuffer)
    if (index.size === 0) {
      throw new Error(`index.parquet 不含有效 TAR 偏移: ${indexRelPath}`)
    }

    logger.debug(
      { index: indexRelPath, members: index.size, ms: Math.round(performance.now() - started) },
      '本地 TAR 索引已加载',
    )
    return index
  }
}

// ---------------------------------------------------------------------------
// 本地文件区间读取
// ---------------------------------------------------------------------------

/** 精确读取本地文件的 [start, start+size) 字节区间 */
async function readLocalRange(file: string, start: number, size: number): Promise<Buffer> {
  const handle = await open(file, 'r')
  try {
    const buf = Buffer.alloc(size)
    const { bytesRead } = await handle.read(buf, 0, size, start)
    if (bytesRead !== size) {
      throw new Error(`读取长度不匹配：期望 ${size}，实际 ${bytesRead} (${file})`)
    }
    return buf
  } finally {
    await handle.close()
  }
}