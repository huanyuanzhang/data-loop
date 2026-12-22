import { adcGet } from './http';
import type { AdcPageResult } from './types';

/** 用户精简信息（场景库「创建人」下拉用） */
export interface AdcUserVO {
  id: number;
  username: string;
  nickname: string;
}

/** 用户分页查询；status=0 表示启用用户，username 模糊搜索 */
export const getUserPage = (params: {
  pageNo: number;
  pageSize: number;
  username?: string;
  status?: number;
}) => adcGet<AdcPageResult<AdcUserVO>>('/system/user/page', { ...params });