## Purpose

确保独立领航车 synthetic layer 与通用感知消息 converter 对同一条 prediction 消息采用一致的
障碍物分类语义，避免不同协议版本的录包在 3D 视图中显示相互矛盾的领航车类别。

## ADDED Requirements

### Requirement: 合成领航车标签继承 prediction taxonomy

系统 SHALL 使用 `PredictionLeadVehicles` 消息顶层 `common_header.version` 所选择的已登记
taxonomy，解释被选中领航车内嵌 EM obstacle 的 `type` 与 `sub_type`。该标签的类别文字 MUST
与同一消息经通用 `PredictionLeadVehicles` converter 生成的类别文字一致。

#### Scenario: v2 prediction 显示新版子类型

- **WHEN** 被选中领航车来自 `>=2.0.0 <3.0.0` 的 prediction 消息，且内嵌 obstacle 的
  `sub_type` 为已定义的新版本数值
- **THEN** `lead_vehicle_model` 标签显示该数值对应的新版子类型名称

#### Scenario: 旧版 prediction 保持旧版子类型

- **WHEN** 被选中领航车的 prediction 消息缺失版本或版本小于 `2.0.0`
- **THEN** `lead_vehicle_model` 标签继续显示该数值对应的 legacy 子类型名称

#### Scenario: 无法识别版本安全回退

- **WHEN** 被选中领航车的 prediction 消息版本非法、预发布或未被已登记 taxonomy 覆盖
- **THEN** `lead_vehicle_model` 标签使用 legacy 子类型名称，且不将该消息当作已知新版协议
