# H.265/HEVC 视频解码支持

## 背景

车辆摄像头使用 H.265（HEVC）编码传输视频流。Lichtblick 原有的 `foxglove.CompressedVideo` 只实现了 H.264 解码（通过 WebCodecs API），H.265 虽然在 schema 定义中存在（`format: "h265"`），但实际代码无法处理。

## 问题分析

H.265 和 H.264 都使用 Annex B 字节流格式，start code 完全相同（`0x000001` / `0x00000001`），但 NAL unit 结构不同：

|                      | H.264                           | H.265 (HEVC)                              |
| -------------------- | ------------------------------- | ----------------------------------------- |
| NAL header           | 1 byte（type = `byte & 0x1F`）  | 2 bytes（type = `(byte[0] & 0x7E) >> 1`） |
| SPS NAL type         | 7                               | 33                                        |
| IDR NAL type         | 5                               | 19, 20                                    |
| 其他关键帧类型       | —                               | BLA (16,17,18), CRA (21)                  |
| Codec 字符串         | `avc1.XXXXXX`                   | `hvc1.P.C.LXX`                            |
| Emulation prevention | 一样的（`0x03` after `0x0000`） | 一样的                                    |

已有的 `Bitstream` 类可以复用（emulation prevention 逻辑相同），需要新增的是 HEVC SPS 解析器。

## 改动清单

### 1. `packages/den/video/h265/SPS.ts`（新建）

HEVC SPS（Sequence Parameter Set）解析器，从 Annex B NAL unit 中提取：

- **分辨率**：`pic_width_in_luma_samples` / `pic_height_in_luma_samples`
- **显示窗口**：`conformance_window_flag` → `conf_win_left/right/top/bottom_offset`
- **profile_tier_level**：`general_profile_idc`、`general_tier_flag`、`general_level_idc`、`general_profile_compatibility_flags`
- **Codec 字符串**：生成 `hvc1.PPPP.CCCC.LXX` 格式

SPS 解析流程（`profile_tier_level` 在 HEVC spec §7.3.3）：

```
NAL header (2 bytes)
  ├─ forbidden_zero_bit (1)
  ├─ nal_unit_type (6)
  ├─ nuh_layer_id (6)
  └─ nuh_temporal_id_plus1 (3)

SPS body
  ├─ sps_video_parameter_set_id (4 bits)
  ├─ sps_max_sub_layers_minus1 (3 bits)
  ├─ sps_temporal_id_nesting_flag (1 bit)
  ├─ profile_tier_level(1, max_sub_layers_minus1)
  │    ├─ general_profile_space (2) + general_tier_flag (1) + general_profile_idc (5)
  │    ├─ general_profile_compatibility_flags (32)
  │    ├─ constraint flags (48) → skip
  │    ├─ general_level_idc (8)
  │    └─ sub_layer loops → skip (单层流为空)
  ├─ sps_seq_parameter_set_id
  ├─ chroma_format_idc
  ├─ pic_width_in_luma_samples  ← codedWidth
  ├─ pic_height_in_luma_samples ← codedHeight
  └─ conformance_window → displayWidth/Height
```

### 2. `packages/den/video/h265/H265.ts`（新建）

HEVC Annex B 解析器，提供三个公开方法：

| 方法                             | 作用                                        |
| -------------------------------- | ------------------------------------------- |
| `IsKeyframe(data)`               | 检测 IDR/BLA/CRA NAL unit                   |
| `GetFirstNALUOfType(data, type)` | 提取第一个指定类型的 NALU                   |
| `ParseDecoderConfig(data)`       | 搜索 SPS → 解析 → 生成 `VideoDecoderConfig` |

另外提供 `FindNextStartCode` / `FindNextStartCodeEnd`（与 H.264 相同，因为 Annex B start code 一致）。

NAL header 解析：

```ts
// HEVC NAL header = 2 bytes
// byte[0]: forbidden(1) | nal_type[6:1]
// byte[1]: nal_type[0] | layer_id[5:0] | temporal_id+1[2:0]
naluType = (data[offset] & 0x7e) >> 1;
```

关键帧判断（NAL type ∈ {16, 17, 18, 19, 20, 21}）：

```
BLA_W_LP  (16)  → 关键帧
BLA_W_RADL(17)  → 关键帧
BLA_N_LP  (18)  → 关键帧
IDR_W_RADL(19)  → 关键帧
IDR_N_LP  (20)  → 关键帧
CRA_NUT   (21)  → 关键帧
```

### 3. `packages/den/video/h265/index.ts`（新建）

```
export * from "./H265";
```

### 4. `packages/den/video/index.ts`（改 1 行）

```diff
 export * from "./h264";
+export * from "./h265";
 export * from "./VideoPlayer";
```

### 5. `packages/suite-base/src/panels/ThreeDeeRender/renderables/Images/ImageRenderable.ts`（改 1 行）

```diff
-const VIDEO_FORMATS = new Set(["h264"]);
+const VIDEO_FORMATS = new Set(["h264", "h265"]);
```

此 Set 决定 `CompressedVideo` 消息走 WebCodecs 视频解码路径还是 fallback 到静态图片路径。

### 6. `packages/suite-base/src/panels/ThreeDeeRender/renderables/Images/decodeImage.ts`（改 3 处）

