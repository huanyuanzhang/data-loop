import type { PageResult } from '../api/types';

export function emptyPageResult<T>(page: number, pageSize: number): PageResult<T> {
  return { records: [], total: 0, page, pageSize, totalPages: 0 };
}
