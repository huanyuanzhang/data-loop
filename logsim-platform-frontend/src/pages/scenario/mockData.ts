import type { DictDataVO } from '../../api/adc/dict';
import type { AdcUserVO } from '../../api/adc/user';
import type { PageResult } from '../../api/types';
import type { DatasetRecord } from '../../types/dataset';

/**
 * 临时 mock 开关。
 * true  = 使用本地假数据（字典 + 列表 + 创建人），用于接口联调前预览页面效果；
 * false = 走真实 adc 接口。
 */
export const USE_MOCK = false;

/** mock 字典数据（四类下拉 + 表格 Tag 展示共用） */
export const mockDictList: DictDataVO[] = [
  { label: '通用', value: 'GENERAL', dictType: 'dataset_usage_type', colorType: 'default' },
  { label: '送标', value: 'ANNOTATION', dictType: 'dataset_usage_type', colorType: 'warning' },
  { label: 'GT 数据集', value: 'GT', dictType: 'dataset_usage_type', colorType: 'primary' },
  { label: '训练', value: 'TRAINING', dictType: 'dataset_usage_type', colorType: 'success' },
  { label: '评测', value: 'EVALUATION', dictType: 'dataset_usage_type', colorType: 'info' },
  { label: '仿真', value: 'SIMULATION', dictType: 'dataset_usage_type', colorType: 'primary' },

  { label: 'Clip', value: 'CLIP', dictType: 'dataset_type', colorType: 'primary' },
  { label: '切片数据', value: 'SLICE_DATA', dictType: 'dataset_type', colorType: 'success' },

  { label: '挖掘任务', value: 'MINING', dictType: 'dataset_source_type', colorType: 'default' },
  { label: '人工圈选', value: 'MANUAL', dictType: 'dataset_source_type', colorType: 'default' },
  { label: '日常采集', value: 'COLLECTION', dictType: 'dataset_source_type', colorType: 'default' },
  { label: '数据导入', value: 'IMPORT', dictType: 'dataset_source_type', colorType: 'default' },
  { label: '系统衍生', value: 'DERIVED', dictType: 'dataset_source_type', colorType: 'default' },

  { label: '有效', value: 'ACTIVE', dictType: 'dataset_status', colorType: 'success' },
  { label: '锁定', value: 'LOCKED', dictType: 'dataset_status', colorType: 'warning' },
  { label: '归档', value: 'ARCHIVED', dictType: 'dataset_status', colorType: 'default' },
];

/** mock 创建人（用户 id + 昵称，供创建人下拉过滤与列表 creator 匹配） */
export const mockUsers: AdcUserVO[] = [
  { id: 1, username: 'zhangsan', nickname: '张三' },
  { id: 2, username: 'lisi', nickname: '李四' },
  { id: 3, username: 'wangwu', nickname: '王五' },
  { id: 4, username: 'zhaoliu', nickname: '赵六' },
  { id: 5, username: 'sunqi', nickname: '孙七' },
];

