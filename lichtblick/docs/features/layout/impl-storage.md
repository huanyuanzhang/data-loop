# Layout 本地存储与同步机制

> 技术实现见总索引 [README.md](../README.md)，产品思考见 [insights/layout-storage.md](../insights/layout-storage.md)

## 一、Layout 数据结构

`packages/suite-base/src/services/ILayoutStorage.ts:42`

```typescript
type Layout = {
  id: LayoutID;               // 客户端 UUID
  externalId?: string;         // 服务端 ID，仅远程布局有值
  name: string;
  permission: LayoutPermission; // "CREATOR_WRITE" | "ORG_READ" | "ORG_WRITE"
  baseline: LayoutBaseline;    // 最后显式保存的版本
  working: LayoutBaseline | undefined; // 编辑中的未保存版本
  syncInfo: LayoutSyncInfo | undefined; // 同步状态
};

type LayoutSyncInfo = {
  status: "new" | "updated" | "tracked" | "locally-deleted" | "remotely-deleted";
  lastRemoteSavedAt: ISO8601Timestamp | undefined;
};
```

`working` 不为 undefined 表示用户修改了布局但尚未保存。`syncInfo` 仅对共享布局（`permission !== "CREATOR_WRITE"`）有意义，个人布局的 `syncInfo` 为 undefined。

## 二、本地存储三层抽象

```
NamespacedLayoutStorage   ← 命名空间隔离
  └─ WriteThroughLayoutCache  ← 内存缓存 + 写穿透
       └─ IdbLayoutStorage    ← IndexedDB 持久化
```

### IdbLayoutStorage

`packages/suite-base/src/IdbLayoutStorage.ts:37`

- IndexedDB 数据库名：`lichtblick-layouts`，Object Store：`layouts`
- 主键：`[namespace, layoutId]`
- 兼容旧版 localStorage 迁移（`#migrateFromLocalStorage`），逐条搬迁后删除原记录
- 读取时路过 `migrateLayout()` 做结构迁移，确保旧数据以最新结构返回

### WriteThroughLayoutCache

`packages/suite-base/src/services/LayoutManager/WriteThroughLayoutCache.ts:16`

- 按 namespace 懒加载内存 Map 缓存
- 读：首次访问时从底层 `list()` 提升为 Map
- 写：先 `put` 到底层，成功后更新缓存（保证缓存反映落盘数据）
- 删：先删底层，成功后从缓存移除

### NamespacedLayoutStorage

`packages/suite-base/src/services/LayoutManager/NamespacedLayoutStorage.ts:17`

- 把所有布局操作限定在指定 namespace 下
- 首次访问前执行：
  1. `migrateUnnamespacedLayouts` — 兼容旧实现中无 namespace 的记录
  2. `importFromNamespace` — 登录后将 local 空间布局迁入 `remote-{workspace}` 空间

## 三、Namespace 体系

```typescript
static LOCAL_STORAGE_NAMESPACE = "local";
static REMOTE_STORAGE_NAMESPACE_PREFIX = "remote-";
```

- 无远程存储时：所有布局存在 `"local"` namespace
- 有远程存储时：本地缓存存在 `"remote-{workspace}"` namespace，旧 `"local"` 布局自动迁入

## 四、同步机制

`LayoutManager.syncWithRemote()` → `syncWithRemoteImpl()` (`LayoutManager.ts:479`)

```
1. 并行拉取 local.list() + remote.getLayouts()
       │
2. computeLayoutSyncOperations(local, remote)
   对比差异：
     - 本地新增/修改 → 推送到远端
     - 远端新增/修改 → 拉取到本地
     - 本地标记删除 → 远端删除
     - 远端删除 → 本地标记 remotely-deleted
       │
3. performLocalSyncOperations + performRemoteSyncOperations（并行）
```

### 冲突处理

`updateLayout` 返回 `{ status: "conflict" }` 时，布局在两处都被修改。下一次 sync cycle 中 `LayoutManager` 对比 `savedAt` 时间戳判断谁更新，以远端版本为准覆盖本地 baseline，但保留 `working` 副本供用户手动处理。

### 权限模型

| permission | 含义 | syncInfo |
|---|---|---|
| `CREATOR_WRITE` | 个人布局 | 无 syncInfo，不参与远程同步 |
| `ORG_READ` | 组织只读 | 有 syncInfo，仅从远端拉取 |
| `ORG_WRITE` | 组织可写 | 有 syncInfo，双向同步 |

### 操作差异

- **`updateLayout`** — 保存 working 到 baseline，个人布局仅写本地，共享布局写远端
- **`overwriteLayout`** — 用 working 覆盖 baseline 并清除 working，触发远端更新
- **`revertLayout`** — 丢弃 working，恢复到 baseline
- **`makePersonalCopy`** — 从共享布局创建个人副本（`permission: "CREATOR_WRITE"`, `syncInfo: "new"`）
- **`deleteLayout`** — 个人布局直接删除，共享布局标记 `locally-deleted` 然后同步

## 五、事件系统

`LayoutManager` 继承事件发射器，所有操作完成后广播事件：

```typescript
type LayoutManagerChangeEvent =
  | { type: "change"; updatedLayout: Layout | undefined }
  | { type: "delete"; layoutId: LayoutID }
  | { type: "revert"; updatedLayout: Layout };

type LayoutManagerEventTypes = {
  change: LayoutManagerChangeEvent;
  busychange: void;
  errorchange: Error | undefined;
  onlinechange: boolean;
};
```

UI 层通过 `useLayoutManager().on("change", ...)` 监听布局变更，驱动 PanelCatalog 实时刷新。

## 六、Electron Desktop 端差异

Desktop 端布局存储仍然走 IndexedDB（渲染进程内），但 AppConfiguration 走文件系统：

- `NativeStorageAppConfiguration` → Electron IPC → `LocalFileStorage` → `{userDataPath}/datastores/settings/settings.json`
- 使用 Mutex 保护读写，避免多 set 并发时读-改-写竞争