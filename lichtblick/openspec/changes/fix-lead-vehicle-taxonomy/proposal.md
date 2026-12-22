## Why

`PredictionLeadVehicles` 的普通消息 converter 已根据顶层 `common_header.version` 解释
内嵌 obstacle 的 `type` 和 `sub_type`，但独立 `LeadVehicles` extension 仍固定使用旧版
subtype 枚举。v2 录包因此会在合成的 `lead_vehicle_model` 标签中显示错误类别，需要让两条
展示链路对同一消息保持一致。

## What Changes

- 让 `LeadVehicles` 在构造合成领航车标签时解析 prediction 消息顶层的 taxonomy context，并以
  该 context 解码内嵌 `perception_obstacle` 的 type/sub_type 枚举。
- 保持缺失、非法、预发布或未登记版本的 legacy 安全回退，以及领航车选车、几何、颜色、轨迹和
  时间语义不变。
- 增加覆盖 legacy 与 v2 领航车 synthetic label 的定向测试，确保其与通用
  `PredictionLeadVehicles` converter 的类别文字一致。

## Capabilities

### New Capabilities

- `lead-vehicle-layer`: 对独立领航车 synthetic layer 的嵌入式 EM obstacle 应用已登记的
  版本化 taxonomy，使其与通用 perception converter 一致。

### Modified Capabilities

<!-- 无；仓库尚无对应的已归档 OpenSpec capability。 -->

## Impact

- 代码：`packages/suite-base/src/panels/ThreeDeeRender/renderables/LeadVehicles.ts`，以及其定向测试。
- 运行时：仅 `lead_vehicle_model` 标签中的 obstacle 类别文字会随 prediction 消息版本正确变化；
  不引入新依赖、不改变 topic、消息 schema 或公共 API。
- 兼容性：旧版及无法识别版本继续显示既有 legacy 类别。

## Documentation Target

更新既有 `docs/features/lead-vehicle-layer/` 的 `README.md`、`design.md` 与 `impl.md`，记录
合成领航车标签继承 outer `common_header.version` 的约定和兼容性边界；必要时同步
`docs/features/perception-3d-visualization/` 对该覆盖范围的说明，并更新对应 frontmatter 的
`last_updated`。归档前对受影响 feature 分别运行
`bash scripts/check-feature-docs.sh <feature>`；`docs/INDEX.md` 的既有条目无需新增。
