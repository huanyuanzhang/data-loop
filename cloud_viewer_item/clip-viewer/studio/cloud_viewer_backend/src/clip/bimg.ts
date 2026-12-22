/**
 * BIMG 批量图片二进制打包（前后端契约镜像）
 *
 * 格式（大端）：
 *   [4B magic "BIMG" = 0x42494d47]
 *   [4B frameCount]
 *   [frameCount × 4B length]   # length=0 表示该帧失败
 *   [frameCount × bytes]       # 各帧字节按序排列
 *
 * 前端 services/api.ts 中的 fetchMembers 按相同布局解析，
 * 改格式时必须同步两端。
 *
 * @module clip/bimg
 */

/** BIMG 批量图片响应的 magic header（"BIMG"） */
export const BIMG_MAGIC = 0x42494d47

/**
 * 将多帧字节打包为 BIMG 二进制
 *
 * @param frames 按序的帧字节数组，null 表示失败帧（对应 length=0）
 */
export function packBimg(frames: Array<Buffer | null>): Buffer {
  const manifestSize = 8 + frames.length * 4
  const bodySize = frames.reduce((s, f) => s + (f?.length ?? 0), 0)
  const out = Buffer.allocUnsafe(manifestSize + bodySize)

  let offset = 0
  out.writeUInt32BE(BIMG_MAGIC, offset)
  offset += 4
  out.writeUInt32BE(frames.length, offset)
  offset += 4

  // 先写所有 length 占位
  for (const f of frames) {
    out.writeUInt32BE(f?.length ?? 0, offset)
    offset += 4
  }
  // 再写各帧实际字节
  for (const f of frames) {
    if (f) {
      f.copy(out, offset)
      offset += f.length
    }
  }
  return out
}