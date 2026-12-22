## Why

项目不再需要通过静态自定义 ROS2 消息定义解析 `.db3` 文件。现有实现仍会在运行时加载 `custom-ros2-msgs.json`，文档也将其描述为受支持、应持续维护的能力，容易让后续开发误将其纳入 proto 或消息兼容改动范围。

## What Changes

- 将自定义 ROS2 DB3 消息定义加载标记为已废弃，不再承诺支持或维护自定义 ROS2 `.db3` topic 的解析。
- 在运行时代码中标注该加载路径为遗留兼容逻辑：保留当前的静默降级行为，不新增 schema、生成物或映射维护要求。
- 在长期文档中将该功能的状态、适用范围、已知限制和后续维护约束改为“废弃”。
- **BREAKING**：后续版本不再保证自定义 ROS2 `.db3` topic 可以被解析；标准 ROS2 类型的既有行为不在本变更中调整。

## Capabilities

### New Capabilities

- `custom-db3-msgs`: 定义已废弃的自定义 ROS2 DB3 消息定义加载的可见行为与维护边界。

### Modified Capabilities

无。

## Impact

- `packages/suite-base/src/players/IterablePlayer/rosdb3/RosDb3IterableSource.ts` 的自定义定义加载说明。
- `packages/suite-web/public/custom-ros2-msgs.json`、`scripts/generate-ros2-msgs-json.js` 和桌面端复制配置的维护状态说明。
- ROS2 DB3 相关开发文档与项目索引；本次 ObjectType/ObjectSubType 版本兼容不再依赖这些产物。

## Documentation Target

更新既有 `docs/features/custom-db3-msgs/`：同步 `README.md`、`design.md`、`impl.md`，并更新 `docs/INDEX.md` 中该 feature 的状态/说明。长期文档必须明确：该功能仅保留为遗留容错路径，后续 proto 与可视化开发无需为其更新静态 ROS2 schema。
