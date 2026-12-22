---
status: fixed
owner: lichtblick
source_paths:
  - packages/suite-base/src/players/FoxgloveWebSocketPlayer/index.ts
  - packages/suite-base/src/players/normalizeMessageTimestamps.ts
  - packages/suite-base/src/players/IterablePlayer/Ebag/EbagIterableSource.ts
  - packages/suite-base/src/components/PanelExtensionAdapter/renderState.ts
  - packages/suite-base/src/PanelAPI/useMessageReducer.ts
  - packages/suite-base/src/panels/ThreeDeeRender/Renderer.ts
last_updated: 2026-08-19
---

# 14:32:11 附近多面板 topic 显示异常问题记录

## 结论

这次问题不是某一个 topic 单独丢失，也不是所有面板每次都被完全清空。更准确的描述是：

`/v2v/localization/output` 中的 `common_header.timestamp_sec` 在 14:32:10–14:32:17 期间比主定位时间落后约 1 秒。WebSocket 播放器将该消息识别为 localization 时钟源后，反复判断发生了全局时间回退，并连续触发 seek/reset。不同面板对 reset 的处理范围和时机不同，因此最终表现为部分内容保留、部分内容消失、部分内容闪烁或重新出现。

目前证据更支持“V2V 时间字段异常 + 播放器错误地让 V2V 驱动全局时钟”的组合问题，而不是领航车数据本身突然消失。

## 已实施修复

修复范围限定为：V2V 消息不再参与 WebSocket 播放器的 canonical clock 更新。

- `/localization/output` 仍可作为主定位时钟源；
- `/v2v/localization/output` 不再触发 `updateCanonicalClockTime()`；
- V2V 消息本身不被丢弃，仍然按照订阅关系发送给各个面板；
- 增加定向测试，验证主定位 topic 可以驱动时钟、V2V topic 不可以驱动时钟。

## 现象

使用以下数据包分析：

```text
/home/dell21/Downloads/pnc_E1801_3731_pavaro_record_20260817143120_20260817143320.ebag
```

在 14:32:11 附近，多个面板和多个 topic 同时出现显示/隐藏变化，但并非所有内容都同时消失：

- 某些对象或 topic 仍然保留在画面中；
- 某些面板中的数据被清掉；
- 某些对象短暂消失后又被新消息重新创建；
- 不同面板的闪烁时间和持续时间不一致。

这说明事件更像是一次全局 seek/reset 传播到多个面板，而不是单纯的 topic 订阅被删除。

## 数据证据

这次包中的一条 V2V 定位消息（ebag 顺序索引 39732）具有以下时间：

```text
记录时间：                    2026-08-17 14:32:11.097
header.timestamp_p：          约 14:32:11.097
common_header.timestamp_sec： 约 14:32:10.088
相对主时间回退：               约 1.008 秒
```

`header.timestamp_p` 与记录时间基本一致，但 `common_header.timestamp_sec` 明显落后。也就是说，消息到达时间看起来正常，异常集中在播放器被选作业务时间的字段上。

与之前的包对比：

| 项目 | 之前的包 | 本次包 |
| --- | ---: | ---: |
| V2V 业务时间偏差最大值 | 约 41 ms | 约 1.0–1.07 s |
| canonical clock seek 次数 | 0 | 185 |
| 是否超过 1 秒回退阈值 | 否 | 是 |
| 视觉表现 | 不闪烁 | 多面板内容变化/闪烁 |

因此，之前也存在 V2V 消息，但其时间只是在正常的几十毫秒范围内乱序，没有触发播放器的 seek 判断。

## 触发链路

```text
/v2v/localization/output
        |
        | common_header.common_frame_id = imu_ins
        v
被识别为 localization 消息
        |
        | normalize 使用 common_header.timestamp_sec
        v
业务时间比当前 canonical time 回退约 1 秒
        |
        | 超过 CANONICAL_TIME_SEEK_THRESHOLD_NS
        v
lastSeekTime 增加，parsedMessages 队列被清理
        |
        v
MessagePipeline / ThreeDeeRender 收到 didSeek
        |
        v
不同面板按各自逻辑清理、保留或重建状态
        |
        v
部分内容保留，部分内容消失，部分内容闪烁后恢复
```

### 1. V2V 被当成全局 localization 时钟源

`FoxgloveWebSocketPlayer` 的 `isLocalizationMessage()` 会根据以下条件识别 localization 消息：

- `common_header.module_name === "localization"`；
- `common_header.common_frame_id === "imu_ins"`；
- 存在 `local_localize_result`。

