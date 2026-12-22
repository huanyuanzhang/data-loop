# 后续任务执行计划（带验收标准）

> 状态：前端接入（本地 + BOS 双轨）已闭环并通过运行时冒烟。
> 本文件为**剩余任务**清单，每项给出「现状 / 目标 / 验收标准」，按优先级降序。
> 优先级：P0 安全 > P1 数据正确性 > P2 功能 > P3 清理 > P4 工程一致性 > P5 性能 > P6 类型全绿。
> 相关架构详见 `docs/frontend-knowledge.md` 与 `docs/backend-knowledge.md`。

---

## P0 — 后端安全加固（最高优先级）

### 现状
1. 所有接口**无鉴权**。
2. 本地链路 `clipRoot`/`root` 完全由客户端指定、**无白名单**，可读任意目录：
   - `clip/LocalClipSource.ts` 的 `readMemberBytes` 对 `tarRelPath` 仅校验「以 `payload.tar` 结尾」，`join(versionDir, tarRelPath)` 后无边界校验，`../../` 可越权。
   - `controllers/DataController.ts` `serveFile` 用 `startsWith(expectedPrefix)` 做前缀校验，`/root/datasetX` 这类兄弟目录前缀可绕过。
3. BOS 链路 `bosPath`/`clipRoot` 无 bucket/key 白名单，可访问同一 AK/SK 权限范围内的任意对象。

### 目标 / 方案（建议）
1. 增加最小鉴权（`Authorization` token 或部署侧内网隔离）。
2. 本地链路：引入「允许根目录白名单」+ 用 `path.relative` + `realpath` 做真正的路径包含校验，替代 `startsWith`。
3. BOS 链路：bucket 白名单 + key 前缀白名单。

### 验收标准
- 无 token 访问 `/api/v2/clips/*` 与 `/api/data/*` 返回 401/403。
- 传 `root=/etc`、`clipRoot=/etc`、`../` 兄弟目录等路径时，无法读到 `clip_standardization` 预期范围之外的文件（返回 403/404）。
- 传白名单外 bucket 的 `bosPath` 返回 403；白名单内正常。
- 回归：本地样例 + 真实 BOS 地址全链路（versions/profiles/index/member）仍可用。

---

## P1 — 前端 PCDLoader intensity 修复

### 现状
`engine/PCDLoader.ts`：
- binary 分支字段名 `intensity`（非 `i`）时解析为 NaN；
- `binary_compressed` 不解析 intensity。

### 目标
正确解析名为 `intensity` 的字段，并支持 `binary_compressed` 的 intensity。

### 验收标准
- 加载含 `intensity` 字段的 PCD 后，点云按 intensity 着色不出现 NaN（height/intensity 模式均正常）。
- `binary_compressed` 数据同样能读出 intensity。

---

## P2 — 功能完善

### P2.1 融合回归（本轮已主动关闭）
- **现状**：`FrameToolbar.ProjectToggle` 置灰、`ProjectionHero` 透明度滑块置灰、叠加逻辑已移除；`lidar` 硬编码 `front_long`。
- **目标**：按需重接投影叠加（复用 `utils/projection.ts`），启用开关与透明度滑块，去除硬编码。
- **验收**：开关可用；拖动透明度滑块画面融合比例实时变化；多 lidar 可选而非硬编码。

### P2.2 着色模式 UI 入口
- **现状**：`PC_COLOR_MODE` 固定为 `HEIGHT`，无 UI。
- **目标**：提供「高度 / 强度」等切换入口。
- **验收**：切换后 3D 点云着色即时更新。

---

## P3 — 死代码清理

### 前端
- `pages/ViewerPage/components/operation/` 整目录
- `hooks/useImagePreloader.ts`
- `components/ui/`（shadcn，确认无引用后删除）
- `components/PointCloudViewer.tsx`（单路版）

### 后端
- `bos/BosClipSource.ts`（旧，与 `clip/BosClipSource.ts` 重复）
- `bosHead` 相关残留
- 双 `/api/health` 注册（`app.ts:31` 与 `routes/index.ts:39` 二选一）
- `services/DatasetService.ts` 内残留的 `CAMERA_NAME_MAP` / `LIDAR_NAME_MAP` / `inferGroup` → 统一复用 `clip/sensorRegistry.ts`

### 验收标准
- 删除后 `tsc -b` 与 `vite build` 仍通过。
- 全局搜索无未引用残留。

---

## P4 — 工程一致性

1. `CORS_ORIGIN` 默认 `http://localhost:5175` → `http://localhost:5182`（`config/index.ts`）。
2. 诊断 `console.log` 统一改走 `logger`，受环境 / 等级控制。

### 验收标准
- 不配置该 env 时 CORS 与前端 5182 一致。
- 生产环境不打印诊断 `console.log`。

---

## P5 — 性能待办

| 编号 | 内容 | 验收 |
|---|---|---|
| P2 | PCD 流式转发（member 接口分段转发，避免全量 `readFile` 内存峰值） | 大 PCD 场景后端内存平稳 |
| P5 | sprite 结果 LRU 缓存 | 重复请求命中缓存 |
| P6 | 偏移查询并行化 | 日志观测到并行化收益 |
| P7 | prefetch 轮询改 Promise | 消除无效轮询 |

---

## P6 — 让 `tsc -b` 全绿（可选，本次冒烟暴露）

### 现状
全量 `tsc -b` 被下列**预存在**错误挡住（均非本次改动文件）：
- `engine/PCDLoader.ts`、`engine/Points.ts`、`engine/PointsMaterial.ts`、`engine/types.ts`
- `hooks/useImagePreloader.ts`
- `pages/ViewerPage/components/operation/ui/SegmentedControl.tsx`
- 旧 `services/api.ts` 的 `_version`（`fetchBatchSprite`）

### 目标
修到 `tsc -b` 零错误（部分与 P1 / P3 重叠）。

### 验收标准
- `npm run build`（`tsc -b && vite build`）退出码 0。

---

## 建议推进顺序

1. **P0 安全加固**（问题最严重、独立可验证）
2. **P1 PCDLoader intensity**（数据正确性）
3. **P6**（与 P1/P3 重叠，做完全量类型检查变绿，为后续改动兜底）
4. 其余按需排期。