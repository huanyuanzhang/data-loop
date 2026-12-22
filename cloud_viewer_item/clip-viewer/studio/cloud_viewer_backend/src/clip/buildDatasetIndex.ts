/**
 * 数据集索引构建（本地与 BOS 共用的纯逻辑）
 *
 * 将"authoritative 元数据"（manifest / calib / aligned index / profile）转换为
 * cloud_viewer 前端的 DatasetIndex。两种数据源只负责"如何把某相对路径的 JSON
 * 读出来"，其余构建逻辑完全一致，故抽取于此（DRY）。
 *
 * @module clip/buildDatasetIndex
 */

import { NotFoundError } from '../types/index.js'
import type { CameraInfo, DatasetIndex, LidarInfo } from '../types/index.js'
import { CAMERA_NAME_MAP, LIDAR_NAME_MAP, inferGroup, sensorNameToId } from './sensorRegistry.js'
import type { ProfilesResult } from './types.js'

type JsonObject = Record<string, unknown>

/** 读取 version 目录下某相对路径 JSON 的能力（本地 / BOS 各自注入） */
export type JsonReader = (relPath: string) => Promise<JsonObject | null>

/** 从 main_sensor_topic 提取通道名，如 //data_interface/sensor/front_long_lidar/pointcloud → front_long_lidar */
function channelFromTopic(topic: string): string {
  const parts = topic.split('/').filter(Boolean)
  const idx = parts.indexOf('sensor')
  return idx >= 0 && parts[idx + 1] ? parts[idx + 1] : topic
}

/** 从 clip_manifest.json 提取 profile 列表与 primary */
export function profilesFromManifest(manifest: JsonObject | null): ProfilesResult {
  const alignmentProfiles = (manifest?.alignment_profiles as JsonObject | undefined) ?? {}
  const primary = String(manifest?.primary_alignment_profile ?? '')

  const profiles = Object.entries(alignmentProfiles).map(([name, p]) => ({
    name,
    frameCount: Number((p as JsonObject)?.frame_count ?? 0),
    mainSensorChannel: channelFromTopic(String((p as JsonObject)?.main_sensor_topic ?? '')),
  }))

  return { profiles, primary }
}

/**
 * 构建完整数据集索引
 *
 * @param readJson 读取 version 目录下相对路径 JSON（不存在/失败返回 null）
 * @param version 版本目录名（用于 fallback clipNo）
 * @param profile 对齐 profile 名称
 * @param fixedCalib clipRoot 级标定修复文件（BOS `calibration_fix/calib.json`）；
 *   非 null 时直接作为标定使用（跳过版本自带标定），null 时按现有链条读版本目录
 */
