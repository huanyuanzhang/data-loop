# Lichtblick ebag 当前读取策略与读写对齐

快照日期：2026-10-09。规范维护位置：Lichtblick 的 `docs/features/ebag-local/impl-reading-strategy.md`；ebag-reader 的 `docs/LICHTBLICK_EBAG_READING_STRATEGY.md` 是同内容快照。以后修改实现时同步两份，不把快照当作新的格式版本。

## 文件结构与地址约定

```text
版本行 → File Header（index_pos、conn_count、chunk_count）
       → Chunk header + payload → 该块各连接的 IndexData
       → 更多 Chunk + IndexData
index_pos → Connection × conn_count → ChunkInfo × chunk_count
```

- 只使用基础两级索引。不写、不探测、不解析额外尾扩展；旧文件追加字节忽略。
- Connection 提供 topic、类型和 protobuf message_definition；ChunkInfo 提供物理块位置、时间范围、连接消息数，用于粗筛选。
- Chunk header 提供 compression、解压后 size；record 的 data length 是存储正文大小。先读真实 header 长度才能确定正文与块后索引地址。
- IndexData 按连接记录 `(sec, nsec, offset)`，每条 12 字节；offset 指向解压后 chunk 中消息记录起点，不是压缩文件地址，也不是 protobuf payload 起点。
- ChunkInfo 的 packed time 是 `(nsec << 32) | sec`；详细索引的 sec/nsec 分开存储。播放按外层消息记录时间，不强行改写 protobuf 内部时间。
- Chunk 没有固定消息条数或固定压缩大小。当前 C++ writer 默认累计未压缩记录超过 768KiB 后关块，整条消息写完才检查 `>`，因此可超过阈值；Zstd 默认 level 3。其他生成程序可使用其他阈值，真实样本不等于默认值。
- Zstd/BZ2 必须下载完整存储 payload 再解压；块后索引可以独立读取。none 在当前 Lichtblick 中也整块读，尚未实现逐消息正文 Range。

## 打开、首帧与完整索引

1. 本地 BlobReader / 远程 BrowserHttpReader + CachedFilelike 提供统一 Filelike 接口，Worker 中 EbagReader 解析。
2. 读取版本和 File Header，从 index_pos 开始按声明记录数读取基础目录。远程以 1MiB 窗口读取；末窗可能带入不足 1MiB 的追加字节，但不会探测 EOF 或下载整个扩展。
3. 本地 eager 用 16 路加载全部详细索引，按 IndexData 确定时间范围。远程 lazy 初始化只用基础目录和 ChunkInfo 时间范围，首帧只取候选块必要索引、正文。
4. partial 迭代超过初始窗口且调用者继续消费，或成功的非空首次回填后，下一事件循环启动后台详细索引。先处理播放 anchor 后方，再补前方。
5. 后台 4 个 worker，批量探测块头并精确读取块后 IndexData；最多 64 个范围 / 8MiB，超预算单索引独立读取。通常块头探测 200B，可包含少量正文前缀，扩展头补读。
6. 逐块校验后原子提交，保留详细索引与块描述，全部完成生成全局排序索引。失败告警一次，前台可按需重试，后台本轮不自动重启。
7. 播放维持按时间下界渐进激活的 heap，不因后台完成而切换现有迭代器；同时间按物理块位置、offset、connection 排序。后续 seek/backfill 可以用全局索引。

完整索引不是完整正文，不代表 loadedRanges 已缓存，也不是下载了全文件。许多小于 10KiB 的请求可能是块头和 IndexData，而非细碎压缩消息下载。

## 正文、预读与 seek

- 首帧最低缓冲门槛 100ms；前台向前缓存目标 10 秒 / 300MiB。两者是数据跨度，与实际下载耗时分开。
- 暂停时 producer 继续预读至时间或容量预算，连续播放推进读头后继续填充。不是暂停就零请求，也不保证立即得到 10 秒。
- 首帧/首次 seek 后启动后台历史 BlockLoader，预算 512MiB。图表等完整历史订阅仍可能持续下载。
- 首帧小块整读阈值 128KiB，相邻 run 最多 16 块 / 1MiB；连续阶段最多 256 块 / 8MiB，默认向前 10 秒，受查询 end 限制。
- 仅合并物理相邻且已选择的块，不跨未选中块、不按固定大小对齐扩读。超预算单块独立整块读。
- Seek 索引优先，最多 8 块一批，找到各 topic 最新消息后停止扩展。没有命中的 topic 不为了搜索而扫描所有正文。
- 正文加载确保 `[bodyStart, bodyStart + compressedSize)` 完整；原始缓存只补缺口，解压输入仍须完整。解压缓存淘汰后可复用持久的详细索引和块描述。

