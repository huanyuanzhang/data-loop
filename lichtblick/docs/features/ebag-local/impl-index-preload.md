# 后台完整消息索引与多范围 HTTP

> 总览见 [README.md](./README.md)。

## 目标与已验证方案

首帧只读取必要索引和正文，之后后台建立完整消息索引；正文保持按播放位置预取。旧格式文件的块头与块后 IndexData 可以独立读取，不需要下载完整压缩正文，也不需要 EBAGIDX1 扩展。读取器已移除该扩展支持；打开按声明记录数量分窗读取基础目录。

对 3.79GB / 8,356 chunk 文件的只读 POC：详细索引 4,218,426B、65,178 条消息。BOS 支持跨域多范围 Range；同浏览器 4 路并发、相同 512 个 chunk，单范围 1,024 个 GET / 7.54 秒，多范围 16 个 GET / 1.22 秒。仅加载全量多范围索引约 17.6 秒；这些数据不是首帧等待条件。

## 数据流与调度

1. `initialize()` 读取文件头、尾部连接和块目录；不启动完整详细索引任务。
2. partial 迭代器输出超过初始缓冲窗口的消息，调用者继续消费时启动后台任务；成功的非空首次回填也会启动。任务下一次事件循环才开始 I/O，让首帧/回填先返回。
3. `preloadChunkIndexes(anchor, signal)` 优先 anchor 之后的块，再补更早的块。4 个 worker，每批最多 64 块；已提交和进行中的块跳过，共享进行中 Promise。
4. 批量读取块头，通常每块探测 200B；实际头超过探测时补读，头长度上限 1MiB。根据实际头长度和 compressedSize 定位块后索引，无固定 IndexData 头长度假设。
5. 批量读取精确 IndexData 范围；每批逻辑字节最多 8MiB，超出时拆批，单个超预算索引用独立精确读取。索引大小、连接计数、时间纳秒和尾部字节校验成功后逐块提交。
6. 全部完成后生成全局消息索引，按时间、物理块位置、offset、connection 排序；新回填使用全局索引。播放保留渐进队列与连续块预取，已有迭代器无需更换策略。

完整索引也参与候选块的精确 topic/time 裁剪。索引按块保留，读取块内条目无需扫描完整连接索引。后台失败只告警一次，已提交条目仍有效；前台等待失败的批次后可单独重试，继续按需播放。后台失败后本轮不会自动重启全量任务。

## HTTP 与缓存接口

| 接口 | 责任 |
| --- | --- |
| `BrowserHttpReader.fetchRanges(ranges, signal)` | 2～64 个范围的 GET；记录多范围能力，解析并校验 multipart/byteranges |
| `CachedFilelike.readExactMany(ranges, signal)` | 最多 64 个输入范围 / 8MiB，复用缓存及进行中请求，只请求缺口 |
| `EbagReader.preloadChunkIndexes(anchor, signal)` | 批量块头/索引调度、完整解析与逐块原子提交 |
| `EbagIterableSource.terminate()` | 取消后台与精确正文请求，等待后台结束后清理读取器与索引 |

多范围响应可乱序或合并相邻段。解析按各段 Content-Range 的长度定位正文边界，避免二进制内容误识别分隔符；校验地址、文件总大小、长度、覆盖和重叠，全部验证成功才返回给缓存。传输预算为所请求字节 + 每段 512B + 4KiB；超预算或截断响应拒绝。不会为合并大空洞下载任意正文。

服务端返回 200/400/403/405/416/501、跨域拒绝，或只返回首个范围时，记录不可用并回退单范围。200 等响应在读取正文前取消。普通 206 的 Content-Range 在 CORS 中不可见时无法证明多范围覆盖，也回退；单范围仍保留原来的 206 + 精确可见 Content-Length 兼容路径。其他损坏响应报错，不能写入缓存。

