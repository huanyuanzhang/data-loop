# 自定义 DB3 消息定义 — 遗留实现细节

> 架构与废弃边界见 [README.md](./README.md)。

> **已废弃**：以下内容只描述保留的历史容错实现。不要更新 `custom-ros2-msgs.json`、生成脚本或加载逻辑来适配新的 proto、消息字段或可视化功能。

## JSON 格式

`custom-ros2-msgs.json` 是一个 `Map<fullName, MessageDefinition>` 的 JSON 序列化：

```json
{
  "chassis_msgs/msg/ChassisInfo": {
    "name": "chassis_msgs/msg/ChassisInfo",
    "definitions": [
      { "type": "std_msgs/Header", "name": "header", "isComplex": true, "isArray": false },
      { "type": "float64", "name": "pedal_output", "isComplex": false, "isArray": false },
      { "type": "uint8", "name": "RELEASE", "isConstant": true, "value": 1, "valueText": "1" }
    ]
  }
}
```

- key 为 ROS2 全名格式：`<pkg>/msg/<TypeName>`
- `MessageDefinition` 结构与 `@lichtblick/message-definition` 一致
- BigInt 常量值在生成时转为 Number

## 冻结的生成脚本

历史命令为 `node scripts/generate-ros2-msgs-json.js [output-path]`。该脚本已废弃，不再作为任何新消息或 proto 更新的生成步骤。

- 默认输出到 `packages/suite-web/public/custom-ros2-msgs.json`
- 使用 `@lichtblick/rosmsg` 的 `parse(content, { ros2: true, skipTypeFixup: true })`
- `skipTypeFixup` 因为子类型引用不在同一文件中，无法自动解析
- 兼容两种目录结构：
  - `<pkg>/share/<pkg>/msg/<Name>.msg`（ROS2 install layout）
  - `<pkg>/<Name>.msg`（flat layout）

## 加载流程

```
RosDb3IterableSource.initialize()
  │
  ├── SqliteSqljs 初始化 + bag.open()
  ├── readTopics() + messageCounts()
  │
  ├── #fetchCustomDefinitions()
  │     → fetch(`${self.location.origin}/custom-ros2-msgs.json`)
  │     → 失败静默返回空 Map
  │
  ├── allDefinitions = Map([...ROS2_TO_DEFINITIONS, ...customDefs])
  │
  └── 遍历 topicDefs
        → allDefinitions.get(topicDef.type)
        → 找到 → 收集依赖链 → stringify → schemaData
        → 未找到 → warn alert，跳过该 topic
```

### 依赖链构建

对于每个 topic 的消息类型，递归收集所有复杂子类型：

1. 从根类型开始，遍历 `definitions` 中 `isComplex === true` 的字段
2. 在 `allDefinitions` 中查找子类型
3. 找到则加入处理队列，继续递归
4. 未找到则 push warn alert，`continue` 跳过（不再 throw）
5. 所有收集到的类型通过 `stringify()` 拼接为 `schemaData`

下游 `parseChannel()` 解析 `schemaData` 生成 `MessageReader` 用于 CDR 反序列化。

## Desktop 端

`webpackRendererConfig.ts` 的 CopyPlugin 将 `custom-ros2-msgs.json` 复制到 renderer 输出目录，确保 Electron 环境下也能通过 `self.location.origin` 访问。

## 远程 db3 文件访问

除了本地 `File[]`，`RosDb3IterableSource` 也支持通过 HTTP(S) URL 打开远程 `.db3` 文件。

### 入口

`RemoteDataSourceFactory` 注册了 `.db3` 扩展名：用户在 "Remote file" 连接表单填入 `https://.../foo.db3` 即可触发。多 URL 场景要求全部是 `.db3`（同 `RemoteDataSourceFactory` 对所有扩展的约束）。

### 全量下载

`.db3` 是 SQLite 数据库，`@lichtblick/rosbag2-web` 的 `SqliteSqljs` 需要把整个文件作为 `Uint8Array` 喂进去，不支持 HTTP Range 随机读（与 Ebag/MCAP 的 Range-based lazy read 不同）。流程：