```diff
-import { H264, VideoPlayer } from "@lichtblick/den/video";
+import { H264, H265, VideoPlayer } from "@lichtblick/den/video";

 export function isVideoKeyframe(frameMsg: CompressedVideo): boolean {
   switch (frameMsg.format) {
     case "h264":
       return H264.IsKeyframe(frameMsg.data);
+    case "h265":
+      return H265.IsKeyframe(frameMsg.data);
   }
   return false;
 }

 export function getVideoDecoderConfig(frameMsg: CompressedVideo): VideoDecoderConfig | undefined {
   switch (frameMsg.format) {
     case "h264":
       return H264.ParseDecoderConfig(frameMsg.data);
+    case "h265":
+      return H265.ParseDecoderConfig(frameMsg.data);
   }
   return undefined;
 }
```

## 解码流程图

```
CompressedVideo 消息到达（format="h265"）
    │
    ├─ isVideoKeyframe(data)
    │    └─ H265.IsKeyframe() → Annex B 扫描 IDR/BLA/CRA
    │
    ├─ getVideoDecoderConfig(data) [仅关键帧]
    │    └─ H265.ParseDecoderConfig()
    │         ├─ 搜索 SPS NAL unit (type=33)
    │         ├─ HevcSPS 解析 → picWidth/picHeight + hvc1 codec
    │         └─ 返回 VideoDecoderConfig { codec, codedWidth, codedHeight }
    │
    ├─ VideoPlayer.init(decoderConfig)
    │    └─ VideoDecoder.configure({ codec: "hvc1.1.6.L93", ... })
    │
    └─ VideoPlayer.decode(data, timestamp, "key"|"delta")
         └─ VideoDecoder.decode(EncodedVideoChunk)
              └─ output: VideoFrame → createImageBitmap → Three.js texture
```

## Codec 字符串格式（Chrome 兼容性关键）

SPS 解析后生成 codec 字符串供 `VideoDecoder.configure()` 使用。Chrome 对格式有严格要求：

| 格式          | 示例            | Chrome 支持 |
| ------------- | --------------- | ----------- |
| hex level     | `hvc1.1.6.L9C`  | 不支持      |
| decimal level | `hvc1.1.6.L156` | 支持        |

**关键规则**：

- **level 必须用十进制**（`general_level_idc` 原值），不能用 hex
- **compatibility flags** 按 RFC 6381 反转 32 位 bit 顺序后以十六进制数字表示；例如 SPS 原始值 `0x60000000` 反转为 `0x00000006`，应写成 `6`，不能按字节裁剪成 `60`
- profile 用 hex（`profile_tier_level` 编码为一个 hex byte）

参考实现：`packages/den/video/h265/SPS.ts` → `MIME()` 方法

## 浏览器兼容性

### DirectH265Video Panel（H.265/JPEG）

`DirectH265Video` 订阅实时图像 topic，并按消息的 `format`/`encoding` 自动分流。`jpg`/`jpeg`
帧直接创建 `image/jpeg` Blob URL 更新 `<img>`。H.265 Annex-B 流在首个包含 SPS 的关键帧
到达后，先用 `VideoDecoder.isConfigSupported()` 探测实际 codec 配置，并依次尝试当前
`VideoTrackGenerator` 与 Chromium 旧版 `MediaStreamTrackGenerator`：

```
Annex-B access unit
  → VideoDecoder（prefer-hardware + optimizeForLatency）
  → VideoFrame
  → WritableStream<VideoFrame>
  → MediaStreamTrack
  → <video>.srcObject
```

这条主路径不创建 `ImageBitmap`、Three.js texture，也不经过 ffmpeg/RGBA IPC。编码输入保持
顺序；视频轨道 writer 产生背压时只保留最新一个已解码输出帧，防止等待显示的 `VideoFrame`
无界增长。`VideoDecoder.decodeQueueSize` 达到 12 时重置并重新配置 decoder，丢弃旧参考链，
等待同批次或后续的最新关键帧继续。输入时间戳相对当前轨道首帧归零并强制单调递增，避免把
ROS/接收时间的 Unix epoch 直接交给 MediaStream 视频轨道造成实现相关的超长调度偏移。
配置探测先请求 `prefer-hardware`，不支持该偏好时再用浏览器默认硬件策略重试。

能力探测期间的 access unit 会复制到有界启动队列，最多 60 帧或 16 MiB。缺少 WebCodecs、
缺少两种视频轨道生成器、codec 配置不支持或轨道创建失败时，面板在原位置自动切到 MSE，并把
启动队列从关键帧开始回放给 MSE，不要求用户切换面板，也不会因异步探测额外错过当前 GOP。
轨道运行期不会把一次错误永久记成“不支持”。面板记录最近一次编码输入、decoder 输出、writer
完成和 `requestVideoFrameCallback` 实际呈现时间；只有输入仍在 1 秒窗口内持续到达，后续阶段
2.5～3 秒无进展才触发恢复。单次 `writer.write()` 另有 2 秒超时，避免 Promise 永久悬挂使
`pendingOutput` 只能替换却再也无法提交。decoder 故障保留 generator track，并在下一带 SPS
关键帧重建 decoder；writer/呈现故障重建轨道。最多连续恢复 2 次，稳定输出 10 秒后重试计数
清零，超出预算才在当前 topic 会话内切到 MSE。不可见 Tab 不执行实际呈现超时判断。

每个关键帧都会比较 codec、coded size 和 display aspect。SPS 表明分辨率或配置发生变化时，
直接在现有轨道上重建 decoder，不等待旧配置先抛出异步错误。

MSE 回退路径把 Annex-B NALU 封装为 fragmented MP4，再通过 `MediaSource` 交给 `<video>`。
H.265 首个包含 VPS/SPS/PPS 的关键帧用于生成 `hvcC` 初始化段，后续帧生成 `moof + mdat`。

