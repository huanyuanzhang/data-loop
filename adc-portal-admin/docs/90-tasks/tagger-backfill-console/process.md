# Task Process: tagger-backfill-console

## Summary

- status: `completed`
- current_step: `done`
- updated_at: `2026-10-12`

## Timeline

| Time | Stage | Note |
|---|---|---|
| 2026-10-12 | created | 依据原型 v3 与接口定义 md 立项 |
| 2026-10-12 | implemented | API 模块扩展 + 两个页面模块 + 共享样式完成 |
| 2026-10-12 | verified | `pnpm build:local` 通过；`pnpm ts:check` 新增/修改文件零错误 |

## Decisions

- **页面组织**：沿用 `tagger/index.vue` 的薄壳模式——`src/views/data/tagger-backfill/index.vue` 通过 `?view=detail&id=` 查询参数在列表/详情间切换（`open-detail` 事件 + `router.push`），不新增静态路由。
- **页面命名**：新页面组件名 `DataTaggerBackfill`、`DataTaggerPendingEvent`，菜单组件路径分别为 `data/tagger-backfill/index`、`data/tagger-pending-event/index`（需后端菜单落库后生效）。
- **API 归属**：补扫作业 / 待处理事件 / Gap 对账接口全部追加到既有 `src/api/data/tagger/index.ts`（同一 mining/tagger 业务域），沿用 `joinUrl(VITE_BASE_URL, '/admin-api/mining/...')` 前缀与 `normalizePage` 分页归一。
- **样式复用**：新页面导入 `../tagger/tagger.scss` 复用 `tagger-page / surface / description-grid` 等既有类；新增 `stat-grid / progress-line / segment-progress / payload-pre` 等共享类追加在 `tagger.scss`（Tagger 记录页已有同目录共享先例）。
- **Gap 对账导入**：作为补扫作业列表页的 Tab（与原型 v3 一致）落在 `BackfillListView.vue`，仅实现 `/taggerGapReconcile/import`（clipNos 文本清单），结构化导入 `importWarehouse` 原型未实现故不做。
- **状态口径**：列表状态筛选含 CREATED/READY（与原型一致）；状态 Tag 映射 RUNNING→primary、PAUSED/COMPLETED_WITH_ERRORS→warning、COMPLETED→success、其余→info。
- **详情空态**：按任务 ID 直达时若作业不存在（detail 接口业务失败），catch 后展示 `el-empty` 空态；进度接口失败降级为「进度接口不可用」。
- **自动刷新**：详情页 `el-switch` 控制 5s 轮询，`onBeforeUnmount` 清理定时器，避免离开页面后继续请求。

## Verification

- `corepack pnpm build:local`：构建成功。
- `corepack pnpm ts:check`：新增/修改文件（api/data/tagger、tagger-backfill、tagger-pending-event、tagger.scss）零错误；剩余 150 个错误全部为存量问题（`src/api/label/version/index.ts` 的 null 类型、`views/data/slice` 等），与本任务无关。
- 注意：全新 checkout 首次跑 `ts:check` 会因 `auto-imports.d.ts` 未生成报约 2600 个 `Cannot find name 'ref'` 类假错误；先跑一次 `build:local`/`dev` 生成声明后再检查。
- 菜单未落库前，可通过菜单管理（`menu-management` skill）配置组件路径后验证页面。

## Blockers

- none

## Next Steps

- 在后端菜单管理中创建两个页面菜单（组件路径见 plan.md），并分配角色权限。