export async function buildClipIndex(
  readJson: JsonReader,
  version: string,
  profile: string,
  fixedCalib: JsonObject | null = null,
): Promise<DatasetIndex> {
  const manifest = await readJson('clip_manifest.json')
  const alignmentProfiles = (manifest?.alignment_profiles as JsonObject | undefined) ?? {}

  // profile 目录：优先 manifest 声明的 relative_path；否则在 aligned/ 与 artifacts/aligned/ 下探测
  const declaredPath = String(
    (alignmentProfiles[profile] as JsonObject | undefined)?.relative_path ?? '',
  )
  const baseCandidates = declaredPath
    ? [declaredPath]
    : [`aligned/${profile}`, `artifacts/aligned/${profile}`]

  // 探测第一个存在 index.json 的对齐目录（aligned 与 artifacts/aligned 兜底）
  let profileRelPath = ''
  let alignedIndex: JsonObject | null = null
  for (const base of baseCandidates) {
    const idx = await readJson(`${base}/index.json`)
    if (idx) {
      profileRelPath = base
      alignedIndex = idx
      break
    }
  }

  if (!alignedIndex) {
    throw new NotFoundError(`对齐帧索引 (${baseCandidates.join(' 或 ')})`)
  }

  const [calib, profileJson] = await Promise.all([
    // fixedCalib（calibration_fix/calib.json）优先级最高：命中即整份使用，不再读版本目录标定
    fixedCalib != null
      ? Promise.resolve(fixedCalib)
      : readJson('calibration/calib.json').then((r) => r ?? readJson('calib/calib.json')),
    readJson(`${profileRelPath}/profile.json`),
  ])

  if (!profileJson) {
    throw new NotFoundError(`对齐 profile (${profileRelPath}/profile.json)`)
  }

  const rawFrames = (alignedIndex.frames as unknown[] | undefined) ?? []
  const channelsMeta = (profileJson?.channels as JsonObject | undefined) ?? {}

  const clipNo = String(manifest?.clip_no ?? version)

  // 1. 从 profile.json 的 channels 权威确定相机 / lidar 列表
  const cameras: CameraInfo[] = []
  const lidars: LidarInfo[] = []

  for (const [channelName, meta] of Object.entries(channelsMeta)) {
    const sensorKind = String((meta as JsonObject)?.sensor_kind ?? '')
    if (sensorKind === 'camera') {
      cameras.push(buildCameraInfo(channelName, calib))
    } else if (sensorKind === 'lidar') {
      lidars.push(buildLidarInfo(channelName, calib))
    }
    // topic（json）暂不处理（P0 决策：仅相机 + 点云）
  }

  // channel 名 → id 映射
  const channelToCameraId = new Map<string, string>()
  for (const cam of cameras) channelToCameraId.set(cam.sensorKey, cam.id)
  const channelToLidarId = new Map<string, string>()
  for (const lid of lidars) channelToLidarId.set(lid.sensorKey, lid.id)

  // 2. 转换所有帧
  const frames = rawFrames.map((rawFrame, index) => {
    const rf = rawFrame as JsonObject | undefined
    const channels = (rf?.channels as JsonObject | undefined) ?? {}
    const images: Record<string, string> = {}
    const pointClouds: Record<string, string> = {}

    for (const [channelName, ch] of Object.entries(channels)) {
      if (!ch || typeof ch !== 'object') continue
      const frameId = String((ch as JsonObject).frame_id ?? '')
      const path = String((ch as JsonObject).path ?? '')
      if (!frameId || !path.endsWith('.tar')) continue

      // 显式 member 句柄：tarRelPath#frameId
      // 扩展名由 readMemberBytes 在 index.parquet 里精确解析
      const ref = `${path}#${frameId}`

      const cameraId = channelToCameraId.get(channelName)
      if (cameraId) {
        images[cameraId] = ref
        continue
      }
      const lidarId = channelToLidarId.get(channelName)
      if (lidarId) {
        pointClouds[lidarId] = ref
      }
    }

    const ts = rf?.effective_timestamp_ns ?? null
    const timestamp =
      ts != null
        ? new Date(Number(ts) / 1e6).toISOString().replace('T', ' ').replace('Z', '')
        : String(index)

    return {
      index,
      timestamp,
      images,
      pointClouds,
      complete: true,
    }
  })

  return {
    dataset: clipNo,
    frameCount: frames.length,
    cameras,
    lidars,
    frames,
  }
}

function buildCameraInfo(channelName: string, calib: JsonObject | null): CameraInfo {
  const id = sensorNameToId(channelName)
  const cam = calib?.camera as JsonObject | undefined
  const intrinsics = (cam?.intrinsics as JsonObject | undefined)?.[channelName] as
    | JsonObject
    | undefined
  const extrinsics = (cam?.extrinsics as JsonObject | undefined)?.[channelName] as
    | JsonObject
    | undefined

  return {
    id,
    name: CAMERA_NAME_MAP[id] ?? id,
    dir: channelName,
    sensorKey: channelName,
    group: inferGroup(channelName),
    imageWidth: Number(intrinsics?.image_width ?? 0),
    imageHeight: Number(intrinsics?.image_height ?? 0),
    fx: Number(intrinsics?.fx ?? 0),
    fy: Number(intrinsics?.fy ?? 0),
    cx: Number(intrinsics?.cx ?? 0),
    cy: Number(intrinsics?.cy ?? 0),
    cameraModel: String(intrinsics?.camera_model ?? 'PINHOLE'),
    distortion: Array.isArray(intrinsics?.distortion)
      ? (intrinsics.distortion as unknown[]).map(Number)
      : [],
    rotation: {
      yaw: Number(extrinsics?.yaw ?? 0),
      pitch: Number(extrinsics?.pitch ?? 0),
      roll: Number(extrinsics?.roll ?? 0),
    },
    translation: {
      x: Number(extrinsics?.x ?? 0),
      y: Number(extrinsics?.y ?? 0),
      z: Number(extrinsics?.z ?? 0),
    },
  }
}

function buildLidarInfo(channelName: string, calib: JsonObject | null): LidarInfo {
  const id = sensorNameToId(channelName)
  const lidarCalib = (calib?.lidar as JsonObject | undefined) as JsonObject | undefined
  const extrinsics = lidarCalib?.extrinsics as JsonObject | undefined
  const lidarExtrinsics = extrinsics?.[channelName] as JsonObject | undefined

  return {
    id,
    name: LIDAR_NAME_MAP[id] ?? id,
    dir: channelName,
    sensorKey: channelName,
    rotation: {
      yaw: Number(lidarExtrinsics?.yaw ?? 0),
      pitch: Number(lidarExtrinsics?.pitch ?? 0),
      roll: Number(lidarExtrinsics?.roll ?? 0),
    },
    translation: {
      x: Number(lidarExtrinsics?.x ?? 0),
      y: Number(lidarExtrinsics?.y ?? 0),
      z: Number(lidarExtrinsics?.z ?? 0),
    },
  }
}