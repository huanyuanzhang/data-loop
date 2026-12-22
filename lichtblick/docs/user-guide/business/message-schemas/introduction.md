---
order: 1
title: Message Schemas（消息架构）
description: 了解 Lichtblick 支持的 Message Schema、编码以及 ROS 和 TypeScript 集成方式。
keywords: [Message Schema, schema, Protobuf, JSON Schema, ROS, TypeScript]
---

# Message Schemas（消息架构）

Lichtblick 依赖结构化 Message Schema，确保数据可以被准确可视化和处理。遵循支持的 Schema 规范，就能充分使用平台的可视化工具。

:::warning 关于 Foxglove 引用的说明

在部分文档和代码中，你可能仍会看到 **Foxglove** 或 Foxglove 软件包的引用。这些引用源于 Lichtblick 从 Foxglove 项目派生的历史。Lichtblick 正在持续移除 Foxglove 代码依赖并替换这些引用。

感谢你在平台持续完善并对齐 Lichtblick 独立发展目标期间的耐心。如果对这些引用有疑问或遇到相关问题，请联系支持团队。

:::
## 支持的架构格式

Lichtblick 支持多种消息格式，可以接入不同的数据源：

- Protobuf
- JSON Schema
- ROS 1
- ROS 2
- TypeScript
- FlatBuffers

如果现有消息格式不在列表中，可以使用消息转换器扩展将其转换为兼容架构。

### 使用 Protobuf 和 JSON Schema

要在 Lichtblick 中使用 Protobuf 或 JSON Schema，请按以下步骤操作：

1. **Protobuf**：在项目中加入所需的 `.proto` 文件。可以通过 WebSocket 连接发布数据，也可以将数据记录到 MCAP 文件。
2. **JSON Schema**：同样，将所需的 `.json` 架构文件复制到项目中。

**Protobuf 时间格式说明**：使用 `google.protobuf.Timestamp` 或 `google.protobuf.Duration` 时，Lichtblick 使用 `sec` 和 `nsec` 字段表示时间值，而不是 `seconds` 和 `nanos`。这样可以统一用户脚本、消息转换器和其他平台组件中的时间与时长格式。

对于 JSON Schema，可以直接通过 `@foxglove/schemas` npm 软件包导入架构：

```typescript
import { CompressedImage } from "@foxglove/schemas/jsonschema";
```

Lichtblick 还为 Python、JavaScript 和 C++ 提供实时数据处理的 WebSocket 库，并提供用于记录预录制数据集的 MCAP writer。实际示例请参阅 **使用 MCAP 记录机器人数据**文章。

### 无架构 JSON 支持

Lichtblick 通过 MCAP 支持无架构 JSON 消息。要发送没有架构的 JSON 数据：

1. 将通道的消息编码设置为 `json`。
2. 将架构 ID 设置为 `0`，表示没有关联架构。

详情请参阅 [MCAP 通道规范](https://mcap.dev/spec#channel-op0x04)。

## ROS 集成

Lichtblick 为 ROS 1 和 ROS 2 提供专用 ROS 消息软件包。集成步骤如下：

1. 安装 [foxglove_msgs](https://index.ros.org/r/foxglove_msgs/) 软件包。
2. 为你的 ROS 版本安装对应软件包：

```sh
sudo apt install ros-noetic-foxglove-msgs # ROS 1
```

```sh
sudo apt install ros-galactic-foxglove-msgs # ROS 2
```

3. 将所需架构导入 ROS 项目，然后开始发布数据：

```python
from foxglove_msgs.msg import Vector2

...
msg = Vector2()
msg.x = 0.5
msg.y = 0.7
```

## TypeScript 集成

Lichtblick 架构可以作为 TypeScript 类型导入，用于类型检查和消息验证：

1. **在 TypeScript 项目中**：直接从 `@foxglove/schemas` npm 软件包导入类型：

```typescript
import { Point2 } from "@foxglove/schemas";

const myImage: Point2 = { x: 1, y: 2 };
```

这些类型兼容 JavaScript WebSocket 或 MCAP 项目，也可以在 Lichtblick 用户脚本面板中编写自定义数据转换脚本时使用。
