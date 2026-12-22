/** 数据集相关字典类型（对齐主应用 DICT_TYPE.DATASET_*） */
export const DATASET_DICT_TYPES = {
  usageType: 'dataset_usage_type',
  type: 'dataset_type',
  sourceType: 'dataset_source_type',
  status: 'dataset_status',
} as const;

/** 芋道字典 colorType → antd Tag color */
const DICT_COLOR_MAP: Record<string, string> = {
  default: 'default',
  primary: 'blue',
  success: 'success',
  info: 'default',
  warning: 'warning',
  danger: 'error',
};

export function mapDictColor(colorType?: string): string {
  return colorType ? DICT_COLOR_MAP[colorType] ?? 'default' : 'default';
}