批次的缺口 Promise 在发请求前注册，前台可共享相交字节。单范围回退共用 4 路队列，避免每个批次同时派发 64 个请求。全局 HTTP 队列依旧有效；后台没有抢占已经开始的前台读取，同样不支持强制抢占已开始的后台请求，前台可能等待一个有界批次。

## 完整压缩正文边界

保存每块的 compression、compressedSize、uncompressedSize、bodyStart、indexStart。`ensureChunkDecompressed()` 先确保索引已加载，再读取 `[bodyStart, bodyStart + compressedSize)`，随后解压并进入 50 块 LRU。

**Zstd/BZ2 必须取得完整压缩 payload，再读取其中的消息。** IndexData 的 offset 指向解压后缓冲区，不能用于请求压缩正文中的消息字节。原始字节缓存可复用已取得的压缩片段，仅补缺口，但最终解压输入完整。none 也维持整块正文读取，本轮没有逐消息读取优化。

详细索引和块描述独立于正文 LRU，正文淘汰后重读不再请求头/索引；连续消费仍按完整 chunk 边界合并最多 256 块 / 8MiB。单块大于连续预算时独立读取完整正文，仍受 200MiB 原始缓存单次读取上限约束。完整索引就绪不是 loadedRanges 正文缓存就绪，也不是全文件已下载。

## 验证与实测

`node scripts/check-ebag-remote.mjs` 不运行 Jest。覆盖 multipart 乱序/合并、截断/地址/总大小错误、单范围回退及 200 取消、缓存缺口与进行中共享、关闭取消、完整索引计数/稳定排序、正文不重复读索引，以及既有首帧、暂停缓存、seek、连续预算检查。Zstd 使用真实 WASM 生成和解压 51 块文件，验证每次命中/淘汰重读取得完整 compressedSize 正文，消息 offset 在解压后应用。

Playwright 浏览器实测（2026-10-09，同一 BOS 3.79GB 文件、原有多面板布局、暂停）：45 秒采样内 262 次多范围 GET 完成 8,356 块 / 65,178 条索引，后台任务约 32.4 秒，采样首次 6.9 秒时已显示首帧。期间正文缓存同时填充，累计逻辑请求约 287MB，69 个请求包含至少 1MiB 连续范围，单范围小于 10KiB 仅 18 次；控制台错误为零。这包括正文与完整历史面板读取，不能直接与仅索引 POC 的 17.6 秒或早期不同缓存策略的流量比较；不包含 CORS OPTIONS 和 multipart 包装开销。

第二次同配置重新打开并验证交互：视频首帧约 4.6 秒，完整索引任务约 18.2 秒；仍为 262 次多范围 GET，索引条目一致。索引完成后点击向前 seek 的 2 秒采样为 21 次 GET / 0 多范围，随后播放 5 秒为 34 次 GET，其中 7 次范围至少 1MiB；3D 和视频有输出，控制台错误为零。首帧以页面视频 native rx 计数首次大于零计时，网络和多面板负载会使两次采样不同，不作为性能承诺。

### Nginx 多范围部署与验收

`Accept-Ranges: bytes` 只能说明单范围能力；后台索引批量读取需要实际支持多范围。
静态文件使用 Nginx 原生 Range 处理，不要手工伪造 206 或 Content-Range。
若配置 `max_ranges`，应允许每次至少 64 个范围；更低的限制可能让索引批次收到整文件 200。
跨域应允许 GET、HEAD、OPTIONS 和 Range 请求头，并在文件响应上设置：

```nginx
add_header Access-Control-Allow-Origin "*" always;
add_header Access-Control-Allow-Methods "GET, HEAD, OPTIONS" always;
add_header Access-Control-Allow-Headers "Range, If-Range, Content-Type" always;
add_header Access-Control-Expose-Headers "Accept-Ranges, Content-Range, Content-Length" always;
```

