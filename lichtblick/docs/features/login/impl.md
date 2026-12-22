# 登录认证 — 实现细节

> 总览见 [README.md](./README.md)

## 认证 Provider

`DeepWayAuthProvider.tsx` — 核心认证组件，注入 `CurrentUserContext`。
认证方式与门户工程 (adc-portal-admin) 保持一致。

### 启动流程

```
useState(getAccessToken)           ← 初始 token 来自 localStorage (ACCESS_TOKEN)
    │
    ▼
useEffect → 检测 URL 中的 dw-open-token
    │
    ├─ 有 dw-open-token → exchangeUnifiedToken()
    │     │  POST {DATA_VISUAL_API_URL}/admin-api/system/auth/social-login
    │     │  body: { type: "50", code: token, state: "open-login" }
    │     ▼
    │  setToken(accessToken, refreshToken) → 存 localStorage
    │  history.replaceState 清理 URL
    │
    ▼
useEffect → accessToken 变化
    │
    ├─ token 为空 → setCurrentUser(undefined)
    │
    └─ token 存在 → fetchPortalUserInfo(accessToken)
           │  GET {DATA_VISUAL_API_URL}/admin-api/system/auth/get-permission-info
           │  headers: Authorization: Bearer <token>
           │
           ├─ 成功 → buildUserFromPortal(data) → setCurrentUser
           └─ 失败 → removeToken() + setCurrentUser(undefined)
```

### 去重机制

`lastFetchedTokenRef` 记录最近一次请求的 token。effect 重入时若 token 未变则跳过，解决 React 18 strict mode 双调用问题。

### signIn / signOut

- **signIn**：跳转 `OPEN_LOGIN_DOMAIN/login?redirect=<encodeURIComponent(window.location.href)>`。
- **signOut**：调用门户 `POST /admin-api/system/auth/logout` → `removeToken()` → 跳转 `OPEN_LOGIN_DOMAIN/login`。

## Token 存储

`utils/auth.ts` — 与门户工程 (adc-portal-admin) 完全一致的 localStorage 存储方式：

| 函数 | 说明 |
|---|---|
| `getAccessToken()` | 从 localStorage 读取 `ACCESS_TOKEN` |
| `getRefreshToken()` | 从 localStorage 读取 `REFRESH_TOKEN` |
| `setToken(accessToken, refreshToken?)` | 写入 localStorage |
| `removeToken()` | 清除 localStorage |
| `formatToken(token)` | 返回 `Bearer <token>` 格式 |

## HTTP 拦截

`DeepWayHttpService.ts` — 布局 API 的 HTTP 客户端。

### 请求头注入

```typescript
const token = getAccessToken();
if (token) {
  headers["Authorization"] = formatToken(token);  // "Bearer <accessToken>"
}
```

### 响应拦截

- HTTP 401：清除 token → 跳转 `OPEN_LOGIN_DOMAIN/login`
- API 响应 code !== 0 && code !== 200：抛出错误

不再使用 `loginErrorCodes` 检查（旧 `@dw/open-login-utils` 的方式）。

## 用户信息获取

`fetchPortalUserInfo(accessToken)` 调用 `GET {DATA_VISUAL_API_URL}/admin-api/system/auth/get-permission-info`。

### API 响应字段映射

| API 字段 | User 字段 |
|---|---|
| `user.id` | `id` |
| `user.avatar` | `avatarImageUrl` |
| `user.nickname` | `orgDisplayName` / `org.displayName` |
| `user.deptId` | `orgId` / `org.id` |

## 配置

`APP_CONFIG` 字段（`.env` → `webpack.DefinePlugin` → `constants/config.ts`）：

| 字段 | .env key | 用途 |
|---|---|---|
| `dataVisualApiUrl` | `DATA_VISUAL_API_URL` | 门户 API 基础 URL（含布局 API、认证 API） |
| `openLoginDomain` | `OPEN_LOGIN_DOMAIN` | 门户登录页域名 |

## 与旧实现的差异

| 项目 | 旧实现 | 新实现 |
|---|---|---|
| Token 存储 | Cookie (`dw-open-token`) | localStorage (`ACCESS_TOKEN` / `REFRESH_TOKEN`) |
| Token 格式 | 原始 token 字符串 | `Bearer <token>` |
| 登录方式 | SSO → `logout()` 重定向 | 跳转门户登录页 `/login` |
| 退出方式 | 只清 cookie，不跳转 | 调用门户 logout API → 跳转门户登录页 |
| 用户信息 API | `idaasweb/user/getOne` | 门户 `get-permission-info` |
| 依赖 | `@dw/open-login-utils` | 无外部依赖，纯 localStorage |
| 跨标签页同步 | postMessage | 不再支持（门户方案不依赖此特性） |