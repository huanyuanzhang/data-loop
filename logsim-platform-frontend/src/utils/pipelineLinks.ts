/** Build URL to pipeline-platform pages (designer / instances). */

const DEFAULT_PIPELINE_UI_BASE = 'https://adc-pipline-frontend.deepway-inc.com';
const DEFAULT_DESIGNER_PATH = '/designer';

/** Published pipeline id for sim result → 转可视化 (viz-convert-result). */
export const SIM_VIZ_PIPELINE_ID =
  (import.meta.env.VITE_SIM_VIZ_PIPELINE_ID as string | undefined)?.trim() ||
  'abb416b5-1dda-4a03-b1a5-343d12373a6e';

function pipelineUiBase(): string {
  const fromEnv = import.meta.env.VITE_PIPELINE_UI_BASE_URL as string | undefined;
  if (fromEnv && fromEnv.trim()) {
    return fromEnv.trim().replace(/\/$/, '');
  }
  return DEFAULT_PIPELINE_UI_BASE;
}

function designerPath(): string {
  const fromEnv = import.meta.env.VITE_PIPELINE_DESIGNER_PATH as string | undefined;
  if (fromEnv && fromEnv.trim()) {
    const p = fromEnv.trim();
    return p.startsWith('/') ? p : `/${p}`;
  }
  return DEFAULT_DESIGNER_PATH;
}

/** Pipeline designer list page, e.g. https://adc-pipline-frontend.deepway-inc.com/designer */
export function buildPipelineDesignerUrl(): string {
  return `${pipelineUiBase()}${designerPath()}`;
}

/**
 * Links to pipeline UI `/instances?instanceId=` (numeric) or `?instanceCode=` (non-numeric).
 * Returns null when id is missing.
 */
export function buildPipelineInstanceUrl(
  instanceId?: string | number | null,
): string | null {
  if (instanceId === null || instanceId === undefined) {
    return null;
  }
  const id = String(instanceId).trim();
  if (!id) {
    return null;
  }
  const base = pipelineUiBase();
  if (/^\d+$/.test(id)) {
    return `${base}/instances?instanceId=${encodeURIComponent(id)}`;
  }
  return `${base}/instances?instanceCode=${encodeURIComponent(id)}`;
}
