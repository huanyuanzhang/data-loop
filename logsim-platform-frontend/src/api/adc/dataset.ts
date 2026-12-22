import { adcPost } from './http';
import type { AdcPageResult } from './types';
import type { PageResult } from '../types';
import type {
  DatasetRecord,
  DatasetSourceType,
  DatasetType,
  DatasetUsageType,
} from '../../types/dataset';

/** 场景库形态固定只查询「仿真」用途的数据集 */
const SCENE_USAGE: DatasetUsageType = 'SIMULATION';

/** 场景库列表页筛选条件 */
export interface DatasetPageParams {
  page: number;
  pageSize: number;
  /** 关键字：名称 / dataset_no 任一模糊匹配 */
  keyword?: string;
  datasetType?: DatasetType | '';
  sourceType?: DatasetSourceType | '';
  status?: string | '';
  /** 创建人（后端按 creator 精确匹配） */
  creator?: string;
}

function emptyToUndefined(value?: string) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * 分页查询数据集（场景库形态：usageType 固定 SIMULATION）。
 * 入参把前端 page/pageSize 转后端 pageNo/pageSize；出参把 { list, total } 转 PageResult { records, total }，
 * 从而复用现有 usePageQuery。
 */
export async function fetchDatasetPage(
  params: DatasetPageParams,
): Promise<PageResult<DatasetRecord>> {
  const result = await adcPost<AdcPageResult<DatasetRecord>>('/data/dataset/page', {
    pageNo: params.page,
    pageSize: params.pageSize,
    keyword: emptyToUndefined(params.keyword),
    datasetType: emptyToUndefined(params.datasetType),
    sourceType: emptyToUndefined(params.sourceType),
    status: emptyToUndefined(params.status),
    creator: emptyToUndefined(params.creator),
    usageType: SCENE_USAGE,
  });

  const records = result.list ?? [];
  return {
    records,
    total: result.total ?? 0,
    totalPages: result.total ? Math.ceil(result.total / params.pageSize) : 0,
    page: params.page,
    pageSize: params.pageSize,
  };
}