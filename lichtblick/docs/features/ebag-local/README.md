---
status: done
owner: dw
source_paths:
  - packages/suite-base/src/players/IterablePlayer/Ebag/
  - packages/suite-base/src/players/IterablePlayer/IterablePlayer.ts
  - packages/suite-base/src/players/IterablePlayer/IIterableSource.ts
  - packages/suite-base/src/players/IterablePlayer/BufferedIterableSource.ts
  - packages/suite-base/src/players/IterablePlayer/CachingIterableSource.ts
  - packages/suite-base/src/players/IterablePlayer/WorkerSerializedIterableSource.ts
  - packages/suite-base/src/players/IterablePlayer/DeserializingIterableSource.ts
  - packages/suite-base/src/players/normalizeMessageTimestamps.ts
  - packages/suite-base/src/dataSources/EbagLocalDataSourceFactory.ts
  - packages/suite-base/src/dataSources/RemoteDataSourceFactory.tsx
  - packages/suite-base/src/util/getNewConnection.ts
  - packages/suite-base/src/util/BrowserHttpReader.ts
  - packages/suite-base/src/util/readHttpRanges.ts
  - packages/suite-base/src/util/FetchReader.ts
  - packages/suite-base/src/util/CachedFilelike.ts
  - packages/suite-base/src/players/IterablePlayer/shared/
  - scripts/check-ebag-remote.mjs
last_updated: 2026-10-10
---

# ebag 数据源集成

> 多文件使用说明：[多文件数据](../../user-guide/business/data-connectivity/multiple-files.md)

> 用户帮助文档：[ebag-local 使用说明](../../user-guide/business/data-connectivity/ebag-local.md)

> 产品思考见 [design.md](./design.md)

## 集成范围

| 功能 | 状态 |
|------|------|
| 本地 .ebag 文件（文件选择器 + 拖拽） | 已实现 |
| 远程 .ebag 文件（HTTP URL, Range 流式播放） | 已实现 |
| Topic 列表 + 消息类型 + 消息数量 | 已实现 |
| Protobuf 消息反序列化 | 已实现 |
| 消息播放 + Seek | 已实现 |
| 多文件同步播放（本地 / 远程） | 已实现 |
| 3D 面板（雷达点云、PointCloud2 等） | 已实现 |
| 远程首帧按需索引，随后后台完整消息索引 | 已实现 |
| Zstd chunk 解压（ebag_reader 新格式） | 已实现 |
| 仅使用基础两级索引，忽略追加扩展 | 已实现 |
| 索引驱动的 chunk 裁剪（时间 + topic） | 已实现 |
| 远程 seek 索引优先回填（缺失 topic 不扫描正文） | 已实现 |

## 数据流

```
一个或多个 ebag 文件 (本地 File[] 或远程 URL[])
    │
    ├── BlobReader (本地, blob.slice() 按需读磁盘)
    │   或 CachedFilelike + BrowserHttpReader (远程, HTTP Range)
    │   └── Filelike 接口: read(offset, length) + size()
    │
    └── EbagReader (Worker 内, 通过 Filelike 按需读)
          ├── 版本行 + File Header              (4KB)
          ├── Connection + Chunk Info Records    (从 index_pos 按声明数量分窗读取)
          ├── [eager] 全量 Index Records / [remote] 首帧按需，随后后台批量索引
          └── 播放时按需解压 Chunk → 提取消息

    ┌─────────┘
    │
    ├── EbagIterableSource (ISerializedIterableSource)
    │     ├── initialize(): Filelike → EbagReader → Initialization
    │     ├── messageIterator(): 全局索引 / chunk 迭代 → 按时间 yield
    │     └── getBackfillMessages(): 反向查找
    │
    ├── 多文件：MultiIterableSource → 时间归并 / topic 合并 / 最新回填
    ├── EbagIterableSourceWorker.worker.ts (Comlink Worker)
    ├── WorkerSerializedIterableSource (主线程代理)
    └── IterablePlayer → MessagePipeline → PanelAPI → 面板
```

