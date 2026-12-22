## Purpose

让 3D 感知可视化按消息声明的语义化版本解释分类数值，避免新旧录包使用相同数值时显示错误的目标类别，并为后续协议版本提供可扩展的兼容边界。

## ADDED Requirements

### Requirement: 感知分类按版本区间解释

系统 SHALL 从感知消息顶层的 `common_header.version` 解析语义化版本，并根据非重叠的版本区间选择分类映射。当前规则 SHALL 将小于 `2.0.0` 的有效版本和缺失版本解释为旧映射，将 `>=2.0.0 <3.0.0` 解释为 v2 映射。未登记、非法或预发布版本 SHALL 不被静默解释为最新映射，并 SHALL 保留旧映射作为安全回退且提供可诊断信息。

#### Scenario: 旧消息保持既有类别

- **WHEN** 消息没有 `common_header.version` 或版本小于 `2.0.0`
- **THEN** 系统使用旧分类映射渲染该消息

#### Scenario: v2 消息使用新类别

- **WHEN** 消息版本处于 `>=2.0.0 <3.0.0` 区间
- **THEN** 系统使用新版 EM `ObjectType` 与 `ObjectSubType` 映射渲染适用字段

#### Scenario: 未知版本不会被当作已知新协议

- **WHEN** 消息版本非法、预发布或未被版本区间策略覆盖
- **THEN** 系统使用旧映射并提供可诊断信息

### Requirement: EM 关联 topic 使用版本化分类

系统 SHALL 对 `/perception/em/obstacles`、`/perception/em/safety_related_obstacles`、`/perception/em/prediction`、`/perception/em/predictionleadervehicle` 与 `/perception/em/inner/obstacles` 的分类字段应用版本化解释。内嵌 EM obstacle 的分类 SHALL 继承其顶层消息的版本。

#### Scenario: EM obstacle 的数值在 v2 下显示新语义

- **WHEN** `/perception/em/obstacles` 或 `/perception/em/safety_related_obstacles` 消息处于 v2 区间
- **THEN** marker 的类型文字与语义颜色按新版 EM 映射生成

#### Scenario: prediction 内嵌对象继承版本

- **WHEN** prediction 或 prediction lead vehicle 消息处于 v2 区间
- **THEN** 其内嵌 EM obstacle 的分类文字按新版 EM 映射生成

#### Scenario: SensorFrame 对象按版本显示分类

- **WHEN** `/perception/em/inner/obstacles` 的 SensorFrameMessage 处于 v2 区间
- **THEN** `ObjectMessage.type` 与 `ObjectMessage.sub_type` 按新版 EM 映射解释

### Requirement: NN Objects 的字段角色按版本变化

系统 SHALL 对 `/perception/nn/fuod`、`/perception/nn/fu25d` 与 `/perception/nn/lod` 的 `Objects.objects[].type` 按消息版本选择解释方式。旧版本 SHALL 保持既有 NN type 映射；v2 区间 SHALL 将该字段解释为新版 EM `ObjectSubType` 数值。各 NN 来源既有固定颜色 SHALL 保持不变。

#### Scenario: 旧 NN 消息保持原有显示

- **WHEN** 三个 NN topic 中的 Objects 消息为旧版本或缺失版本
- **THEN** type 标签使用当前旧 NN 映射且来源颜色不变

#### Scenario: v2 NN 消息按新版 subtype 显示

- **WHEN** 三个 NN topic 中的 Objects 消息版本处于 v2 区间
- **THEN** type 标签使用新版 EM ObjectSubType 映射而非新版 EM ObjectType 映射，且来源颜色不变

### Requirement: SensorFrame 增量缓存保留分类版本

系统 SHALL 为 `/perception/em/inner/obstacles` 中每个缓存对象保留接收该对象时的分类版本。后续增量消息 SHALL 不得以另一版本重解释仍有效的缓存对象。

#### Scenario: 不同版本对象在同一缓存层共存

- **WHEN** 缓存中仍有旧版本对象且新的 v2 增量对象到达
- **THEN** 旧对象继续按旧映射显示，新对象按 v2 映射显示

### Requirement: 非目标消息保持不变

系统 SHALL 不改变 `OccObstacles`、`OccPolygons`、`TrailerDetection` 或 NN `Boxes3D` 的分类解释与渲染行为。

#### Scenario: OCC polygon topic 保持现有行为

- **WHEN** `/perception/em/occ_polygons` 或 `/perception/em/inner/occ_polygons` 消息到达
- **THEN** 系统保持其现有 converter 和分类行为
