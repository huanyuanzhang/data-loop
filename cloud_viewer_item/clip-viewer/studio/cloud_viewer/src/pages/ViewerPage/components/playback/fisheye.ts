/**
 * fisheye - 鱼眼刻度尺的纯函数和常量
 */

/* ==================== 布局常量 ==================== */

/** 播放按钮区域宽度（按钮32 + 左右padding各16 = 64） */
export const PLAY_BUTTON_AREA = 64
/** 大刻度最小间距（像素） */
export const MAJOR_TICK_MIN_GAP_PX = 40
/** 鱼眼半径（像素） */
export const FISHEYE_RADIUS_PX = 50
/** 鱼眼中心最大放大倍数 */
export const FISHEYE_MAX_MULTIPLIER = 6

/* ==================== 刻度尺寸 ==================== */

/** 小刻度默认高度 */
export const MINOR_HEIGHT_DEFAULT = 4
/** 小刻度鱼眼中心高度 */
export const MINOR_HEIGHT_MAX = 12
/** 大刻度默认高度 */
export const MAJOR_HEIGHT_DEFAULT = 12
/** 大刻度鱼眼中心高度 */
export const MAJOR_HEIGHT_MAX = 18
/** 大刻度默认宽度 */
export const MAJOR_WIDTH_DEFAULT = 2
/** 大刻度鱼眼中心宽度 */
export const MAJOR_WIDTH_MAX = 3
/** 小刻度默认宽度 */
export const MINOR_WIDTH_DEFAULT = 1
/** 小刻度鱼眼中心宽度 */
export const MINOR_WIDTH_MAX = 2

/* ==================== UI 常量 ==================== */

/** Tooltip 宽度（估算） */
export const TOOLTIP_WIDTH_ESTIMATE = 60

/**
 * 计算大刻度间隔（每 N 帧一个大刻度）
 */
export function calcMajorInterval(width: number, totalFrames: number): number {
  if (width <= 0 || totalFrames <= 0) return 8
  const pxPerFrame = width / totalFrames
  return Math.max(1, Math.ceil(MAJOR_TICK_MIN_GAP_PX / pxPerFrame))
}

/**
 * 大刻度对齐锚点：以 anchor 为基准，按 direction 方向每 interval 帧一个大刻度。
 *
 * 该抽象把「渲染方向」与「大刻度对齐」解耦，是单段 / 双段扩展的根基：
 *   - 单段从头均匀：{ anchor: 0, direction: 'forward' }（frame % interval === 0）
 *   - 双段左半（末尾对齐）：{ anchor: midFrame, direction: 'backward' }
 *   - 双段右半（开头对齐）：{ anchor: rightStartFrame, direction: 'forward' }
 */
export interface MajorAnchor {
  anchor: number
  direction: 'backward' | 'forward'
}

/**
 * 判断某帧是否为大刻度
 * - direction='forward'：从 anchor 向后每 interval 帧
 * - direction='backward'：从 anchor 向前每 interval 帧
 */
export function isMajor(frame: number, anchor: MajorAnchor, interval: number): boolean {
  if (interval <= 0) return false
  return anchor.direction === 'backward'
    ? (anchor.anchor - frame) % interval === 0
    : (frame - anchor.anchor) % interval === 0
}

/** 鱼眼放大倍数（高斯曲线） */
export function fisheyeMultiplier(distFrames: number, radiusFrames: number): number {
  if (radiusFrames <= 0 || distFrames >= radiusFrames) return 1
  const sigma = radiusFrames / 3
  const g = Math.exp(-(distFrames * distFrames) / (2 * sigma * sigma))
  return 1 + (FISHEYE_MAX_MULTIPLIER - 1) * g
}

/** smoothstep 插值 */
export function smoothstep(t: number): number {
  return t * t * (3 - 2 * t)
}

/** 刻度高度 */
export function tickHeight(distFrames: number, radiusFrames: number, isMajorTick: boolean): number {
  const base = isMajorTick ? MAJOR_HEIGHT_DEFAULT : MINOR_HEIGHT_DEFAULT
  const max = isMajorTick ? MAJOR_HEIGHT_MAX : MINOR_HEIGHT_MAX
  if (radiusFrames <= 0 || distFrames >= radiusFrames) return base
  return base + (max - base) * smoothstep(1 - distFrames / radiusFrames)
}

/** 刻度宽度 */
export function tickWidth(distFrames: number, radiusFrames: number, isMajorTick: boolean): number {
  const base = isMajorTick ? MAJOR_WIDTH_DEFAULT : MINOR_WIDTH_DEFAULT
  const max = isMajorTick ? MAJOR_WIDTH_MAX : MINOR_WIDTH_MAX
  if (radiusFrames <= 0 || distFrames >= radiusFrames) return base
  return base + (max - base) * smoothstep(1 - distFrames / radiusFrames)
}

/** 刻度透明度 */
export function tickAlpha(distFrames: number, radiusFrames: number, isMajorTick: boolean): number {
  const base = isMajorTick ? 0.85 : 0.35
  if (radiusFrames <= 0 || distFrames >= radiusFrames) return base
  return base + (1 - base) * smoothstep(1 - distFrames / radiusFrames)
}