## 关键设计决策

| 决策 | 选择 | 理由 |
|------|------|------|
| 文件读取抽象 | `Filelike` 接口 | 本地/远程统一接口 |
| 本地文件读取 | `BlobReader` | `blob.slice()` 按需读取，避免 NotReadableError |
| 远程文件读取 | `BrowserHttpReader` + `CachedFilelike` | HTTP Range 请求，单文件 200MiB；多文件总 200MiB 均分 |
| 本地索引加载 | eager 模式（open 时全量加载） | 磁盘 I/O 延迟低，无网络往返 |
| 远程索引加载 | 首帧 lazy，随后多范围后台建立完整索引；连续正文按块合并，seek 只读命中块 | 避免打开时遍历详细索引，兼顾首帧和连续下载效率 |
| Chunk 缓存 (eager) | LRU 3 个解压 chunk | 内存与解压开销平衡 |
| Chunk 缓存 (lazy) | LRU 50 个解压 chunk | 详细索引独立保留，完整压缩正文按需解压 |
| msg_def 解析 | `protobufjs/ext/descriptor` | 项目已有依赖 |
| BZ2 解压 | `@lichtblick/wasm-bz2` | 项目已有 |
| Zstd 解压 | `@lichtblick/wasm-zstd` | 兼容 ebag_reader `--compress zstd` |
| 尾部索引扩展 | 不探测、不解析 EBAGIDX1；按声明数量读取基础目录 | 基础两级索引已足够；兼容已有追加扩展文件 |
| 索引驱动裁剪 | 基础 ChunkInfo 粗筛选，已加载的 IndexData 精确筛选 | 减少远程 Range 请求与解压 |
| 时间范围 | 本地用 IndexData，远程打开时用 ChunkInfo | 不依赖追加扩展 |
| 播放时间来源 | Index Records 的 sec/nsec | ChunkInfo packed time 可能不准确 |
| 仿真时间模式 | 全局选择“落盘 / 到达时间”后，以 Index Record 时间作为消息有效时间 | 仿真可能保留旧 `common_header.timestamp_sec`；原字段仍保留供诊断 |
| 缺失 `md5sum` | 连接记录仍可读取，并汇总输出警告 | protobuf 解码使用 `message_definition`，不依赖 MD5 |
| 缺失或损坏 `message_definition` | 同类型连接复用有效 schema；无可用 schema 的连接跳过并告警 | 避免无 schema 的 topic 在播放器中持续产生解码错误 |

## 源文件清单

### 新增

```
packages/suite-base/src/players/IterablePlayer/Ebag/
  EbagReader.ts                             ebag 二进制格式解析器
  msgDefParser.ts                            msg_def → FileDescriptorSet
  EbagIterableSource.ts                      ISerializedIterableSource 实现
  EbagIterableSourceWorker.worker.ts         Comlink Worker 入口
packages/suite-base/src/dataSources/
  EbagLocalDataSourceFactory.ts              本地文件工厂
```

### 修改

```
packages/suite-base/src/constants/allowedFileExtensions.ts     +1  EBAG 扩展名
packages/suite-base/src/index.ts                               +2  导出
packages/suite-web/src/WebRoot.tsx                             +2  Web 端注册
packages/suite-desktop/src/renderer/Root.tsx                   +2  Desktop 端注册
packages/suite-base/src/dataSources/RemoteDataSourceFactory.tsx +12 远程 worker + 扩展名
```

## 子文档路由