const MOCK_DATASETS: DatasetRecord[] = [
  {
    id: 1,
    datasetNo: 'DS-CLIP-SIM-20260918-0001',
    name: '城市路口仿真数据集 A',
    datasetType: 'CLIP',
    usageType: 'SIMULATION',
    sourceType: 'MINING',
    latestVersionNo: 'v3',
    latestVersionStatus: 'RELEASED',
    latestItemCount: 12840,
    latestVersionTime: '2026-09-18T10:00:00Z',
    status: 'ACTIVE',
    creator: '1',
    creatorName: '张三',
    createTime: '2026-09-01T02:00:00Z',
    updateTime: '2026-09-18T10:00:00Z',
  },
  {
    id: 2,
    datasetNo: 'DS-CLIP-SIM-20260920-0002',
    name: '高速匝道仿真数据集',
    datasetType: 'CLIP',
    usageType: 'SIMULATION',
    sourceType: 'MANUAL',
    latestVersionNo: 'v1',
    latestVersionStatus: 'RELEASED',
    latestItemCount: 3560,
    latestVersionTime: '2026-09-20T06:30:00Z',
    status: 'ACTIVE',
    creator: '2',
    creatorName: '李四',
    createTime: '2026-09-20T06:00:00Z',
    updateTime: '2026-09-20T06:30:00Z',
  },
  {
    id: 3,
    datasetNo: 'DS-SLICE-SIM-20260922-0003',
    name: '夜间雨雾切片仿真集',
    datasetType: 'SLICE_DATA',
    usageType: 'SIMULATION',
    sourceType: 'COLLECTION',
    latestVersionNo: 'v2',
    latestVersionStatus: 'RELEASED',
    latestItemCount: 8920,
    latestVersionTime: '2026-09-22T08:10:00Z',
    status: 'ACTIVE',
    creator: '3',
    creatorName: '王五',
    createTime: '2026-09-05T03:00:00Z',
    updateTime: '2026-09-22T08:10:00Z',
  },
  {
    id: 4,
    datasetNo: 'DS-CLIP-SIM-20260925-0004',
    name: '城市快速路仿真集 B',
    datasetType: 'CLIP',
    usageType: 'SIMULATION',
    sourceType: 'IMPORT',
    latestVersionNo: 'v4',
    latestVersionStatus: 'RELEASED',
    latestItemCount: 12800,
    latestVersionTime: '2026-09-25T11:20:00Z',
    status: 'LOCKED',
    creator: '1',
    creatorName: '张三',
    createTime: '2026-08-18T01:00:00Z',
    updateTime: '2026-09-25T11:20:00Z',
  },
  {
    id: 5,
    datasetNo: 'DS-SLICE-SIM-20260928-0005',
    name: '施工区绕行切片仿真',
    datasetType: 'SLICE_DATA',
    usageType: 'SIMULATION',
    sourceType: 'DERIVED',
    latestVersionNo: 'v1',
    latestVersionStatus: 'BUILDING',
    latestItemCount: 120,
    latestVersionTime: '2026-09-28T09:00:00Z',
    status: 'ACTIVE',
    creator: '4',
    creatorName: '赵六',
    createTime: '2026-09-28T08:00:00Z',
    updateTime: '2026-09-28T09:00:00Z',
  },
  {
    id: 6,
    datasetNo: 'DS-CLIP-SIM-20260902-0006',
    name: '环岛场景仿真历史集',
    datasetType: 'CLIP',
    usageType: 'SIMULATION',
    sourceType: 'MINING',
    latestVersionNo: 'v2',
    latestVersionStatus: 'DEPRECATED',
    latestItemCount: 5000,
    latestVersionTime: '2026-09-02T05:40:00Z',
    status: 'ARCHIVED',
    creator: '2',
    creatorName: '李四',
    createTime: '2026-07-10T02:00:00Z',
    updateTime: '2026-09-02T05:40:00Z',
  },
  {
    id: 7,
    datasetNo: 'DS-SLICE-SIM-20261001-0007',
    name: '收费站排队切片仿真',
    datasetType: 'SLICE_DATA',
    usageType: 'SIMULATION',
    sourceType: 'IMPORT',
    latestVersionNo: 'v1',
    latestVersionStatus: 'RELEASED',
    latestItemCount: 760,
    latestVersionTime: '2026-10-01T03:15:00Z',
    status: 'ACTIVE',
    creator: '5',
    creatorName: '孙七',
    createTime: '2026-10-01T02:00:00Z',
    updateTime: '2026-10-01T03:15:00Z',
  },
  {
    id: 8,
    datasetNo: 'DS-CLIP-SIM-20261003-0008',
    name: '隧道跟驰仿真数据集',
    datasetType: 'CLIP',
    usageType: 'SIMULATION',
    sourceType: 'COLLECTION',
    latestVersionNo: 'v2',
    latestVersionStatus: 'RELEASED',
    latestItemCount: 21000,
    latestVersionTime: '2026-10-03T07:50:00Z',
    status: 'ACTIVE',
    creator: '3',
    creatorName: '王五',
    createTime: '2026-08-25T04:00:00Z',
    updateTime: '2026-10-03T07:50:00Z',
  },
  {
    id: 9,
    datasetNo: 'DS-SLICE-SIM-20261005-0009',
    name: '无保护左转切片仿真',
    datasetType: 'SLICE_DATA',
    usageType: 'SIMULATION',
    sourceType: 'MINING',
    latestVersionNo: 'v3',
    latestVersionStatus: 'RELEASED',
    latestItemCount: 15000,
    latestVersionTime: '2026-10-05T10:30:00Z',
    status: 'LOCKED',
    creator: '1',
    creatorName: '张三',
    createTime: '2026-09-11T03:00:00Z',
    updateTime: '2026-10-05T10:30:00Z',
  },
  {
    id: 10,
    datasetNo: 'DS-CLIP-SIM-20261006-0010',
    name: '汇入主线仿真集',
    datasetType: 'CLIP',
    usageType: 'SIMULATION',
    sourceType: 'DERIVED',
    latestVersionNo: 'v1',
    latestVersionStatus: 'BUILDING',
    latestItemCount: 300,
    latestVersionTime: '2026-10-06T02:20:00Z',
    status: 'ACTIVE',
    creator: '4',
    creatorName: '赵六',
    createTime: '2026-10-06T02:00:00Z',
    updateTime: '2026-10-06T02:20:00Z',
  },
  {
    id: 11,
    datasetNo: 'DS-SLICE-SIM-20261007-0011',
    name: '公交专用道切片仿真',
    datasetType: 'SLICE_DATA',
    usageType: 'SIMULATION',
    sourceType: 'MANUAL',
    latestVersionNo: 'v2',
    latestVersionStatus: 'RELEASED',
    latestItemCount: 4300,
    latestVersionTime: '2026-10-07T06:45:00Z',
    status: 'ACTIVE',
    creator: '2',
    creatorName: '李四',
    createTime: '2026-09-15T01:00:00Z',
    updateTime: '2026-10-07T06:45:00Z',
  },
  {
    id: 12,
    datasetNo: 'DS-CLIP-SIM-20261008-0012',
    name: '学校周边仿真数据集',
    datasetType: 'CLIP',
    usageType: 'SIMULATION',
    sourceType: 'COLLECTION',
    latestVersionNo: 'v1',
    latestVersionStatus: 'RELEASED',
    latestItemCount: 980,
    latestVersionTime: '2026-10-08T09:00:00Z',
    status: 'ARCHIVED',
    creator: '5',
    creatorName: '孙七',
    createTime: '2026-09-20T05:00:00Z',
    updateTime: '2026-10-08T09:00:00Z',
  },
];

