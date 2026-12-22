---
order: 4
title: 多文件数据
description: 在 Lichtblick 中同时打开多个 MCAP 或 ebag 文件并了解合并回放行为。
keywords: [多文件, MCAP, ebag, 回放, 数据源, CORS]
---

# 多文件数据

支持多个 `.mcap` 或多个 `.ebag` 文件合并回放。一次会话中的文件须为同一种格式，不能混合 MCAP 与 ebag。

从 [1.10.0 版本](https://github.com/lichtblick-suite/lichtblick/releases/tag/v1.10.0)开始，Lichtblick 支持同时打开多个文件。这项功能可以简化使用流程，并提升数据可视化和分析效率。

本页介绍如何使用此功能、它的处理方式以及使用建议。

打开多个文件的 Lichtblick 会话如下所示：

![多文件会话](../../images/multiple-files-session.png)

## 如何打开多个文件

与打开单个文件一样，Lichtblick 支持打开本地文件和远程文件。

### 打开多个本地文件

按照[ebag 与本地文件](./ebag-local)中的说明，可以选择 `Open local file(s)…`，也可以将多个文件直接拖放到 Lichtblick 中。

不会自动扫描目录或按文件名发现分片；请明确选择需要一起播放的文件。

### 从远程源打开多个文件

在远程文件 URL 输入框用英文逗号分隔多个同格式地址，例如 `https://example.com/a.ebag,https://example.com/b.ebag`。也可以构造包含每个文件地址的分享 URL。Lichtblick 使用两个查询参数处理此类 URL：

- `ds`：`datasource`（数据源）的缩写，用于标识数据源类型。远程文件始终使用：

```sh
?ds=remote-file
```

- `ds.url`：要打开的远程文件的实际 URL。例如：

```sh
&ds.url=http://localhost:8081/MCAP_1.mcap
```

对每个文件重复 `ds.url` 参数，Lichtblick 会解析并加载对应文件。例如，打开三个文件的 URL 如下：

```sh
http://localhost:8080/?ds=remote-file&ds.url=http://localhost:8081/MCAP_1.mcap&ds.url=http://localhost:8081/MCAP_2.mcap&ds.url=http://localhost:8081/MCAP_3.mcap
```

如果自行托管文件，请确认静态文件服务已正确配置 CORS，并支持浏览器跨源读取。

## 行为

当前实现支持按时间分片录制，也支持同一时钟下不同传感器文件的重叠时间段。

处理多个文件时，Lichtblick 按时间戳（MCAP `log time`，ebag Index Record 的 `sec/nsec`）组织消息，在所有文件之间保持时间顺序。如果时间线上存在间隔，界面会显示这些间隔，以保持数据流的完整性。

### 来自相同源

当多个文件来自同一数据源且结构相同（例如话题和架构相同）时，Lichtblick 会将它们合并为一条时间线，就像它们属于一次连续录制。

这是在 Lichtblick 中使用多文件时最稳定、最推荐的方式。按时间拆分的连续录制文件尤其适合这种方式，可以顺畅回放和分析。

### 来自不同源

即使文件包含不同话题、架构或结构，Lichtblick 也会尝试加载并渲染全部数据，然后将它们合并到统一视图中。

这种方式的稳定性低于使用相同源的文件。结构不匹配或内容重叠可能导致视觉不一致或数据解读问题。

## 限制

使用多文件时，请注意以下限制：

- 不同文件中的消息如果拥有完全相同的时间戳，可能产生意外行为。Lichtblick 会尝试渲染全部消息，但每个时间点只显示一个值的面板（如**原始消息面板**）只会显示该时间戳对应的最后加载消息。支持累积数据的地图、绘图和 3D 面板则会尝试渲染该时间点的全部数据。

- Lichtblick 会将所有文件当作单一数据源合并，因此数据加载后无法区分某条消息来自哪个文件。界面会将合并后的数据视为统一时间线。

- 架构一致性也非常重要。Lichtblick 要求所有文件中的架构定义唯一。如果多个文件使用同一名称定义了不同结构，只会采用首次遇到的定义。这可能导致面板错误解读数据并产生渲染问题。建议所有文件使用一致且互不冲突的架构定义。

同名 topic/schema 的类型冲突会告警；相同时间戳的消息仍全部参与播放，不会自动去重。

- 多文件不会自动修正设备时钟偏移或漂移，也不会将不同录制的起点归零。ebag 跳转回填为每个 topic 选择目标时间之前或当时的最新消息；文件间的原始空隙保留。
- 远程 ebag 总原始字节缓存为 200MiB，按文件数量均分；不包括各文件的索引与解压缓存。单个必需范围超过每文件预算时需减少文件数。

开发说明：[ebag feature README](../../../features/ebag-local/README.md)。
