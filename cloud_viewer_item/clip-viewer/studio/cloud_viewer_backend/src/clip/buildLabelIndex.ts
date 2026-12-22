/**
 * label 数据源 → DatasetIndex（纯逻辑，与 buildClipIndex 并列）
 *
 * label 结构与标准化 clip 完全不同：
 *   - 无版本 / profile / index.parquet / payload.tar
 *   - clip_raw_data.json 的 frames 为「传感器名 → bos:/ 路径」的扁平结构
 *   - 标定来自 hardware_config.json 的 camParam / lidarParam 扁平数组
 *
 * 本模块只做「两个 JSON 对象 → DatasetIndex」的映射，不含任何 I/O。
 * 读取 raw / 标定的能力由 LabelSource 注入（与 buildClipIndex 的 JsonReader 同思路）。
 *
 * @module clip/buildLabelIndex
 */

import type { CameraInfo, DatasetIndex, LidarInfo } from '../types/index.js'
import { CAMERA_NAME_MAP, LIDAR_NAME_MAP, inferGroup, sensorNameToId } from './sensorRegistry.js'

type JsonObject = Record<string, unknown>

/** 帧内的元信息保留字段（非传感器通道） */
const FRAME_META_KEYS = new Set(['frame_index', 'timestamp', 'complete'])

/** 判定是否为「对齐」lidar（排除 *_real 原始点云） */
function isAlignedLidar(name: string): boolean {
  return name.endsWith('_lidar') && !name.endsWith('_real')
}

/** 从 clip_addr 提取 clip 名作为 dataset 标识 */
function datasetFromClipAddr(clipAddr: string, fallback: string): string {
  const segments = clipAddr.replace(/\/+$/, '').split('/').filter(Boolean)
  return segments[segments.length - 1] ?? fallback
}

/**
 * 构建 label 数据集的 DatasetIndex
 *
 * @param raw      clip_raw_data.json 已解析对象
 * @param hwConfig hardware_config.json 已解析对象
 */
export function buildLabelIndex(raw: JsonObject, hwConfig: JsonObject): DatasetIndex {
  const camParams = (hwConfig.camParam as unknown[] | undefined) ?? []
  const lidarParams = (hwConfig.lidarParam as unknown[] | undefined) ?? []
  const rawFrames = (raw.frames as unknown[] | undefined) ?? []

  // 帧里实际采集的传感器名（以首帧为准，clip 内各帧传感器集合一致）
  const firstFrame = (rawFrames[0] as JsonObject | undefined) ?? {}
  const collectedNames = new Set<string>()
  for (const key of Object.keys(firstFrame)) {
    if (!FRAME_META_KEYS.has(key)) collectedNames.add(key)
  }

  // 相机 / 雷达：按标定数组顺序，仅纳入帧里实际采集的那些
  const cameras: CameraInfo[] = []
  const lidars: LidarInfo[] = []
  for (const p of camParams) {
    const name = String((p as JsonObject).name ?? '')
    if (name.endsWith('_camera') && collectedNames.has(name)) {
      cameras.push(buildLabelCameraInfo(name, p as JsonObject))
    }
  }
  for (const p of lidarParams) {
    const name = String((p as JsonObject).name ?? '')
    if (isAlignedLidar(name) && collectedNames.has(name)) {
      lidars.push(buildLabelLidarInfo(name, p as JsonObject))
    }
  }

  // 传感器名 → viewer id 映射（帧里以传感器名为 key）
  const camIdByName = new Map(cameras.map((c) => [c.sensorKey, c.id]))
  const lidarIdByName = new Map(lidars.map((l) => [l.sensorKey, l.id]))

  const frames = rawFrames.map((rawFrame, i) => {
    const rf = rawFrame as JsonObject
    const images: Record<string, string> = {}
    const pointClouds: Record<string, string> = {}

    for (const [name, value] of Object.entries(rf)) {
      if (FRAME_META_KEYS.has(name)) continue
      const ref = String(value ?? '')
      if (!ref) continue
      const camId = camIdByName.get(name)
      if (camId) {
        images[camId] = ref
        continue
      }
      const lidarId = lidarIdByName.get(name)
      if (lidarId) pointClouds[lidarId] = ref
    }

    const ts = rf.timestamp as JsonObject | undefined
    const sec = Number(ts?.sec ?? 0)
    const nsec = Number(ts?.nanosec ?? 0)
    const timestamp = new Date(sec * 1000 + nsec / 1e6)
      .toISOString()
      .replace('T', ' ')
      .replace('Z', '')

    return {
      index: Number(rf.frame_index ?? i),
      timestamp,
      images,
      pointClouds,
      complete: rf.complete !== false,
    }
  })

  const fallbackName = String(
    (raw.business_info as JsonObject | undefined)?.project_code ?? 'label-clip',
  )

  return {
    dataset: datasetFromClipAddr(String(raw.clip_addr ?? ''), fallbackName),
    frameCount: frames.length,
    cameras,
    lidars,
    frames,
  }
}

function buildLabelCameraInfo(name: string, p: JsonObject): CameraInfo {
  const id = sensorNameToId(name)
  const rotation = (p.rotation as JsonObject | undefined) ?? {}
  const translation = (p.translation as JsonObject | undefined) ?? {}
  return {
    id,
    name: CAMERA_NAME_MAP[id] ?? id,
    dir: name,
    sensorKey: name,
    group: inferGroup(name),
    imageWidth: Number(p.imageWidth ?? 0),
    imageHeight: Number(p.imageHeight ?? 0),
    fx: Number(p.fx ?? 0),
    fy: Number(p.fy ?? 0),
    cx: Number(p.cx ?? 0),
    cy: Number(p.cy ?? 0),
    cameraModel: String(p.cameraModel ?? 'PINHOLE'),
    distortion: Array.isArray(p.distortion) ? (p.distortion as unknown[]).map(Number) : [],
    rotation: {
      yaw: Number(rotation.yaw ?? 0),
      pitch: Number(rotation.pitch ?? 0),
      roll: Number(rotation.roll ?? 0),
    },
    translation: {
      x: Number(translation.x ?? 0),
      y: Number(translation.y ?? 0),
      z: Number(translation.z ?? 0),
    },
  }
}

function buildLabelLidarInfo(name: string, p: JsonObject): LidarInfo {
  const id = sensorNameToId(name)
  const rotation = (p.rotation as JsonObject | undefined) ?? {}
  const translation = (p.translation as JsonObject | undefined) ?? {}
  return {
    id,
    name: LIDAR_NAME_MAP[id] ?? id,
    dir: name,
    sensorKey: name,
    rotation: {
      yaw: Number(rotation.yaw ?? 0),
      pitch: Number(rotation.pitch ?? 0),
      roll: Number(rotation.roll ?? 0),
    },
    translation: {
      x: Number(translation.x ?? 0),
      y: Number(translation.y ?? 0),
      z: Number(translation.z ?? 0),
    },
  }
}