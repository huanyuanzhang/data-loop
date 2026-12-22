# ebag 二进制格式规范

> 总览见 [README.md](./README.md)

## 文件总体布局

```
┌──────────────────────────────────────────────────┐
│ 版本行: "#ROSBAG V2.1\n" (可变长度, ASCII)       │
├──────────────────────────────────────────────────┤
│ File Header Record (OP=0x03)                      │
│   [header_len: uint32 LE]                        │
│   [header: key=value]                             │
│     op=0x03, index_pos=<pos>, conn_count=<N>,     │
│     chunk_count=<M>                               │
│   [data_len: uint32 LE]                          │
│   [padding: 补齐至 4KB]                           │
├──────────────────────────────────────────────────┤
│ Chunk 1                                           │
│   ├── Chunk Header (OP=0x05)                      │
│   │     [header_len] [op=0x05, compression="bz2", │
│   │      size=<uncompressed_size>]                │
│   │     [compressed_size: uint32 LE]              │
│   ├── Chunk Data (compressed_size bytes, none/bz2/zstd)
│   │     解压后 = 若干条 Record                     │
│   └── Index Records (OP=0x04)                     │
│         每个 connection 一条:                       │
│         [header_len] [op=0x04, conn=<id>,          │
│          ver=1, count=<N>]                        │
│         [data_len = N * 12 bytes]                 │
│         [N 条: sec:4, nsec:4, offset:4]            │
├──────────────────────────────────────────────────┤
│ Chunk 2 ... M                                     │
├──────────────────────────────────────────────────┤
│ Connection Records (OP=0x07), 共 N 条              │
│   每条: 两层 header 连续（无 data_len 间隔）:       │
│   [header_len] [op=0x07, topic, conn]              │
│   [header_len] [type, message_definition,             │
│                 md5sum（可选）]                        │
├──────────────────────────────────────────────────┤
│ Chunk Info Records (OP=0x06), 共 M 条              │
│   每条:                                            │
│   [header_len] [op=0x06, ver=1, chunk_pos,         │
│    start_time, end_time, count]                    │
│   [data_len] [K 条: connection_id:4 + count:4]     │
├──────────────────────────────────────────────────┤
│ 历史追加扩展（可选，Lichtblick 忽略）        │
│   Statistics / Connection / Chunk /                 │
│   Chunk-Connection / Section Directory / Footer v1  │
└──────────────────────────────────────────────────┘
```

## Record 通用格式

```
[header_len: uint32 LE] [header bytes] [data_len: uint32 LE] [data bytes]
```

## Header 编码

Header 是 key=value 对序列。每个 field：

```
[field_len: uint32 LE] [key=value, 共 field_len 字节]
```

以**第一个** `=` 为 key/value 分隔符。二进制 value 可能包含 `=` 字节值。

## Op Code

| Op | Name | 位置 |
|----|------|------|
| 0x01 | OP_MSG_DEF | legacy，chunk 内可能出现，解析时跳过 |
| 0x02 | OP_MSG_DATA | chunk 内，消息正文 |
| 0x03 | OP_FILE_HEADER | 文件头（4KB 填充后） |
| 0x04 | OP_INDEX_DATA | 每个 chunk 的压缩数据之后 |
| 0x05 | OP_CHUNK | 每个 chunk 的开头 |
| 0x06 | OP_CHUNK_INFO | 尾部索引区 |
| 0x07 | OP_CONNECTION | 尾部索引区 |

## 关键 Header Field

| Field | 含义 | 值类型 | 出现位置 |
|-------|------|--------|----------|
| `op` | Record 类型 | uint8 | 所有 Record |
| `topic` | 话题名 | string | CONNECTION |
| `conn` | 连接 ID | uint32 | CONNECTION, INDEX_DATA |
| `index_pos` | 尾部索引区起始位置 | uint64 | FILE_HEADER |
| `conn_count` | 连接数量 | uint32 | FILE_HEADER |
| `chunk_count` | Chunk 数量 | uint32 | FILE_HEADER |
| `compression` | "none"/"bz2"/"zstd" | string | CHUNK |
| `size` | 未压缩大小 | uint32 | CHUNK |
| `start_time` | chunk 起始时间 | packed uint64 | CHUNK_INFO |
| `end_time` | chunk 结束时间 | packed uint64 | CHUNK_INFO |
| `chunk_pos` | chunk 文件偏移 | uint64 | CHUNK_INFO |
| `message_definition` | protobuf schema (msg_def) | string | CONNECTION 第二层 header |
| `md5sum` | ROS 消息 MD5；读取时不用于 protobuf 解码，缺失仅记录警告 | string | CONNECTION 第二层 header（可选） |

## 时间编码

**Chunk Info Records（packed uint64）：**
```
packed = ((uint64_t)nsec << 32) | ((uint64_t)sec & 0x1FFFFFFFF)
sec  = packed & 0x1FFFFFFFF      // 低 33 位
nsec = packed >> 32               // 高 32 位
```

EbagReader 实现中使用 `packed & 0xffffffffn` 取秒（32 位），与标准有 1 位偏差。

**Index Records（两个独立 uint32 LE）：**
```
sec:  uint32 LE
nsec: uint32 LE
offset: uint32 LE   ← 在解压后缓冲区的偏移，不是文件偏移！
```

## msg_def 格式

Connection Record 中 `message_definition` 字段，自定义 protobuf wire format：

```
RecordProtoDesc {
    field 1 (tag 0x0a): bytes = FileDescriptorProto
    field 2 (tag 0x12): bytes = 嵌套的 RecordProtoDesc（依赖链，repeated）
}
```

自包含——包含完整 proto 依赖链，不同 topic 用同一种消息类型时共享 Schema。

解析算法 (`parseEbagMsgDef`)：遍历顶层字段，tag 0x0a 直接解码 FileDescriptorProto，tag 0x12 递归处理嵌套依赖。

## 历史追加扩展的兼容

部分转换工具生成的文件在基础目录后追加 EBAGIDX1 扩展（统计、连接/块摘要、段目录与固定 64B Footer）。Lichtblick 不探测、解析或校验这些内容，基础目录解析按文件头的 conn_count / chunk_count 结束；扩展不存在、损坏或截断都不改变读取路径。文件头 index_pos 和块后 IndexData 保留，最后一个 chunk 的索引边界仍是 index_pos，不能改用物理 EOF。

基础目录分窗读取可能顺带取得最后一窗中的少量追加字节，但不会主动获取完整扩展。Zstd 支持独立于该扩展，仍要求完整压缩正文才能解压。

## 消息数据提取

1. 根据 `IndexEntry.chunk_pos` 定位 chunk
2. 读 Chunk Header → compression, compressed_size
3. 读 compressed_size 字节 → 解压（none / BZ2 / Zstd）
4. 在解压缓冲区中从 `IndexEntry.offset` 开始：
   - 读 header_len + header + data_len
   - op 为 OP_MSG_DEF(0x01) 或 OP_CONNECTION(0x07) → 跳过
   - op 为 OP_MSG_DATA(0x02) → 提取
   - bagRevision > 200: 消息数据直接在 data_len 后
   - bagRevision <= 200: 跳过 4 字节 connection ID（ebag V2.1 不会触发）
