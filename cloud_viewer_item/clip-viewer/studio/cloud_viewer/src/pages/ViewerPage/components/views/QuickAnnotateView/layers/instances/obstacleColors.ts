/**
 * 障碍物配色（em-v2 两级分类）
 *
 * <p>移植自 lichtblick `objectTaxonomy.ts` 的 em-v2 分支 + `colors.ts` EM_TYPE_COLORS：
 * <ol>
 *   <li>优先按 {@code sub_type} 归入视觉大类（VisualCategory）</li>
 *   <li>sub_type=0（UNKNOWN）或无匹配 → 按 {@code type} 兜底归类</li>
 *   <li>大类 → EM_TYPE_COLORS 颜色</li>
 * </ol>
 *
 * <h3>为什么不能只按 type 一级映射</h3>
 * <p>真实数据（2026-10 实测采样）为 em-v2 编码：
 * {@code type=1}=VEHICLE（非 legacy 的 UNKNOWN_MOVABLE）、
 * {@code type=3}=BARRIER（非 legacy 的 PEDESTRIAN）。
 * 且同一 type 下 sub_type 语义差异大（货车/轿车/锥桶），
 * 只按 type 映射会导致大量障碍物同色。
 *
 * @see /Users/deepway/workshop/gitcode/lichtblick/packages/suite-base/src/messageConverters/objectTaxonomy.ts
 * @module QuickAnnotateView/layers/instances/obstacleColors
 */

/** 视觉大类（对齐 lichtblick VisualCategory 中 EM_TYPE_COLORS 覆盖的分支） */
type VisualCategory =
  | 'UNKNOWN'
  | 'UNKNOWN_MOVABLE'
  | 'UNKNOWN_UNMOVABLE'
  | 'PEDESTRIAN'
  | 'BICYCLE'
  | 'VEHICLE'
  | 'TRAFFICCONE'

/**
 * 大类 → 颜色（对齐 lichtblick colors.ts EM_TYPE_COLORS L153-L162，0-255 → 0xRRGGBB）
 */
const CATEGORY_COLORS: Record<VisualCategory, number> = {
  UNKNOWN: 0xa020f0, // #a020f0
  UNKNOWN_MOVABLE: 0xda70d6, // #da70d6
  UNKNOWN_UNMOVABLE: 0xff00ff, // #ff00ff
  PEDESTRIAN: 0xffea00, // #ffea00
  BICYCLE: 0x00dceb, // #00dceb
  VEHICLE: 0x00ff3c, // #00ff3c
  TRAFFICCONE: 0xe1601c, // #e1601c
}

/**
 * em-v2 type → 大类（对齐 lichtblick objectTaxonomy.ts emV2TypeCategory L252-L280）
 */
function emV2TypeCategory(type: number): VisualCategory {
  switch (type) {
    case 1:
      return 'VEHICLE'
    case 2:
      return 'BICYCLE'
    case 5:
      return 'PEDESTRIAN'
    case 6:
    case 17:
      return 'UNKNOWN_MOVABLE'
    case 3:
    case 4:
    case 7:
    case 8:
    case 9:
    case 10:
    case 11:
    case 12:
    case 13:
    case 14:
    case 15:
    case 16:
    case 18:
      return 'UNKNOWN_UNMOVABLE'
    default:
      return 'UNKNOWN'
  }
}

/**
 * em-v2 sub_type → 大类（对齐 lichtblick objectTaxonomy.ts emV2SubTypeCategory L282-L329）
 *
 * <p>sub_type=0 或无匹配时回退 type 兜底，与 lichtblick 行为一致。
 */
function emV2SubTypeCategory(subType: number, fallbackType: number): VisualCategory {
  switch (subType) {
    case 0:
      return emV2TypeCategory(fallbackType)
    case 1:
    case 2:
    case 3:
    case 4:
    case 5:
    case 6:
    case 7:
    case 8:
    case 20:
    case 23:
      return 'VEHICLE'
    case 9:
    case 10:
      return 'BICYCLE'
    case 11:
    case 16:
    case 18:
      return 'TRAFFICCONE'
    case 19:
      return 'PEDESTRIAN'
    case 21:
    case 22:
      return 'UNKNOWN_MOVABLE'
    case 12:
    case 13:
    case 14:
    case 15:
    case 17:
    case 24:
    case 25:
    case 26:
    case 27:
    case 28:
    case 29:
    case 30:
    case 31:
    case 32:
    case 33:
    case 34:
      return 'UNKNOWN_UNMOVABLE'
    default:
      return emV2TypeCategory(fallbackType)
  }
}

/**
 * sub_type → 颜色覆盖表（定稿色板，2026-11-09 用户确认 v2）。
 *
 * <p>7 个大类色无法区分同一大类内的不同 sub_type，导致「按类别展示不同颜色」
 * 的要求无法满足。本表为每个 sub_type 指定独立颜色，{@link getObstacleColor}
 * 优先查表，未命中（如 sub_type=0 / 未收录编码）回退大类逻辑。
 *
 * <h3>设计原则（v2）</h3>
 * <p>真实数据中 92.7% 的目标是车辆（car 45% / freight_hauler 32% / trailer 16%），
 * v1 车辆全用绿色系（色相差仅 ~16°）+ 填充 alpha=0.2 冲淡，人眼无法区分。
 * v2 改为**跨色相独立配色**：任意两个常见类型的色相间隔 ≥60°，
 * 半透明填充下一眼可辨。稀有类型间允许同色系（不同时出现）。
 */
const SUB_TYPE_COLOR_OVERRIDES: Record<number, number> = {
  // 车辆（跨色相：绿/黄/橙/紫/蓝/灰/青/红）
  1: 0x00ff3c, // car —— 亮绿
  2: 0xffb300, // light_truck —— 琥珀
  3: 0xffa02e, // tow_truck —— 橙
  4: 0xb366ff, // trailer —— 紫
  5: 0x1e90ff, // freight_hauler —— 蓝
  6: 0x9e9e9e, // engineering_truck —— 灰
  7: 0x00e5ff, // bus —— 青
  8: 0xff3b30, // fire_engine —— 红
  20: 0x55efc4, // cart —— 薄荷绿
  23: 0xd7dde2, // NONSTANDARD_VEHICLE —— 浅灰
  // 自行车（与车辆色相拉开）
  9: 0x00dceb, // motorcycle —— 青蓝
  10: 0xff6ec7, // tricycle —— 粉（当前数据占比 7%，需从绿色车辆中跳出）
  // 锥桶（橙红系，保留原视觉语义）
  11: 0xe1601c, // traffic_cone
  12: 0xff8c42, // water_barrier
  13: 0xd35400, // crash_barrel
  14: 0xffb84d, // stone_bollard
  15: 0xf39c12, // lane_divider_post
  16: 0xff7f27,
  18: 0xff9955,
  // 行人
  19: 0xffea00, // pedestrian —— 黄
}

/**
 * 障碍物颜色：sub_type 覆盖表优先 → sub_type 大类 → type 兜底
 */
export function getObstacleColor(type: number, subType: number): number {
  const override = SUB_TYPE_COLOR_OVERRIDES[subType]
  if (override !== undefined) return override
  const category = emV2SubTypeCategory(subType, type)
  return CATEGORY_COLORS[category]
}
