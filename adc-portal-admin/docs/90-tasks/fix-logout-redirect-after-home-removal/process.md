# Task Process: fix-logout-redirect-after-home-removal

## Summary

- status: `completed`
- current_step: `completed`
- updated_at: `2026-07-08`

## Timeline

| Time | Stage | Note |
|---|---|---|
| 2026-07-08 | created | Task folder initialized |
| 2026-07-08 | implementation | Changed logout redirect from `/index` to `/data/slice` |
| 2026-07-08 | documentation | Synced authentication docs and task index |
| 2026-07-08 | verification | `pnpm build:test` passed |

## Decisions

- 不再依赖根路由兜底，退出后直接把登录页 `redirect` 指向当前默认落地页 `/data/slice`
- 仅修复主动退出登录链路，避免扩大到无关的过期重登场景

## Blockers

- none

## Verification

- `pnpm build:test` passed

## Next Steps

- 如果后续默认落地页再次调整，建议提炼一个统一常量复用登录后默认跳转路径
