export interface ApiResponse<T> {
  success: boolean;
  code: string;
  message: string;
  data: T;
  timestamp?: string;
  requestId?: string;
}

export interface PageResult<T> {
  records: T[];
  total: number;
  totalPages: number;
  page: number;
  pageSize: number;
}
