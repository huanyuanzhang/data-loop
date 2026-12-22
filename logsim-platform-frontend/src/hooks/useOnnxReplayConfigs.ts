import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchOnnxReplayConfigs } from '../api/onnxReplay';
import type { ReplayConfigConstant } from '../types/onnxReplay';

export function formatOnnxReplayConfigLabel(config: ReplayConfigConstant) {
  return `${config.name}（${config.configPath}）`;
}

/** Load managed config constants for model/task Select options. */
export function useOnnxReplayConfigs(enabledOnly = true) {
  const [configs, setConfigs] = useState<ReplayConfigConstant[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();

  const reload = useCallback(async () => {
    setLoading(true);
    setError(undefined);
    try {
      const next = await fetchOnnxReplayConfigs(enabledOnly);
      // Gateway / empty payloads can yield `data: null`; never pass that to `.map()`.
      setConfigs(Array.isArray(next) ? next : []);
    } catch (requestError) {
      setConfigs([]);
      setError(requestError instanceof Error ? requestError.message : '加载配置常量失败');
    } finally {
      setLoading(false);
    }
  }, [enabledOnly]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const options = useMemo(
    () =>
      (configs ?? []).map((item) => ({
        value: item.configPath,
        label: formatOnnxReplayConfigLabel(item),
      })),
    [configs],
  );

  return { configs, options, loading, error, reload };
}
