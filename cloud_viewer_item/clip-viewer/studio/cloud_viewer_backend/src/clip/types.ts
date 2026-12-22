/**
 * Clip 数据源类型与抽象接口
 *
 * 新数据源抽象（P1-P2）：统一"本地磁盘"与"BOS"两种存储，
 * 向上层（ClipController）提供同一套"逻辑数据集视图"。
 *
 * 数据组织结构（clip_standardization，本地与 BOS 一致）：
 *   clip_root/
 *   ├── calibration_fix/calib.json     → 标定修复文件（可选；存在时优先于版本自带标定，仅 BOS 链路探测）
 *   └── clip_standardization/
 *       ├── latest.json                → { version, path, clip_no }
 *       ├── fingerprints/              → 版本变更历史（忽略）
 *       └── <version>/                 → 如 20260830041328439
 *           ├── clip_manifest.json     → alignment_profiles / primary / frame_count
 *           ├── calibration/calib.json → camera.intrinsics/extrinsics + lidar.extrinsics
 *           └── aligned/<profile>/
 *               ├── index.json         → frames[].channels（对齐帧）
 *               └── profile.json       → channels[名].{kind, sensor_kind}
 *           └── parsed/
 *               ├── camera/<sensor>/{index.parquet, payload.tar}
 *               └── lidar/<sensor>/{index.parquet, payload.tar}
 *
 * @module clip/types
 */

import type { DatasetIndex } from '../types/index.js'

// ---------------------------------------------------------------------------
// 版本 / profile 元数据
// ---------------------------------------------------------------------------

/** clip_standardization 下的一个标准化版本 */
export interface VersionInfo {
  /** 版本目录名，如 20260830041328439 */
  name: string
  /** 相对 clip_root 的路径，如 clip_standardization/20260830041328439 */
  path: string
  /** 是否为 latest.json 记录的最新版本 */
  isLatest: boolean
}

/** 对齐 profile 摘要 */
export interface ProfileInfo {
  /** profile 名称，如 annotation_10hz / label_10hz */
  name: string
  /** 该 profile 的帧数 */
  frameCount: number
  /** 主传感器 channel（anchor 传感器） */
  mainSensorChannel: string
}

/** listProfiles 返回 */
export interface ProfilesResult {
  profiles: ProfileInfo[]
  /** primary profile 名称 */
  primary: string
}

// ---------------------------------------------------------------------------
// TAR 成员寻址
// ---------------------------------------------------------------------------

/** TAR 成员偏移信息（由 index.parquet 解析） */
export interface TarMemberEntry {
  /** 在 payload.tar 中的起始字节偏移 */
  start: number
  /** 成员字节长度 */
  size: number
  /** 精确逻辑路径，如 front_wide_camera/xxx.jpg */
  logicalPath: string
}

/** 成员字节读取结果 */
export interface MemberBytes {
  buf: Buffer
  contentType: string
}

/** 批量成员引用（tar + frame 两段，与前端 member 句柄拆分结果一致） */
export interface MemberRef {
  /** 相对 version 目录的 payload.tar 路径，如 parsed/camera/front_wide/payload.tar */
  tar: string
  /** 帧 id（= index.parquet 的 frame_id 列，与 aligned/index.json 的 channel.frame_id 对应） */
  frame: string
}

/** 批量成员读取结果（与 refs 同序，失败项为 null） */
export type MemberBulkResult = Array<MemberBytes | null>

// ---------------------------------------------------------------------------
// ClipSource 抽象接口
// ---------------------------------------------------------------------------

/**
 * Clip 数据源接口
 *
 * 两种实现：
 *   - LocalClipSource：clipRoot 为本地绝对路径
 *   - BosClipSource（P2）：clipRoot 为 bos:/bucket/key 形式
 *
 * 上层契约：
 *   - version 一律是版本目录名（不含 clip_standardization/ 前缀）
 *   - tarRelPath 是相对 version 目录的 payload.tar 路径
 *   - frameId 是 aligned/index.json 中 channel 的 frame_id
 *     （与 index.parquet 的 frame_id 列一一对应，用于精确寻址）
 */
export interface ClipSource {
  /** 数据源类型标识 */
  readonly kind: 'local' | 'bos'

  /** 列出 clip_standardization 下所有版本 */
  listVersions(clipRoot: string): Promise<VersionInfo[]>

  /** 列出某版本的对齐 profile，含 primary */
  listProfiles(clipRoot: string, version: string): Promise<ProfilesResult>

  /** 读取完整数据集索引（标定 + 对齐帧索引，member 引用为精确句柄） */
  readIndex(clipRoot: string, version: string, profile: string): Promise<DatasetIndex>

  /** 读取单个 TAR 成员字节（用 frame_id 精确查 offset 后读取） */
  readMemberBytes(
    clipRoot: string,
    version: string,
    tarRelPath: string,
    frameId: string,
  ): Promise<MemberBytes>

  /** 批量读取多个 TAR 成员字节（与 refs 同序，失败项为 null；BOS 实现分段归并，本地实现逐个读取） */
  readMembers(clipRoot: string, version: string, refs: MemberRef[]): Promise<MemberBulkResult>
}