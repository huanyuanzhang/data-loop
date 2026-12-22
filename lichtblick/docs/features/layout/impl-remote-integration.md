# DeepWay 远程布局接入指南

> 技术总览见 [README.md](./README.md)，本地存储原理见 [impl-storage.md](./impl-storage.md)
> API 接口文档见 [API接口文档.md](./API接口文档.md)

## 接入架构

```
DeepWayAuthProvider (CurrentUserContext)
  │
  └─ RemoteLayoutStorageGate
       │
       ├─ currentUser 存在 → new DeepWayLayoutStorage(userId) → 注入 RemoteLayoutStorageContext
       └─ currentUser 不存在 → 不注入（纯本地模式）
             │
             ▼
       LayoutManager
       ├─ local: NamespacedLayoutStorage (namespace: "local")
       └─ remote: DeepWayLayoutStorage
              │
              └─ DeepWayHttpService
                   │  POST /admin-api/data/visual/layout/*
                   │  headers: authorization, appcode, poolcode
                   │  API 文档: docs/features/layout/API接口文档.md
                   ▼
              iov-admin-gw-dev01.api.deepway-inc.com
```

## 核心接口

### IRemoteLayoutStorage

`DeepWayLayoutStorage` 实现 `IRemoteLayoutStorage`：

```typescript
export interface IRemoteLayoutStorage {
  readonly workspace: string;       // = userId
  getLayouts(): Promise<readonly RemoteLayout[]>;
  getLayout(id: LayoutID): Promise<RemoteLayout | undefined>;
  saveNewLayout(params: SaveNewLayoutParams): Promise<RemoteLayout>;
  updateLayout(params: UpdateLayoutRequest): Promise<UpdateLayoutResponse>;
  deleteLayout(id: string): Promise<boolean>;  // 暂未实现，返回 false
}
```

### API 映射
+ 登陆

| 接口方法 | HTTP | 路径 |
|---|---|---|
| `getLayouts` | POST | `/admin-api/data/visual/layout/list` |
| `saveNewLayout` | POST | `/admin-api/data/visual/layout/save` |
| `updateLayout` | POST | `/admin-api/data/visual/layout/update` |
| `deleteLayout` | POST | `/admin-api/data/visual/layout/delete` |
| `getLayout` | — | 通过 `getLayouts` 结果过滤 |

/admin-api/data/visual/layout/


### 数据类型映射

| 服务端字段 | 客户端字段 | 说明 |
|---|---|---|
| `id` | `externalId` | 服务端主键（number） |
| `configName` | `name` | 布局名称 |
| `configType` | `permission` | SYSTEM→ORG_READ, PERSONAL→CREATOR_WRITE, PRESET→ORG_WRITE, BAG→BAG |
| `configJson` | `data` | JSON 字符串 ↔ LayoutData 对象 |
| `updateTime` | `savedAt` | 最后更新时间 |
| `bagName` | `bagName` | Bag 级配置关联的 Bag 名称（BAG 类型时必传） |
| `userId` | — | 当前用户 ID，请求中传递 |

### 请求入参变更

| 接口 | 新增字段 | 说明 |
|---|---|---|
| `saveNewLayout` | `bagName`, `userId` | `bagName` 在 configType=BAG 时必填；`userId` 可选（由 header 自动注入） |
| `updateLayout` | `bagName`, `id` | `id` 建议传入；`bagName` 可选 |
| `getLayouts` | `bagName`, `page`, `size`, `configName`, `configType` | 支持按 Bag 过滤、分页、模糊搜索、类型过滤 |
| `deleteLayout` | `id`, `userId` | `id` 必填；`userId` 可选 |

### configType 新增 BAG 类型

| configType | permission 映射 | 唯一性约束 |
|---|---|---|
| BAG | BAG | 同一用户 + 同一 bagName 唯一 |

## 接入点

`StudioApp.tsx` — provider 链组装：

```typescript
providers.unshift(<DeepWayAuthProvider />);       // CurrentUserContext
providers.unshift(<RemoteLayoutStorageGate />);   // 条件注入远程存储
providers.unshift(<LayoutManagerProvider />);     // 消费远程存储
```

不再依赖 `?workspace=` URL 参数。远程存储的启用条件：`currentUser.id` 非空 且 `dataVisualApiUrl` 已配置。

## DeepWayHttpService

`services/http/DeepWayHttpService.ts` — 新 API HTTP 客户端：

- 自动注入 `authorization`（token）、`appcode`、`poolcode` 请求头（全小写）
- 自动解包响应：提取 `data` 字段
- `loginErrorCodes` 检测 → 触发 `logout()` 重定向登录页
- 所有请求用 POST

## Namespace 策略

`LayoutManager` 始终使用 `"local"` namespace，不再按 userId 切换。这意味着：
- 登录/退出不丢布局
- 远程存储仅做同步层，不隔离本地数据

`RemoteLayoutStorageGate` 在登录/退出时自动将旧 `"remote-{userId}"` 空间中的布局迁入 `"local"`，兼容旧数据。

## 关键注意事项

### 1. 登录态驱动

远程存储的启用完全由 `DeepWayAuthProvider` 的 `currentUser` 控制。用户未登录时 `LayoutManager` 以纯本地模式运行，所有布局保存在 IndexedDB 的 `"local"` namespace 中。

### 2. 布局选择优先级

`CurrentLayoutProvider` 启动时：
1. 从 `userProfile.currentLayoutId`（localStorage）恢复上次选中的布局
2. 若找不到 → 从 `layoutManager.getLayouts()` 选择第一个
3. 无布局 → 创建默认布局

当远程同步启用时，`getLayouts()` 包含服务端同步下来的布局，自然承担"服务端兜底"的角色。

### 3. 不需要改动的地方

- 本地存储链路（`IdbLayoutStorage` → `WriteThroughCache` → `NamespacedLayoutStorage`）
- `LayoutManager` 同步逻辑（`syncWithRemote`、working/baseline 模型、事件广播）
- `AppConfiguration`（面板设置，不做远程同步）