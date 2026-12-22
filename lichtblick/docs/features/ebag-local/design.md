# ebag 数据源集成 — 产品思考

> 技术实现见 [README.md](./README.md)

## 解决什么问题

Apollo Pavaro 平台的开发者使用 ebag 格式录制车辆传感器数据（激光雷达点云、底盘状态、摄像头等）用于离线分析。在 Lichtblick 中直接打开 ebag 文件，无需格式转换即可可视化、回放这些数据，大幅减少 Apollo 开发者的调试周期。

## 为什么这样设计

### 1. 为什么基于 ROS1 Bag 2.x 扩展而非 rosbag2

ebag 文件格式实际上是 **ROS1 Bag 2.x 协议**的扩展（相同的 OP code 体系、相同的 Header k=v 编码、相同的 bz2 chunk 结构），而不是 rosbag2 的 sqlite/.db3 格式。这是 Apollo 团队的历史选择：
- ROS1 Bag 2.x 格式更简单（无 sqlite 依赖），C++ 读写实现轻量
- 团队在 Bag 2.x 基础上加入了 protobuf schema 自描述（msg_def），规避了 ROS 的 md5sum schema 分发问题
- 纯 append-only 的序列化格式比 sqlite 更适合车载录制场景（写入性能、崩溃恢复）

我们在 Lichtblick 中选择了直接解析这个格式，而不是要求用户先转换——转换会增加工具链复杂度。

### 2. 为什么选择 Filelike 抽象而非整文件 ArrayBuffer

最初实现用 `fetch().arrayBuffer()` 或 `file.arrayBuffer()` 整文件加载到内存。遇到三个问题后彻底推翻：
- **NotReadableError**: File 对象通过 Comlink（Structured Clone）传到 Worker 后，文件句柄锁丢失，`arrayBuffer()` 失败
- **OOM**: 几 GB 的 ebag 文件直接 `new ArrayBuffer(file.size)` 崩溃
- **远程流式播放**: 远程 URL 需要等待整文件下载才能开始解析，大文件等待数分钟

改用 `Filelike` 接口后：本地用 `blob.slice()` 按需读取，远程用 HTTP Range 请求按需下载。`open()` 阶段读取文件头和 `index_pos` 起按 `conn_count` / `chunk_count` 声明数量确定的基础目录，播放时按候选块解压。远程 ebag 使用精确范围读取和缓存，避免随机 seek 时旧位置的字节预读竞争带宽。

### 3. 为什么 protobuf schema 是自包含的

ebag 的 `msg_def` 字段包含完整的 `FileDescriptorProto` 依赖链（通过嵌套 protobuf wire format 包装），这使得不同 topic 用同一种消息类型时可以共享 Schema，且不需要额外的 .proto 文件分发。这与 MCAP 的 `schema` 字段设计思路一致，可以直接复用 `parseProtobufSchema` 管线。

## 参考的外部资源

- Apollo Pavaro 的 C++ ebag reader：`ebag.h`/`ebag.cc`/`ebag_structures.h`（Apollo 仓库内部）
- ROSBag 2.x 格式规范：ROSBag 项目 wiki
- MCAP 的 protobuf schema 处理模式：作为 schema encoding/decoding 管线的参考

## 已知局限

- **远程跳转**：使用基础两级索引，用文件头和 Chunk Info 定位块后 Index Data 做索引优先回填。稀疏 topic 可能需要读取许多小索引；首帧和首次回填仍按需读取；之后后台批量建立完整索引，完成后回填使用全局索引，正文仅在消息命中时下载。
- **远程预加载**：首帧门槛 100ms 与前台缓存目标 10 秒独立。暂停时也继续预读；首帧之后启动 512MiB 上限的全历史订阅缓存，图表历史不裁成局部窗口。缓存时长受 topic 数据率与容量限制，不保证整文件驻留。

- **BOS CORS 兼容**：Content-Range 未暴露时按 206 与精确可见 Content-Length 兼容，仍验证正文长度，但无法校验偏移和总大小。推荐暴露 Content-Range；可见的错误范围仍拒绝。