PanelExtension `currentFrame` 包含上次 render 以来到达的消息。JPEG 每帧相互独立，因此只处理
批次中的最后一帧；H.265 access unit 存在跨帧依赖，正常负载下必须按交付顺序处理，不能直接取
最后一条 delta 再转封装。订阅不请求 `latest-per-render-tick`，明确表达这条路径需要完整编码输入。
直播放 topic 保持 `preload: false`，只监听 `currentTime`、`startTime` 与 `didSeek`。消息范围订阅 API
将底层已有的 `start/end` 参数透传给批量迭代器；发生 seek 时只读取目标之前最多 15 秒的数据，
流式扫描期间只保留最近一个 GOP，并限制为 600 帧或 32 MiB，不再依赖 `allFrames` 全量预加载。
MSE 优先选择包含 VPS/SPS/PPS 的关键帧，WebCodecs 则可复用已有配置接受不带 SPS 的随机访问帧，
解决 backfill 只返回单条 delta 帧而无法改变画面的情况。
seek GOP 不会一次性塞满 WebCodecs：送帧会在 decoder 队列达到 12 个 chunk 时等待容量，避免触发
实时播放使用的过载 reset 后丢弃整段剩余 delta 帧。
播放器暂停时，MediaStreamTrack 即使收到新的 `VideoFrame`，`<video>` 也可能继续显示旧的呈现时刻。
WebCodecs 输出因此会在暂停 seek 期间同步更新覆盖层 canvas；MSE 回退允许媒体元素临时播放到首个
目标帧，再由 `requestVideoFrameCallback`（或 `timeupdate` 回退）立即暂停。

实时播放采用“最新可解码 GOP”而不是“最新单包”策略：当待处理数据与当前批次合计超过 12 帧，
并且当前批次已经出现新的关键帧时，丢弃该关键帧之前的批次消息。WebCodecs 主路径只重置并
重新配置 decoder，复用已创建的视频轨道；MSE 路径丢弃旧的未提交 fragment，如果初始化段已
提交给 `SourceBuffer` 就复用原 MediaSource，并把 muxer 的 90 kHz decode time 回退到首个被
丢弃 fragment 的 checkpoint，避免时间轴空洞；否则重建 muxer，让最新关键帧重新生成初始化段。
已经进入 `appendBuffer()` 的少量数据不会被强制中断。

面板按实时流策略维护缓冲：JS 侧最多保留 60 个待 append fragment 或 16 MiB 编码数据，MSE
侧只保留当前播放点附近约 4 秒的数据；延迟达到约 0.75 秒时使用 `playbackRate=1.08` 平滑追赶，
恢复后回到 1.0；只有落后 2 秒以上才硬 seek 到直播边缘后约 0.5 秒。队列超出任一预算时不会
删除最老的单个 delta fragment，而是销毁整个 MediaSource 会话，
清空 muxer 时间线并等待下一帧包含 VPS/SPS/PPS 的关键帧。触发预算的当前帧如果本身是关键帧，
会在新会话中立即重试，减少额外等待一个 GOP 的概率。

播放状态必须跟随全局播放器：作为 `PanelExtensionAdapter` 面板，`DirectH265Video` 通过
`context.watch("isPlaying")` 从标准 `RenderState` 读取播放状态，暂停本地文件时显式暂停 `<video>`，并禁止 MSE
`updateend`/`sourceopen` 在暂停状态下自动调用 `play()`。因此暂停后即使当前缓冲耗尽，浏览器
也不会把视频当成仍在播放而进入持续 waiting/spinner；恢复播放时再显式调用 `play()`。
`<video>` 不设置 `autoPlay`，避免全局暂停与媒体元素自身的自动播放状态竞争。

`HTMLMediaElement.error` 是终态错误：一旦浏览器因某个 fragment 解码或解析失败设置了
`video.error`，继续调用 `SourceBuffer.appendBuffer()` 只会得到
`The HTMLMediaElement.error attribute is not null`，不会恢复播放。面板现在会记录原始
`MediaError`，销毁旧的 MediaSource/SourceBuffer、清空队列并等待下一次包含 VPS/SPS/PPS
的关键帧重新初始化。用户播放 seek 不会立即拆除可见媒体会话：MSE 暂停接收 seek 后的
delta 帧，等新的随机访问点到达后再重建，避免 backfill 只返回单个 delta 帧时出现黑屏。

`SourceBuffer` 的 append error 会重置 parser 并要求新的随机访问点，此时
`HTMLMediaElement.error` 可能尚未设置。因此恢复逻辑不能依赖 `video.error != null` 才执行：
任意同步 `appendBuffer()` 异常、`SourceBuffer.error` 或无法通过清理旧数据解决的
`QuotaExceededError` 都会直接重建会话。MSE 播放期间连续 1.5 秒处于 `waiting`/`stalled`
也会触发相同的 GOP 边界恢复，避免浏览器没有抛出终态错误时画面永久停住。视频轨道路径不会因
短暂无包触发该 MSE watchdog，以免正常断流把可恢复的 decoder 拆掉并额外等待关键帧。

暂停期间如果仍有实时 H.265 消息到达，面板会停止 mux/append 和解码输入，但保留当前
`<video>` 的 MediaSource/视频轨道，因此最后一帧继续显示，不会因暂停而黑屏。恢复播放后继续
接收新帧；seek 时 WebCodecs 只重置 decoder 并保留视频轨道，MSE/JPEG 保留旧画面直到新的
关键帧或图片加载成功，避免把暂停或 backfill 期间的空数据渲染成黑屏。topic/格式切换或
解码失败仍会销毁旧会话并从新的关键帧重新开始。

