# Task Process: fix-duplicate-nav-tags

## Summary

- status: `completed`
- current_step: `verification`
- updated_at: `2026-06-25`

## Timeline

| Time | Stage | Note |
|---|---|---|
| 2026-06-25 | created | Task folder initialized |
| 2026-06-25 | analysis | Read layout-system docs and traced issue to `src/store/modules/tagsView.ts` |
| 2026-06-25 | implementation | Switched TagsView storage to cloned route snapshots and merged same-path tags |
| 2026-06-25 | verification | `pnpm exec eslint src/store/modules/tagsView.ts` passed; `pnpm ts:check` still fails on pre-existing repository-wide TypeScript errors unrelated to this task |

## Decisions

- Use `path` as the tag identity key for visited views so the same menu route is represented by one tag.
- Store deep-cloned raw route snapshots in `tagsView` to avoid later `route.meta` mutations from changing existing tags.

## Blockers

- none

## Verification

- `pnpm exec eslint src/store/modules/tagsView.ts`
- `pnpm ts:check` failed because the repository already contains unrelated TypeScript errors in multiple existing modules

## Next Steps

- 观察实际菜单点击下是否仍有历史会话残留的重复 tag；刷新页面后应完全消失。
