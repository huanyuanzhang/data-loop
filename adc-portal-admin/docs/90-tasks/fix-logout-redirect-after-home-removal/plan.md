# Task Plan: fix-logout-redirect-after-home-removal

## Metadata

- task_name: `fix-logout-redirect-after-home-removal`
- status: `completed`
- owner: `codex`
- related_feature: `docs/features/authentication/README.md`
- source_paths:
  - `src/layout/components/UserInfo/src/UserInfo.vue`
  - `docs/features/authentication/README.md`
  - `docs/features/authentication/impl.md`
- created_at: `2026-07-08`
- updated_at: `2026-07-08`

## Goal

修复退出登录后仍回跳到已移除的 `/index`，导致重新登录无法命中有效路由的问题。

## Scope

- 调整退出登录后的登录页重定向参数
- 与当前默认落地页 `/data/slice` 保持一致
- 更新任务记录和认证文档

## Out of Scope

- 改动登录成功后的其它跳转策略
- 修改 401 失效重登弹窗链路

## Skills

- `project-feature-implementation`

## Rules

- `documentation-rules`
- `quality-gates-rules`

## Subtasks

1. 定位退出登录后的回跳地址来源
2. 将回跳地址从 `/index` 改为 `/data/slice`
3. 更新认证文档和任务索引
4. 运行构建验证

## Completion Criteria

- 退出登录后进入登录页时不再携带 `/index`
- 重新登录可正常进入当前默认页面
- 文档和任务记录已同步更新

## Write-back

- 更新 `docs/features/authentication/README.md` 的 `related_tasks`
- 更新 `docs/features/authentication/impl.md`
