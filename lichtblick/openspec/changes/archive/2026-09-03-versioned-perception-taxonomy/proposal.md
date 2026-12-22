## Why

`ObjectType` 与 `ObjectSubType` 的数值语义已随感知消息版本演进，但现有 3D converter
将原始数字固定按旧表解释。相同数值在新旧录包中会显示为错误类别，尤其是 v2 的 NN
`Objects.type` 实际使用新版 EM `ObjectSubType` 数值。

需要将分类解释从散落的数字表升级为由 `common_header.version` 驱动的版本区间策略，以保持
旧录包可用，并为后续协议版本增加明确入口。

## What Changes

- 新增集中式、基于语义化版本区间的感知分类策略：旧 EM 映射、v2 EM 映射与旧 NN 映射独立维护。
- 为 EM obstacles、prediction、lead vehicle、SensorFrameMessage 和 FUOD/FU25D/LOD 的 NN
  `Objects` 接入分类策略。
- `v2.0.0` 所在的 `>=2.0.0 <3.0.0` 区间中，NN `Objects.type` 按新版 EM `ObjectSubType`
  解释；旧版本继续使用当前 NN 映射。
- 为 SensorFrame 的增量对象缓存保存分类版本，避免不同版本消息混合时重解释缓存对象。
- 在 converter 注释与长期 3D 可视化文档中记录已确认的 topic—schema—分类字段对应关系。
- 不改动 `OccObstacles`、`OccPolygons`、`TrailerDetection` 和 NN `Boxes3D` 的分类行为。

## Capabilities

### New Capabilities

- `perception-3d-visualization`: 按 `common_header.version` 的 semver 区间解释感知分类字段，
  并保证指定 topic 的新旧录包兼容。

### Modified Capabilities

<!-- 无现有 OpenSpec 感知可视化 capability；长期文档在本 change 中同步更新。 -->

## Impact

- 代码：`packages/suite-base/src/messageConverters/obstacleConverters.ts`、分类/颜色辅助模块及其定向测试。
- 运行时行为：指定感知 topic 的 marker Label 与类型语义色会依据消息版本变化；FUOD/FU25D/LOD
  保持既有来源固定色。
- 依赖：复用项目已声明的 `semver@7.7.2`，不引入新依赖。
- 不影响：`/perception/em/occ_polygons` 的 `OccObstacles` 分类处理在本 change 中保持原样。

## Documentation Target

更新既有 `docs/features/perception-3d-visualization/`：

- `README.md`：登记版本化分类与 topic—schema 范围；
- `design.md`：说明版本区间、未知版本与 NN 特殊字段角色的兼容性决策；
- `impl.md`：记录版本解析、SensorFrame 缓存和 converter 接入约定。

归档前同步更新这些长期文档的 `last_updated`，并通过
`bash scripts/check-feature-docs.sh perception-3d-visualization`。
