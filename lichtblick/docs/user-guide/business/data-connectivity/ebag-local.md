---
title: ebag 与本地文件
feature_id: ebag-local
order: 1
source_paths:
  - packages/suite-base/src/players/IterablePlayer/Ebag/
  - packages/suite-base/src/dataSources/
ai:
  capabilities:
    - data-source.list
    - data-source.connect
    - topic.list
---

# ebag 与本地文件

![打开本地文件或数据源](../../images/data-source-dialog.png)

## 功能是什么

支持同时打开一个或多个自研 **`.ebag` 录包格式**（本地文件、拖拽、远程 HTTP URL 三种方式），protobuf 消息自动反序列化，支持 topic 列表、消息计数、播放与 seek；远程文件走 HTTP Range 流式播放，打开时先读取元数据，播放时按候选块加载；首帧时间取决于元数据量、块大小和网络。

## 入口与按钮位置

- 「文件 → 打开本地文件…」按 Ctrl / Cmd 多选 `.ebag`；或同时把多个 `.ebag` 文件**拖进窗口**。所有文件须使用同一格式。
- 远程文件：在远程文件 URL 输入框粘贴一个地址，或用英文逗号分隔多个地址，例如 `https://example.com/a.ebag,https://example.com/b.ebag`；也可通过 URL 分享（见 [URL 播放控制](./url-playback) 与[多文件数据](./multiple-files)）。

## 展示逻辑与"为什么看不到"排查

1. **文件选了没反应 / 报解析错误**：文件不是完整 ebag（上传截断、压缩未解压）；确认文件大小与来源一致。
2. **topic 列表里自定义类型显示为空/不可点**：`.ebag` 自带 schema；若为 **ROS2 `.db3`** 且包含自定义消息类型，相关支持已废弃（`custom-db3-msgs` 已标记 deprecated），自定义 topic 会被跳过并告警——这是预期，建议转 `.mcap`/`.ebag` 回看。
3. **远程文件播放卡顿**：服务端必须支持 HTTP Range 请求；跨域推荐暴露 Accept-Ranges 和 Content-Range。前者不可见时会用单字节 Range 验证实际能力；后者不可见时兼容 206 与精确可见 Content-Length，并检查正文长度，但无法校验响应偏移和文件总大小。返回整文件、可见范围不符或长度错误时仍报错。
4. **seek 后画面空白一段时间**：远程先按块索引查找跳转前的最新消息，找到后才下载对应 chunk 正文。文件中不存在的订阅 topic 不触发全历史扫描；完整后台索引尚未就绪时，稀疏 topic 仍可能需要多批小范围请求；就绪后直接查已加载的消息索引。面板若订阅了文件中不存在的 topic，相关图元仍不会显示。
5. **消息时间对不上**：多文件按已有 Index Record 时间戳合并，保留原始起点和间隔，不把各文件开头强行重合。来自不同设备的文件需使用同一时钟；设备时钟偏移、漂移不会自动修正。业务时间/落盘时间切换说明见[时间轴](../playback-and-timeline/timeline)。
6. **控制台提示缺少 `md5sum`**：部分 clip 的连接记录没有这个字段。读取器会输出警告并继续使用文件内的 `message_definition`；若仍看不到消息，检查 schema 和其他解析错误。
7. **某个 topic 缺失，提示没有可用 protobuf schema**：文件中的该连接缺少或损坏 `message_definition`。播放器会尝试使用同一消息类型的其他连接提供的定义；如果没有，跳过这个 topic，其他 topic 仍可播放。要查看被跳过的消息，需要重新录制或提供包含其 schema 的 ebag。

8. **暂停了为什么还在下载**：首帧显示与缓存完成是两个阶段。暂停时仍会向前预读、在后台加载完整消息索引，并为需要完整历史的面板加载数据；填满时间或内存预算后会等待。高数据率下，缓存容量可能先于目标时间耗尽。图表历史会逐步补齐，未缓存、未订阅或超出容量的范围不会立即显示。

9. **为什么出现大量 200B 或几 KiB 的 Range 请求**：这些通常是块头与详细索引。后台会建立全文件消息索引；服务端不支持多范围，或只返回多范围请求的第一个区间时，批量读取会回退成单范围。检查真实响应是否为 `206 + multipart/byteranges`，不能只看 `Accept-Ranges: bytes`。使用正确支持多范围的 Nginx 静态文件服务可显著减少小请求；剩余正文预读仍是正常行为。切换服务后如果报“预期 206，收到 200”，可先用全新浏览器会话或清除文件缓存复测。

