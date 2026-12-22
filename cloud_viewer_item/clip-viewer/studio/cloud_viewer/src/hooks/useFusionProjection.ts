/**
 * useFusionProjection - 点云投影计算（LiDAR → Camera）
 *
 * 职责：
 *   1. 当投影开启且非播放时，加载「当前帧选中 lidar 的 PCD」并解码为
 *      positions / intensity / rgb（Float32Array）
 *   2. 多路 lidar 直接拼点合并（PCD 已在车辆坐标系，无需 lidar 外参变换）
 *   3. 对每个目标相机调用 projectAndColorize，产出 Map<cameraId, ProjectionResult>
 *   4. 防抖 600ms，与 useCurrentFrames 保持同步；切换数据源/帧/相机时作废在途任务
 *   5. 缓存最近一次解码合并点云：切换着色模式时跳过重新下载/解码，仅重投影
 *
 * @module hooks/useFusionProjection
 */

import { useEffect, useRef, useState } from 'react'
import type { CameraInfo, DataSource, DatasetIndex, LidarInfo } from '../types'
import { BOS_DIRECT_MEMBERS, buildMemberUrlBySource } from '../services/api'
import { fetchMemberBufferDirect, isBosClipRoot } from '../services/bosDirect'
import { fetchLabelBufferDirect } from '../services/labelDirect'
import { PCDLoader, type PCDParseResult } from '../engine/PCDLoader'
import {
  projectAndColorize,
  TMP_STRIDE,
  type PointColorMode,
  type ProjectionResult,
} from '../utils/projection'
import type { ColorStats } from '../utils/colorize'


/** 投影计算防抖时长（ms），与 useCurrentFrames 一致以保证图片与投影点对齐 */
const UPDATE_DEBOUNCE_MS = 600

interface UseFusionProjectionOptions {
  source: DataSource | null
  datasetIndex: DatasetIndex | null
  currentFrameIndex: number
  /** 选中的 lidar ID 集合 */
  lidarIds: ReadonlySet<string>
  /** 需要投影叠加的目标相机列表 */
  cameras: CameraInfo[]
  /** 是否开启（由父级计算：投影开关 && 非播放） */
  enabled: boolean
  /** 着色模式 */
  colorMode: PointColorMode
}

interface PointCloudData {
  positions: Float32Array
  intensities: Float32Array | null
  rgbs: Float32Array | null
}

/** 拉取并解码单路 PCD 为浮点数组（复用 engine/PCDLoader 的解析逻辑；signal 用于切帧中止下载） */
async function fetchAndDecodePcd(
  source: DataSource,
  handle: string,
  signal?: AbortSignal,
): Promise<PointCloudData> {
  let buffer: ArrayBuffer | null
  if (source.kind === 'label') {
    // label 直连：签名 → 整对象 GET 拿字节（禁止回退 Java 代理）
    buffer = await fetchLabelBufferDirect(handle, signal)
    if (!buffer) throw new Error('点云加载失败: 直连获取失败')
  } else if (BOS_DIRECT_MEMBERS && isBosClipRoot(source.clipRoot)) {
    // BOS 直连：签名 → Range GET 拿字节（Java 不经手点云字节流）
    buffer = await fetchMemberBufferDirect(source.clipRoot, source.version, handle, signal)
    if (!buffer) throw new Error('点云加载失败: 成员不存在')
  } else {
    const url = buildMemberUrlBySource(source, handle)
    const resp = await fetch(url, { signal })
    if (!resp.ok) throw new Error(`点云加载失败: ${resp.status}`)
    buffer = await resp.arrayBuffer()
  }
  const result: PCDParseResult = new PCDLoader().parse(buffer, '')
  return {
    positions: Float32Array.from(result.position),
    intensities: result.intensity.length > 0 ? Float32Array.from(result.intensity) : null,
    rgbs: result.color.length > 0 ? Float32Array.from(result.color) : null,
  }
}

/**
 * 由合并点云计算全局着色范围（与 3D 引擎归一化口径一致）
 *   - height: 全部点 z 的 min/max（合并包围盒）
 *   - intensity: 全部点 min/max；全等时 max = min + 1，避免归一化除零
 *   - depth: 深度相对相机而言，投影时保留逐相机统计，此处仅占位
 */
function computeGlobalStats(data: PointCloudData): ColorStats {
  const { positions, intensities } = data
  let heightMin = Infinity
  let heightMax = -Infinity
  for (let i = 2; i < positions.length; i += 3) {
    const z = positions[i]
    if (z < heightMin) heightMin = z
    if (z > heightMax) heightMax = z
  }
  let intensityMin = 0
  let intensityMax = 0
  if (intensities && intensities.length > 0) {
    intensityMin = Infinity
    intensityMax = -Infinity
    for (let i = 0; i < intensities.length; i++) {
      const v = intensities[i]
      if (v < intensityMin) intensityMin = v
      if (v > intensityMax) intensityMax = v
    }
    if (intensityMax <= intensityMin) intensityMax = intensityMin + 1
  }
  return {
    depthRange: [0, 0],
    heightRange: heightMin <= heightMax ? [heightMin, heightMax] : [0, 0],
    intensityRange: [intensityMin, intensityMax],
  }
}

