---
status: done
owner: dw
source_paths:
  - packages/suite-base/src/providers/DeepWayAuthProvider.tsx
  - packages/suite-base/src/services/http/DeepWayHttpService.ts
  - packages/suite-base/src/utils/auth.ts
  - packages/suite-base/src/components/AppBar/SettingsMenu.tsx
  - packages/suite-base/src/components/AppBar/index.tsx
  - packages/suite-base/src/components/RemoteLayoutStorageGate.tsx
  - packages/suite-base/src/StudioApp.tsx
  - packages/suite-base/src/constants/config.ts
  - packages/suite-base/webpack.ts
  - .env.development
last_updated: 2026-07-20
---

# 登录认证

> 用户帮助文档：[login 使用说明](../../user-guide/data-connectivity/login.md)

> 实现细节见 [impl.md](./impl.md)

## 架构图

```
用户浏览器
   │
   │  localStorage: ACCESS_TOKEN   ← 持久化存储（与门户一致）
   │  ?dw-open-token=xxx           ← 统一登录回调
   ▼
DeepWayAuthProvider               ← useRef 去重
   │
   ├─ token 不存在 → currentUser=undefined → 不强制登录
   │
   └─ token 存在 → fetchPortalUserInfo()
         │
         ▼
      GET {DATA_VISUAL_API_URL}/admin-api/system/auth/get-permission-info
         │  headers: Authorization: Bearer <token>
         ▼
      User { id, avatarImageUrl, orgDisplayName }
         │
         ▼
      CurrentUserContext.Provider
         │
         ├─ AppBar 头像/菜单
         ├─ SettingsMenu 登录/退出
         └─ RemoteLayoutStorageGate → DeepWayLayoutStorage
```

## 设计决策

| 决策 | 说明 |
|---|---|
| 不强制登录 | 无 token 时 `currentUser=undefined`，应用以纯本地模式正常运行 |
| localStorage 存储 token | 与门户工程 (adc-portal-admin) 保持一致，使用 `ACCESS_TOKEN` / `REFRESH_TOKEN` 两个 key |
| 登录跳转到门户登录页 | `signIn` → `OPEN_LOGIN_DOMAIN/login?redirect=<当前URL>` |
| 退出跳转到门户登录页 | `signOut` → 调用门户 `/admin-api/system/auth/logout` → 清除 token → 跳转登录页 |
| 统一登录回调 | URL 中的 `dw-open-token` → 调用门户 `/admin-api/system/auth/social-login` 换取门户令牌 |
| 用户信息从门户获取 | `GET /admin-api/system/auth/get-permission-info`，不再使用旧的 `idaasweb` 接口 |
| 401 自动跳转登录 | HTTP 请求返回 401 时自动清除 token 并跳转到门户登录页 |
| useRef 去重 | React 18 strict mode 导致 effect 双调用，`lastFetchedTokenRef` 防重复请求 |

## 登录/退出流程

| 操作 | 触发方式 | 流程 |
|---|---|---|
| 主动登录 | AppBar 菜单 "Sign in" | 跳转 `OPEN_LOGIN_DOMAIN/login?redirect=<当前URL>` |
| 统一登录回调 | URL 带 `?dw-open-token=` | 调用 social-login API 换取门户 token → 存 localStorage → 清理 URL → 获取用户信息 |
| 已有 token | 页面加载时 localStorage 有 token | 直接调用 get-permission-info 获取用户信息 |
| 退出登录 | AppBar 菜单 "Sign out" | 调用门户 logout API → removeToken() → 跳转门户登录页 |

## 子文档路由

| 文档 | 内容 |
|---|---|
| [impl.md](./impl.md) | 认证 Provider 实现、HTTP 拦截、用户信息获取 |