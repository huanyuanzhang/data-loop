// Token 存储方式与门户工程 (adc-portal-admin) 保持一致：使用 localStorage
// 同时支持从 cookie 读取（门户登录后写入 .deepway-inc.com 域 cookie 供可视化共享）

const ACCESS_TOKEN_KEY = "ACCESS_TOKEN";
const REFRESH_TOKEN_KEY = "REFRESH_TOKEN";

/** 从 cookie 中读取指定 key 的值 */
function getCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match?.[1] != undefined ? decodeURIComponent(match[1]) : null;
}

/** 获取访问令牌（优先 localStorage，回退到 cookie） */
export const getAccessToken = (): string | null => {
  return localStorage.getItem(ACCESS_TOKEN_KEY) ?? getCookie(ACCESS_TOKEN_KEY);
};

/** 获取刷新令牌（优先 localStorage，回退到 cookie） */
export const getRefreshToken = (): string | null => {
  return localStorage.getItem(REFRESH_TOKEN_KEY) ?? getCookie(REFRESH_TOKEN_KEY);
};

/** 设置令牌（写入 localStorage） */
export const setToken = (accessToken: string, refreshToken?: string): void => {
  localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
  if (refreshToken) {
    localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
  }
};

/** 删除 cookie 中的 token（门户登录时写入 .deepway-inc.com 域） */
function removeTokenCookie(): void {
  document.cookie = `${ACCESS_TOKEN_KEY}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; domain=.deepway-inc.com`;
  document.cookie = `${REFRESH_TOKEN_KEY}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; domain=.deepway-inc.com`;
}

/** 删除令牌（清除 localStorage 和 cookie） */
export const removeToken = (): void => {
  localStorage.removeItem(ACCESS_TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
  removeTokenCookie();
};

/** 格式化 token（JWT Bearer 格式） */
export const formatToken = (token: string): string => {
  return `Bearer ${token}`;
};