## HTTP 行为

- 要求单范围 206。Accept-Ranges 未暴露时使用严格 `bytes=0-0` 能力探测；返回 200 就取消并拒绝。
- 推荐 CORS 暴露 Accept-Ranges、Content-Range、Content-Length，并允许 Range 请求。
- Content-Range 不可见时，单范围兼容路径只接受 206 和精确可见 Content-Length；无法证明实际地址和总长度，不能等同完整校验。
- 多范围 GET 校验 multipart 地址、长度、覆盖、重叠和总大小，可接受乱序及相邻合并。服务端不支持或 CORS 拒绝时回退最多 4 路单范围；损坏响应报错，不污染缓存。
- 缺口请求共享进行中的 Promise。没有 If-Range，也没有可抢占已开始请求的前后台优先级调度。
- 关闭数据源取消后台索引与正文请求，等待清理。

## 两端内存与兼容边界

| 项目 | Lichtblick TypeScript | ebag-reader C++ |
| --- | --- | --- |
| 基础目录 / 块后索引 | 同一基础格式，忽略追加字节 | 同一基础格式，新输出不追加扩展 |
| 全局详细索引 | JS 内存保留，尚无字节硬上限或外排 | 默认 8MiB 批次，临时磁盘排序、32 路归并 |
| 同时间排序 | chunk position / offset / connection | topic / connection / chunk position / offset；多输入合并同时间按输入序 |
| 解压缓存 | 本地 3 块 / 远程 50 块 LRU，按数量 | 跨实例共享 LRU，压缩临时 + 待解压 + 保留解压缓冲预算 256MiB |
| 原始 HTTP 字节 | 200MiB LRU，单次读取也受该上限限制 | 本地文件读取，无 HTTP 实现 |
| 块限制 | 不可套用 C++ 128MiB 限制；50 块不等于字节预算 | 存储和解压后大小各不超过 128MiB |
| 元数据 | 无与 C++ 相同的 64MiB 限制 | 每输入估算目录预算 64MiB |
| 输出 / protobuf | 消息与历史缓存独立占用 | 256MiB 不含输出 payload、protobuf 等内存 |

两端消息集合与时间语义应一致，但同时间跨 topic 的输出次序不保证相同。多输入仍会累计各输入元数据和索引预算；两端都不能据此承诺任意数据的进程 RSS 上限。

C++ 的 `--no-index` 是兼容 no-op，基础索引始终写入；`index.present/index_written/index_present=false` 指没有额外扩展，不是没有基础索引。转换仍解压并重写消息，不是压缩 chunk 原样复制。输出连接按 topic 合并，混合 schema/type 输入仍有局限。

## 维护入口与验证

Lichtblick 源码入口（相对于该仓库）：
- `packages/suite-base/src/players/IterablePlayer/Ebag/EbagReader.ts`
- `packages/suite-base/src/players/IterablePlayer/Ebag/EbagIterableSource.ts`
- `packages/suite-base/src/util/BrowserHttpReader.ts`、`CachedFilelike.ts`、`readHttpRanges.ts`
- `docs/features/ebag-local/impl-format.md`、`impl-remote.md`、`impl-buffering.md`、`impl-index-preload.md`

C++ 入口（相对于 ebag-reader）：`ebag.cc`、`chunked_file.cc`、`compression.cc`、`message_index.cc`、`chunk_interval_tree.cc`、`main.cpp`。完整字段 / Zstd / 内存规范分别见该仓库 `docs/EBAG_FORMAT_COMPAT_GUIDE.md`、`EBAG_ZSTD_COMPAT_GUIDE.md`、`EBAG_READER_MEMORY.md`。

Lichtblick 定向检查：`node scripts/check-ebag-remote.mjs`；文档检查：`bash scripts/check-feature-docs.sh ebag-local`、`node scripts/check-user-guide-links.mjs`、`yarn docs:build`。已完成的真实文件和浏览器验证见各实现分篇与 ebag-reader 交接文档；快照不新增性能承诺。
