## 1. 分类策略基础

- [x] 1.1 新增集中式 taxonomy 模块：用项目现有 semver 依赖解析版本区间，提供旧 EM、v2 EM 与旧 NN 的字段解释；验证 `v` 前缀、区间边界、无效/未知版本的安全回退。
- [x] 1.2 将版本化 EM 名称和颜色类别接入辅助层，同时保持未接入调用方的旧行为；验证 `OccObstacles` 未进入新路径。

## 2. Converter 接入

- [x] 2.1 在 `EmObstacles`、`PredictionObstacles` 和 `PredictionLeadVehicles` converter 中解析顶层 `common_header.version` 并传递 taxonomy context；验证 v1/v2 的分类 Label 与 EM 语义颜色。
- [x] 2.2 在 `SensorFrameMessage` converter 中读取包装的 type/sub_type、为每个缓存对象保存 taxonomy context，并在渲染时使用对象自身 context；验证跨版本增量缓存不串映射。
- [x] 2.3 在 FUOD、FU25D、LOD 的 NN `Objects` converter 中按版本选择旧 NN type 或 v2 EM subtype 映射；验证三个来源的固定颜色保持不变。
- [x] 2.4 在本文件全部受影响 converter 上方写入实际 topic—schema 注释；验证注释包含 EM、prediction、SensorFrame 和三路 NN topic，且明确 `OccObstacles` 不在本次改动范围。

## 3. 定向验证

- [x] 3.1 添加或更新定向测试 fixture，覆盖旧/v2 EM、prediction、lead vehicle、SensorFrame 和三路 NN Objects，以及非目标 schema 不变性；验证新增测试通过。
- [x] 3.2 运行受影响 package 的定向 TypeScript 和 lint 检查，并执行适用的轻量测试命令；验证无新增错误。

## 4. 长期文档同步

- [x] 4.1 更新 `docs/features/perception-3d-visualization/README.md`、`design.md` 和 `impl.md`，记录 topic—schema 对照、版本区间策略、NN v2 subtype 规则与 SensorFrame 缓存约定；更新 `last_updated`，运行 `bash scripts/check-feature-docs.sh perception-3d-visualization` 并验证通过。
