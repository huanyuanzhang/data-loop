import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { APP_CONFIG } from "@lichtblick/suite-base/constants/config";
import CurrentUserContext, { User } from "@lichtblick/suite-base/context/CurrentUserContext";
import { getAccessToken, removeToken, setToken } from "@lichtblick/suite-base/utils/auth";

// ── 门户 API 响应类型 ─────────────────────────────────────

interface PortalUserInfo {
  permissions?: string[];
  roles?: string[];
  user?: {
    id: number;
    avatar?: string;
    nickname?: string;
    deptId?: number;
  };
  menus?: unknown[];
}

interface SocialLoginResult {
  accessToken: string;
  refreshToken: string;
  userId: number;
  userType: number;
  clientId: string;
  expiresTime: number;
}

// ── API 调用 ──────────────────────────────────────────────

/** 统一登录令牌 → 门户令牌（与 adc-portal-admin 的 OpenLoginCallback 一致） */
async function exchangeUnifiedToken(unifiedToken: string): Promise<SocialLoginResult | undefined> {
  const baseUrl = APP_CONFIG.dataVisualApiUrl ?? "";
  if (!baseUrl) return undefined;

  try {
    const res = await fetch(`${baseUrl}/admin-api/system/auth/social-login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "50",
        code: unifiedToken,
        state: "open-login",
      }),
      credentials: "omit",
    });

    if (!res.ok) return undefined;
    const json = await res.json();
    return (json.data ?? json) as SocialLoginResult;
  } catch {
    return undefined;
  }
}

/** 获取门户用户信息 */
async function fetchPortalUserInfo(accessToken: string): Promise<PortalUserInfo | undefined> {
  const baseUrl = APP_CONFIG.dataVisualApiUrl ?? "";
  if (!baseUrl) return undefined;

  try {
    const res = await fetch(`${baseUrl}/admin-api/system/auth/get-permission-info`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      credentials: "omit",
    });

    if (!res.ok) return undefined;
    const json = await res.json();
    return (json.data ?? json) as PortalUserInfo;
  } catch {
    return undefined;
  }
}

/** 门户退出登录 */
async function callPortalLogout(accessToken: string): Promise<void> {
  const baseUrl = APP_CONFIG.dataVisualApiUrl ?? "";
  if (!baseUrl) return;

  try {
    await fetch(`${baseUrl}/admin-api/system/auth/logout`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      credentials: "omit",
    });
  } catch {
    // 忽略退出错误
  }
}

// ── 类型映射 ──────────────────────────────────────────────

function buildUserFromPortal(info: PortalUserInfo): User {
  const portalUser = info.user;
  return {
    id: String(portalUser?.id ?? ""),
    email: "",
    avatarImageUrl: portalUser?.avatar ?? null,
    orgId: String(portalUser?.deptId ?? ""),
    orgDisplayName: portalUser?.nickname ?? null,
    orgSlug: "",
    orgPaid: null,
    org: {
      id: String(portalUser?.deptId ?? ""),
      slug: "",
      displayName: portalUser?.nickname ?? "",
      isEnterprise: false,
      allowsUploads: false,
      supportsEdgeSites: false,
    },
  };
}

// ── 工具函数 ──────────────────────────────────────────────

/** 清除 URL 中的指定查询参数 */
function cleanUrlParams(keys: string[]): void {
  const url = new URL(window.location.href);
  for (const key of keys) {
    url.searchParams.delete(key);
  }
  window.history.replaceState({}, "", url.toString());
}

// ── Provider 组件 ─────────────────────────────────────────

/** DeepWayAuthProvider 组件
 *
 * 认证方式与门户工程 (adc-portal-admin) 保持一致：
 * - Token 存储在 localStorage (ACCESS_TOKEN / REFRESH_TOKEN)
 * - 登录：跳转到门户登录页
 * - 退出：调用门户退出接口 → 清除 token → 跳转到门户登录页
 * - 统一登录回调：URL 中的 dw-open-token → 换取门户令牌
 */
export function DeepWayAuthProvider({
  children,
}: {
  children?: React.ReactNode;
}): React.JSX.Element {
  const [accessToken, setAccessToken] = useState<string | null>(() => getAccessToken());
  const [currentUser, setCurrentUser] = useState<User | undefined>(undefined);
  const lastFetchedTokenRef = useRef<string | undefined>(undefined);
  const tokenHandledRef = useRef(false); // 防止 React Strict Mode 重复执行

  // 应用启动时处理登录回调 token
  // 支持两种来源：
  //   1. dw-open-token → 统一登录令牌 → 调用 social-login 换取门户令牌
  //   2. accessToken → 门户直接登录后回跳携带的 token
  useEffect(() => {
    if (tokenHandledRef.current) return; // 防止 React Strict Mode 重复执行
    tokenHandledRef.current = true;

    const params = new URLSearchParams(window.location.search);
    const unifiedToken = params.get("dw-open-token");
    const urlAccessToken = params.get("accessToken");
    const urlRefreshToken = params.get("refreshToken");

    // 来源 1：统一登录回调
    if (unifiedToken) {
      // 立即从 URL 中移除 token，防止重复消费
      cleanUrlParams(["dw-open-token"]);
      exchangeUnifiedToken(unifiedToken).then((result) => {
        if (result?.accessToken) {
          setToken(result.accessToken, result.refreshToken);
          setAccessToken(result.accessToken);
        }
      });
      return;
    }

    // 来源 2：门户登录后回跳携带 token
    if (urlAccessToken) {
      // 立即清理 URL，防止重复处理
      cleanUrlParams(["accessToken", "refreshToken"]);
      setToken(urlAccessToken, urlRefreshToken ?? undefined);
      setAccessToken(urlAccessToken);
    }
  }, []);

  // 当 token 变化时，调用门户用户信息 API
  useEffect(() => {
    if (!accessToken) {
      setCurrentUser(undefined);
      lastFetchedTokenRef.current = undefined;
      return;
    }

    if (accessToken === lastFetchedTokenRef.current) return;
    lastFetchedTokenRef.current = accessToken;

    let cancelled = false;

    fetchPortalUserInfo(accessToken).then((info) => {
      if (cancelled) return;

      if (info?.user) {
        setCurrentUser(buildUserFromPortal(info));
      } else {
        // 获取用户信息失败，token 可能已过期，清除登录态
        removeToken();
        setAccessToken(null);
        setCurrentUser(undefined);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [accessToken]);

  // 登录：跳转到门户登录页
  const signIn = useCallback(() => {
    const openLoginDomain = APP_CONFIG.openLoginDomain ?? "";
    if (openLoginDomain) {
      const redirect = encodeURIComponent(window.location.href);
      window.location.href = `${openLoginDomain}/login?redirect=${redirect}`;
    }
  }, []);

  // 退出：调用门户退出接口 → 清除 token → 跳转到门户登录页
  const signOut = useCallback(async () => {
    const currentToken = getAccessToken();
    if (currentToken) {
      await callPortalLogout(currentToken);
    }
    removeToken();
    setAccessToken(null);
    setCurrentUser(undefined);
    // 可视化本身无需登录即可访问，退出后不跳转，留在当前页面
  }, []);

  const value = useMemo(
    () => ({
      currentUser,
      signIn: currentUser ? undefined : signIn,
      signOut: currentUser ? signOut : undefined,
    }),
    [currentUser, signIn, signOut],
  );

  return (
    <CurrentUserContext.Provider value={value}>
      {children}
    </CurrentUserContext.Provider>
  );
}