/** mock 分页查询：按筛选条件过滤后再分页，模拟后端行为 */
export function fetchMockDatasetPage(params: {
  page: number;
  pageSize: number;
  keyword?: string;
  datasetType?: string;
  sourceType?: string;
  status?: string;
  creator?: string;
}): Promise<PageResult<DatasetRecord>> {
  let list = MOCK_DATASETS.filter((d) => d.usageType === 'SIMULATION');

  const keyword = params.keyword?.trim().toLowerCase();
  if (keyword) {
    list = list.filter(
      (d) => d.name.toLowerCase().includes(keyword) || d.datasetNo.toLowerCase().includes(keyword),
    );
  }
  if (params.datasetType) list = list.filter((d) => d.datasetType === params.datasetType);
  if (params.sourceType) list = list.filter((d) => d.sourceType === params.sourceType);
  if (params.status) list = list.filter((d) => d.status === params.status);
  if (params.creator) list = list.filter((d) => String(d.creator) === String(params.creator));

  const total = list.length;
  const start = (params.page - 1) * params.pageSize;
  const records = list.slice(start, start + params.pageSize);

  return Promise.resolve({
    records,
    total,
    totalPages: total ? Math.ceil(total / params.pageSize) : 0,
    page: params.page,
    pageSize: params.pageSize,
  });
}