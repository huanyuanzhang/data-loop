# Task Plan: remember-unified-login-tenant

## Metadata

- task_name: `remember-unified-login-tenant`
- status: `completed`
- owner: `codex`
- related_feature: `docs/features/authentication/README.md`
- source_paths:
  - `src/views/Login/OpenLoginCallback.vue`
  - `src/utils/auth.ts`
  - `src/hooks/web/useCache.ts`
  - `docs/features/authentication/README.md`
  - `docs/features/authentication/design.md`
  - `docs/features/authentication/impl.md`
- created_at: `2026-07-08`
- updated_at: `2026-07-08`

## Goal

统一登录首次选择租户后，后续重新登录自动选取同一租户并直接进入系统。

## Scope

- 为统一登录回调新增租户选择记忆缓存
- 回调页优先使用记忆租户自动登录
- 更新认证 feature 文档和任务记录

## Out of Scope

- 改动账号密码登录的租户选择逻辑
- 清理历史租户偏好缓存

## Skills

- `project-feature-implementation`

## Rules

- `documentation-rules`
- `quality-gates-rules`

## Subtasks

1. 新增统一登录租户偏好缓存键和工具方法
2. 在 `OpenLoginCallback` 中记录首次选择并在后续自动登录
3. 更新任务文档和认证 feature 文档
4. 运行构建验证

## Completion Criteria

- 用户首次统一登录选择租户后会被记录
- 后续统一登录回调拿到同一租户列表时可自动进入
- 文档和任务记录已同步更新

## Write-back

- 更新 `docs/features/authentication/README.md` 的 `related_tasks`
- 更新 `docs/features/authentication/design.md` / `impl.md`