面板不显示 `<video>` 原生 controls；播放、暂停和 seek 统一跟随 Lichtblick 全局播放器。这样
避免浏览器在短暂 `waiting` 时覆盖原生 loading UI，最近一次成功解码的画面可以继续留在视频
区域；MSE 实际停滞仍通过面板状态文字和 1.5 秒恢复 watchdog 处理。

#### 性能诊断日志

`DirectH265Video` 直接向浏览器 console 输出性能和卡顿诊断信息，日志前缀为
`[DirectH265Video]`。正常帧不会逐帧打印，性能数据每秒最多汇总输出一条，只有超过阈值或发生异常时才输出。当前阈值为：

- H.265 转封装超过 `5ms`；
- MSE append 超过 `20ms`，或 segment 在队列中等待超过 `20ms`；
- `<video>` 持续 waiting 超过 `50ms`，stalled 日志最多每秒一条。

重点关注：

- `performance summary`：一秒窗口内的封装次数、慢封装次数、append 次数、最大 append
  耗时、最大队列等待、累计字节数和当前缓冲区；
- `video waiting > threshold` / `video stalled` / `video recovered after waiting`：浏览器等待解码或缓冲的时刻，以及当时的
  `currentTime`、`readyState` 和 `buffered` 范围；
- `encoded queue overloaded; reset at GOP boundary`：JS 编码队列超过 60 个 fragment 或
  16 MiB，当前会话被清理并等待新的关键帧。
- `catch up from latest keyframe`：软积压超过 12 帧后已找到更新关键帧，旧的未提交 GOP 被
  丢弃，播放从最新可解码位置继续。

为减少 MSE 更新次数，队列出现积压时最多合并 4 个 fragment 再调用一次
`appendBuffer`；队列正常时仍然单 fragment 追加。首次播放只等待约 `0.25` 秒缓冲，避免启动后立刻贴着 live edge 触发 waiting。面板状态固定显示 `Backend: WebCodecs Track` 或 `Backend: MSE fallback`，便于现场确认实际路径。

如果 `maxMuxMs` 持续偏高，瓶颈在 renderer 侧转封装；如果 `maxAppendMs` 或
`maxQueueWaitMs` 偏高，或频繁出现 `video waiting > threshold`，应重点检查浏览器 HEVC
解码和 MSE 缓冲能力。

WebCodecs 视频轨道主路径要求浏览器同时支持 HEVC `VideoDecoder` 和一种视频轨道生成器。
自动回退要求 `MediaSource.isTypeSupported("video/mp4; codecs=\\\"hvc1...\\\"")`；如果两条路径
都不支持 HEVC，面板会显示错误，此时需要服务端转为 H.264 或其他浏览器可解码格式。

| 浏览器       | H.265 WebCodecs 支持  |
| ------------ | --------------------- |
| Chrome 107+  | 需硬件解码 + 启动参数 |
| Edge 107+    | 需硬件解码 + 启动参数 |
| Safari 16.4+ | 原生支持              |
| Firefox      | 不支持                |

### Chrome 启用 HEVC 硬解

**macOS**：

```bash
# 终端启动
open -a "Google Chrome" --args --enable-features=PlatformHEVCDecoderSupport

# 或持久化到 .zshrc
alias chrome-hevc='open -a "Google Chrome" --args --enable-features=PlatformHEVCDecoderSupport'
```

**Windows**：快捷方式 → 属性 → 目标，追加 `--enable-features=PlatformHEVCDecoderSupport`

验证：打开 `chrome://gpu`，搜索 "hevc"，应显示 `Decode hevc main: ...`。

> 在不支持的浏览器上，`VideoDecoder.isConfigSupported()` 返回 `false`，解码器不会初始化。目前降级行为：在关键帧到达前静默显示空白帧，不抛错误。

## sensor_msgs/Image encoding="h265" 支持

部分 MCAP 文件将 H.265 视频存储为 `sensor_msgs/Image`（`encoding="h265"`）而非 `foxglove.CompressedVideo`（`format="h265"`）。Lichtblick 在 `ImageRenderable.decodeImage()` 中自动检测 `encoding` 字段并将其路由到视频解码路径：

```ts
// 检测逻辑（ImageRenderable.ts）
const rawEncoding =
  !("format" in image) && "encoding" in image && typeof image.encoding === "string"
    ? image.encoding
    : undefined;
const videoFormat = ("format" in image && image.format) || rawEncoding;
```

当 `encoding` 为 `"h265"` 或 `"h264"` 时，自动构造 `CompressedVideo` 并走 WebCodecs 解码流程。

## 关键帧等待策略

H.265 视频流中只有关键帧（IDR/BLA/CRA）包含 SPS，非关键帧无法提取 `VideoDecoderConfig`。处理逻辑：

1. 遇到非关键帧且解码器未初始化 → 静默返回空白帧，**不抛错误**（避免刷屏）
2. 遇到关键帧 → 提取 SPS，初始化 `VideoDecoder`，开始解码
3. 解码器初始化后 → 正常解码所有帧

## 播放背压与内存上界

`requiresAllMessages: true` 只保证播放器不会在订阅入口破坏 H.264/H.265 参考帧链，不能等同于
“无限保留所有消息”。如果消息输入速度持续高于 WebCodecs 解码速度，为每帧直接创建异步解码
任务会同时保留消息对象、压缩数据副本、Promise、VideoFrame 和 ImageBitmap，最终耗尽 renderer
内存。

