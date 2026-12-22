/**
 * 感知输出数据服务
 *
 * 从 clip 内部的 topic 数据获取感知目标 track，供 useAnnotation 的 fp/hd 拾取使用。
 *
 * 真实数据已通过 EmObstaclesLayer 直接渲染到 scene（参考 layers/instances/EmObstaclesLayer.ts）；
 * 本接口仅用于 fp/hd 标注拾取模式（点击网格命中感知框），后续应改为从 topic frameData 派生
 * PerceptionTrack 列表，或直接由 EmObstaclesLayer 在点击时做 raycaster 命中检测。
 *
 * @module services/perceptionApi
 */

import type { PerceptionTrack } from '../types/annotation'
import type { DataSource } from '../types'

/**
 * 获取感知目标 track 列表
 *
 * 当前返回空数组（demo 数据已移除）。真实数据应从 EmObstaclesLayer 的 frameData 派生：
 *   - 监听 EmObstaclesLayer.updateFrame 拿到的 em_obstacle[] payload
 *   - 转换为 PerceptionTrack 结构（id/f0/f1/x/y/l/w/hd/type）
 *   - 拼装跨帧 track（同一 id 在多帧的轨迹）
 *
 * @param _source 数据源
 * @param _frameIndex 可选帧索引（按帧查询时传入）
 */
export async function fetchPerceptionTracks(
  _source: DataSource | null,
  _frameIndex?: number,
): Promise<PerceptionTrack[]> {
  return []
}
