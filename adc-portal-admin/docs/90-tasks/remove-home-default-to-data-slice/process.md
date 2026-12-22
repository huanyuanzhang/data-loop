# Task Process: remove-home-default-to-data-slice

## Summary

- status: `completed`
- current_step: `completed`
- updated_at: `2026-07-08`

## Timeline

| Time | Stage | Note |
|---|---|---|
| 2026-07-08 | created | Task folder initialized |
| 2026-07-08 | implementation | Replaced the static home page route with a hidden root redirect to `/data/slice` |
| 2026-07-08 | documentation | Synced dynamic-routing docs and task index |
| 2026-07-08 | verification | `pnpm build:test` passed |

## Decisions

- 不再保留静态 `/index` 首页作为系统默认入口
- 继续保留 `/` 根路由，但仅作为隐藏重定向壳，统一跳到 `/data/slice`
- 不改登录表单默认 redirect 参数，默认落地行为统一通过根路由重定向实现

## Blockers

- none

## Verification

- `pnpm build:test` passed

## Next Steps

- 如需彻底移除首页实现文件，可在后续单独清理 `src/views/Home/Index.vue`
