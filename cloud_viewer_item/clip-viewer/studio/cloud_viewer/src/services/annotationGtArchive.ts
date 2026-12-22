/**
 * GT 标注归档文件（BOS 时间戳文件）全量重建服务
 *
 * 主文件 `gt/fz_quick_label/fz_annotations.json` 是唯一事实来源：每次提交/修正/删除在主文件
 * 写回成功后，按其完整内容**全量重建**归档目录下的时间戳文件（幂等自愈）：
 *   - 命名：所有文件统一为 `{帧时间戳}.json`
 *   - 帧覆盖：漏检/修改区间 = 起始帧 + 结束帧 2 个文件；
 *     误检区间 = 区间内每一帧各 1 个文件（目标来自 topic 真实数据，逐帧可查）
 *   - 内容：同一帧的多条标注合并进同一文件的 objects 数组
 *   - 区间坐标：漏检/修改 起始帧取 (x0, y0, z0)、结束帧取 (x1, y1, z1)；
 *     误检区间每帧取 perception/em/obstacles topic 中该目标的真实坐标
 *     （某帧 topic 无该目标 → 跳过该帧并计入缺失告警，不阻断重建）
 *   - 孤儿清理：前端直连 DELETE 受桶 CORS 限制（不放行 DELETE），改由后端
 *     全权限凭证代办（POST /clips/archive/sync：LIST 现有文件 → 期望集外批量删除）
 *   - 无变化文件：内容与期望一致时跳过写入，降低请求量
 *
 * @module services/annotationGtArchive
 */

import type { AnnotationDraft } from '../types/annotation'
import { bosRequest, bosSyncArchive } from './annotationBosApi'
import { topicFrameCache, type EmObstacle, type EmObstaclesPayload } from './topicData'

/** 误检目标对应的 topic 通道（逐帧真实坐标来源） */
const FP_TOPIC_PATH = 'perception/em/obstacles'

/** 误检目标在某帧的真实坐标（来自 topic；z 已换算为框中心高度） */
interface FpFrameCoords {
  x: number
  y: number
  /** 框中心高度（payload position.z 为底面，+height/2），米 */
  zCenter: number
  l: number
  w: number
  h: number
  /** 朝向角（度） */
  hd: number
}

/** 归档目录（相对 allowedPrefix）；v1 为归档格式版本，规范扩展时新增 v2 等目录 */
export const GT_ARCHIVE_DIR = 'gt/fz_quick_label/v1/'

/** 归档文件格式版本（固定） */
const FILE_VERSION = '1.0.0'

/** 重建时文件写/删的并发上限（控制 BOS 请求风暴） */
const REBUILD_CONCURRENCY = 8

/** 帧时间戳查询函数（1-based 帧号 → 时间戳字符串；空 = 缺失） */
export type FrameTimestampOf = (frame1: number) => string

/**
 * 帧 topic 查询 id 查询函数（1-based 帧号 → frameId；空 = 缺失）。
 * 优先取索引中的标准化对齐行句柄（topics 通道 '路径#frameId' 的 frameId），
 * 缺失时兜底帧时间戳（后端最近邻匹配）。
 */
export type FrameTopicIdOf = (frame1: number) => string

/** 归档告警：跳过同步的帧（不阻断主流程，由调用方 toast 提示） */
export interface ArchiveWarnings {
  /** 帧时间戳缺失 → 无法命名归档文件 */
  missingTs: number[]
  /** 误检区间草稿的目标在该帧 topic 中不存在 → 跳过该帧 */
  missingFp: Array<{ gid: number; frames: number[] }>
}

interface GtObject {
  version: string
  /** 全局真值编号（GT-N） */
  gid: number
  /** 标注类型：miss（漏检）/ fp（误检）/ hd（修正） */
  type: AnnotationDraft['kind']
  /** 目标类别（类型下拉框选中项的 value，如 car；null = 未选类型） */
  class_name: string | null
  /** 子类型编码（类型下拉框选中项的 key，如 1=car）；与 class_name 平级，旧数据可能缺失 */
  sub_type?: number
  /** 点云 3D 框（通常 1 个） */
  objects_3d: [
    {
      version: string
      box: {
        /** 框中心，自车坐标系，米 */
        xyz_m: [number, number, number]
        /** 长宽高（L 沿车头朝向），米 */
        lwh_m: [number, number, number]
        /** 偏航/俯仰/横滚，度 */
        ypr_deg: [number, number, number]
      }
    },
  ]
}

interface GtArchiveFile {
  version: string
  /** 标注规范版本 = 版本下拉框选中的值（source.version） */
  annotation_version: string
  /** 本帧所有标注目标 */
  objects: GtObject[]
}

