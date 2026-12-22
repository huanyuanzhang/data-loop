/**
 * Topic 数据接口封装
 *
 * <p>封装与后端 topic 接口的通信：
 * <ul>
 *   <li>POST /admin-api/data/viz/clips/topics —— 列出 clip 所有 topic</li>
 *   <li>GET  /admin-api/data/viz/clips/topic-frame —— 按 frameId 读取单帧 payload_json</li>
 * </ul>
 *
 * <p>与 {@link ../api} 风格一致：fetchCommon 解包 CommonResult，二进制接口不走此函数。
 *
 * @module services/topicData/topicApi
 */

import type { TopicFrame, TopicInfo } from './types'

const API_BASE = `${import.meta.env.VITE_API_BASE ?? ''}/admin-api/data/viz`

/** 后端 CommonResult 包装结构（adc-data-management 统一响应） */
interface CommonResult<T> {
  code: number
  data: T
  msg: string
}

/** 统一 JSON 请求 + CommonResult 解包（与 services/api.fetchCommon 对齐） */
async function fetchCommon<T>(url: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(url, init)
  const body = (await resp.json().catch(() => ({}))) as Partial<CommonResult<T>>
  if (!resp.ok || body.code !== 0) {
    throw new Error(body.msg || `请求失败: ${resp.status}`)
  }
  return body.data as T
}

/**
 * 列出 clip 所有 topic（POST /admin-api/data/viz/clips/topics）
 *
 * <p>用于资源面板 Topic Tab 列表。channel 为相对 topics 目录的路径，
 * messageType 取自 parquet 首行 message_type（BOS 场景可能为 null）。
 */
export async function fetchTopicList(
  clipRoot: string,
  version: string,
  signal?: AbortSignal,
): Promise<TopicInfo[]> {
  return fetchCommon<TopicInfo[]>(`${API_BASE}/clips/topics`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clipRoot, version }),
    signal,
  })
}

/**
 * 按 frameId 读取单帧 topic 的 payload_json（GET /admin-api/data/viz/clips/topic-frame）
 *
 * <p>后端按 frame_id 列精确匹配；找不到时取最近邻行（lidar 时间戳最接近）。
 * topic 不存在或 parquet 为空时返回 null。
 *
 * @param clipRoot clip 根路径（本地绝对路径 或 bos:/bucket/key）
 * @param version 版本目录名
 * @param topicPath topic 通道路径，如 perception/em/obstacles
 * @param frameId 帧的 lidar 时间戳字符串
 * @param signal AbortSignal（用于取消请求，如切 clip / seek）
 */
export async function fetchTopicFrame<T = unknown>(
  clipRoot: string,
  version: string,
  topicPath: string,
  frameId: string,
  signal?: AbortSignal,
): Promise<TopicFrame<T> | null> {
  const params = new URLSearchParams({ clipRoot, version, topicPath, frameId })
  try {
    const result = await fetchCommon<TopicFrame<T> | null>(
      `${API_BASE}/clips/topic-frame?${params.toString()}`,
      { signal },
    )
    return result
  } catch (e) {
    throw e
  }
}

/** 批量 topic 帧请求项（与后端 TopicRef 对齐：topicPath + frameId 两段） */
export interface TopicFrameRef {
  topicPath: string
  frameId: string
}

/** 批量 topic 帧结果项（与后端 TopicFramesVO.TopicFrameItemVO 对齐） */
export interface TopicFramesResultItem {
  topicPath: string
  frame: TopicFrame<unknown> | null
}

/**
 * 批量按 frameId 读取多路 topic 帧（POST /admin-api/data/viz/clips/topic-frames）
 *
 * <p>一次请求拉取多路 topic × 多帧，把 topic 请求次数从 O(帧数×路数) 降到 O(1)，
 * 解决 strict-wait 严格同步播放时 topic 单条请求成为瓶颈的问题。
 * 返回顺序与 refs 同序，未命中的 ref 对应 frame 为 null。
 */
export async function fetchTopicFrames(
  clipRoot: string,
  version: string,
  refs: TopicFrameRef[],
  signal?: AbortSignal,
): Promise<TopicFramesResultItem[]> {
  try {
    const result = await fetchCommon<{ frames: TopicFramesResultItem[] }>(
      `${API_BASE}/clips/topic-frames`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clipRoot, version, refs }),
        signal,
      },
    )
    return result.frames ?? []
  } catch (e) {
    throw e
  }
}
