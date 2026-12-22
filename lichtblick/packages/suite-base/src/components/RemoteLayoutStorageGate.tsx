import React, { useEffect, useMemo, useRef } from "react";

import { DeepWayLayoutStorage } from "@lichtblick/suite-base/api/layouts/DeepWayLayoutStorage";
import { APP_CONFIG } from "@lichtblick/suite-base/constants/config";
import { useCurrentUser } from "@lichtblick/suite-base/context/CurrentUserContext";
import { useLayoutStorage } from "@lichtblick/suite-base/context/LayoutStorageContext";
import { RemoteLayoutStorageContext } from "@lichtblick/suite-base/context/RemoteLayoutStorageContext";

const REMOTE_NAMESPACE_PREFIX = "remote-";
const LOCAL_NAMESPACE = "local";

/**
 * 根据登录态决定是否启用远程布局存储：
 * - 已登录（有 currentUser） → 创建 DeepWayLayoutStorage 并注入 Context
 * - 未登录 → 纯本地存储，不做远程同步
 *
 * 退出登录时自动将远程空间中的布局迁回本地空间，避免布局"丢失"。
 */
export function RemoteLayoutStorageGate({
  children,
}: {
  children?: React.ReactNode;
}): React.JSX.Element {
  const { currentUser } = useCurrentUser();
  const layoutStorage = useLayoutStorage();
  const prevNamespaceRef = useRef<string | undefined>(undefined);

  const remoteLayoutStorage = useMemo(() => {
    if (currentUser?.id && APP_CONFIG.dataVisualApiUrl) {
      return new DeepWayLayoutStorage(currentUser.id);
    }
    return undefined;
  }, [currentUser?.id]);

  // 登录/退出时将旧 namespace 中的布局迁入统一的 "local" 空间
  // 解决之前按 userId 分 namespace 导致登录/退出时布局不可见的问题
  useEffect(() => {
    const ns = remoteLayoutStorage
      ? `${REMOTE_NAMESPACE_PREFIX}${remoteLayoutStorage.workspace}`
      : undefined;

    // 登录后：把该 userId 的旧远程空间数据迁到 local
    if (ns != undefined) {
      layoutStorage
        .importLayouts({ fromNamespace: ns, toNamespace: LOCAL_NAMESPACE })
        .catch(() => {});
    }

    // 退出登录：把之前远程空间的数据迁到 local
    const prevNs = prevNamespaceRef.current;
    if (prevNs != undefined && ns == undefined) {
      layoutStorage
        .importLayouts({ fromNamespace: prevNs, toNamespace: LOCAL_NAMESPACE })
        .catch(() => {});
    }

    prevNamespaceRef.current = ns;
  }, [remoteLayoutStorage, layoutStorage]);

  if (remoteLayoutStorage) {
    return (
      <RemoteLayoutStorageContext.Provider value={remoteLayoutStorage}>
        {children}
      </RemoteLayoutStorageContext.Provider>
    );
  }

  return <>{children}</>;
}