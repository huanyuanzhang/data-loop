# 断网离线操作队列 — 实现方案

## Context

打标台当前的网络错误处理是"失败即止"：`startTimer` 失败返回 `false` 弹错误提示，`stopTimer` 失败静默丢弃。用户断网期间无法打标，已点按钮的操作直接丢失。

后端契约已为离线重放做好了设计：
- `StopReq.clientRequestId` 是幂等键（注释明确写了"离线重放幂等键"）
- `StationRecord.duplicate` 标记重放命中
- `OpenTaskResp.runningItems` 支持断线重连恢复

本方案在 `useTagTimer` 中集成离线队列，实现断网时本地操作、恢复后自动重放。

## 核心设计

### 原则：本地优先，后台同步

用户点击 → **立即**启动/停止本地计时器 → 后台尝试 API → 失败则入队 → 网络恢复自动重放

### 存储：sessionStorage

- key: `station_offline_queue`
- 与 `stationToken` 同生命周期（同在 sessionStorage），tab 刷新不丢、关闭即清
- 每条操作携带 `stationToken`，重放时校验一致性

### 队列结构

```typescript
interface QueuedOp {
  id: string;                // 队列条目唯一 ID
  type: 'start' | 'stop';
  planItemId: number;
  stationToken: string;
  clientRequestId: string;  // stop 幂等键
  clientStartMillis?: number; // start 时的客户端时间
  clientEndMillis?: number;   // stop 时的客户端时间
  clockOffsetMillis?: number; // stop 时的时钟偏差
  queuedAt: number;
}
```

## 文件改动

### 1. 新建 `src/pages/station/offlineQueue.ts` — 纯函数队列管理

无 React 依赖，纯 localStorage/sessionStorage CRUD：

- `loadQueue(): QueuedOp[]` — 从 sessionStorage 读取
- `saveQueue(ops: QueuedOp[]): void` — 写入 sessionStorage
- `addToQueue(op: QueuedOp): void` — 追加
- `removeFromQueue(id: string): void` — 按 ID 移除
- `clearQueue(): void` — 清空
- `isNetworkError(e: unknown): boolean` — 判断是否网络错误（axios Network Error 或 !navigator.onLine）

### 2. 修改 `src/pages/station/hooks/useTagTimer.ts` — 集成离线队列

**新增参数**：第三个参数 `options?: { onSyncComplete?: () => void }`

**新增状态**：
- `isOnline: boolean` — `navigator.onLine` + online/offline 事件监听
- `pendingCount: number` — 队列中待同步操作数

**修改 `startTimer`**：
1. 立即设置本地计时器 `timers[planItemId] = { startTime: Date.now() }`（乐观更新）
2. 尝试 `stationStart` API
3. 成功 → 用 `res.startMillis` 更新计时器（服务端盖章）
4. 失败（网络错误）→ 入队 `{ type: 'start', clientStartMillis: Date.now(), ... }`
5. 始终返回 `true`（计时器已在本地运行）

**修改 `stopTimer`**：
1. 读取本地 `startTime`，计算 `durationMs`
2. 立即从 `timers` 中移除该 `planItemId`（乐观停止）
3. 尝试 `stationStop` API
4. 成功 → 返回服务端 `StationRecord`
5. 失败（网络错误）→ 入队 `{ type: 'stop', clientEndMillis: Date.now(), clientRequestId, ... }`，返回合成 `StationRecord`（用本地时间计算 `durationMs`，`recordId: 0`）

**新增 `flushQueue()`**：
- 遍历队列，逐条重放
- start：调 `stationStart`，成功后更新 `timers[planItemId].startTime` 为服务端值
- stop：调 `stationStop`，成功（含 `duplicate: true`）后移除
- 遇到网络错误 → 中断重放，等下次 online 事件
- 遇到业务错误 → 移除该条（操作无效）
- 全部完成 → 调用 `onSyncComplete?.()` 回调（panel 刷新记录列表）

**新增事件监听**：
- `online` 事件 → `flushQueue()`
- `offline` 事件 → 设置 `isOnline = false`
- hook 初始化时如果队列非空且在线 → 自动 `flushQueue()`

**新增 `syncStart(planItemId, startMillis)`**：
- 队列重放 start 成功后，更新 `timers[planItemId].startTime` 为服务端盖章值

### 3. 修改 `src/pages/station/panel.tsx` — UI 适配

**传入回调**：
```typescript
const timer = useTagTimer(stationToken ?? '', clock?.serverTime ?? Date.now(), {
  onSyncComplete: () => loadRecords(),
});
```

**离线横幅**：当 `!timer.isOnline` 或 `timer.pendingCount > 0` 时显示：
- 断网：`网络已断开，操作已暂存，恢复后将自动提交`
- 待同步：`N 条操作待同步…`
- 已同步：`已同步 N 条操作`（3 秒后消失）

**handleTagClick 无需改动**：`startTimer` 始终返回 `true`，`stopTimer` 始终返回 record（可能合成的），现有代码逻辑不变。移除 `if (!ok) messageApi.error('开始计时失败')` 的失败分支（不会触发了）。

**handleSubmit 增加 barrier**：提交前检查 `timer.pendingCount > 0`，如果有待同步操作，先 `await timer.flushQueue()`，确保所有操作已提交。

### 4. 修改 `src/pages/station/service.ts` — 清理队列

- `clearStationToken()` 和 `clearTaskInfo()` 同步清理离线队列（调用 `clearQueue()`）
- 或者 panel 的 `handleExit` / `handleSubmit` 中显式调 `clearQueue()`

## 关键决策

| 决策点 | 选择 | 理由 |
|--------|------|------|
| 存储 | sessionStorage | 与 stationToken 同生命周期，刷新不丢、关闭即清 |
| 时间戳策略 | 保留原始客户端时间 | 服务端盖章为准，clientStartMillis 仅参考 |
| 重放顺序 | FIFO 队列顺序 | 同一 planItemId 的 start 必须在 stop 之前 |
| start 幂等性 | 容错处理 | 服务端可能已有该 planItemId 运行中，视为成功 |
| stop 幂等性 | clientRequestId | 契约已有，duplicate=true 视为成功 |
| 在线检测 | navigator.onLine + API 错误 | 双重检测更可靠 |

## 边界场景处理

1. **start+stop 都在离线期间**：队列顺序 [start, stop]，重放时先 start 拿到服务端 startMillis，再 stop 提交
2. **start 在线、stop 离线**：计时器已有服务端 startTime，stop 入队重放即可
3. **重放时 start 失败（业务错误）**：移除该条，不影响后续 stop 的重放（stop 带 clientRequestId 幂等）
4. **tab 刷新**：sessionStorage 保留队列和 token，panel 初始化时自动 flush
5. **提交时有待同步操作**：先 flush 再 submit，防止丢失

## 验证方案

1. **断网模拟**：Chrome DevTools → Network → Offline
2. 断网后点击开始打标 → 计时器立即启动，显示"网络已断开"横幅
3. 断网期间点击停止 → 计时器停止，显示"待同步"状态
4. 恢复网络 → 自动重放，显示"已同步"提示，记录列表刷新
5. 验证幂等性：同一操作重放多次，服务端返回 `duplicate: true` 不报错
6. 提交时有待同步操作 → 先 flush 再 submit
7. `npx biome lint src/pages/station/` + `npx tsc --noEmit`
