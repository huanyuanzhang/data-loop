/**
 * pointCloudColorModes —— 着色模式标签映射 / 下拉选项（纯常量）
 *
 * <p>与 PointCloudDropdowns.tsx 分文件：react-refresh/only-export-components
 * （error 级）要求组件文件只导出组件（同 stripCameras.ts 范式）。
 *
 * @module components/pointCloudColorModes
 */

import { ColorModeEnum } from '../engine/types'

/** 着色模式中文标签映射 */
export const COLOR_MODE_LABEL: Record<ColorModeEnum, string> = {
  [ColorModeEnum.HEIGHT]: '高度着色',
  [ColorModeEnum.PURE]: '纯色',
  [ColorModeEnum.RGB]: 'RGB',
  [ColorModeEnum.VELOCITY]: '反射强度',
  [ColorModeEnum.INTENSITY]: '强度着色',
  [ColorModeEnum.WHITE]: '纯白着色',
}

/** header 着色下拉可选模式（高度 / 强度 / 纯白三项） */
export const COLOR_MODE_OPTIONS: ReadonlyArray<{ value: ColorModeEnum; label: string }> = [
  { value: ColorModeEnum.HEIGHT, label: '高度着色' },
  { value: ColorModeEnum.INTENSITY, label: '强度着色' },
  { value: ColorModeEnum.WHITE, label: '纯白着色' },
]