/**
 * 草稿涉及的帧（单帧 → [f0]）
 *
 * 区间语义分两类：
 *   - 误检（fp）：区间内每一帧（目标来自 topic 真实数据，逐帧可查）
 *   - 漏检 / 修改：仅起始帧 + 结束帧
 */
function framesOf(d: AnnotationDraft): number[] {
  if (d.single || d.f1 == null) return [d.f0]
  if (d.kind === 'fp') {
    const frames: number[] = []
    for (let f = d.f0; f <= d.f1; f++) frames.push(f)
    return frames
  }
  return [d.f0, d.f1]
}

/** 归档文件 key（相对 allowedPrefix）；帧时间戳缺失返回空串 */
function fileKeyOf(frame1: number, tsOf: FrameTimestampOf): string {
  const ts = tsOf(frame1)
  return ts ? `${GT_ARCHIVE_DIR}${ts}.json` : ''
}

/** 从某帧 payload 中按 id 查找误检目标 */
function findObstacle(payload: unknown, fpId: string): EmObstacle | null {
  const list = (payload as EmObstaclesPayload | undefined)?.em_obstacle
  if (!Array.isArray(list)) return null
  const idNum = Number(fpId)
  return list.find((o) => o.id === idNum || String(o.id) === fpId) ?? null
}

/**
 * 误检草稿在指定帧的真实坐标（perception/em/obstacles topic 按帧查询）
 *
 * 目标该帧不存在 / topic 无数据 → null（调用方跳过该帧并告警）。
 */
async function fpCoordsAtFrame(
  clipRoot: string,
  version: string,
  d: AnnotationDraft,
  frame1: number,
  frameTopicIdOf: FrameTopicIdOf,
): Promise<FpFrameCoords | null> {
  if (!d.fpId) return null
  const frameId = frameTopicIdOf(frame1)
  if (!frameId) return null
  const frame = await topicFrameCache.get<EmObstaclesPayload>(
    clipRoot, version, FP_TOPIC_PATH, frameId,
  )
  if (!frame) return null
  const obstacle = findObstacle(frame.payload, d.fpId)
  if (!obstacle) return null
  return {
    x: obstacle.position.x,
    y: obstacle.position.y,
    // payload position.z 为底面中心（对齐 EmObstaclesLayer 渲染语义），归档存框中心
    zCenter: obstacle.position.z + obstacle.height / 2,
    l: obstacle.length,
    w: obstacle.width,
    h: obstacle.height,
    hd: (obstacle.theta * 180) / Math.PI,
  }
}

/**
 * 草稿在指定帧的归档对象
 *
 * 漏检 / 修改：起始帧取 (x0, y0, z0)，结束帧取 (x1, y1, z1)；
 * 草稿 z 为底面离地高度，框中心需 +h/2。
 * 朝向：漏检区间起/止独立（起帧写 hd，止帧写 hdEnd，旧数据无 hdEnd 回退 hd）；
 * 其余类型统一写 hd。
 * 误检单帧：同样取起坐标（拾取时的快照）。
 */
function draftObjectAt(d: AnnotationDraft, frame1: number): GtObject {
  const atEnd = !d.single && d.f1 != null && frame1 === d.f1
  const x = (atEnd ? d.x1 ?? d.x0 : d.x0) ?? 0
  const y = (atEnd ? d.y1 ?? d.y0 : d.y0) ?? 0
  const zBottom = atEnd ? d.z1 : d.z0
  const hd = atEnd && d.kind === 'miss' ? (d.hdEnd ?? d.hd) : d.hd
  return {
    version: FILE_VERSION,
    gid: d.gid,
    type: d.kind,
    class_name: d.type,
    sub_type: d.subType,
    objects_3d: [
      {
        version: FILE_VERSION,
        box: {
          xyz_m: [x, y, zBottom + d.h / 2],
          lwh_m: [d.l, d.w, d.h],
          ypr_deg: [hd, 0, 0],
        },
      },
    ],
  }
}

/** 误检草稿在指定帧的归档对象（坐标来自 topic 真实数据） */
function fpObjectAt(d: AnnotationDraft, coords: FpFrameCoords): GtObject {
  return {
    version: FILE_VERSION,
    gid: d.gid,
    type: d.kind,
    class_name: d.type,
    sub_type: d.subType,
    objects_3d: [
      {
        version: FILE_VERSION,
        box: {
          xyz_m: [coords.x, coords.y, coords.zCenter],
          lwh_m: [coords.l, coords.w, coords.h],
          ypr_deg: [coords.hd, 0, 0],
        },
      },
    ],
  }
}

