# FileDescriptorSet 生成

## 概述

将 `proto/` 下 281 个自定义 proto 文件编译为自包含的 **FileDescriptorSet (FDS)** 二进制，供 protobuf.js 和其他反射式解码工具统一使用。

`proto-decoded/` 下的 JSON 数据通过 `datatype` 字段指向 FDS 中的具体 message 类型，从而完成从原始二进制数据到可读 JSON 的映射。

## `datatype` 与 proto 的映射规则

JSON 中的 `datatype` 字段按最后一个 `.` 拆分为 package 和 message name：

```
"chassis_msgs.msg.ChassisInfo"
  │                  │
  └─ proto package    └─ proto message name
```

在 protobuf.js 中查找：

```js
const root = await protobuf.load('proto-desc/file_descriptor_set.bin');
const msgType = root.lookupType('chassis_msgs.msg.ChassisInfo');
```

**已知别名**（结构相同，仅命名不同）：

| JSON datatype | FDS 中实际类型 | 原因 |
|---|---|---|
| `tf_msgs.msg.TFMessage` | `tf2_msgs.msg.TFMessage` | ROS1 → ROS2 包名重命名 |

## 缺失的外部依赖

`proto/` 中的部分文件 import 了 ROS2 标准包，但这些包的 proto 定义不在仓库中。`scripts/generate-fds.sh` 自动创建最小 stub：

| 缺失包 | 涉及 message | 被哪些 proto 引用 |
|---|---|---|
| `std_msgs` | Header, Bool, String | 广泛使用（Header 几乎每个模块都 import） |
| `geometry_msgs` | Vector3, Quaternion, Transform, TransformStamped | `tf2_msgs`, `perception_em_msgs` |
| `sensor_msgs` | Image, PointCloud2 | `canbus_sensor_msgs/CameraSplicing`, `LidarSplicing` |
| `rviz_overlay_msgs` | OverlayText | JSON 数据中有，proto 中无原始定义 |
| `visualization_msgs` | Marker, MarkerArray | JSON 数据中有，proto 中无原始定义 |

stub 是**最小字段定义**，只保证 protoc 能编译通过。实际解码时字段语义由线上数据驱动，stub 中的字段定义只影响类型推断。

## 使用方式

### JavaScript / TypeScript

```typescript
import protobuf from 'protobufjs';

// 一次性加载 FDS，获取所有 type 的 root
const root = await protobuf.load('proto-desc/file_descriptor_set.bin');

// 根据 JSON 的 datatype 字符串查找对应的 message type
function lookupByDatatype(root: protobuf.Root, datatype: string): protobuf.Type {
  // 处理已知别名
  const aliases: Record<string, string> = {
    'tf_msgs.msg.TFMessage': 'tf2_msgs.msg.TFMessage',
  };
  const name = aliases[datatype] ?? datatype;
  return root.lookupType(name);
}

// 解码二进制 payload → JSON
const msgType = lookupByDatatype(root, 'chassis_msgs.msg.ChassisInfo');
const decoded = msgType.decode(rawBuffer);
const json = msgType.toObject(decoded, { defaults: true });
```

### CLI 检查

```bash
# 查看 FDS 中包含哪些 file/proto
protoc --decode=google.protobuf.FileDescriptorSet \
  -I proto proto/standard_file_descriptor.proto \
  < proto-desc/file_descriptor_set.bin

# 重新生成 FDS（proto 更新后运行）
./scripts/generate-fds.sh
```

## 脚本行为

`scripts/generate-fds.sh` 做了 4 件事：

1. **检测/安装 protoc**：从 GitHub releases 下载 v27.3 到 `/tmp`，不污染系统路径
2. **创建 stub**：为上述 5 个缺失包创建最小 proto 定义
3. **编译 FDS**：`protoc --include_imports --descriptor_set_out`，293 个 proto → 163KB 的 `.bin`
4. **输出使用说明**：打印 JS 和 CLI 的用法提示

`--include_imports` 确保 FDS 自包含——运行时不需要原始 `.proto` 文件，也不存在缺失依赖问题。

## 架构影响

FDS 的引入改变了 `parseChannel` 的 type 查找方式：

```
之前:
  proto 文件 → 独立编译 → 各自的 descriptor
  → parseChannel() 中逐个加载 → 类型系统零散

之后:
  proto 文件 → scripts/generate-fds.sh → 统一的 file_descriptor_set.bin
  → protobuf.load() 一次加载 → Root 包含所有类型
```

对 converter 的影响：`fromSchemaName` 的匹配仍然基于字符串精确相等，因此别名（如 `tf_msgs` → `tf2_msgs`）需要在使用侧处理，不在 FDS 层面解决。

## 相关文件索引

| 文件 | 作用 |
|------|------|
| `scripts/generate-fds.sh` | FDS 生成脚本 |
| `proto-desc/file_descriptor_set.bin` | 生成的 FDS（293 proto，163KB） |
| `proto/` | 原始 proto 文件（含 stub） |
| `proto-decoded/*.json` | 解码后的 JSON 数据，datatype 指向 FDS 中的类型 |
| `packages/mcap-support/src/parseProtobufSchema.ts` | FDS → protobufjs Root 的解析逻辑 |
| [[proto-compatibility]] | Proto 更新兼容机制 |