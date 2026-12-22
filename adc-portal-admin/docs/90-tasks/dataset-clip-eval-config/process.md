# Task Process: dataset-clip-eval-config

## Summary

- status: `completed`
- current_step: `handoff`
- updated_at: `2026-11-11`

## Timeline

| Time | Stage | Note |
|---|---|---|
| 2026-11-11 | created | 从最新 `origin/main` 创建 `feat_dataset_clip_eval_config` |
| 2026-11-11 | discovery | 定位数据集详情 Clip 列表，并核对 LogSim `BagEvalConfigModal` 与接口 |
| 2026-11-11 | implementation | 完成 LogSim API、Vue 弹窗、校验工具与 Clip 行入口 |
| 2026-11-11 | verification | ESLint 和差异检查通过；记录仓库存量 UI、类型与构建阻塞 |

## Decisions

- 仅当数据集 `usageType=SIMULATION` 时展示入口。
- 复用 `/logsim/scenarios/{clipId}/eval-config` 契约，前端不改变后端接口。
- “更多”下拉收纳功能级评价配置，保留产物清单、BagFile（适用时）与 ClipView 快捷入口。

## Blockers

- 仓库声明的 `.claude/rules/api-contract-rules.md` 与 `.claude/rules/apifox-rules.md` 不存在；本次仅消费既有接口，不变更契约。
- `pnpm check:ui` 存在 20 个历史违规，均不在本次新增文件。
- `vue-tsc --noEmit` 存在大量历史类型错误，本次新增文件未出现在错误列表。
- `vite build --mode dev` 被既有 `src/views/micro/MicroAppHost.vue` 无法解析 `wujie` 阻塞。

## Verification

- `npx eslint`（本次 4 个源码文件）：通过。
- `git diff --check`：通过。
- `node scripts/check-ui.mjs`：失败，20 个存量违规，本次文件无新增违规。
- `vue-tsc --noEmit`：失败，存量类型错误，本次文件无新增错误。
- `vite build --mode dev`：失败，既有 `wujie` 依赖解析问题。

## Next Steps

- 在联调环境验证 Clip 到 LogSim scenario/bag 的映射和保存结果。
- 处理仓库现有 `wujie` 依赖后重新执行完整构建。
