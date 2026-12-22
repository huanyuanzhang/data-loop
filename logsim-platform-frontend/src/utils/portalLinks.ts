/** 跳转到主应用（adc-portal-admin）页面的工具。 */

const PORTAL_DATASET_PATH = '/dataset';
const SCENARIO_LIBRARY_PATH = '/logsim/scenario/library';

type WujieRuntime = typeof globalThis & {
  __POWERED_BY_WUJIE__?: boolean;
  $wujie?: {
    props?: { embedded?: boolean; currentPath?: string };
    bus?: { $emit: (event: string, ...args: unknown[]) => void };
  };
};

/** 是否嵌入在主应用（Wujie 宿主）内运行。 */
export function isEmbeddedInPortal(): boolean {
  const runtime = globalThis as WujieRuntime;
  return Boolean(runtime.__POWERED_BY_WUJIE__ || runtime.$wujie?.props?.embedded);
}

/** 返回后回到的场景库门户路径（保持当前上下文，缺省回落固定路径）。 */
function resolveReturnPath(): string {
  return (globalThis as WujieRuntime).$wujie?.props?.currentPath || SCENARIO_LIBRARY_PATH;
}

/**
 * 跳转到主应用页面。
 * - 嵌入主应用时：通过 Wujie bus 通知主应用做 SPA 内跳转（避免改 window.parent 跨域/刷新问题）。
 * - 独立运行时：跳转到 VITE_PORTAL_BASE_URL 配置的主应用绝对地址。
 * 返回 false 表示无法跳转（独立运行且未配置主应用地址）。
 */
function navigateToPortal(portalPath: string, query: Record<string, string>): boolean {
  const wujieApp = (globalThis as WujieRuntime).$wujie;

  if (isEmbeddedInPortal() && wujieApp?.bus) {
    wujieApp.bus.$emit('micro:navigate', { path: portalPath, query });
    return true;
  }

  const base = (import.meta.env.VITE_PORTAL_BASE_URL as string | undefined)?.trim();
  if (!base) return false;
  window.location.href = `${base.replace(/\/+$/, '')}${portalPath}?${new URLSearchParams(query).toString()}`;
  return true;
}

/** 跳转到主应用「新建数据集」（预填用途=仿真，创建完成后返回场景库）。 */
export function navigateToPortalDatasetCreate(): boolean {
  return navigateToPortal(PORTAL_DATASET_PATH, {
    view: 'create',
    usageType: 'SIMULATION',
    returnPath: resolveReturnPath(),
  });
}

/** 跳转到主应用「数据集详情」（返回时回到场景库）。 */
export function navigateToPortalDatasetDetail(datasetId: number | string): boolean {
  return navigateToPortal(PORTAL_DATASET_PATH, {
    view: 'detail',
    id: String(datasetId),
    returnPath: resolveReturnPath(),
  });
}