export function useFusionProjection({
  source,
  datasetIndex,
  currentFrameIndex,
  lidarIds,
  cameras,
  enabled,
  colorMode,
}: UseFusionProjectionOptions): Map<string, ProjectionResult> {
  const [projections, setProjections] = useState<Map<string, ProjectionResult>>(new Map())
  const timerRef = useRef<number | null>(null)
  const generationRef = useRef(0)
  /** 最近一次解码合并点云缓存（仅 1 条）：key 命中时跳过下载/解码，仅重投影 */
  const decodeCacheRef = useRef<{ key: string; data: PointCloudData } | null>(null)
  /** 投影临时缓冲（跨相机复用，避免每相机巨量分配）；关闭投影时释放 */
  const scratchRef = useRef<Float64Array | null>(null)

  useEffect(() => {
    generationRef.current += 1
    const generation = generationRef.current

    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }

    // 空态统一 return 相同引用，避免无意义的 setState 触发重渲染
    const clearIfNeeded = () =>
      setProjections((prev) => (prev.size > 0 ? new Map() : prev))

    // 输入变化即清空旧投影：避免 seek / 切相机 / 切 lidar 时短暂显示上一帧的错位投影
    clearIfNeeded()


    // 关闭 / 无数据 / 播放中（enabled 已含 !isPlaying）→ 清空后直接返回
    if (!enabled || !source || !datasetIndex) {
      scratchRef.current = null // 释放投影临时缓冲，避免常驻内存
      return
    }

    const frame = datasetIndex.frames[currentFrameIndex]
    if (!frame) {
      return
    }

    // 收集选中 lidar 的成员句柄与 LidarInfo
    const handles: string[] = []
    const lidarInfos: LidarInfo[] = []
    for (const id of Array.from(lidarIds).sort()) {
      const ref = frame.pointClouds[id]
      const info = datasetIndex.lidars.find((l) => l.id === id)
      if (!ref || !info) continue
      handles.push(ref)
      lidarInfos.push(info)
    }

    if (handles.length === 0 || cameras.length === 0) {
      return
    }

    let cancelled = false
    const controller = new AbortController()
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      void (async () => {
        // 1. 逐路解码点云（缓存命中跳过下载/解码：切换着色模式仅重投影）
        const sourceKey =
          source.kind === 'clip' ? `${source.clipRoot}|${source.version}` : source.rawUrl
        const cacheKey = `${sourceKey}|${currentFrameIndex}|${handles.join(',')}`
        let merged: PointCloudData
        const cached = decodeCacheRef.current
        if (cached && cached.key === cacheKey) {
          merged = cached.data
        } else {
          // 并行下载 N 路（Promise.all 保持入参顺序）；切帧由 controller.abort() 中止在途请求
          let loaded: PointCloudData[]
          try {
            loaded = await Promise.all(
              handles.map((h) => fetchAndDecodePcd(source, h, controller.signal)),
            )
          } catch (err) {
            if (!cancelled && generationRef.current === generation) {
              console.warn('[useFusionProjection] 点云加载失败:', err)
            }
            return
          }
          if (cancelled || generationRef.current !== generation) return

          // 2. 合并多路点云（PCD 已在车辆坐标系，直接拼点；属性仅在全部具备时合并）
          let totalPoints = 0
          for (const d of loaded) totalPoints += d.positions.length / 3
          const positions = new Float32Array(totalPoints * 3)
          const allIntensity = loaded.every((d) => d.intensities !== null)
          const allRgb = loaded.every((d) => d.rgbs !== null)
          const intensities = allIntensity ? new Float32Array(totalPoints) : null
          const rgbs = allRgb ? new Float32Array(totalPoints * 3) : null

          let pOff = 0
          let iOff = 0
          let rOff = 0
          for (const d of loaded) {
            const n = d.positions.length / 3
            positions.set(d.positions, pOff)
            pOff += d.positions.length
            if (intensities && d.intensities) {
              intensities.set(d.intensities, iOff)
              iOff += n
            }
            if (rgbs && d.rgbs) {
              rgbs.set(d.rgbs, rOff)
              rOff += n * 3
            }
          }

          merged = { positions, intensities, rgbs }
          decodeCacheRef.current = { key: cacheKey, data: merged }
        }

        // 3. 全局着色范围（与 3D 点云归一化范围一致）
        const globalStats = computeGlobalStats(merged)

        // 4. scratch 复用：按合并点数分配一次，各相机共享（尺寸不足时 projectAndColorize 内部兜底）
        const need = (merged.positions.length / 3) * TMP_STRIDE
        if (!scratchRef.current || scratchRef.current.length < need) {
          scratchRef.current = new Float64Array(need)
        }
        const scratch = scratchRef.current

        // 5. 逐相机投影 + 着色（串行复用同一 scratch）
        const result = new Map<string, ProjectionResult>()
        const lidar = lidarInfos[0]
        for (const camera of cameras) {
          result.set(
            camera.id,
            projectAndColorize({
              positions: merged.positions,
              intensities: merged.intensities,
              rgbs: merged.rgbs,
              lidar,
              camera,
              colorMode,
              globalStats,
              scratch,
            }),
          )
        }

        if (cancelled || generationRef.current !== generation) return
        setProjections(result)
      })()
    }, UPDATE_DEBOUNCE_MS)

    return () => {
      cancelled = true
      controller.abort() // 中止在途下载，避免旧帧字节继续占用带宽
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }
  }, [source, datasetIndex, currentFrameIndex, lidarIds, cameras, enabled, colorMode])

  return projections
}