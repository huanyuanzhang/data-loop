import { useCallback, useEffect, useRef, useState } from 'react';
import type { PageResult } from '../api/types';

export type ReloadOptions = {
  /** When true, do not flip the table into a full loading spinner. */
  quiet?: boolean;
};

export function usePageQuery<T>(
  loader: (page: number, pageSize: number) => Promise<PageResult<T>>,
  deps: unknown[] = [],
) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [total, setTotal] = useState(0);
  const [records, setRecords] = useState<T[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latestRequestRef = useRef(0);

  const reload = useCallback(async (options?: ReloadOptions) => {
    const requestId = ++latestRequestRef.current;
    const quiet = Boolean(options?.quiet);
    if (!quiet) {
      setLoading(true);
    }
    setError(null);
    try {
      const result = await loader(page, pageSize);
      // Drop stale responses when a newer reload already started.
      if (requestId !== latestRequestRef.current) {
        return;
      }
      setRecords(Array.isArray(result?.records) ? result.records : []);
      setTotal(result?.total ?? 0);
    } catch (e) {
      if (requestId !== latestRequestRef.current) {
        return;
      }
      setError(e instanceof Error ? e.message : '加载失败');
      setRecords([]);
    } finally {
      if (requestId === latestRequestRef.current) {
        setLoading(false);
      }
    }
  }, [loader, page, pageSize, ...deps]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return {
    page,
    pageSize,
    total,
    records,
    loading,
    error,
    setPage,
    setPageSize,
    reload,
  };
}
