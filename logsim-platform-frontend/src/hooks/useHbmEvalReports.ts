import { useEffect, useRef, useState } from 'react';
import { fetchHbmCompareArtifacts } from '../api/hbmReplay';
import type { ReplayCase } from '../types/onnxReplay';
import {
  fetchNnEvalReport,
  findNnEvalJsonUri,
  type NnEvalReport,
} from '../utils/nnEvalReport';

export type EvalReportEntry =
  | { status: 'loading' }
  | { status: 'ready'; report: NnEvalReport }
  | { status: 'error'; message: string };

function reportKey(replayCase: ReplayCase) {
  return `${replayCase.id}:${replayCase.evalMetricsUri ?? ''}:${replayCase.evalPipelineInstanceId ?? ''}`;
}

export function useHbmEvalReports(cases: ReplayCase[]) {
  const [entries, setEntries] = useState<Record<string, EvalReportEntry>>({});
  const loadedKeys = useRef(new Set<string>());
  const casesRef = useRef(cases);
  casesRef.current = cases;

  const signature = cases
    .filter((item) => item.evalStatus === 'SUCCEEDED')
    .map(reportKey)
    .join('|');

  useEffect(() => {
    const targets = casesRef.current.filter((item) => item.evalStatus === 'SUCCEEDED');
    const wanted = new Set(targets.map((item) => item.id));
    setEntries((current) => {
      const next: Record<string, EvalReportEntry> = {};
      for (const [id, entry] of Object.entries(current)) {
        if (wanted.has(id)) {
          next[id] = entry;
        }
      }
      return next;
    });
    for (const key of [...loadedKeys.current]) {
      if (!wanted.has(key.split(':')[0] ?? '')) {
        loadedKeys.current.delete(key);
      }
    }

    const pending = targets.filter((item) => !loadedKeys.current.has(reportKey(item)));
    if (pending.length === 0) {
      return;
    }

    let cancelled = false;
    setEntries((current) => {
      const next = { ...current };
      for (const item of pending) {
        next[item.id] = { status: 'loading' };
      }
      return next;
    });

    void Promise.all(
      pending.map(async (item) => {
        const key = reportKey(item);
        try {
          const view = await fetchHbmCompareArtifacts(item.id);
          const jsonUri = findNnEvalJsonUri(view);
          if (!jsonUri) {
            throw new Error('评测已成功，但未找到 nn_eval.json');
          }
          const report = await fetchNnEvalReport(jsonUri);
          if (cancelled) return;
          loadedKeys.current.add(key);
          setEntries((current) => ({ ...current, [item.id]: { status: 'ready', report } }));
        } catch (requestError) {
          if (cancelled) return;
          loadedKeys.current.add(key);
          setEntries((current) => ({
            ...current,
            [item.id]: {
              status: 'error',
              message: requestError instanceof Error ? requestError.message : '加载评测报告失败',
            },
          }));
        }
      }),
    );

    return () => {
      cancelled = true;
    };
  }, [signature]);

  return entries;
}
