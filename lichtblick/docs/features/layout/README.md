---
status: done
owner: dw
source_paths:
  - packages/suite-base/src/services/ILayoutStorage.ts
  - packages/suite-base/src/services/IRemoteLayoutStorage.ts
  - packages/suite-base/src/IdbLayoutStorage.ts
  - packages/suite-base/src/services/LayoutManager/
  - packages/suite-base/src/api/layouts/
  - packages/suite-base/src/components/RemoteLayoutStorageGate.tsx
  - packages/suite-base/src/providers/DeepWayAuthProvider.tsx
  - packages/suite-base/src/services/http/DeepWayHttpService.ts
  - packages/suite-base/src/StudioApp.tsx
last_updated: 2026-05-28
---

# Layout & Panel 存储架构

> 用户帮助文档：[layout 使用说明](../../user-guide/layouts/layout-storage.md)

> 产品思考见 [design.md](./design.md)

## 架构图

```
用户操作 Panel / 布局
       │
       ▼
  LayoutManager                       AppConfiguration (React Context)
  ├─ local: NamespacedLayoutStorage     ├─ Web: localStorage
  │    └─ WriteThroughCache              ├─ Desktop: 本地文件 (JSON)
  │         └─ IdbLayoutStorage          └─ (无远程同步)
  │              └─ IndexedDB
  │              (namespace: "local")
  └─ remote: DeepWayLayoutStorage (条件注入)
       └─ DeepWayHttpService
            └─ POST /admin-api/data/visual/layout/*
                 headers: authorization, appcode, poolcode

  启用条件: 用户已登录 (currentUser 存在)
  RemoteLayoutStorageGate 控制注入
```

## 设计决策

| 决策 | 说明 |
|---|---|
| Layout 双层存储（本地+远程） | 离线可编辑，在线自动同步，通过 `LayoutManager` 统一协调 |
| working/baseline 模型 | 类 Git 的两层模型：`baseline` 为最后保存版本，`working` 为编辑中版本 |
| 本地三层抽象 | `NamespacedLayoutStorage`（命名空间隔离）→ `WriteThroughLayoutCache`（内存缓存）→ `IdbLayoutStorage`（IndexedDB 持久化） |
| namespace 统一为 `"local"` | 不再按 userId 切换 namespace，登录/退出不丢布局，旧 `"remote-*"` 数据自动迁入 |
| 远程存储条件注入 | `RemoteLayoutStorageGate` 根据 `currentUser` 决定是否创建 `DeepWayLayoutStorage` |
| AppConfiguration 仅本地 | 面板 key-value 配置只存本地，不做远程同步 |
| 同步状态机 | `syncInfo.status`: `new` / `updated` / `tracked` / `locally-deleted` / `remotely-deleted` |
| 基于登录态启用远程 | 替代原 `?workspace=` URL 参数方式，登录后自动启用远程同步 |

## 文件清单

| 文件 | 职责 |
|---|---|
| `packages/suite-base/src/services/ILayoutStorage.ts` | Layout 数据类型 + 本地存储接口 |
| `packages/suite-base/src/services/IRemoteLayoutStorage.ts` | 远程存储接口 |
| `packages/suite-base/src/IdbLayoutStorage.ts` | IndexedDB 底层实现（含 localStorage 迁移） |
| `packages/suite-base/src/services/LayoutManager/LayoutManager.ts` | 核心协调器：CRUD + 同步 + 事件广播 |
| `packages/suite-base/src/services/LayoutManager/NamespacedLayoutStorage.ts` | namespace 隔离 + 迁移/导入 |
| `packages/suite-base/src/services/LayoutManager/WriteThroughLayoutCache.ts` | 内存缓存 + 写穿透 |
| `packages/suite-base/src/services/LayoutManager/utils/computeLayoutSyncOperations.ts` | 本地-远端差异计算 |
| `packages/suite-base/src/api/layouts/LayoutsAPI.ts` | 旧 REST API 客户端（保留，未使用） |
| `packages/suite-base/src/api/layouts/DeepWayLayoutStorage.ts` | **新** REST API 客户端，对接 admin-api/data/visual/layout |
| `packages/suite-base/src/components/RemoteLayoutStorageGate.tsx` | **新** 根据登录态条件注入远程存储，含旧 namespace 迁移 |
| `packages/suite-base/src/StudioApp.tsx` | 组装入口，注入 DeepWayAuthProvider + RemoteLayoutStorageGate |

## 子文档路由

| 文档 | 内容 |
|---|---|
| [impl-storage.md](./impl-storage.md) | 本地存储链路、同步机制、数据结构、事件系统 |
| [impl-remote-integration.md](./impl-remote-integration.md) | DeepWay API 接入指南 + API 接口文档路由 |
| [design.md](./design.md) | 为什么这样设计、局限与改进方向 |
