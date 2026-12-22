# ebag 帧数据提取工具

> 总览见 [README.md](./README.md)

## 用途

`scripts/dump-ebag-frames.ts` 从 ebag 文件中提取并解码指定数量的消息帧。复用项目现有的 EbagReader、msgDefParser 和 parseChannel，与浏览器端使用完全相同的解析逻辑。

适用于：
- 快速查看 ebag 中有哪些 topic 和消息类型
- 检查特定 topic 的消息内容和字段值
- 对比 ebag 内嵌 proto schema 与 `proto/` 目录下的原始 proto 是否一致
- 导出结构化 JSON 供其他工具分析

## 用法

```bash
npx tsx scripts/dump-ebag-frames.ts <ebag_file> [选项]
```

### 选项

| 选项 | 说明 | 默认值 |
|------|------|--------|
| `--count N` | 输出帧数，0 = 全部 | `10` |
| `--topic TOPIC` | 只输出指定 topic 的消息 | 不过滤 |
| `--raw` | 输出原始 hex 而非解码后的 JSON | 关闭 |
| `--schema` | 只输出连接列表和 schema 信息，不提取消息 | 关闭 |
| `--json` | 输出结构化 JSON（适合程序处理） | 关闭（人类可读格式） |
| `--output DIR` | 输出到目录，见下方"文件输出模式" | stdout |

### 示例

```bash
# 查看所有 topic 和前 10 条消息
npx tsx scripts/dump-ebag-frames.ts data.ebag

# 只看 schema，不提取消息
npx tsx scripts/dump-ebag-frames.ts data.ebag --schema

# 只看 /tf topic 的前 20 帧
npx tsx scripts/dump-ebag-frames.ts data.ebag --topic /tf --count 20

# JSON + 分文件输出（推荐）
npx tsx scripts/dump-ebag-frames.ts data.ebag --json --output ./dump/

# 只看 /pnc/control 的 100 帧，输出为分文件
npx tsx scripts/dump-ebag-frames.ts data.ebag --topic /pnc/control --count 100 --json --output ./dump/

# 查看 raw protobuf 二进制（hex）
npx tsx scripts/dump-ebag-frames.ts data.ebag --topic /pnc/safety_control --raw --count 1
```

## 输出格式

### 文件输出模式（`--output DIR`）

`--output` 指定一个目录，消息按帧分文件写入：

```
DIR/
├── _summary.json                          ← 文件信息 + 102 个连接 schema
├── 0001-pnc_safety_control.json           ← Frame 1
├── 0002-data_interface_sensor_front_short_camera_image_jpg.json
├── 0003-mcu_data_source_radar.json
├── 0004-debug_tool_viz_ego_model.json
├── ...
└── 0010-data_interface_chassis_chassis_info.json
```

文件名格式：`{NNNN}-{safe_topic_name}.json`

- `NNNN` — 4 位序号，从 0001 开始
- `safe_topic_name` — topic 路径中的 `/` 替换为 `_`，去头尾斜杠

不加 `--json` 时，人类可读输出写入 `_dump.txt`。

### 人类可读模式（默认，stdout）

```
# Version: revision 201
# Connections: 102, Chunks: 19260
# Time range: 1779096029.397919007 → 1779096089.549907859

# ====== Connections (102) ======

## Connection 7: /pnc/safety_control
   datatype: safety_msgs.msg.SafetyOutput
   md5sum: *
   msg_def size: 4154 bytes
   Schema OK (7 types)
     - safety_msgs.msg.SafetyOutput
     - safety_msgs.msg.SafetyMonitorDebug
     - safety_msgs.msg.SafetyControlDebug
     - std_msgs.msg.Header
     - builtin_interfaces.msg.Time
     - common_msgs.msg.StatusPb
     - common_msgs.msg.Header

# ====== Messages ======
# (first 10 frames)

--- Frame 1 ---
  topic: /debug_tool/safety_monitor_overlay
  datatype: rviz_overlay_msgs.msg.OverlayText
  time: 1779096029.397919007
  raw_size: 112 bytes
  decoded: {
    "action": 0,
    "width": 200,
    ...
  }
```

### JSON 模式（`--json`）

**加 `--output DIR`**（推荐）：每个帧独立文件，加上 `_summary.json`。每个帧文件内容：

```json
{
  "index": 1,
  "topic": "/pnc/safety_control",
  "datatype": "safety_msgs.msg.SafetyOutput",
  "time": { "sec": 1779096029, "nsec": 397919007 },
  "rawSize": 307,
  "decoded": { "header": { ... }, "risk_type": 0, ... }
}
```

**不加 `--output`**：summary + frames 全部输出到 stdout（适合管道处理）。

## 架构

```
ebag 文件
  │
  ├── node:fs (fs.readSync) → NodeFilelike adapter
  │     └── 实现 @lichtblick/rosbag 的 Filelike 接口
  │
  ├── EbagReader (eager 模式)
  │     ├── 解析文件头、连接记录、chunk info
  │     ├── 按需解压 chunk (BZ2 via @lichtblick/wasm-bz2)
  │     └── 提取消息数据
  │
  ├── msgDefParser.parseEbagMsgDef()
  │     └── msg_def → FileDescriptorSet (topological sort + dedup)
  │
  └── parseChannel() (from @lichtblick/mcap-support)
        └── FileDescriptorSet → protobufjs type tree → deserializer
```

## 兼容性说明

- 脚本使用 `tsx` 直接运行 TypeScript 源文件，无需预先构建
- `Filelike` 适配器用 `fs.readSync` 实现，与浏览器端 `BlobReader` 行为一致
- BigInt 值（protobuf int64/uint64）自动转为 number 以便 JSON 序列化
- `Uint8Array` 字段（protobuf bytes）在 JSON 模式下转为 `{_bytes: [...]}` 数组
- `--raw` 模式跳过 protobuf 反序列化，直接输出 hex，用于检查无法解码的数据
