# Task Plan: optimize-release-detail-delivery-loading

## Metadata

- task_name: `optimize-release-detail-delivery-loading`
- status: `completed`
- owner: `frontend`
- related_feature: `docs/features/trigger-console/README.md`
- source_paths:
  - `src/views/trigger/release-management/components/ReleaseDetailView.vue`
  - `src/views/trigger/release-management/components/ReleaseWizard.vue`
  - `src/views/trigger/release-management/components/ReleaseVehicleSelector.vue`
  - `src/views/trigger/release-management/components/ReleaseDeliveryTable.vue`
  - `src/api/trigger/config/index.ts`
- created_at: `2026-08-10`
- updated_at: `2026-08-11`

## Goal

减少配置发布详情和新建发布流程中不必要的逐车下发明细请求，并允许灰度成功的详情继续推进正式发布。

## Scope

- 灰度、正式下发表按首次访问阶段懒加载
- 已访问阶段保留组件和查询状态
- 灰度结果不再提前全量查询，下钻正式发布时仅查询灰度成功车辆
- 发布结果移除无意义的车型筛选和车型选项请求
- 详情页在 `gray_success` 时开放正式发布配置与提交
- 正式发布排除已经灰度成功的车辆，避免重复下发
- 正式车辆选择和下发结果展示 `activeConfigId` 当前生效配置；灰度、正式均展示 `activeConfigVersion` 当前生效版本
- 新建、详情提供与步骤可达性一致的上一步/下一步按钮
- 新建发布灰度提交前返回列表需要二次确认，提交后直接返回
- 同步 Trigger 功能文档

## Out of Scope

- 不修改下发明细接口及后端统计逻辑
- 不修改后端接口地址及发布状态机

## Skills

- `project-feature-implementation`
- `project-code-review`

## Rules

- `documentation-rules`
- `quality-gates-rules`

## Subtasks

1. 定位重复请求触发链
2. 实现按阶段懒加载和访问缓存
3. 完成静态检查与构建验证

## Completion Criteria

- 打开详情仅请求当前发布阶段的下发明细
- 首次点击另一阶段才请求该阶段明细
- 来回切换已访问阶段不重复请求
- 灰度结果刷新不再请求 200 条全量明细
- 进入正式发布时只查询 `gray_success` 车辆
- 发布结果查询不再携带空 `vehicleType` 参数
- 灰度成功的详情可继续正式发布，且正式请求不包含灰度成功车辆
- 已进入正式阶段的详情仍保持只读
- 正式车辆列表展示当前生效配置；灰度和正式均以蓝色版本徽标展示 `V{activeConfigVersion}`
- 不可进入后续阶段时不展示下一步按钮
- 新建发布不再显示底部取消按钮
- 开发构建通过

## Write-back

- 更新 `docs/features/trigger-console/README.md`
- 更新 `docs/features/trigger-console/impl.md`