```
initialize()
  │
  ├── if source.type === "remote"
  │     ├── push info alert: "Downloading remote db3 file, this may take a while…"
  │     ├── try fetch(url)
  │     │     └── catch → throw Error 提示 "服务器需启用 CORS 或下载到本地打开"
  │     ├── 非 2xx → throw Error(status + statusText)
  │     └── arrayBuffer() → new SqliteSqljs(new Uint8Array(buf))
  │
  └── if source.type === "local"
        └── files.map(f => new SqliteSqljs(f))
```

### 用户提示

下载阶段推一条 `severity: "info"` 的 `PlayerAlert`，附 tip 解释为何无法 Range 读取。该 alert 最终在 `AlertsList` 中展示，让用户知道"为什么一直在 loading"。

### 已知限制

- 大文件（数百 MB）会阻塞初始化，内存占用也翻倍（`arrayBuffer` + sql.js 内部复制）
- 没有下载进度条，只有 info alert 静态提示
- **跨域 CORS 必须配置**：fetch 会触发浏览器 CORS 策略，静态服务器需返回 `Access-Control-Allow-Origin: *`（或具体 origin）。未配置时 fetch 抛 TypeError，初始化报错并提示用户"服务器需启用 CORS 或下载到本地打开"
- 不支持鉴权 headers（走 `fetch(url)` 默认策略），需鉴权时请先下载到本地再打开

### 未来处理

不再升级此能力。确认没有历史依赖后，另建专门变更整体删除自定义定义 JSON、加载分支和桌面复制配置。


## 历史 msg 文件来源

`proto/msg/` 目录从 `bai-server:~/work/db3_reader/install_x86/` 拉取，与 `proto/interface_msgs/` 下的 proto 定义一一对应。包含 18 个包：

`calibration_msgs` `canbus_sensor_msgs` `chart_msgs` `chassis_msgs` `common_msgs` `control_msgs` `diagnose_msgs` `driver_msgs` `hmi_msgs` `localization_msgs` `perception_em_msgs` `perception_nn_msgs` `planning_msgs` `platoon_control_msgs` `routing_msgs` `safety_msgs` `v2v_adapter_msgs` `viewlane_msgs`

## 命名格式约定

| 场景 | 格式 | 示例 |
|------|------|------|
| JSON key / `ROS2_TO_DEFINITIONS` key | 全格式 `pkg/msg/Type` | `chassis_msgs/msg/ChassisInfo` |
| `MessageDefinition.name` 属性 | 短格式 `pkg/Type` | `chassis_msgs/ChassisInfo` |
| db3 topic type（数据库存储） | 全格式 `pkg/msg/Type` | `chassis_msgs/msg/ChassisInfo` |
| `.msg` 文件中字段引用 | 短格式 `pkg/Type` | `std_msgs/Header header` |
| 裸类型名（同包引用） | 仅 `Type` | `StatusPb status` |

`resolveType()` 函数统一处理三种输入格式（短格式、裸名、全格式），输出全格式用于 Map 查找。

## 裸类型名解析

`.msg` 文件中同包引用常使用裸名（如 `StatusPb`、`Debug`），需按父包上下文解析：

1. **依赖链构建时**：`resolveType(type, currentPkg)` 将裸名解析为 `pkg/msg/Type`
2. **stringify 前预处理**：将定义中所有裸复杂类型名替换为 `pkg/Type`（短格式），避免下游 `parse()` 的 `fixupTypes` 遇到多包同名类型歧义

## 历史已知问题

| 问题 | 影响 topic | 原因 | 状态 |
|------|-----------|------|------|
| CDR 偏移错误 | `/pnc/control`, `/v2v/pnc/control` | `control_msgs/Control.msg` 定义与 db3 录制时版本不一致 | 不修复：该能力已废弃 |

## 遗留限制

- 自定义类型引用的标准 ROS2 子类型（如 `std_msgs/Header`）必须存在于 `ROS2_TO_DEFINITIONS` 中，否则会 warn
- JSON 文件 457KB，首次加载有轻微延迟；不再优化
- 目前不支持 `.srv` 和 `.action` 定义（db3 不涉及）
- 若 msg 定义与 db3 录制时的版本不一致，可能出现 CDR 反序列化偏移错误
