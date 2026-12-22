/**
 * label 数据源读取（I/O 层）
 *
 * 与 BosClipSource 并列，但 label 无 tar / parquet，成员寻址是「bos:/ 路径 → 全量 GET」。
 * 职责：
 *   - fetchClipRaw        直接 GET 前端传入的 raw URL（自带预签名），拿 clip_raw_data.json
 *   - fetchHardwareConfig 由 clip_raw_data.json 的 calibration 字段 + AK/SK 拉标定
 *   - readMember(s)       按 bos:/ 路径逐对象拉取成员字节
 *
 * 与 buildLabelIndex（纯逻辑）分离，I/O 与映射解耦。
 *
 * @module clip/labelSource
 */

import { bosFetch, parseBosUri } from '../bos/bosRange.js'
import { ValidationError } from '../types/index.js'
import type { DatasetIndex } from '../types/index.js'
import { buildLabelIndex } from './buildLabelIndex.js'
import { memberContentType } from './tarMember.js'
import type { MemberBytes, MemberBulkResult } from './types.js'

type JsonObject = Record<string, unknown>

/** 成员批量读取并发上限（全量 GET，避免瞬时多路 BOS 请求打满连接） */
const MEMBER_CONCURRENCY = 6

export class LabelSource {
  /** 直接 GET raw URL（预签名），返回 clip_raw_data.json 对象 */
  async fetchClipRaw(rawUrl: string): Promise<JsonObject> {
    if (!/^https?:\/\//i.test(rawUrl)) {
      throw new ValidationError('raw 必须是 http(s) 地址')
    }
    const res = await fetch(rawUrl)
    if (!res.ok) {
      throw new ValidationError(
        `clip_raw_data.json 拉取失败 (HTTP ${res.status})，请检查 raw 地址/签名是否有效`,
      )
    }
    return (await res.json()) as JsonObject
  }

  /** 读取完整数据集索引（raw → 标定 → DatasetIndex） */
  async readIndex(rawUrl: string): Promise<DatasetIndex> {
    const raw = await this.fetchClipRaw(rawUrl)
    const hwConfig = await this.fetchHardwareConfig(raw)
    return buildLabelIndex(raw, hwConfig)
  }

  /** 读取单个成员字节（bos:/ 路径 → 全量 GET） */
  async readMember(bosPath: string): Promise<MemberBytes> {
    const { bucket, key } = parseBosUri(bosPath)
    const res = await bosFetch(bucket, key)
    if (!res.ok) {
      throw new Error(`label 成员读取失败 (HTTP ${res.status}): ${bosPath}`)
    }
    const buf = Buffer.from(await res.arrayBuffer())
    return { buf, contentType: memberContentType(key) }
  }

  /** 批量读取成员（与入参同序，失败项为 null，受控并发） */
  async readMembers(bosPaths: string[]): Promise<MemberBulkResult> {
    const result: MemberBulkResult = new Array(bosPaths.length).fill(null)
    let cursor = 0
    const worker = async (): Promise<void> => {
      while (cursor < bosPaths.length) {
        const i = cursor++
        try {
          result[i] = await this.readMember(bosPaths[i])
        } catch {
          // 失败项保持 null，由上层按失败帧处理
        }
      }
    }
    await Promise.all(
      Array.from({ length: Math.min(MEMBER_CONCURRENCY, bosPaths.length) }, worker),
    )
    return result
  }

  /** 由 calibration 字段（bos:/ 路径）走 AK/SK 拉取 hardware_config.json */
  private async fetchHardwareConfig(raw: JsonObject): Promise<JsonObject> {
    const calibPath = String(raw.calibration ?? '')
    if (!calibPath) {
      throw new Error('clip_raw_data.json 缺少 calibration 字段')
    }
    const { bucket, key } = parseBosUri(calibPath)
    const res = await bosFetch(bucket, key)
    if (!res.ok) {
      throw new Error(`hardware_config.json 读取失败 (HTTP ${res.status})`)
    }
    return (await res.json()) as JsonObject
  }
}