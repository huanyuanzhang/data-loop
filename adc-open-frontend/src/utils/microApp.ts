export interface WujieProps {
  embedded?: boolean;
  appKey?: string;
  token?: string;
  basePath?: string;
  currentPath?: string;
  currentFullPath?: string;
  innerPath?: string;
}

interface WujieRuntime {
  __POWERED_BY_WUJIE__?: boolean;
  $wujie?: {
    props?: WujieProps;
  };
}

const getRuntime = () => globalThis as typeof globalThis & WujieRuntime;

export function getWujieProps(): WujieProps {
  return getRuntime().$wujie?.props ?? {};
}

export function isWujieEmbedded(): boolean {
  const runtime = getRuntime();
  return Boolean(runtime.__POWERED_BY_WUJIE__ || getWujieProps().embedded);
}

const OPEN_PLATFORM_ADMIN_ROUTE_PREFIX = '/open-platform-admin';

function isOpenPlatformAdminPath(path?: string): boolean {
  if (!path) return false;
  const pathname = path.split(/[?#]/, 1)[0].replace(/\/$/, '') || '/';
  return (
    pathname === OPEN_PLATFORM_ADMIN_ROUTE_PREFIX ||
    pathname.startsWith(`${OPEN_PLATFORM_ADMIN_ROUTE_PREFIX}/`)
  );
}

/** 只让管理后台在 Wujie 中切换为无自身导航的嵌入布局。 */
export function shouldUseEmbeddedOpenPlatformAdminLayout(): boolean {
  if (!isWujieEmbedded()) return false;

  const props = getWujieProps();
  const embeddedPath = props.innerPath || props.currentPath;
  const browserPath =
    typeof window === 'undefined' ? undefined : window.location.pathname;

  return (
    isOpenPlatformAdminPath(embeddedPath) ||
    isOpenPlatformAdminPath(browserPath)
  );
}

export function getWujieAccessToken(): string | undefined {
  const propToken = getWujieProps().token?.trim();
  if (propToken) return propToken;

  if (typeof window === 'undefined') return undefined;

  return (
    window.localStorage.getItem('ACCESS_TOKEN') ||
    window.sessionStorage.getItem('ACCESS_TOKEN') ||
    undefined
  );
}