| 文档 | 内容 |
|------|------|
| [impl.md](./impl.md) | 实现分篇索引与缺失 schema 的处理规则 |
| [impl-reading-strategy.md](./impl-reading-strategy.md) | 当前读取策略快照、缓存边界与 C++ 读写对齐 |
| [impl-format.md](./impl-format.md) | ebag 二进制格式规范（文件布局、op code、时间编码、msg_def） |
| [impl-remote.md](./impl-remote.md) | 远程流式播放与 lazy 索引（eager/lazy 双模式、缓存策略） |
| [impl-buffering.md](./impl-buffering.md) | 首帧门槛、暂停预读、连续 Range 与缓存预算 |
| [impl-index-preload.md](./impl-index-preload.md) | 后台完整消息索引、多范围 HTTP 与回退、LAN Nginx 对照采样 |
| [impl-dump-tool.md](./impl-dump-tool.md) | 帧数据提取工具 `dump-ebag-frames.ts` |
| [design.md](./design.md) | 产品思考：为什么这样设计、已知局限、未来方向 |

## 已知问题记录

| 问题 | 根因 | 修复 |
|------|------|------|
| 文件选择器对话框不消失 | 工厂只检查 `args.file`，未检查 `args.files?.[0]` | `args.file ?? args.files?.[0]` |
| NotReadableError | File 对象经 Comlink 传到 Worker 后句柄丢失 | 改用 `BlobReader` |
| ArrayBuffer OOM | 大文件整体 `new ArrayBuffer(file.size)` | Filelike + 按需读取 |
| BigInt(undefined) 崩溃 | protobuf 可选字段反序列化后成员 undefined | `normalizeTime()` 替换 raw cast |
| endTime 异常 | ChunkInfo packed time 数据损坏 | 改用 Index Records 计算时间范围 |
| 远程全量下载 | `fetch(url).blob()` 全量下载 | EbagReader 重构为 Filelike |
| 远程 open 请求过多 | eager 模式下每个 chunk 一次 Range 请求 | 远程走 lazy 模式 |

## 远程读取边界修复（2026-10-08）

- 兼容现有 BOS CORS 未暴露 Content-Range 的配置：要求 206 与精确可见 Content-Length，并验证正文长度；无法校验偏移与总大小。可见的错误 Content-Range 仍拒绝。
- 远程 seek 先利用基础目录过滤连接和块，再并发读取块后 Index Data；无消息命中的块不下载正文，索引小请求不做 50MiB 预读，最多 8 块一批。
- 已找到最新消息的 topic 不再触发更早的无关块索引读取；远程 ebag 的元数据与随机读取关闭通用字节预读，精确读取结果仍进入 200MiB LRU 缓存。

- 通用缓存的 50MiB 预读目标不再截短更大的必需范围；远程 ebag 不启用这项预读。
- 按时间区间筛选所有候选块，重叠组内合并消息索引；不依赖块时间随文件位置单调递增。Seek 回填保留每个 topic 的最新消息。
- Lazy 详细索引按块只提交一次；索引先完整解析后提交。同块并发加载复用同一个 Promise，数据缓存淘汰后重读不追加索引。
- 在缓存接收字节前校验 206、Content-Range、已知文件大小与可见 Content-Length；流式检查正文长度。错误响应会报错，避免错位缓存。
- 当时连续播放与历史查询采用整块读取；后续索引优先与按需调度修复见下节。
- 当时采用 8MiB 对齐预取；后续取消相邻正文预取，避免稀疏回填放大下载。
- 定向验证：`node scripts/check-ebag-remote.mjs`，不启动 Jest 或浏览器。覆盖 60MiB CachedFilelike 读取、51 块缓存淘汰、重叠/乱序块、时间排序、回填、全历史对齐块预取以及错误 HTTP 响应。

## 远程按需调度修复（2026-10-09）

- 初次调度修复将连续迭代切为索引优先；后续为减少小请求改为下节的小块整读、大块索引优先与渐进排序。
- 首帧等待门槛与缓存目标独立：远程 ebag 为 100ms / 10 秒；暂停时 producer 继续预读，并在首帧或初始 seek 回填完成后启动 BlockLoader。默认历史查询保留完整范围。
- 精确读取先复制缓存中的有效部分，仅下载缺口；重叠的进行中请求共享字节，失败后可重试。
- 不按 8MiB 对齐扩大随机读取；首帧之后连续消费合并物理相邻候选块，最多 8MiB / 256 块。回填仅取命中正文缺口。

