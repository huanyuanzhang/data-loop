# Task Process: optimize-release-detail-delivery-loading

## Summary

- status: `completed`
- current_step: `完成`
- updated_at: `2026-08-11`

## Timeline

| Time | Stage | Note |
|---|---|---|
| 2026-08-10 | diagnosis | 确认 `v-show` 同时挂载灰度、正式两个下发表 |
| 2026-08-10 | implementation | 改为首次访问阶段时挂载，已访问阶段保持缓存 |
| 2026-08-10 | verification | 定向 ESLint、开发构建和差异检查通过 |
| 2026-08-10 | wizard optimization | 灰度结果移除全量查询，进入正式发布时再查询灰度成功车辆 |
| 2026-08-10 | result filter | 发布结果移除车型下拉及其车型选项请求，保留车型结果列 |
| 2026-08-10 | detail continuation | 灰度成功的发布详情开放正式发布配置、车辆选择与提交 |
| 2026-08-11 | formal target fix | 新建和详情正式发布均排除灰度成功车辆，避免重复下发 |
| 2026-08-11 | vehicle config/version | 车辆选择与下发结果增加当前生效配置标签和当前生效版本徽标 |
| 2026-08-11 | step navigation | 新建和详情按步骤可达性显示上一步、下一步；新建返回增加未提交确认 |

| 2026-08-11 | vehicle pagination layout | Wrapped the target-vehicle table and pagination in one borderless layout section; pagination owns a normal-flow row, while the table uses adaptive height and compact columns to avoid a redundant scrollbar |
| 2026-08-11 | formal vehicle refresh | Activate and refetch the formal-stage vehicle selector whenever step 4 is entered, ensuring gray-release changes to the active version are visible immediately |
| 2026-08-11 | step-scoped refresh | Each release step retains its own local filters and selections, and automatically reloads its latest API data whenever the step becomes active |

## Decisions

- 保留步骤主体的 `v-show`，仅对明细表增加一次性访问标记和 `v-if`
- 首次进入详情只标记后端当前阶段，避免预取不可见阶段
- 已挂载表格不销毁，保留筛选、分页和查询结果
- `stage-summary` 作为灰度、正式概览的唯一数据源，不再通过全量 delivery 计算指标
- 灰度成功车辆 ID 仅在进入正式阶段时按状态过滤查询，并在当前向导内缓存
- 发布结果的车型由配置唯一约束，不提供重复筛选条件
- 发布详情以 `stage-summary.status` 作为是否可进入正式发布的权威状态；历史步骤只读，未提交的正式步骤可编辑
- 正式发布车辆限定为同车型，并从选择、全选和提交请求三层排除灰度成功车辆；灰度成功车辆仅展示“无需重复发布”
- 新建流程在发布ID达到 `gray_success` 后优先使用原始 `grayVehicleIds` 作为正式发布排除名单；详情流程按 `releasePhase='gray'` 查询该发布ID全部灰度车辆。两处 ID 匹配均去空格并忽略大小写
- 新建和详情都显式提供上一步、下一步；下一步仅在对应阶段真实可达时出现，灰度未成功时不会误导用户进入正式阶段
- 新建发布底部不提供重复的取消按钮；灰度提交前点击右上角返回列表会确认数据丢失，已有发布ID时直接返回
- 正式车辆选择及下发结果展示 `activeConfigId` 当前生效配置；灰度阶段暂时隐藏该列。灰度、正式均展示 `activeConfigVersion` 当前生效版本，版本渲染为蓝色 `V{版本}` 徽标并兼容旧下发字段 `activeVersion`

## Blockers

- none

## Verification

- `eslint src/views/trigger/release-management/components/ReleaseDetailView.vue`: passed
- `eslint src/views/trigger/release-management/components/ReleaseWizard.vue`: passed
- `eslint src/views/trigger/release-management/components/ReleaseDeliveryTable.vue`: passed
- `eslint src/views/trigger/release-management/components/ReleaseVehicleSelector.vue`: passed
- `eslint src/api/trigger/config/index.ts`: passed
- `vite build --mode dev`: passed
- `git diff --check`: passed
- Trigger 发布管理改动文件未发现 TypeScript 错误；全量 `vue-tsc --noEmit` 仍被工程内既有的非 Trigger 类型错误阻断

## Next Steps

- 联调确认正式发布请求的 `vehicleIds` 不包含灰度成功车辆，并核对车辆、下发接口返回的 `activeConfigId`、`activeConfigVersion`