9. **多文件中有些数据看不到或互相覆盖**：时间范围之外没有该文件的消息；同名 topic 会视为同一话题，显示最新值的面板只显示最后一条。不同板卡需用不同 topic 名区分；同名 schema 必须兼容。重复选择的文件不会去重。
10. **远程多文件报读取范围过大**：200MiB 原始字节缓存由所有文件均分，单个必需范围或压缩 chunk 不能超过每文件预算；减少同时打开的文件数量。目录不会自动扫描，需明确选择全部分片。

## 技术备注

- 读取抽象 `Filelike`：本地 `BlobReader`（`blob.slice()` 按需读），远程 `BrowserHttpReader + CachedFilelike`（HTTP Range + 单文件 200MiB / 多文件总 200MiB 均分 LRU 缓存）。
- 基础目录：从文件头 index_pos 定位 Connection/ChunkInfo，按记录数量分窗读取，再定位块后 IndexData。无需额外尾索引；已有 EBAGIDX1 追加扩展会被忽略，文件无需转换。最后一个目录窗口可能顺带下载少量追加字节。
- 索引策略：本地 eager（open 时全量）、远程首帧 lazy（按需），随后后台加载完整消息索引。重叠或乱序时间块按时间下界逐步激活并用优先队列排序，seek 回填选取跳转前每个 topic 最新消息；反复跳转不会因块重读重复追加索引。
- 首帧与缓存：首帧最初展示约 99ms 的消息，最低缓冲门槛 100ms；前台消息缓存目标为向前 10 秒（300MiB 上限），二者独立。另有完整历史订阅预加载（512MiB 上限），首帧或初始跳转回填完成后启动；默认图表查询保留完整历史范围。100ms 是录制数据跨度，**不是网络首帧耗时保证**。
- 连续下载：首帧阶段的小块不超过 128KiB，最多合并 16 块 / 1MiB；随后合并最多 256 个物理相邻候选块 / 8MiB，范围不跨过无关块、不按字节对齐扩读。超预算单块和 seek 回填先读取索引，仅命中后读正文。暂停会继续预读，播放时随读取位置推进下载；数据稀疏或物理顺序不连续时仍可能出现小请求。
- 服务端跨域：单范围可用但多范围失败时仍能播放，会自动回退。要启用多范围索引批量下载，服务端需正确处理 OPTIONS，并允许 Range 请求头；推荐通过 Access-Control-Expose-Headers 暴露 Accept-Ranges、Content-Range、Content-Length，可额外暴露 ETag。Access-Control-Allow-Headers 不能替代响应头暴露。Nginx 的范围数量限制需允许至少 64 个区间；部署时需确认单范围返回精确 206，多范围返回覆盖全部区间的 multipart 响应。
- 多范围效果：2026-10-10 同一 LAN 文件的约 20 秒现场采样，小于 10KiB 的请求从 1,354 次降为 52 次，完整索引约 5.6 秒完成。两次会话状态不同，不作为固定速度保证；优化主要减少网络往返，不代表正文流量按同等比例减少。详细口径记录于仓库 `docs/features/ebag-local/impl-index-preload.md`。
- 后台索引：首帧窗口输出并继续消费，或初始跳转回填完成后启动；支持的服务器用多范围 GET 批量读取块头和块后索引，不支持时自动回退。此过程不要求下载整文件正文，索引完成也不代表时间轴正文已缓存。
- 压缩边界：Zstd/BZ2 必须取得命中 chunk 的完整压缩正文并整体解压，才能读取其中的消息；索引偏移指向解压后数据。即使只显示一条消息，也可能需要下载整个压缩 chunk。
- 缓存复用：只补下载缺失字节，并共享进行中的重叠请求；连续整读可能包含少量未命中正文，压缩块仍需整体解压。seek 索引最多 8 块一批，找到最新消息后跳过无法更新结果的旧块。单次读取受每文件原始字节缓存上限约束（单文件 200MiB，多文件按数量均分）。

- 多文件：复用 MCAP 的多源聚合层，按 sec/nsec 精度合并；跳转后每 topic 取目标时间及以前的最新消息，播放时保留所有重叠消息。
- 反序列化：`DeserializingIterableSource` + protobuf FileDescriptorSet（见 `docs/features/proto-update/`）。
- 功能文档：`docs/features/ebag-local/`

开发说明：[ebag feature README](../../../features/ebag-local/README.md)。