以上是无凭证静态文件服务的响应头片段，不是完整站点配置；需要在实际 location 中
处理 OPTIONS 成功响应，并检查代理、CDN 和子 location 是否覆盖了这些头。
`Allow-Headers` 允许浏览器发送请求头，`Expose-Headers` 允许脚本读取响应头，二者不能互相替代。
ebag 的 Zstd 是文件内部压缩；HTTP 层不要再压缩响应，以免破坏字节偏移。

验收时检查单范围返回 206、对应 Content-Range 和精确正文长度；
两个相隔的范围应返回 `multipart/byteranges`，各 part 覆盖对应区间。
仅返回首段的普通 206 会触发单范围回退，补 CORS 不能修复这种服务端行为。
再检查真实 64 范围批次仍能返回 multipart，并以浏览器脚本确认跨域响应头可见。
multipart 响应的顶层 Content-Range 可以为空，其范围信息在各 part 内。

在应用中确认 `[ebag:source] background index ready`，并统计小请求与多范围请求；
暂停后仍可能有正文预读与历史加载。服务切换后若单范围异常返回 200，
用全新浏览器会话或清除该文件的缓存复测，排除旧缓存影响。
实际 LAN Nginx 对照结果见下节。

### LAN 文件服务切换 Nginx（2026-10-10）

使用 Playwright CLI 打开 `http://localhost:8080`，数据源为
`http://10.71.4.111:8080/alg_E1801_3731_lidar_isolated_zstd.ebag`，
跳转时间为 `2026-09-20T01:42:00.480392896Z`。文件大小 6,247,684,019B，
后台索引包含 6,844 个 chunk / 244,236 条消息。此次只调整远程文件服务，未修改客户端读取实现。

| 约 20 秒打开采样 | 原 LAN 服务 | Nginx 1.30.5（全新浏览器会话） |
| --- | ---: | ---: |
| 带 Range 的 GET | 1,796 | 689 |
| 逻辑请求字节小于 10KiB 的 GET | 1,354 | 52 |
| 逻辑请求字节恰好 200B 的 GET | 783 | 15 |
| 多范围 GET | 4，均只返回首段并触发回退 | 214，正常返回 multipart |
| 累计逻辑请求字节 | 131,100,547B | 121,441,572B |

字节统计按每个 Range 头中所有区间长度求和；多范围 GET 算一次请求。
统计包含前台索引、正文预读和历史读取，包含采样结束时尚未完成的请求，
不含 OPTIONS、multipart 包装和初始文件大小探测 GET。原服务被拒绝的多范围
也按请求区间计入，因此逻辑字节不等于实际传输字节。

原服务虽然声明 `Accept-Ranges: bytes`，但收到多个区间时仅返回首段：
`206 + application/octet-stream + Content-Length: 200`。客户端判定多范围不可用，
将每批块头和 IndexData 拆成单范围请求；每块通常需要一次 200B 块头请求与一次小索引请求。
4 路后台任务同时开始能力探测，所以出现 4 次多范围尝试后回退。

Nginx 返回 `206 + multipart/byteranges`，批量路径生效。总 Range 请求减少约 62%，
小于 10KiB 的请求减少约 96%。后台任务日志报告完整索引耗时 5,568ms；
原服务先前运行日志为 113,427ms。两次布局状态、缓存和运行负载有所差异，
这些是现场观测，不是受控基准或固定加速倍数。主要收益是减少网络往返、加快索引加载；
完整压缩正文仍需下载，不能据此声称节省同等比例的流量。

切换服务后复用旧浏览器会话，曾观察到 `bytes=0-4095` 收到 200 并导致初始化失败；
全新会话正常，独立 `cache: no-store` 单范围探测也返回正确 206。
旧缓存是排查线索，未进一步证明其具体触发机制；失败会话的低请求数不计入优化结果。
新会话的控制台 error 为 favicon 404，未出现文件初始化或后台索引错误。

服务端验收要求与用户排查入口见 [Nginx 部署与验收](#nginx-多范围部署与验收)
和 [ebag 使用说明](../../user-guide/business/data-connectivity/ebag-local.md)。
