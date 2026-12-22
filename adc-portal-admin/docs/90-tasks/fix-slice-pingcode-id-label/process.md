# Task Process: fix-slice-pingcode-id-label

## Summary

- status: `completed`
- current_step: `done`
- updated_at: `2026-06-25`

## Timeline

| Time | Stage | Note |
|---|---|---|
| 2026-06-25 | created | Task folder initialized |
| 2026-06-25 | implementation | 修正切片数据页和详情弹窗中的 PingCode 编号展示与命名 |
| 2026-06-25 | docs | 同步更新 feature 文档和 task index |
| 2026-06-25 | verification | 运行 `pnpm build:dev` 验证编译 |

## Decisions

- 列表和详情统一展示 `pingCodeNo`
- 中英文文案统一按 `pingCodeNo` 语义展示为“PingCode 编号”

## Blockers

- none

## Verification

- `pnpm build:dev`

## Next Steps

- 如其他页面也复用了 `pingCodeNo` 作为 `pingCodeId` 展示，再按业务范围单独清理
