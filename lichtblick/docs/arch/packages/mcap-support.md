# mcap-support

## 基本信息

- 目录：`packages/mcap-support`
- 包名：`@lichtblick/mcap-support`
- 源码/脚本文件数：14
- 文件索引：[查看文件索引](../packages-files/mcap-support/index.md)

## 这个包干什么

`mcap-support` 提供 MCAP 及相关 schema 的解析、datatype 提取、消息反序列化和压缩格式支持。

## 为什么单独成包

协议解析和 schema 处理复杂且与 UI 无关，单独成包有利于复用、测试和隔离底层编码细节。

## 对外入口与导出

主要导出：

- `parseJsonSchema`
- `protobufDefinitionsToDatatypes`
- `parseChannel`
- `loadDecompressHandlers`
- `TempBuffer`

## 数据如何组织

围绕 schema 与 channel 解析组织：

- `ParsedChannel`
- `MessageDefinitionMap`
- 各协议格式的 datatype 转换结果
- 按压缩格式懒加载的解压 handler

## 主要模块与职责分层

- schema 解析：JSON Schema / FlatBuffer / Protobuf / ROS1 / ROS2 IDL
- channel 解析：统一入口 `parseChannel`
- 解压：`decompressHandlers.ts`
- 缓冲区：`TempBuffer.ts`

## 关键文件

- `packages/mcap-support/src/parseChannel.ts`
- `packages/mcap-support/src/parseJsonSchema.ts`
- `packages/mcap-support/src/parseFlatbufferSchema.ts`
- `packages/mcap-support/src/parseProtobufSchema.ts`
- `packages/mcap-support/src/decompressHandlers.ts`

## 如何使用

当播放器或导入流程需要把 MCAP/schema 定义转换为内部 datatype 与反序列化函数时，应统一走这个包。

## 依赖与被依赖关系

主要被 `suite-base` 的 player/reader 能力和 `suite-desktop` 的 quicklook 场景消费。

## 修改建议与风险

这是低层协议关键路径。修改后要重点关注兼容性、性能、解压流程和 datatype 推断准确性。