当前 `ImageRenderable` 使用三级限制：

- 同时执行的 `decodeImage()` 最多 4 个，既允许硬件 decoder 获得足够输入，又限制
  VideoFrame/ImageBitmap 的并发数量；
- 等待执行的编码帧最多 24 帧且总数据不超过 16 MiB，两个条件任一达到即视为过载。
- `VideoDecoder.decodeQueueSize` 最多允许 12 个已被 WebCodecs 接受但尚未处理的 chunk；这个
  浏览器内部队列不受 JS Promise/帧队列上限约束，必须单独施加背压。

过载不能简单保留“最新一帧”，因为最新帧通常是依赖已丢弃参考帧的 delta frame。恢复流程为：

1. 清空尚未提交的旧编码帧；
2. 调用 `VideoPlayer.resetForSeek()` 丢弃 decoder 内部引用帧和等待结果；
3. 丢弃后续 delta frame，直到检测到新的 IDR/BLA/CRA 关键帧；
4. 从该关键帧开始重新按序进入有界队列。

队列准入发生在压缩数据复制之前，因此被丢弃的帧不会再产生额外 `Uint8Array` 副本。已开始的
异步任务即使在 reset 后返回，也会通过显示序号检查释放过时 ImageBitmap，不会让画面倒退。

### 硬解超时的画面保持

硬件解码器在启动或负载较高时可能超过等待阈值才输出 `VideoFrame`。H.264 保留 30 ms
低延迟窗口；浏览器 H.265 使用 250 ms，Electron 强制 HEVC 硬解使用 1000 ms。HEVC 若沿用
30 ms，在 4 个并发请求下会快速形成连续 timeout/reset 循环，使 decoder 永远来不及稳定输出。
超时只表示当前帧暂时没有及时产出，不代表视频画面失效；渲染层会继续显示最近一次成功解码的
`ImageBitmap`，不会把空白帧提交给纹理，从而避免播放过程中的闪屏。

连续 5 次 timeout 后，图像图层会通过现有错误状态显示告警并记录日志，同时 reset decoder、
清空尚未提交的帧并等待下一关键帧。即使旧帧仍在迟到输出、使 timeout 计数间歇归零，
`decodeQueueSize >= 12` 也会触发相同恢复，防止 WebCodecs 内部积压最终拖垮 renderer/GPU。
收到有效解码帧后自动清除告警。单次 timeout 不抛异常，避免正常的硬件解码抖动导致错误刷屏。
单次 timeout 也不再逐条写 console；诊断由连续失败后的图层错误聚合呈现，避免 console
保留大量带调用栈的高频 warning。

## MCAP 文件适配要点

通过 `mcap info` 确认 topic 的 schema 类型后，先检查 `VideoDecoder.isConfigSupported()`；该检查仅表示浏览器接受配置，**不能**保证实际首帧可解。常见问题排查：

1. **Schema 名不匹配** → `addRosDataType` 已支持 `.msg.` 点分隔变体
2. **`frame_id` 不是 string** → proto `TYPE_BYTES` 字段需 `TextDecoder` 转换
3. **Schema 重复类型** → `parseProtobufSchema` 已做 `FileDescriptorSet` 去重
4. **时间错误** → 跳过 `messageStartTime=0` 的无效 chunk

## 2026-07-13 Linux X11 Google Chrome WebCodecs 实测

本节记录一次完整的实机排查，避免把 `isConfigSupported()` 的结果误判为可播放。

### 环境与样本

| 项目   | 实际值                                                                                         |
| ------ | ---------------------------------------------------------------------------------------------- |
| 浏览器 | Google Chrome `/opt/google/chrome/google-chrome`，`150.0.7871.114`；不是发行版 Chromium        |
| 会话   | Ubuntu GNOME，`XDG_SESSION_TYPE=x11`                                                           |
| GPU    | Intel UHD Graphics CML（active）+ NVIDIA Quadro T2000（hybrid）                                |
| VAAPI  | Intel `iHD`，`/dev/dri/renderD128`；`vainfo` 报告 `VAProfileHEVCMain` 与 `VAProfileHEVCMain10` |
| 输入   | `towing.mcap` 中 `/data_interface/sensor/front_long_camera/image_h265compressed`，4K HEVC Main |

### 已发现并修复的项目问题

1. `HevcSPS.MIME()` 曾把 compatibility flags `0x60000000` 按“字节”裁剪，生成了错误的 `hvc1.1.60.L156`。RFC 6381 要求反转 32 位 bit 顺序，格式应为 `hvc1.1.6.L156`；当前实现使用 `reverseBits32()` 并由回归用例固定该结果。
2. `VideoPlayer.init()` 曾仅以 `hardwareAcceleration: "prefer-hardware"` 查询 `isConfigSupported()`，随后却用未带该字段的原始配置调用 `configure()`。现已使用实际查询通过的配置调用 `configure()`。

修复后的页面实际调用为：

```text
VideoDecoder.configure({
  codec: "hvc1.1.6.L156",
  codedWidth: 3840,
  codedHeight: 2160,
  optimizeForLatency: true,
  hardwareAcceleration: "prefer-hardware"
})
```

### 码流与浏览器内部验证

使用 Playwright 在页面加载前拦截 `VideoDecoder`，对实际传入 `EncodedVideoChunk` 调用 `copyTo()` 读取内容，结果如下：

