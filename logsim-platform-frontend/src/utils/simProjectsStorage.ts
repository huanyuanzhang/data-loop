const LOCAL_USER_KEY = 'logsim.localUserId';

/** TODO: 接入用户体系后改为登录用户 ID */
export function currentUserId(): string {
  const runtime = globalThis as typeof globalThis & {
    $wujie?: { props?: { userId?: string; userName?: string } };
  };
  const fromHost = runtime.$wujie?.props?.userId || runtime.$wujie?.props?.userName;
  if (fromHost) return String(fromHost);
  const fromStorage = globalThis.localStorage?.getItem('USER_ID')
    || globalThis.localStorage?.getItem('userId');
  if (fromStorage) return fromStorage;
  let localId = globalThis.localStorage?.getItem(LOCAL_USER_KEY);
  if (!localId) {
    localId = `local-${Math.random().toString(36).slice(2, 10)}`;
    globalThis.localStorage?.setItem(LOCAL_USER_KEY, localId);
  }
  return localId;
}

export function currentUserLabel(): string {
  const runtime = globalThis as typeof globalThis & {
    $wujie?: { props?: { userId?: string; userName?: string } };
  };
  const fromHost = runtime.$wujie?.props?.userName || runtime.$wujie?.props?.userId;
  if (fromHost) return String(fromHost);
  return currentUserId();
}