- **压缩格式**: 支持 none/bz2/zstd（zstd 依赖 `@lichtblick/wasm-zstd`），不支持 lz4
- **本地大文件 open**: eager 模式下仍需遍历所有 chunk 读 Index Records，超大文件（>10GB）open 时间较长
- **远程服务端**: 必须实际返回正确的 206/Content-Range；跨域推荐暴露 Accept-Ranges 和 Content-Range。Accept-Ranges 不可见时，以单字节 Range 验证实际能力；Content-Range 可见时启用完整范围校验。
- **远程下载量**: 整块读取和全历史订阅仍可能扩大累计下载量；Zstd/BZ2 消息 offset 是解压后的偏移，命中任一消息也必须取得完整压缩正文；单次逻辑读取上限为 200MiB 缓存容量。随机读取不启用通用 50MiB 预读；连续消费在首帧后最多合并 8MiB 的相邻候选块。
- **重叠块**: 根据时间下界逐步激活索引；多个块具有同一起始时间时仍需先读取它们的索引，可能增加首条消息等待。
- **多文件时间对齐**：按已有落盘时间戳合并；不修正设备间时钟偏移或漂移，不按文件名猜测分片，不自动扫描目录。重叠文件的同 topic 消息全部保留。
- **i18n**: 显示名称、描述文案当前硬编码英文

## 未来可能的方向

- lz4 解压支持：引入对应的 wasm 模块（zstd 已支持）
- 目录级导入与分片发现：当前用户明确选择要合并的文件。
- 预加载策略：进一步区分前台与后台订阅的带宽优先级，避免全历史查询争用首帧之后的播放带宽
- 真正的 Kahn 拓扑排序（当前 msgDefParser 实现有缺陷）
- i18n 文案接入 `src/i18n/en.ts` 和 `zh.ts`
- 服务端索引缓存：首次打开后服务端缓存解析好的索引

## Range 请求次数与字节量的平衡

对连续消费的小块，块头、索引、正文三次网络往返比有限整块读取更贵。首帧先按物理目录选择小块整读，最多合并 1MiB / 16 个连续候选块；首帧窗口输出后，按消费位置向前合并最多 8MiB / 256 块，预取候选时间下界限制在后续 10 秒内。不跨过不相关块，不做字节对齐；单块超出预算仍索引优先，回填始终先索引后正文。消息排序使用块起始时间作为下界逐步激活索引，避免链式重叠阻塞首条输出；相同时间保持稳定顺序。

## 首帧后建立完整索引

块后 IndexData 不属于 chunk 的压缩正文，可根据块头记录的 compressedSize 单独定位。后台先批量读块头，再批量取详细索引；每个 HTTP GET 最多 64 个范围，4 路任务并发。首帧不等待这项工作，不支持多范围的服务端回退到单范围；失败仍允许前台独立重试。已有索引和压缩描述保留在内存，正文继续受 LRU 和消费位置约束。完整索引用于精确裁剪及 seek，播放保留连续块合并策略。

这增加一次全文件索引的固定流量与长期索引内存，收益是减少后续 seek 的索引往返。它不允许在 Zstd/BZ2 压缩块内按消息偏移直接请求字节，也不代表全文件正文已经缓存。

多范围服务能力是这项设计的性能条件。仅支持单范围或对多范围只返回首段时，
兼容回退会把批次拆成大量 200B 块头与小索引请求。2026-10-10 的 LAN Nginx
验证确认，正确的 multipart 响应能启用已有客户端批量路径，显著减少小请求；
这是部署带来的读取效率优化，正文下载量仍由订阅、缓存和压缩块决定。
观测数据与限制见 [后台索引实测](./impl-index-preload.md#lan-文件服务切换-nginx2026-10-10)。

## 为什么移除追加尾索引

基础 Connection/ChunkInfo 与块后 IndexData 已提供 schema、候选块目录和逐消息位置。追加 EBAGIDX1 重复这些元数据，且全段 CRC 校验增加打开下载量；读取器因此统一走基础路径，不再解析或信任扩展统计与摘要。已有带扩展的文件无需重写。基础目录采用 1MiB 读取窗口，降低往返次数；最后一窗允许少量尾部余读，不保证零扩展字节传输，但不随扩展大小全量增长。稀疏 topic 首次回填仍可能需要多批 IndexData，后台完整索引完成后直接查询。

## 多文件方案

本地多选、拖拽与远程 URL 列表使用同一多源聚合管线，复用已有 heap-js 和 MCAP 合并机制，无新增依赖。每个文件读取自己的 protobuf 定义；合并视图按 topic/schema 汇总解码定义，发生冲突时沿用首次定义并告警，要求同名 topic 与 schema 保持兼容。选择基于绝对时间而非起点归零，保留录制间隔，支持不同传感器文件的重叠时间段；跳转后每个 topic 仅输出目标时间之前的最新消息。
