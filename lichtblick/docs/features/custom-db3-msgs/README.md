---
status: deprecated
owner: dw
source_paths:
  - packages/suite-base/src/players/IterablePlayer/rosdb3/RosDb3IterableSource.ts
  - packages/suite-base/src/dataSources/RemoteDataSourceFactory.tsx
  - packages/suite-web/public/custom-ros2-msgs.json
  - scripts/generate-ros2-msgs-json.js
  - packages/suite-desktop/src/webpackRendererConfig.ts
  - packages/suite-base/src/components/MessagePathSyntax/messagePathsForDatatype.ts
last_updated: 2026-09-02
---

# 自定义 DB3 消息定义加载（已废弃）

> 产品边界见 [design.md](./design.md) · 实现细节见 [impl.md](./impl.md)

> **已废弃**：不再支持或维护自定义 ROS2 `.db3` topic 的解析。本 feature 的代码和静态 JSON 仅保留为历史数据的非阻塞容错；后续 proto、消息语义和可视化开发无需、也不得以它为兼容性约束。

## 问题

ROS2 `.db3` 文件本身不含消息定义（schema），原始代码只支持标准 ROS2 类型（`ROS2_TO_DEFINITIONS`），自定义消息类型（如 `chassis_msgs`、`perception_em_msgs` 等）无法解析，打开 db3 时所有自定义 topic 被跳过并告警。

## 遗留行为

历史实现会将自定义 `.msg` 预编译为 JSON，页面启动时 fetch 后与标准 ROS2 定义合并。该行为暂未删除，但资源缺失时已降级为空定义集，标准 ROS2 DB3 初始化不会因此失败。

```
proto/msg/<pkg>/share/<pkg>/msg/*.msg (270 个)
    │
    ├── scripts/generate-ros2-msgs-json.js
    │   └── @lichtblick/rosmsg parse() → MessageDefinition
    │
    └── public/custom-ros2-msgs.json (457 KB)
        │
        └── RosDb3IterableSource.initialize()
            → fetch JSON → 合并到 allDefinitions
            → resolveType 统一类型名格式
            → 裸类型名预处理
            → topic 解析 + 依赖链构建 + schemaData 生成
```

## 维护边界

| 项目 | 约束 |
|------|------|
| 新 proto / message 改动 | 不更新 `custom-ros2-msgs.json`、生成脚本或自定义 DB3 定义 |
| 自定义 DB3 topic | 不保证可解析；无法解析时按 topic 告警/跳过 |
| 标准 ROS2 DB3 topic | 继续走标准 `ROS2_TO_DEFINITIONS`，不在本 feature 的废弃范围内 |
| 未来处理 | 确认无历史依赖后，另建变更整体删除 JSON、加载逻辑和桌面复制配置 |

## 文件清单

| 文件 | 作用 |
|------|------|
| `scripts/generate-ros2-msgs-json.js` | 已废弃的历史生成脚本，不再作为更新入口 |
| `packages/suite-web/public/custom-ros2-msgs.json` | 冻结的遗留静态定义，不再与 proto 同步 |
| `packages/suite-base/src/.../rosdb3/RosDb3IterableSource.ts` | 保留尽力加载和失败降级；不再扩展自定义定义支持 |
| `packages/suite-base/src/.../MessagePathSyntax/messagePathsForDatatype.ts` | 修复缺失类型崩溃（throw → 空结构降级） |
| `packages/suite-base/src/dataSources/RemoteDataSourceFactory.tsx` | 注册 `.db3` 远程入口 |
| `packages/suite-desktop/src/webpackRendererConfig.ts` | CopyPlugin 复制 JSON |
| `proto/msg/` | .msg 源文件（从 db3_reader 拉取） |

## 历史验证记录

使用 `E2521_1927_Master_bag` db3 文件（22435 条消息，40+ topics）验证：

- 270 个自定义消息定义正确加载
- 绝大部分 topic（3D 场景、Gauge、Plot、State Transitions）正确解析和可视化
- `/pnc/control` 因 msg 定义版本差异有 CDR 偏移（非代码问题）

## 子文档路由

| 文档 | 内容 |
|------|------|
| [design.md](./design.md) | 废弃原因、保留边界和未来完整移除条件 |
| [impl.md](./impl.md) | 遗留加载流程、降级行为和维护禁区 |
