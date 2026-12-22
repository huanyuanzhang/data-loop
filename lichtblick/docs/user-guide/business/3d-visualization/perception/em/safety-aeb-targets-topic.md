---
title: AEB 安全目标（safety_aeb_targets）
order: 110
feature_id: perception-3d-visualization
source_paths:
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/AebTargets.ts
  - packages/suite-base/src/messageConverters/obstacleConverters.ts
last_updated: 2026-09-15
---

# AEB 安全目标（safety_aeb_targets）

保持 `ego_model`，只打开 synthetic topic `safety_aeb_targets`。展开左侧 topic 和图例分类/详情小三角，确认 AEB 目标、危险等级、框和标签的对应关系。

![AEB 目标 3D 图层与图例对照](../../../../images/AEB_T.png)

## 数据组成与渲染规则

AEB SceneExtension 从当前板卡的安全相关障碍物和普通 EM 障碍物中筛选目标，并发布 synthetic topic `safety_aeb_targets` Marker；它不是原始录制 topic。实现会读取 safety topic 的 `em_obstacle[1]`、`[3]`、`[5]`（零基下标）中的 ID，再到普通 EM 障碍物列表按 ID 关联，且会尊重普通 EM 障碍物的 `目标过滤` 配置。

每个成功关联且通过过滤的目标会生成 `AEB-T` 文字标记：红色文字、白色底板和黑色描边，文字放在障碍物框后方并略高于目标。目标的位置、长宽高和朝向来自普通 EM 障碍物的 `position`、`length`、`height`、`theta`；如果字段缺失、ID 为 0/无效，或两路消息没有在同一时间基准下同时到达，就不会生成可见目标。

> 注意：你可能会把这个字段称为 `is_debug_object`，但当前实现实际读取的字段名是 `is_debug_obstacle`。如果消息只提供 `is_debug_object` 而没有 `is_debug_obstacle`，当前前端不会按该字段过滤。

### `is_debug_obstacle` 如何导致 AEB-T 不显示

`AEB-T` 先用 safety topic 的 ID 找到普通 `/perception/em/obstacles` 中的对应目标，再对这个普通目标执行 `目标过滤`。因此，safety 槽位里即使有 ID，只要普通目标被过滤，AEB 合成层也不会为它发布文字标记。

| `/perception/em/obstacles` 的“目标过滤” | `is_debug_obstacle` | 普通 EM 目标 | AEB-T |
| --------------------------------------- | ------------------- | ------------ | ----- |
| 开启（默认）                            | 缺失或 `null`       | 显示         | 显示  |
| 开启（默认）                            | `1`                 | 显示         | 显示  |
| 开启（默认）                            | `0` 或其他非 `1` 值 | 隐藏         | 隐藏  |
| 关闭                                    | 任意值              | 显示         | 显示  |

所以，看到 `safety_aeb_targets` topic 或图例，但画面中没有 `AEB-T`，要先展开普通 `/perception/em/obstacles` 的设置，确认 **目标过滤** 是否开启，以及被 safety ID 关联的普通目标是否带有 `is_debug_obstacle=0`。从板模式下检查对应的 `/slave/perception/em/obstacles` 配置和字段。

## 看不到时排查

### 关联字段与 AEB-T 图标

`AebTargets` 精确订阅当前板的 `/perception/em/safety_related_obstacles` 与 `/perception/em/obstacles`，在 `startFrame()` 只取 safety 的 `em_obstacle[1]`、`[3]`、`[5]` 三个槽位中的正 ID，再按 ID 关联普通 EM 障碍物。没有匹配、ID 为 0、空 protobuf 占位或普通目标几何无效时只发布 `DELETEALL`。

匹配成功后，`position`、`theta`、`length`、`height` 决定文字锚点：从车尾沿 heading 反向偏移 `length/2 + 0.4m`，z 为 `position.z + height + 0.6m`。输出 synthetic `safety_aeb_targets` 的 `aeb` namespace，文字为红色 `AEB-T`，白色 alpha 0.92 底板配黑色描边。普通 EM 的 `showDebugObstacles`（界面中文名为 **目标过滤**）会同步作用于 AEB 目标；seek/清理会清空缓存。

确认当前板卡有障碍物和 AEB 状态输入；检查 synthetic topic 是否生成、普通 EM 的 **目标过滤**、`is_debug_obstacle` 值和 AEB 子项是否开启，以及时间基准和 TF。
