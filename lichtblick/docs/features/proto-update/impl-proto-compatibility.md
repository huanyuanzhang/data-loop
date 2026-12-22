# Proto 更新兼容机制

## 概述

Lichtblick 中 proto 定义以 `FileDescriptorSet` 二进制形式嵌入在数据文件 (ebag/MCAP) 中。播放时从数据文件读取 schema，通过 `protobufjs.Root.fromDescriptor()` 动态构建类型系统，然后按 **schema 名称字符串**精确匹配 converter。

当前代码不依赖版本号或 schema hash。一般字段由各数据文件的 descriptor 动态解码；PNC 对少量明确从 `uint32` 迁移为 enum 的字段配置了语义归一化：新 descriptor 输出枚举名字符串，旧 descriptor 继续输出数字，由展示层保留旧值映射。

## 数据流

```
proto 文件 → protoc 编译 → FileDescriptorSet 嵌入数据文件
    → EbagIterableSource/McapIterableSource 读取 schema
    → protobufjs.Root.fromDescriptor() 构建类型树
    → parseChannel() 生成 datatypes + deserializer
    → DeserializingIterableSource 反序列化消息
    → messageConverters 按 schemaName 匹配 converter
    → converter 将自定义 proto 字段映射为 Foxglove 标准 schema
    → 面板渲染
```

## 兼容策略

### 1. Proto 定义层面（最根本的保障）

后端更新 proto 时，必须遵守 Protobuf 的兼容规则：

```protobuf
// 旧版本
message Objects {
  int32 id = 1;
  float x = 2;
  float y = 3;
}

// 正确的新版本 - 兼容
message Objects {
  int32 id = 1;
  float x = 2;
  float y = 3;
  float z = 4;          // 新增字段，用新 field number
  int32 type = 5;       // 新增字段
  reserved 6;
  reserved "confidence"; // 删除字段：reserve number + name，防止复用
}
```

**规则**：

- 永远不要修改已有字段的 **field number**
- 新增字段用新的 field number
- 删除字段用 `reserved` 标记，防止 number 被复用
- 重命名字段可以（反序列化靠 number），但变更字段语义不行
- 旧 parser 遇到未知字段自动跳过，新 parser 遇到缺失字段取默认值

### 2. Converter 层面

Converter 当前已有 `??` 兜底容错。但字段类型变更时无法检测。

注册位置：

- `packages/suite-base/src/messageConverters/calibrationConverter.ts`
- `packages/suite-base/src/messageConverters/radarConverter.ts`
- `packages/suite-base/src/messageConverters/builtinConverters.ts`

匹配机制：`packages/suite-base/src/components/PanelExtensionAdapter/renderState.ts:210-224`

```typescript
for (const converter of messageConverters) {
  if (converter.fromSchemaName === topic.schemaName) {
    if (!convertibleTo.includes(converter.toSchemaName)) {
      convertibleTo.push(converter.toSchemaName);
    }
  }
}
```

### 3. Schema 名称策略

**推荐：保持 schemaName 不变** — proto 遵守兼容规则更新，converter 跟着改，新旧数据都能正常播放。

备选：schemaName 加版本后缀（如 `ObjectsV2`），每个版本独立 converter。缺点是 converter 数量膨胀。

### 4. md5sum 变更检测（可选增强）

ebag 格式中包含 `md5sum` 字段（`EbagReader.ts:360-364`），当前只读取未使用：

```typescript
// EbagReader.ts 中的读取
const md5sum = this.#readStringField(h2, "md5sum");
const conn: EbagConnection = { id, topic, datatype, md5sum, msg_def, header: h2 };
```

可作为未来增强点：对比实际 md5sum 与预期值，不一致时 warning 或 fallback。

### 5. PNC uint32 → enum 兼容

`planning_msgs.msg.Planning` 与 `safety_msgs.msg.SafetyOutput` 保持 schemaName 不变，并由 Ebag/MCAP 携带各自录制时的 descriptor。`parseProtobufSchema()` 只对配置清单中的 PNC 字段检查 descriptor 类型：

- 字段仍为 `uint32`：保持数字，供旧录像使用旧值映射。
- 字段已经是 enum：根据该 descriptor 的枚举表输出字符串，并将对应 Lichtblick datatype 标记为 `string`，保持消息值与字段类型一致。
- descriptor 中不存在对应字段：不做处理。
- 未列入配置的嵌套 enum：继续保持数字，避免改变既有 Converter、Message Path 与用户脚本行为。

该策略直接使用内嵌 schema 的字段语义，不需要维护发布版本号或 schema hash。当前配置覆盖 Planning 顶层类型字段、LaneChange/LaneBorrow 状态、候选轨迹动作枚举，以及 SafetyOutput 的 risk/error 字段。

## 兼容性矩阵

| 变更类型                    | 兼容性                      | 需要做什么                                               |
| --------------------------- | --------------------------- | -------------------------------------------------------- |
| 新增字段                    | 自动兼容                    | 可选：更新 converter 使用新字段                          |
| 删除字段                    | 自动兼容（取默认值）        | converter 中 `??` 兜底即可                               |
| 修改 field number           | **不兼容**                  | 需要后端提供新 schema name，新建 converter               |
| 修改字段类型                | 通常**不兼容**              | 需要逐项评估 wire type 与业务语义；不能默认兼容          |
| 正整数 `uint32` 改 enum     | wire 层兼容，语义可能不兼容 | PNC 使用 descriptor 驱动的字符串枚举，并为旧数字保留映射 |
| 重命名 schema               | **不兼容**                  | 新的 `fromSchemaName` 匹配不到旧 converter               |
| 字段从 optional 变 repeated | **不兼容**                  | 访问方式从 `msg.field` 变为 `msg.field[]`                |

## 相关文件索引

| 文件                                                                            | 作用                                                                      |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `packages/mcap-support/src/parseProtobufSchema.ts`                              | Proto schema 解析入口，处理去重、Timestamp/Duration 修补、TYPE_BYTES 兼容 |
| `packages/mcap-support/src/protobufDefinitionsToDatatypes.ts`                   | Proto 类型 → Lichtblick MessageDefinitionMap 转换                         |
| `packages/mcap-support/src/parseChannel.ts`                                     | 按 messageEncoding 分发解析器                                             |
| `packages/suite-base/src/players/IterablePlayer/Ebag/EbagIterableSource.ts`     | ebag 数据源，构建 TopicWithDecodingInfo                                   |
| `packages/suite-base/src/players/IterablePlayer/Ebag/EbagReader.ts`             | ebag 二进制解析，含 md5sum 读取                                           |
| `packages/suite-base/src/players/IterablePlayer/Ebag/msgDefParser.ts`           | ebag msg_def → FileDescriptorSet 转换                                     |
| `packages/suite-base/src/players/IterablePlayer/DeserializingIterableSource.ts` | 使用反序列化器解码消息                                                    |
| `packages/suite-base/src/messageConverters/builtinConverters.ts`                | Converter 注册入口                                                        |
| `packages/suite-base/src/components/PanelExtensionAdapter/renderState.ts`       | Converter 匹配逻辑                                                        |
| `proto/`                                                                        | 上游 proto 定义文件                                                       |
| `docs/task/private-data/proto-categorization.md`                                | ~190 个私有 proto 文件的分类评估                                          |
| `docs/task/private-data/quick-reference.md`                                     | 三步骤集成指南                                                            |