| 检查                               | 结果                                                            |
| ---------------------------------- | --------------------------------------------------------------- |
| key chunk 起始                     | `00 00 00 01`（Annex B）                                        |
| NAL 类型                           | `32, 33, 34, 19`，即 VPS、SPS、PPS、IDR                         |
| 单关键帧大小                       | 约 `247–270 KiB`                                                |
| 系统 FFmpeg                        | 同一关键帧可正常解码为 `3840x2160 HEVC Main`                    |
| `VideoDecoder.isConfigSupported()` | `hvc1.1.6.L156` / 4K / `prefer-hardware` 返回 `supported: true` |
| `chrome://gpu`                     | 列出 `Decode hevc main`、`main 10`、`main still-picture`        |
| `chrome://media-internals`         | WebCodecs 不产生可用 player 条目，不能用于此问题定位            |

因此，数据文件、Annex B 打包、SPS 配置和 codec string 均已排除。Chrome 在实际 `decode()` 时触发 `EncodingError: Decoding error` 并关闭解码器。

### Chrome 启动参数对照

基础启动环境始终绑定 Intel VAAPI：

```bash
LIBVA_DRIVER_NAME=iHD
LIBVA_DRM_DEVICE=/dev/dri/renderD128
```

| 方案               | 关键参数                                                                                                                                                                                           | 结果                                                                             |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| X11 + ANGLE/GL     | `--ozone-platform=x11 --use-gl=angle --use-angle=gl --render-node-override=/dev/dri/renderD128 --enable-features=PlatformHEVCDecoderSupport,AcceleratedVideoDecodeLinuxGL,VaapiIgnoreDriverChecks` | Ubuntu 20 的默认稳定性路径，避免 Vulkan/VAAPI 开始解码后破坏 WebGL               |
| X11 + desktop GL   | `--use-gl=desktop`                                                                                                                                                                                 | Chrome GPU 进程无法初始化，HEVC 配置不再支持                                     |
| 强制软件 WebCodecs | `hardwareAcceleration: "prefer-software"`                                                                                                                                                          | `Unsupported configuration`；此 Google Chrome 没有可用的软件 HEVC WebCodecs 后端 |

旧版 X11 启动器只绑定了 VAAPI render node，未限制 Vulkan/ANGLE 的物理设备。

### Intel + NVIDIA 混合显卡上的 Vulkan 修复

本机同时存在 Intel `/dev/dri/renderD128` 与 NVIDIA `/dev/dri/renderD129`。旧参数下，Chrome GPU 进程会同时打开两个 render node；VAAPI 解码使用 Intel，而 Vulkan/ANGLE 合成可能使用 NVIDIA，导致跨 GPU DMABUF 帧出现画面割裂。

Vulkan 作为显式备用后端时，根据 Intel render node 自动设置：

```text
--use-gl=angle --use-angle=vulkan
--hardware-video-device-path=/dev/dri/renderD128
--render-node-override=/dev/dri/renderD128
DRI_PRIME=8086:9bc4!
MESA_VK_DEVICE_SELECT=8086:9bc4!
VK_DRIVER_FILES=/usr/share/vulkan/icd.d/intel_icd.json
```

验证结果：真实 MCAP 中的 3840×2160 H.265 关键帧及后续 4 帧均输出 `3840×2160`，`VideoDecoder` 无错误；GPU 进程只打开 Intel `renderD128`（X11 的 `card1` 仍由显示服务器使用，不是 NVIDIA VAAPI render node）。在 Ubuntu 20 + Chrome 150 上，Vulkan/VAAPI 路径会在视频开始解码后影响 WebGL，默认改用 GL 后端；Vulkan 仅保留为 `LICHTBLICK_CHROME_BACKEND=vulkan` 的诊断选项。

运行 `bash scripts/install-chrome-h265.sh` 或 `bash scripts/install-chrome-h265.sh --install [URL]` 会把统一脚本安装到用户的 `~/.local/bin`，并创建 `~/.local/share/applications/lichtblick-chrome-h265.desktop`。脚本自动判断 X11/Wayland，应用菜单入口使用 Chrome 图标、不会打开终端，点击后通过 `--launch` 使用保存的 URL 启动，并把安装时检测到的显示模式固定写入入口，避免桌面环境变量变化导致点击后立即退出；对于 GNOME 缓存的旧 desktop 入口，脚本会识别 `GIO_LAUNCHED_DESKTOP_FILE` 并将无参数激活兼容为启动，不会误执行安装分支。启动前会对所有 Intel/AMD DRM render node 依次尝试多个 VAAPI runtime（管理员显式配置、系统 `/usr` runtime、随脚本安装的私有 fallback），系统候选不强制 `LIBVA_DRIVER_NAME`，由 libva 按 PCI ID 自动选择驱动；成功后把实际通过验证的节点和库路径用于 Chrome。每个失败候选的阶段和 libva 输出会记录到 `~/.config/lichtblick/chrome-h265.log`。全部候选失败时停止启动，并优先通过 `zenity`、`kdialog` 或 `notify-send` 弹出具体原因；无图形环境时可用 `--mode=x11` 或 `--mode=wayland` 显式指定。启动器默认附加 `--remote-debugging-address=127.0.0.1 --remote-debugging-port=9222` 开启本机 CDP，也可通过 `LICHTBLICK_CHROME_CDP_PORT` 修改端口；原来的单候选逻辑仍保留，设置 `LICHTBLICK_CHROME_MULTI_VAAPI=0` 可用于兼容性诊断。

