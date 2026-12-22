/** 芋道 yudao 框架统一响应结构（adc 网关）：code === 0 表示成功。 */
export interface AdcCommonResult<T> {
  code: number;
  msg?: string;
  data: T;
}

/** 芋道 yudao 框架分页结构：list + total（与 LogSim 后端的 records + total 不同）。 */
export interface AdcPageResult<T> {
  list: T[];
  total: number;
}

/** 芋道分页参数：从 1 开始。 */
export interface AdcPageParam {
  pageNo: number;
  pageSize: number;
}