---
status: done
owner: dw
source_paths:
  - proto/
  - proto-decoded/
  - scripts/generate-fds.sh
  - packages/mcap-support/src/parseProtobufSchema.ts
  - packages/mcap-support/src/protobufDefinitionsToDatatypes.ts
  - packages/suite-base/src/messageConverters/builtinConverters.ts
last_updated: 2026-08-25
---

# Proto Update

Proto 定义管理、编译、兼容性维护。

## 架构概览

```
proto/*.proto (281 自定义 + 12 stub)
    │
    ├── scripts/generate-fds.sh
    │   ├── 安装 protoc (v27.3)
    │   ├── 补全缺失的外部依赖 stub
    │   └── protoc --descriptor_set_out
    │
    └── proto-decoded/file_descriptor_set.bin (163KB, self-contained)
        │
        └── protobuf.load() → Root
            │
            └── root.lookupType(datatype) → 解码二进制 → JSON
```

## 设计决策

| 决策                                     | 理由                                                                              |
| ---------------------------------------- | --------------------------------------------------------------------------------- |
| 用 FileDescriptorSet 而非独立 descriptor | 统一入口，一次加载覆盖所有类型                                                    |
| stub 而非完整 proto                      | 缺失的外部包(`std_msgs`等)仅在 ROS2 系统中可用，stub 最小化体积且足够 protoc 编译 |
| `--include_imports`                      | 确保 FDS 自包含，不依赖原始 .proto 文件                                           |
| 别名在 JS 层处理                         | `tf_msgs`→`tf2_msgs` 等差异是历史遗留，不改 FDS 即可灵活映射                      |

## 子文档路由

| 文档                                                         | 内容                                                      |
| ------------------------------------------------------------ | --------------------------------------------------------- |
| [impl-fds-generation.md](./impl-fds-generation.md)           | FDS 生成：映射规则、缺失依赖 stub、使用方式               |
| [impl-proto-compatibility.md](./impl-proto-compatibility.md) | Proto 更新兼容机制：兼容策略、md5sum 检测、converter 匹配 |

## 相关文件索引

| 文件                                                          | 作用                             |
| ------------------------------------------------------------- | -------------------------------- |
| `scripts/generate-fds.sh`                                     | FDS 一键生成脚本                 |
| `proto-decoded/file_descriptor_set.bin`                       | 编译产物                         |
| `proto/`                                                      | 上游 proto 源文件 + stub         |
| `packages/mcap-support/src/parseProtobufSchema.ts`            | FDS 解析入口                     |
| `packages/mcap-support/src/protobufDefinitionsToDatatypes.ts` | Proto type → Lichtblick 类型转换 |
