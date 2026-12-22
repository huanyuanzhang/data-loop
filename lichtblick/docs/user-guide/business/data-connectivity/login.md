---
title: 登录与账号
feature_id: login
order: 3
source_paths:
  - packages/suite-base/src/providers/DeepWayAuthProvider.tsx
  - packages/suite-base/src/components/RemoteLayoutStorageGate.tsx
ai:
  capabilities:
    - app.status
---

# 登录与账号



## 功能是什么

对接 DeepWay 门户账号体系。登录后 AppBar 右上角显示头像，并**自动启用布局云端同步**（跨设备复用布局）。不登录也能完整使用回放与可视化，登录是可选增强。

## 入口与按钮位置

- 右上角头像/设置菜单 → **登录**：跳转到门户登录页（`OPEN_LOGIN_DOMAIN/login?redirect=<当前URL>`），登录成功后带 `?dw-open-token=xxx` 回调自动完成。
- **退出登录**：同一菜单内，回到纯本地模式。

## 展示逻辑与"为什么看不到"排查

1. **点了登录没回来/没登录上**：确认门户回调地址把 token 传回并保留了 `dw-open-token` 参数；代理改写 URL 会丢 token。
2. **登录后头像不显示**：token 存在但拉取用户信息失败（网络/权限/接口 401）——检查 `get-permission-info` 请求返回；token 过期会自动按未登录处理。
3. **布局没同步到云端**：登录是启用远程存储的**前提**（RemoteLayoutStorageGate），确认已登录且 `currentUser` 存在，见[布局存储与同步](../layouts/layout-storage)。
4. **换浏览器要重新登录**：token 存在浏览器 localStorage，不跨设备。

## 技术备注

- token 复用门户工程的 `ACCESS_TOKEN` / `REFRESH_TOKEN` localStorage key。
- `DeepWayAuthProvider` 用 `useRef` 去重避免重复拉取用户信息。
- 不强制登录：无 token 时 `currentUser=undefined`，应用以纯本地模式运行。
- 功能文档：`docs/features/login/`
