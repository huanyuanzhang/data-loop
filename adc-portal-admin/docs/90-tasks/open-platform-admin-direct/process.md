# Task Process: open-platform-admin-direct

## Summary

- status: `completed`
- current_step: `verification`
- updated_at: `2026-09-14`

## Timeline

| Time | Stage | Note |
|---|---|---|
| 2026-09-14 | created | 确认改为 ADC Portal 宿主原生实现 |
| 2026-09-14 | implementation | 新增四组 API、页面、表单弹窗和直达路由 |
| 2026-09-14 | verification | 测试构建、ESLint、Stylelint 和新增代码类型检查通过 |
| 2026-09-14 | menu-migration | 删除测试环境旧 `/open` Wujie 菜单树，重新注册 `/open-platform-admin` 原生页面菜单及按钮权限 |

## Decisions

- 使用 Element Plus 原生页面模式，统一 ADC Portal 的布局和主题。
- 保留旧 `/open/open-platform-admin/*` 地址跳转，避免历史入口失效。

## Blockers

- 全量类型检查仍存在仓库既有模块错误；新增开放平台代码未产生新的类型错误。

## Verification

- `pnpm build:test` 通过。
- `pnpm exec eslint src/api/open src/views/openPlatformAdmin src/router/modules/remaining.ts src/micro-apps.ts` 通过。
- `pnpm exec stylelint 'src/views/openPlatformAdmin/**/*.{vue,scss,css}' --cache=false` 通过。
- `pnpm ts:check` 全量仍被既有模块错误阻断；过滤检查未发现本任务新增错误。

## Next Steps

- 测试环境已由远程菜单权限侧提供 `/open-platform-admin/*` 入口；生产环境需按同样结构迁移菜单后再开放。
