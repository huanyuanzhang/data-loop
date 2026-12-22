interface TagMeta {
  label: string;
  color: string;
}

/** 用途展示：颜色与文案（对齐设计稿 USAGE_META） */
export const DATASET_USAGE_META: Record<string, TagMeta> = {
  GENERAL: { label: '通用', color: 'blue' },
  ANNOTATION: { label: '送标', color: 'orange' },
  GT: { label: 'GT 数据集', color: 'purple' },
  TRAINING: { label: '训练', color: 'green' },
  EVALUATION: { label: '评测', color: 'cyan' },
  SIMULATION: { label: '仿真', color: 'magenta' },
};

/** 数据集类型展示 */
export const DATASET_TYPE_META: Record<string, string> = {
  CLIP: 'Clip',
  SLICE_DATA: 'SLICE_DATA',
};

/** 来源展示 */
export const DATASET_SOURCE_META: Record<string, string> = {
  MINING: '挖掘任务',
  MANUAL: '人工圈选',
  COLLECTION: '日常采集',
  IMPORT: '数据导入',
  DERIVED: '系统衍生',
};

/** 数据集状态展示 */
export const DATASET_STATUS_META: Record<string, TagMeta> = {
  ACTIVE: { label: 'ACTIVE', color: 'green' },
  LOCKED: { label: 'LOCKED', color: 'orange' },
  ARCHIVED: { label: 'ARCHIVED', color: 'default' },
};

/** 最新版本状态展示 */
export const DATASET_VERSION_STATUS_META: Record<string, TagMeta> = {
  BUILDING: { label: 'BUILDING', color: 'blue' },
  RELEASED: { label: 'RELEASED', color: 'green' },
  DEPRECATED: { label: 'DEPRECATED', color: 'default' },
};