启动器默认会按顺序探测 `172.16.4.10` 和 `172.16.1.112`：网页端口 `8081` 必须返回成功响应，Foxglove WebSocket 端口 `8765` 也必须可连接；选中的完整 URL 会写回 `~/.config/lichtblick/chrome-h265-url`，因此网络地址变化后从应用菜单重新启动即可自动切换。显式传入 URL 或设置 `LICHTBLICK_WEB_URL` 时不进行候选地址覆盖；设置 `LICHTBLICK_WEB_AUTO_DETECT=0` 可以关闭自动探测。两个地址均不可达时保留原已保存地址，并打印警告。

如果页面 URL 是普通 HTTP 局域网地址（例如 `http://172.16.4.10:8081`），脚本会从 URL 提取 origin，并给专用 Chrome profile 增加 `--unsafely-treat-insecure-origin-as-secure=<origin>`，使 WebCodecs 能在该 origin 下暴露。Chrome 官方实现明确要求这个开关必须配合 `--user-data-dir`；本启动器使用独立 profile，因此不会改变用户日常 Chrome 的安全上下文。该开关仅是受控部署/测试绕过，长期方案仍应使用 HTTPS。更新启动参数后必须完全退出该 H.265 Chrome profile，再从图标重新启动。

### 部署前检查与 Intel Alder Lake 驱动升级

在目标机器上先执行：

```bash
bash scripts/install-chrome-h265.sh --check
```

`--check` 不是只检查 `/dev/dri/renderD*` 是否存在，而是实际遍历节点与 runtime 组合初始化 VA-API；如果系统安装了 `vainfo`，还必须看到 `VAProfileHEVCMain` 或 `VAProfileHEVCMain10`。没有 `vainfo` 时，脚本会用 `ffmpeg -init_hw_device vaapi=...` 检查驱动是否能初始化。`LICHTBLICK_CHROME_SKIP_VAAPI_CHECK=1` 仅用于诊断时绕过检查，不代表硬解可用。

如果报 render node 没有读写权限，先把当前用户加入 `render` 组并重新登录：

```bash
sudo usermod -aG render "$USER"
```

例如远程的 Intel `8086:46a6` 是 Alder Lake-P，而 Ubuntu 20.04 Focal 自带的 `intel-media-va-driver 20.1.1` 支持列表早于 Alder Lake，表现为 `iHD_drv_video.so init failed`。最稳妥的修复是把系统升级到 Ubuntu 22.04/24.04，获得较新的 kernel、libva、Mesa 和 Intel media-driver：

```bash
sudo apt update
sudo apt full-upgrade
sudo reboot
sudo do-release-upgrade
```

发行版升级完成并再次登录后，安装验证工具并确认 HEVC profile：

```bash
sudo apt install vainfo
vainfo --display drm --device /dev/dri/renderD128
bash scripts/install-chrome-h265.sh --check
```

最后一条应输出 `VAAPI HEVC detected`。脚本会优先使用当前 shell 的 X11/Wayland 环境变量；通过 SSH 执行时会自动读取 logind 的活动本地图形会话，因此通常不需要传 `--mode`。只有没有活动图形会话时，才需要显式指定 `--mode=x11` 或 `--mode=wayland`。只在 Focal 上安装同版本 `vainfo` 只能增加诊断能力，不能修复旧版 media-driver 对 Alder Lake 的初始化失败；如果暂时不能升级系统，需要部署比 20.1.1 更新的 Intel media-driver backport，并重新验证后再使用图标。

### Ubuntu 20.04/22.04/24.04 的私有 VAAPI runtime

目标机不需要升级 Ubuntu，也不在目标机本地编译。安装器会下载与目标发行版 ABI 匹配的预编译包，生成：

```text
runtime/ubuntu-20.04-amd64/
runtime/ubuntu-22.04-amd64/
runtime/ubuntu-24.04-amd64/
```

