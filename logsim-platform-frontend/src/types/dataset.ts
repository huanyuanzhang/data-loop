/** 数据集类型：Clip（30s 标准化段） | SLICE_DATA（2min 事件切片） */
export type DatasetType = 'CLIP' | 'SLICE_DATA';

/** 数据集用途 */
export type DatasetUsageType =
  | 'GENERAL'
  | 'ANNOTATION'
  | 'GT'
  | 'TRAINING'
  | 'EVALUATION'
  | 'SIMULATION';

/** 数据集来源 */
export type DatasetSourceType = 'MINING' | 'MANUAL' | 'COLLECTION' | 'IMPORT' | 'DERIVED';

/** 数据集状态 */
export type DatasetStatus = 'ACTIVE' | 'LOCKED' | 'ARCHIVED';

/** 数据集领域模型（对应后端 DatasetRespVO，字段保持一致） */
export interface DatasetRecord {
  id: number;
  datasetNo: string;
  name: string;
  description?: string;
  datasetType?: DatasetType;
  usageType?: DatasetUsageType;
  sourceType?: DatasetSourceType;
  sourceRefId?: string;
  taskType?: string;
  latestVersionId?: number;
  latestVersionNo?: string;
  latestVersionStatus?: string;
  latestItemCount?: number;
  latestVersionTime?: string | number;
  status?: string;
  visibility?: string;
  creator?: string;
  creatorName?: string;
  createTime?: string | number;
  updateTime?: string | number;
}