## 请求次数优化（2026-10-09）

- 首帧阶段不超过 128KiB 的小块整读，最多合并 16 块 / 1MiB；大块先索引后正文。首帧窗口输出后切换到 8MiB 的连续范围预算，seek 回填始终索引优先。
- 用项目已有 heap-js 基于块时间下界逐步激活索引，避免输出前遍历整个链式重叠组。
- 正确性边界：闭区间、乱序物理块、同时间消息、缓存淘汰后重读和 seek 结果保持一致；保留与 MCAP 相同的有界后台预加载语义。

## 后台完整索引（2026-10-09）

- 首帧窗口输出并继续消费，或初始回填返回后，后台最多 4 路批量加载块头和块后 IndexData；每批最多 64 个范围 / 8MiB。支持 multipart/byteranges 的服务端可显著减少请求；不支持时回退到最多 4 路单范围。
- 索引按块原子提交，独立于正文缓存；后续回填使用全局排序索引。播放继续使用渐进队列和连续块预取，避免切换策略改变当前迭代器顺序。
- 保存块压缩描述；命中消息后读取完整 compressedSize 正文，Zstd/BZ2 整块解压，消息 offset 只用于解压后缓冲区。缓存淘汰后不再重读块头和 IndexData。
- 定向验证包括真实 Zstd WASM 压缩/解压、51 块 LRU 重读、多范围校验/回退/取消和并发复用；浏览器结果见 [后台索引实现](./impl-index-preload.md)。

## CORS 隐藏能力声明的兼容（2026-10-09）

Accept-Ranges 未暴露或没有声明 bytes 时，BrowserHttpReader 改用严格 bytes=0-0 探测，而非直接拒绝。复用 FetchReader 的 206、可见 Content-Range/Content-Length 与完整正文长度校验；Range 被忽略返回 200 时仍取消并拒绝。LAN 服务实际支持单范围但未暴露能力头时可以打开；多范围 OPTIONS 失败仍按已有机制回退。

## 移除追加尾索引（2026-10-09）

删除 EBAGIDX1 解析、CRC、扩展统计与摘要裁剪，只保留 File Header → Connection/ChunkInfo → 块后 IndexData 路径。目录从 index_pos 起按 conn_count + chunk_count 停止解析，按 1MiB 窗口读取；最后一窗可能包含不足 1MiB 的追加字节，但不再下载整个扩展或探测 EOF。已有扩展文件仍能打开，Zstd/BZ2 解压与后台详细索引策略保持有效。验证包含追加垃圾、跨窗口 schema、目录截断、非法长度以及真实文件索引与正文读取。

本轮验收：定向 TypeScript 检查、远程 smoke 脚本、文档链接/feature 检查及 docs:build 通过。实际 none / Zstd 文件均解析 120 connections、3,812 chunks 并读取中间块正文；打开逻辑读取分别为 2,800,646B / 3,149,824B。Playwright CLI 打开 LAN 的 all.zstd.ebag，3D 与视频首帧有输出，控制台无 error（仍有文件 schema 等告警）。版本保持当前值。

## 多文件验收（2026-10-10）

本地多选/拖拽与远程多 URL 已接入统一时间轴，按原始时间戳同步播放，支持重叠文件与分片间隔。轻量 smoke 覆盖 ebag 与 MCAP 回归，文档链接/feature 检查及 docs:build 通过。定向 TypeScript 与 HEAD 对照未新增诊断（两项既有 MuiDataGrid 类型错误）；多文件入口与共享层定向 ESLint 通过。未运行 Jest 或浏览器验证，版本号经用户确认递增为 1.25.13。
