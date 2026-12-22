import { adcGet } from './http';

/** 芋道数据字典项（对齐主应用 DictDataVO） */
export interface DictDataVO {
  id?: number;
  label: string;
  value: string;
  dictType: string;
  /** 字典 tag 类型：default / primary / success / warning / danger / info */
  colorType?: string;
  status?: number;
}

/** 一次性拉取精简字典列表，前端按 dictType 分组使用 */
export const getSimpleDictDataList = () =>
  adcGet<DictDataVO[]>('/system/dict-data/simple-list');