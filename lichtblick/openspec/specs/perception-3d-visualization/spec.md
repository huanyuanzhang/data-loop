# perception-3d-visualization Specification

## Purpose
在现有感知 3D 可视化能力中，按消息声明的语义化版本解释分类数值，避免新旧录包使用相同数值时显示错误的目标类别；并为 Fusion OCC 跟踪结果提供与其 polygon 和速度语义一致的显示，且不改变其他共用消息 schema 的 topic 行为。

## Requirements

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

### Requirement: Fusion OCC topic 的专用目标显示

系统 SHALL 仅对 `/perception/nn/fusion_occ` 的
`perception_em_msgs.msg.SensorFrameMessage` 应用 Fusion OCC 显示语义。系统 MUST 仅使用
`frame.tracked_objects` 生成该 topic 的目标显示；每个有效目标 MUST 显示闭合 polygon 轮廓、
以二维速度方向表示的箭头，以及可辨识的跟踪 ID 标签。polygon、速度和标签 MUST 分别使用
`fusion_occ/polygon`、`fusion_occ/velocity` 和 `fusion_occ/label` namespace，以供用户独立控制。

#### Scenario: 渲染完整 Fusion OCC 跟踪目标
- **WHEN** `/perception/nn/fusion_occ` 收到含 track_id、center、非零 velocity 和至少三个 polygon 点的消息
- **THEN** 3D 面板在 vehicle 坐标系中显示该目标的闭合 polygon、沿 velocity x/y 方向的箭头和包含 track_id 的标签

#### Scenario: 忽略非 tracked object 数组
- **WHEN** `/perception/nn/fusion_occ` 同时含 detected_objects、objects 与 tracked_objects
- **THEN** 仅 tracked_objects 中的对象产生 Fusion OCC marker

#### Scenario: 不完整几何的安全降级
- **WHEN** Fusion OCC 跟踪目标缺少三个 polygon 点或速度接近零
- **THEN** 系统不产生无效闭合轮廓或零长度速度箭头，并继续显示可用的 ID 与其余有效几何

### Requirement: 与其他 SensorFrame topic 的运行时隔离

系统 MUST 保持除 `/perception/nn/fusion_occ` 之外的 `SensorFrameMessage` topic 的既有渲染语义。Fusion OCC 的 marker 更新、删除和存活时间 MUST 不读取、更新或删除
`/perception/em/inner/obstacles` 的多来源缓存、Radar slot 或 TTL 状态，反之亦然。

#### Scenario: inner topic 保持原有多源显示
- **WHEN** `/perception/em/inner/obstacles` 收到 SensorFrameMessage
- **THEN** 系统继续按既有 LiDAR、Radar、LOD、FUOD 与 generic 来源策略渲染，不产生 fusion_occ namespace

#### Scenario: 两个 topic 的超时状态互不影响
- **WHEN** Fusion OCC 与 inner obstacles 在相邻播放时间到达，随后仅其中一个 topic 继续更新
- **THEN** 另一个 topic 的 marker 不会被该 topic 的更新或 TTL 删除操作移除