/** 读取归档文件（404 / 解析失败 = 空文件壳） */
async function loadArchiveFile(clipRoot: string, key: string): Promise<GtArchiveFile> {
  const resp = await bosRequest(clipRoot, 'GET', key)
  if (resp.status === 404) return { version: FILE_VERSION, annotation_version: '', objects: [] }
  if (!resp.ok) throw new Error(`读取归档文件失败: ${resp.status}`)
  try {
    const data = (await resp.json()) as GtArchiveFile
    return { ...data, objects: Array.isArray(data.objects) ? data.objects : [] }
  } catch {
    return { version: FILE_VERSION, annotation_version: '', objects: [] }
  }
}

/** 写入归档文件 */
async function writeArchiveFile(
  clipRoot: string,
  key: string,
  file: GtArchiveFile,
): Promise<void> {
  const resp = await bosRequest(clipRoot, 'PUT', key, JSON.stringify(file))
  if (!resp.ok) throw new Error(`写入归档文件失败: ${resp.status}`)
}

/** 并发池：按上限逐批执行（保持错误不中断其余任务，全部完成后聚合抛出） */
async function runPool<T>(
  items: T[],
  limit: number,
  run: (item: T) => Promise<void>,
): Promise<void> {
  const errors: string[] = []
  let next = 0
  const worker = async () => {
    for (;;) {
      const idx = next++
      if (idx >= items.length) return
      try {
        await run(items[idx])
      } catch (e) {
        errors.push(e instanceof Error ? e.message : String(e))
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  if (errors.length > 0) {
    throw new Error([...new Set(errors)].join('；'))
  }
}

/**
 * 归档全量重建（主文件写回成功后调用）
 *
 * 以主文件完整内容为事实来源，重建归档目录：
 *   1. 期望集：全部标注结果按帧规则展开（误检区间逐帧取 topic 真实坐标）
 *   2. 期望文件：内容一致跳过，不一致/不存在则写入（先写，保证新文件落盘后再做孤儿清理）
 *   3. 孤儿清理：把期望集交给后端代理接口（POST /clips/archive/sync），
 *      由后端 LIST 现有文件、取差集后批量物理删除（前端直连 DELETE 会被桶 CORS 预检拦截）
 *
 * @param allDrafts 主文件写回后的完整标注列表（含所有用户的结果）
 * @returns 跳过归档的帧告警（时间戳缺失 / 误检目标该帧缺失）
 */
export async function rebuildArchiveFromMain(
  clipRoot: string,
  allDrafts: AnnotationDraft[],
  annotationVersion: string,
  tsOf: FrameTimestampOf,
  frameTopicIdOf: FrameTopicIdOf,
): Promise<ArchiveWarnings> {
  const warnings: ArchiveWarnings = { missingTs: [], missingFp: [] }

  // ===== 1. 期望集：文件 key → 该帧全部标注对象 =====
  const desired = new Map<string, GtObject[]>()
  for (const d of allDrafts) {
    const isFpRange = d.kind === 'fp' && !d.single && d.f1 != null
    const fpMissFrames: number[] = []
    for (const f of framesOf(d)) {
      const key = fileKeyOf(f, tsOf)
      if (!key) {
        warnings.missingTs.push(f)
        continue
      }
      let obj: GtObject | null = null
      if (isFpRange) {
        const coords = await fpCoordsAtFrame(clipRoot, annotationVersion, d, f, frameTopicIdOf)
        if (coords) obj = fpObjectAt(d, coords)
        else fpMissFrames.push(f)
      } else {
        obj = draftObjectAt(d, f)
      }
      if (!obj) continue
      const list = desired.get(key) ?? []
      list.push(obj)
      desired.set(key, list)
    }
    if (fpMissFrames.length > 0) {
      warnings.missingFp.push({ gid: d.gid, frames: fpMissFrames })
    }
  }
  for (const objects of desired.values()) {
    objects.sort((a, b) => a.gid - b.gid)
  }
  warnings.missingTs = [...new Set(warnings.missingTs)].toSorted((a, b) => a - b)

  // ===== 2. 写入期望文件（先写后清：新文件落盘后再删孤儿，避免误删） =====
  const writeKeys = [...desired.keys()]
  await runPool(writeKeys, REBUILD_CONCURRENCY, async (key) => {
    const objects = desired.get(key)!
    // 内容 diff：现有文件 objects 一致则跳过写入（降低请求量）
    const existing = await loadArchiveFile(clipRoot, key)
    if (JSON.stringify(existing.objects) === JSON.stringify(objects)) return
    await writeArchiveFile(clipRoot, key, {
      version: FILE_VERSION,
      annotation_version: annotationVersion,
      objects,
    })
  })

  // ===== 3. 孤儿清理：期望集交给后端代理（LIST 现有文件 → 差集批量删除） =====
  await bosSyncArchive(clipRoot, GT_ARCHIVE_DIR, writeKeys)

  return warnings
}