安装器按版本和硬件选择包源：Ubuntu 20.04/22.04 使用可配置的现代 VAAPI backport；Ubuntu 24.04 默认使用对应 Ubuntu archive 包，检测到 Arrow Lake `8086:7d51` 时改用 Intel 官方 Noble `unified` repository，当前索引提供现场验证过的 media-driver 25.2.4、libva 2.22 和配套 gmmlib。这样做是因为 Ubuntu 20.04/22.04 archive 中的 libva 2.14 只提供 VA-API 1.14，而当前 Chrome Linux GPU 进程至少要求 VA-API 1.17。脚本只直接读取并解包，不会把第三方源加入 apt 配置。它先读取 `Packages.gz` 中的 `Filename` 和 `SHA256`，再用 `dpkg-deb -x` 解包，只复制 `libva`、`gmmlib`、`libva-drm`、`libva-x11` 和 `iHD_drv_video.so` 到私有目录；不会执行 `apt install`，也不会写入 `/usr` 或修改 dpkg 数据库。各包版本、来源和校验值写入 `manifest.txt`。backport 和 Intel 官方源可分别通过 `LICHTBLICK_MODERN_VAAPI_REPOSITORY`、`LICHTBLICK_INTEL_GPU_REPOSITORY` 覆盖。Jammy 的发行版包要求 `libc6 >= 2.34`，不能将其直接复制给 Focal；因此必须按目标 Ubuntu 版本分别获取（见 [Ubuntu Jammy package metadata](https://packages.ubuntu.com/jammy/intel-media-va-driver-non-free)）。Intel 驱动项目说明见 [intel/media-driver](https://github.com/intel/media-driver)。

在目标机直接安装到用户目录。安装器会在随包没有当前版本 bundle 时，使用内置下载逻辑获取匹配 Ubuntu 版本的 runtime：

```bash
bash scripts/install-chrome-h265.sh --install
```

安装阶段会实际验证 render node、驱动和 HEVC profile；如果验证失败，不会新建或更新一个看似安装成功但启动必然失败的入口。手工调用 `vainfo` 时不要只输入一行 `LIBVA_DRIVER_NAME=iHD`，那只是未导出的 shell 变量；请使用 `export`，或使用脚本失败信息中给出的同一行 `env ... vainfo ...` 命令。

如果需要离线下发，则在对应 Ubuntu 版本上用构建脚本生成 bundle，再把生成的 `runtime/` 目录与安装脚本一起下发。每个 bundle 必须在目标机通过 `manifest.txt` 的 Ubuntu 版本和架构校验；不要把 Jammy/Noble 的库直接复制到 Focal：

```bash
bash scripts/build-chrome-h265-runtime.sh --output-dir="$PWD/runtime"
```

只有包源不可用，或需要修改驱动源码时，才使用 `scripts/build-chrome-h265-runtime.sh`。它仍然需要在对应 Ubuntu 版本的构建机执行；构建脚本固定使用 libva 2.23.0，Ubuntu 24.04/GCC 13 的 `alloc-size-larger-than` 兼容处理仅作用于这个兜底构建脚本。无论下载还是构建，目标机执行安装时都会把 runtime 放在 `~/.local/share/lichtblick/chrome-h265-runtime`，Chrome 进程仅通过以下环境变量加载它：

```text
LD_LIBRARY_PATH=<runtime>/lib/x86_64-linux-gnu
LIBVA_DRIVERS_PATH=<runtime>/lib/x86_64-linux-gnu/dri
LIBVA_DRIVER_NAME=iHD
```

因此不会覆盖 `/usr/lib`、修改 `ldconfig` 或污染其它程序。每个 bundle 的 `manifest.txt` 会在安装时核对 Ubuntu 版本和架构；可通过 `LICHTBLICK_H265_RUNTIME_DIR` 指定包含 `ubuntu-*-amd64` 子目录的自定义 runtime 根目录，也可以直接指定某个版本 bundle，但不匹配当前系统时会被忽略。`LICHTBLICK_LIBVA_ROOT` 仍可直接指定一个没有 manifest 的管理员 override。运行时始终先验证系统 VAAPI，只有系统候选失败才使用下载的私有 fallback；`--check` 会报告实际通过验证的节点、驱动选择方式和 runtime。

同一套 Intel DRM/VAAPI bundle 同时适用于 X11 和 Wayland，显示服务器差异只体现在 Chrome 参数：X11 默认使用 `--use-gl=angle --use-angle=gl` 与 `AcceleratedVideoDecodeLinuxGL`，Vulkan 通过 `LICHTBLICK_CHROME_BACKEND=vulkan` 显式启用；两者都会把 VAAPI 绑定到 Intel render node。Wayland 使用 `--ozone-platform=wayland`，默认保留 compositor 选择的 GPU，只有设置 `CHROME_RENDER_NODE_OVERRIDE` 时才强制 render node。检测优先级为当前 `XDG_SESSION_TYPE`，因此 Wayland + XWayland 同时存在时不会误走 X11；也可以用 `--mode=x11` 或 `--mode=wayland` 显式覆盖。默认保留 Chrome GPU driver workarounds；只有设置 `LICHTBLICK_CHROME_DISABLE_GPU_DRIVER_BUG_WORKAROUNDS=1` 才关闭，且仅用于诊断。

### 结论与交付策略

- Ubuntu 20.04 目标机的推荐路径是下发对应的 `ubuntu-20.04-amd64` 私有 runtime，不需要升级系统或把 Jammy/Noble 的 `.deb` 强行安装到 Focal。
- 同一项目代码在 Wayland 正常；X11 Google Chrome 默认使用 GL VAAPI 路径，让 VAAPI 解码和 ANGLE 合成使用同一块 GPU。Vulkan/VAAPI 在 Ubuntu 20 等旧图形栈上可能在解码开始后破坏 WebGL，必须按目标设备实测。
- Linux VAAPI 在 Chromium 上属于 best-effort，官方文档也只将 Linux zero-copy 描述为对 EGL/Wayland 可能有帮助的选项：<https://chromium.googlesource.com/chromium/src/+/refs/heads/main/docs/gpu/vaapi.md>。
- 不能要求终端用户切换系统/Chrome 配置时，Web 端不能承诺 H.265 硬解。产品应提供 H.264 流作为 Web 默认，或提供原生本地解码路径；FFmpeg WASM 仅能作为高开销的软件兜底。
- 若部署环境可控，Wayland 仍是更稳定的选择；X11 方案依赖 Chrome 版本、Mesa/Vulkan ICD、X Server 显示 GPU 和目标显卡组合，必须按目标设备实测。

## 文件统计

| 类型       | 数量                                                                                                              |
| ---------- | ----------------------------------------------------------------------------------------------------------------- |
| 新建文件   | 6（H.265 解析器 3 个、`install-chrome-h265.sh`、`build-chrome-h265-runtime.sh`、`runtime/README.md`）             |
| 修改文件   | 6（den/video/index.ts, decodeImage.ts, ImageRenderable.ts, ros.ts, parseProtobufSchema.ts, normalizeMessages.ts） |
| 总代码行数 | ~350 行                                                                                                           |
