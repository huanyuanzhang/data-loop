# ebag 实现索引

> 总览见 [README.md](./README.md)。

| 分篇                                     | 内容                                                |
| ---------------------------------------- | --------------------------------------------------- |
| [impl-reading-strategy.md](./impl-reading-strategy.md) | 当前读取策略快照、缓存边界与 C++ 读写对齐 |
| [impl-format.md](./impl-format.md)       | 文件结构、连接记录、`message_definition` 和消息索引 |
| [impl-remote.md](./impl-remote.md)       | 本地与远程读取、lazy 索引、schema 回退与消息迭代    |
| [impl-buffering.md](./impl-buffering.md) | 首帧、暂停缓存、连续 Range 与缓存预算 |
| [impl-index-preload.md](./impl-index-preload.md) | 后台完整索引、多范围 HTTP、完整压缩正文边界 |
| [impl-dump-tool.md](./impl-dump-tool.md) | ebag 帧提取工具                                     |

连接记录中的 protobuf 定义必须能解析对应消息类型。同一 `datatype` 的其他连接可提供回退 schema；仍无可用定义时，读取层跳过该连接并告警，避免向播放器暴露无法解码的 topic。具体流程见 [impl-remote.md](./impl-remote.md)。

## 多文件同步播放

复用 MCAP 的 `MultiIterableSource`，每个 ebag 保持独立的 reader、schema 与索引，统一合并 topic、时间范围及消息流。本地入口接收完整 files；远程入口接收逗号分隔 urls，必须同格式。Ebag source 补齐 getStart/getEnd 与 url/cacheSizeInBytes 兼容接口。

时间依据为 Index Record sec/nsec，不移动文件起点、不推算时钟偏移。共享合并器在激活重叠源后重新选择最早消息，保持纳秒级排序；seek 为每 topic 选取最新回填，提前终止时释放迭代器和所有子源资源。远程多源总原始字节缓存预算 200MiB，均分到文件；解压 chunk 与完整消息索引仍按文件独立持有。

- 本地工厂声明 supportsMultiFile，复制传入列表避免修改调用方参数；单个文件仍走单源，多个文件走聚合源。远程表单逐个校验 URL、裁掉首尾空白并拒绝混合扩展名；不支持 URL 本身含未编码的逗号（请用 `%2C`）。
- EbagSource 支持既有 remote 与共享层的 url 类型；两者均使用 lazy 读取。getStart/getEnd 暴露 reader 时间范围，排除与查询不重叠的源；远程初始时间范围仍依赖正确的 ChunkInfo。
- 共享 mergeSequentialIterators 激活新源后重新检查堆顶，再输出最早消息；使用 sec/nsec 比较，避免 epoch 时间转毫秒损失精度。相同时间按源激活顺序稳定归并，同源内顺序不变。激活阶段、读取报错和提前退出均关闭所有已启动的迭代器（包含当前 yield 处的源）。
- MultiIterableSource 回填按 receiveTime 选择每 topic 最新消息，时间相同时后遍历源覆盖；输出按时间排序。初始化失败等待其他源初始化结束后清理全部子源；terminate 可重复调用。播放器关闭时 WorkerSerializedIterableSource 直接销毁 Worker，取消其后台任务。
- 共享排序、回填和范围筛选同时改善 MCAP 的多文件行为。topic 列表按名称汇总，统计数量相加；重复文件或重叠 topic 的消息不去重、不重命名。相同 schema 名的不同定义沿用原有告警策略；不提供跨版本 schema 调和。
- 原始字节缓存总量 200MiB 按远程文件数量均分（单文件仍为 200MiB），并不限制索引与解压缓存总内存。单个压缩块/必需读取范围必须落在每源字节预算内；文件过多或单块过大时应减少同时打开的文件。
- 验证：node scripts/check-ebag-remote.mjs 覆盖工厂参数与表单、Worker 单/多文件、本地与远程重叠文件、不同 topic、间隔、反向跳转与重复跳转、Zstd、纳秒顺序、延迟激活、迭代器关闭、初始化失败清理，以及真实 MCAP 消息流回归。
