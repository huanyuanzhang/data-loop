---
status: draft
owner: AI
source_paths:
  - packages/suite-base/src/panels/StatusPanel/
  - packages/suite-base/src/context/PanelCatalogContext.ts
  - packages/suite-base/src/providers/PanelCatalogProvider.tsx
  - packages/suite-base/src/providers/CurrentLayoutProvider/index.tsx
  - packages/suite-base/src/util/isHttpsApp.ts
  - docs/features/cece/VehicleDiagnosticSummary.proto
  - packages/suite-web/public/autodrive-layouts.json
last_updated: 2026-09-09
---

# 车辆诊断面板

> 用户帮助文档：[cece 使用说明](../../user-guide/panels/vehicle-diagnostics.md)

> 产品思考见 [design.md](./design.md)。
> 技术实现见 [impl.md](./impl.md)。
> 消息契约见 [diagnostic-summary-contract.md](./diagnostic-summary-contract.md)。

## 当前结论

- 固定订阅 Topic：`/diagnose_bridge_msg`。
- 面板消费 `VehicleDiagnosticSummary.items[]`，不再使用旧的 `sections[].items[]` mock 结构。
- 当前线上消息包含 20 个项目，类型编号为 0～19。
- 面板按后端下发的 `category` 进行分组，分类标题显示中文；项目名称和内容保持后端原始值。
- `ITEM_STATUS` 显示状态点，并在后端给出非空 `value` 时紧随项目名称显示该值；无值项目保持 160px。`ITEM_INFO` 显示名称和值；悬停详情显示 `soc_id` 和有效的 `stamp_us`；正常状态不显示 `reason`，故障和预警的 `reason` 使用对应状态颜色强调。
- 后端提供 `parent_name` 后，同一父项目下的子项目会与父名称放在同一父项目行紧凑展示，空间不足时自动换行。
- 有 `reason` 或 `value` 的状态项和有详情的信息项支持 hover 查看详情；`reason` 与 `value` 均为空的状态项不显示 tooltip。状态项有值时按内容自适应宽度，空间不足时换行；`value` 最多显示 1000 个字符，超出部分以 `...` 代替。
- Topic 尚未产生消息时显示等待状态；消息缺少 `items[]` 时显示格式错误。
- 平台可见性：HTTP 车端和 Electron 暴露“诊断面板”；HTTPS 云端不注册该面板，并在加载布局时移除已有布局中的面板引用。

## 相关能力

标准 ROS `DiagnosticArray` 面板（`DiagnosticSummary` / `DiagnosticStatusPanel`）继续保留；本面板只负责后端车辆诊断汇总消息。

## 文档路由

| 文档                                                               | 内容                       |
| ------------------------------------------------------------------ | -------------------------- |
| [design.md](./design.md)                                           | 产品边界、分组和兼容性取舍 |
| [impl.md](./impl.md)                                               | 订阅、适配和渲染实现       |
| [diagnostic-summary-contract.md](./diagnostic-summary-contract.md) | 实际 proto 和线上扩展      |
| [VehicleDiagnosticSummary.proto](./VehicleDiagnosticSummary.proto) | 协议副本                   |