因此 `/v2v/localization/output` 也会参与更新 canonical time。相关实现见 [FoxgloveWebSocketPlayer/index.ts:93](../../../packages/suite-base/src/players/FoxgloveWebSocketPlayer/index.ts#L93)。

### 2. 时间归一化优先使用 common_header.timestamp_sec

消息归一化逻辑优先读取 `common_header.timestamp_sec`，然后才尝试 `header.timestamp_sec`，并将其写入标准的 `header.stamp`。相关实现见 [normalizeMessageTimestamps.ts:58](../../../packages/suite-base/src/players/normalizeMessageTimestamps.ts#L58)。

本次包中，正是这个字段落后约 1 秒，导致 V2V 消息将全局时间拖回过去。

### 3. 超过 1 秒后触发 seek

播放器允许小范围的消息乱序；只有时间回退达到 1 秒才被认为是一次 seek。触发后会：

- 增加 `numTimeSeeks`；
- 清空尚未发送的 `parsedMessages`；
- 更新 `lastSeekTime`，使面板知道发生了时间跳变。

相关实现见 [FoxgloveWebSocketPlayer/index.ts:1291](../../../packages/suite-base/src/players/FoxgloveWebSocketPlayer/index.ts#L1291)。

本次包在约 14:32:09.928 首次触发，之后持续到约 14:32:17.717，共约 185 次。

## 为什么不是每次都完全清空

seek/reset 不是一个所有面板同步执行的全局原子清空操作，至少有以下差异：

1. 播放器清理的是尚未发送给面板的消息队列，已经发送并渲染的内容不会被播放器回溯删除。
2. 部分面板监听 `lastSeekTime` 后完整恢复初始状态；部分面板只清理 topic 缓存，保留其他面板状态。
3. `useMessageReducer` 在 seek 后会调用 `restore(undefined)`，这类面板更容易暂时变空。相关代码见 [useMessageReducer.ts:143](../../../packages/suite-base/src/PanelAPI/useMessageReducer.ts#L143)。
4. PanelExtensionAdapter 会清理按 topic 保存的最后消息，但不会自动知道每个面板内部是否还有其他状态。相关代码见 [renderState.ts:161](../../../packages/suite-base/src/components/PanelExtensionAdapter/renderState.ts#L161)。
5. 3D Renderer 会清理订阅队列和 renderables，但静态元素、部分 transform，以及 seek 后立即到达的新消息可能继续存在或被快速重建。相关代码见 [Renderer.ts:552](../../../packages/suite-base/src/panels/ThreeDeeRender/Renderer.ts#L552)。
6. 本次不是单次 seek，而是短时间内连续发生大量 seek。某个面板刚清理时，另一个面板可能已经收到新消息并完成重建，因此不同面板会出现不同步的显示结果。

所以“有些内容还在，有些内容清空”与这个根因一致。

## 为什么之前的包不闪烁

之前的包中 V2V 消息的业务时间相对主定位时间最多偏差约 41 ms，低于 1 秒的 seek 阈值。播放器把这种情况视为普通的跨 topic 到达顺序差异，不会改变 `lastSeekTime`，也不会触发多面板 reset。

因此之前不闪烁的直接原因不是没有 V2V 消息，而是 V2V 时间和主定位时间基本同步。

## 为什么云端看起来没有问题

最可能的原因是云端和本地 ebag 回放使用了不同的时间轴。

### 本地 ebag 回放按记录时间排序

ebag 数据源将消息的 `receiveTime` 和 `publishTime` 设置为 ebag entry 的记录时间，而不是解码后消息中的 `common_header.timestamp_sec`。相关实现见 [EbagIterableSource.ts:258](../../../packages/suite-base/src/players/IterablePlayer/Ebag/EbagIterableSource.ts#L258)。

因此本地 ebag 回放主要按照“消息什么时候被录下来”前进：即使消息内部的 `common_header.timestamp_sec` 落后 1 秒，也不会直接把 ebag 播放器的时间轴拖回去。

### WebSocket 路径会使用业务时间

WebSocket 播放器在收到消息后会进行时间归一化，并让符合 localization 条件的消息更新 canonical time。相关实现见 [FoxgloveWebSocketPlayer/index.ts:548](../../../packages/suite-base/src/players/FoxgloveWebSocketPlayer/index.ts#L548)。

因此，云端是否复现取决于云端实际使用的消息和时间字段：

- 如果云端显示的是按记录时间回放的数据，它不会触发这次业务时间回退；
- 如果云端服务重新给消息打了时间戳，V2V 的 `common_header.timestamp_sec` 可能已经被修正；
- 如果云端没有订阅 `/v2v/localization/output`，或者过滤了该消息，也不会触发；
- 如果云端使用服务器接收时间而不是 `common_header.timestamp_sec`，时间轴也会保持连续；
- 如果云端使用不同版本的播放器或不同的时间归一化逻辑，结果也可能不同。

所以“云端看起来正常”只能说明云端使用的消息集合或时间轴没有触发 1 秒回退条件，不能反推出原始 ebag 中的 V2V 时间字段没有问题。

只有在以下条件全部相同的情况下，云端和本地才应当复现完全相同的现象：

1. 使用同一份原始消息；
2. 云端也订阅 `/v2v/localization/output`；
3. 云端使用同一个 `common_header.timestamp_sec`；
4. 云端使用同一版本的 `FoxgloveWebSocketPlayer` 时间逻辑；
5. 两边都让 V2V 消息参与 canonical clock 更新。

## 后续建议

建议优先验证和修正以下方向：

1. 核对 `/v2v/localization/output` 的 `common_header.timestamp_sec` 生成方，确认它是否错误地使用了上一秒或其他时间源。
2. 核对 `header.timestamp_p` 与 `common_header.timestamp_sec` 的字段语义，确认哪个才是 V2V 消息真正的测量时间。
3. 不要让 V2V 定位消息直接驱动全局 canonical clock，至少应限制为主 `/localization/output`。
4. 如果 V2V 必须参与时钟，应该使用经过验证的单调时间字段，并对异常回退做 topic 级隔离。
5. 增加回放测试：构造一条 V2V 消息，其业务时间比当前时间回退超过 1 秒，确认不会造成所有面板的异常 reset。
