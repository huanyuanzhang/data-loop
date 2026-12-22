# 远程 ebag 流式播放与 lazy 索引

> 总览见 [README.md](./README.md)

本页的 200MiB 指单文件默认预算；远程多文件共享总 200MiB，按文件数量均分，每文件保留独立 reader 与索引。多源时间归并和回填见 [impl.md](./impl.md#多文件同步播放)。

## Filelike 抽象

所有文件读取通过 `Filelike` 接口统一：

```typescript
interface Filelike {
  read(offset: number, length: number): Promise<Uint8Array>;
  size(): number;
}
```

| 场景 | 实现 | 机制 |
|------|------|------|
| 本地文件 | `BlobReader` | `blob.slice(offset, offset+length).arrayBuffer()` |
| 远程文件 | `BrowserHttpReader` + `CachedFilelike` | HTTP Range 请求 + 200MiB VirtualLRUBuffer |

## eager vs lazy 双模式

`EbagReader` 通过 `mode` 参数选择索引加载策略：

```
constructor(filelike: Filelike, mode: "eager" | "lazy" = "eager")
```

### eager 模式（本地文件）

```
open():
  ① readRange(0, 4096)           → File Header
  ② 从 index_pos 分窗读取        → 按 conn_count / chunk_count 读取基础目录
  ③ for each chunk（最多 16 个并发）：
       readRange(chunk.pos, 200)   → Chunk Header
       readRange(idxStart, ~)      → Index Records
  → 文件头 + 基础目录窗口 + 2N 次 I/O（N = chunk 数，受控并发）
```

本地磁盘 I/O 延迟低，全量预加载 Index Records 可接受。后续 `messageIterator()` 用全局排序索引 + 二分查找快速定位。

BZ2 WASM 解码器在 `open()` 开始时异步预热，与上述索引 I/O 并行执行；`open()` 返回前仍会等待解码器完成，保证首个 BZ2 chunk 解压不引入额外的串行等待。

前台首帧读取完成后才启动 `BlockLoader` 的全量后台预加载，避免它与首帧读取共用 worker 解压器，造成缓存进度先于画面但反过来拖慢画面。

### lazy 模式（远程文件）

```
open():
  ① readRange(0, 4096)           → File Header
  ② 从 index_pos 分窗读取        → 按 conn_count / chunk_count 读取基础目录
  → 文件头 + 基础目录窗口；实际 HTTP 请求另含能力探测 GET 与缓存影响
```

Index Records **不在 open 时全量加载**，首帧按候选块加载；首帧窗口输出并继续消费或初始回填完成后，后台批量建立完整详细索引。见 [后台索引](./impl-index-preload.md)。
本地和远程统一使用基础两级索引，不探测 EOF Footer、不解析 EBAGIDX1。文件头的 index_pos 定位 Connection/ChunkInfo，ChunkInfo 提供候选块位置；已有追加扩展的文件也可读取。远程初始时间范围由 ChunkInfo 推算，本地从 IndexData 计算。

`#readBaseDirectory()` 按 1MiB 窗口缓存和扫描恰好 conn_count + chunk_count 条记录，校验地址、op、头长度、ChunkInfo 的 count×8 数据长度及完整响应长度。Connection 的数据区仍是第二层 header，保留原有 1MiB 长度上限。最后一窗可能顺带读取不足 1MiB 的追加字节，解析停止于基础目录；不发独立 EOF 请求，不完整下载大型扩展。目录损坏仍报错，追加字节损坏不影响基础路径。

`messageIterator()` 用基础 ChunkInfo 的时间和连接计数粗筛候选块，已加载的 IndexData 进一步精确筛选，
按块起始时间排序。优先队列存放已激活块的下一条消息：只有未激活块的起始时间
不晚于下一条待输出消息时才加载它的索引；时间相同也必须先激活，避免遗漏或乱序。
链式时间重叠不会再要求先读取整组索引。索引与正文分别缓存。

## lazy chunk 加载流程

首帧阶段，小块（块头 + 正文 + 索引不超过 128KiB）整读，最多合并 16 块 / 1MiB；
大块索引优先。首帧窗口输出后按物理相邻候选块合并最多 256 块 / 8MiB，不做对齐扩读。
seek 回填始终索引优先。完整调度、Worker 批次边界与缓存预算见 [impl-buffering.md](./impl-buffering.md)。

正文只在输出时解压，整读的小块复用已有原始字节；none 暂不做逐消息读取。Zstd/BZ2 始终取得完整压缩正文再解压，IndexData 的 offset 仅用于解压后的缓冲区。
连续预取可能包含无命中正文，是减少网络往返的有界代价。单块超预算时仍索引优先。
`readExact` 保留补缺口及进行中请求复用。

## Chunk 边界计算

```typescript
function getChunkEndPos(chunkIdx: number): number {
  if (chunkIdx + 1 < chunks.length) {
    return Number(chunks[chunkIdx + 1].pos) - 1;  // 下一 chunk 开头 -1
  }
  return Number(indexPos) - 1;  // 最后 chunk: 尾部索引区开头 -1
}
```

利用相邻 chunk 的 pos 差值，无需额外 I/O。

## 缓存策略

| 参数 | eager | lazy |
|------|-------|------|
| 解压 chunk 缓存 | LRU 3 个 | LRU 50 个 |
| 原始数据缓存 | — | CachedFilelike 200MiB |
| 缓存内容 | 解压后消息缓冲区 | 解压后消息缓冲区 + Index Records（内存） |

lazy 模式保留更多已解压 chunk，命中时可跳过网络 I/O 和解压。块描述与详细索引独立保留；未命中正文时只读完整压缩 payload，不重新取块头与索引。
详细索引在解压数据淘汰后保留，以块位置标记是否已提交；重读仅更新数据缓存。
索引先解析到临时 Map，完整成功后才合并，避免失败重试留下半份索引。
同块正在进行的 lazy 加载复用一个 Promise，失败后移除，允许后续重试。

远程 ebag 的文件头、尾部目录和详细索引都使用 `CachedFilelike.readExact()`，命中缓存
直接返回，未命中时发起独立精确 Range 并写入共享 LRU 缓存，不启动连接调度器的预读。
连续消费按阶段预算合并候选块，索引和已缓存正文通过精确缺口读取复用。
单次逻辑读取仍不超过缓存容量（远程 ebag 为 200MiB）。完整起止的历史查询仍可能读取全部命中块。

## lazy 消息迭代器

首帧等待门槛与缓存目标分别为 100ms / 10 秒。暂停仍向前预读，首帧或初始 seek
回填完成后启动 BlockLoader，默认图表历史查询保持完整范围。
详见 [首帧与缓存调度](./impl-buffering.md)。

打开文件时先解析每个连接的 `message_definition`。如果某连接缺少定义或定义不可用，会尝试复用文件中同一 `datatype` 的有效 protobuf schema。仍找不到时，该连接不会进入 topic 列表、消息迭代或回填，播放器给出一条警告；其余连接照常播放。本地和远程 ebag 使用同一处理方式。protobuf 消息没有 schema 时无法还原字段，因此不能直接关闭解码器的 schema 检查。

消息读取顺序：

1. 遍历目录按时间和 topic 选候选块，物理块序号保留用于边界和同时间排序。
2. 待输出消息与未激活块时间下界比较，按需要激活索引。
3. 块内精确筛选后按消息时间、offset、connection 排序；队列跨块按时间、物理块序号、offset、connection 排序。
4. 输出时加载正文并复制 payload；解压缓存淘汰后可重读，但详细索引只提交一次。

## lazy 回填消息

完整后台索引就绪后，回填反向查全局消息索引，只下载命中正文。就绪前，`getBackfillMessages()` 按块 endTime 降序遍历，而非按物理位置
反向遍历。先从已解析且可解码的连接中排除不存在的订阅 topic，再利用基础 Chunk Info
的连接计数与可选尾部摘要排除无关块。候选块按 8 块一批并发读取块头和块后
Index Data；这些小范围请求使用 `CachedFilelike.readExact()` 直接取精确范围，
绕过串行连接调度和 50MiB 预读，仍使用共享字节缓存，由 `BrowserHttpReader` 校验 HTTP Range。
找到一个 topic 的消息后，后续批次跳过只包含已找到且无法更新的 topic 的旧块；
稀疏 topic 不再强迫读取无关块索引。只有详细索引中找到比当前结果更新、且不晚于目标时间的消息时才下载正文。详细索引在解压缓存
淘汰后仍保留，正文重读不会重复提交索引。每个 topic 保留不晚于 target time
的最新消息；只有找到所有仍可用的 topic，
并且剩余块的 endTime 都早于每个 topic 的最佳时间时，才提前停止。这样重叠块
中的更新消息不会被较后写入、时间更早的块遮蔽。完整 ebag
根据文件头的 `index_pos` 和 Chunk Info 的物理块位置定位块后 Index Data。

## HTTP Range 校验与服务端配置

### BOS CORS 兼容路径

现有 BOS 配置未暴露 Content-Range。该头不可见时，读取器接受 206 且可见
Content-Length 精确等于请求长度的响应，继续校验实际正文是否短读或超长。
该兼容路径无法校验偏移和总大小；可见但错误的 Content-Range 仍拒绝。
Accept-Ranges 不可见时，open 用一次 bytes=0-0 的单范围 GET 验证能力；必须为 206，长度和正文精确为 1B。可见 Content-Range 仍须匹配起止和总大小。推荐暴露两者以避免探测并恢复完整校验。
以下完整校验说明适用于 Content-Range 可见的响应。

`BrowserHttpReader.open()` 探测文件总大小；后续 fetch 将预期起点、终点和总大小
传给 `FetchReader`。接收层在发出 data 事件前要求响应为 206，且 Content-Range
准确对应请求和已知文件大小；有可见 Content-Length 时也必须与请求长度一致。
传输层 Content-Encoding 需为空或 identity，避免浏览器自动解码后破坏字节偏移。
流式读到末尾不足长度时报错；超过长度的片段不进入缓存。普通无范围预期的
FetchReader 调用保留原有行为。部分响应的字段含义见 [RFC 9110 §14.4](https://www.rfc-editor.org/rfc/rfc9110.html#section-14.4)。

浏览器跨域时，服务端必须允许 GET，推荐在 Access-Control-Expose-Headers
中暴露 **Accept-Ranges、Content-Range**。前者缺失时走实际能力探测；缺少 Content-Range
时使用上述长度兼容路径；忽略 Range 返回 200 仍报错。完整总大小校验可以发现长度变化；
本次没有增加 ETag/If-Range 版本锁定，同大小内容被替换仍需服务端保证 URL 稳定。

Nginx 多范围部署要求与 LAN 对照采样见 [后台索引说明](./impl-index-preload.md#nginx-多范围部署与验收)。

## 定向验证与性能边界

运行 `node scripts/check-ebag-remote.mjs`：真实 TypeScript 读取器经 esbuild 打包，
以合成二进制 ebag 和模拟 Fetch 流验证；schema/BZ2 与应用服务被隔离，Zstd 使用真实 WASM；测试
压缩类型为 none/zstd，不依赖网络、浏览器或 Jest。覆盖 60MiB 缓存读取、续读、错误
状态/区间/总大小/正文长度、同块并发、51 块 LRU 淘汰后重读、重叠/乱序时间块、
闭区间、跨块排序、缺失 topic 零请求、并发精确读取、稀疏 topic 的无关块裁剪、只读索引与最新消息回填，以及部分缓存补缺口、重叠进行中请求复用、大块空窗口不读取正文、小块合并请求预算、链式重叠首条输出和全历史消息完整性。检查脚本每次创建并清理独立临时目录。

该脚本只验证上述正确性；真实网络采样单独记录在 [impl-buffering.md](./impl-buffering.md)。打开所需元数据大小取决于
Connection 和 ChunkInfo 的数量（最后一窗有少量余读）；连续播放仍取完整压缩正文，跳转回填仅在索引命中时取正文。
实际传输量还受 200MiB 缓存、块大小和明确请求的全历史范围影响。

## 精确范围缺口与并发复用

`CachedFilelike.readExact` 在启动新下载前复制已缓存的相交片段，并复用相交的进行中 Promise。对缓存和进行中范围的并集计算缺口，仅请求缺口，组合成独立结果；结果不依赖后续 LRU 淘汰。进行中范围成功或失败都移除，失败允许重新请求。不相交的索引读取仍可并发。

## 历史对照采样（2026-10-09，2 秒缓冲策略）

下述是恢复 10 秒与 BlockLoader 之前的记录，不代表当前缓存策略的性能。

同一 3.79GB / 8,356 chunk 的旧格式远程文件、同一布局和 seek 位置，以 Playwright 冷启动各采样 45 秒：原路径 1,632 次 Range，其中小于 10KiB 为 1,097 次；混合路径 1,141 次，其中小于 10KiB 为 682 次。新路径最后一次请求约在 27 秒，末 10 秒为零请求；原路径末 10 秒仍有 412 次请求。采样窗口内请求字节分别约 140MB / 146MB，消费进度不同，不能作为相同消息范围的下载量比较。控制台错误均为零；该结果只针对该录制和网络。
