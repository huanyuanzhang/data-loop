# Linux Electron H.265 解码实现

## 背景

定制 Electron 使用 `proprietary_codecs=true`、`ffmpeg_branding="Chrome"`、
`enable_hevc_parser_and_hw_decoder=true`、`enable_platform_hevc=true` 和
`use_vaapi=true` 构建。Linux H.265 当前主路径直接使用 Chromium/WebCodecs 硬解；
renderer 严格请求 `hardwareAcceleration: "prefer-hardware"`，不接受软件 WebCodecs
配置，主进程把 VAAPI render node 与混合显卡的图形合成设备绑定到同一块 Intel GPU。
只有真实码流连续产生预期数量的输出帧并完成 ImageBitmap/WebGL 转换后，才认为硬解
生效。当前 Image/3D 路径不会在失败后自动切换 ffmpeg。

## 实现位置

| 文件                                                      | 作用                                                         |
| --------------------------------------------------------- | ------------------------------------------------------------ |
| `packages/den/video/VideoPlayer.ts`                       | 配置 WebCodecs、强制硬件模式并维持有序 chunk 提交            |
| `packages/suite-base/.../ImageRenderable.ts`              | Image/3D 面板直接使用 `VideoPlayer`，硬件配置失败时报告错误  |
| `packages/suite-base/src/panels/DirectH265Video/`         | H.265 裸流或 JPEG 帧直播放面板                               |
| `packages/suite-desktop/src/main/index.ts`                | 绑定 Intel DRM/VAAPI/Mesa，并设置 Chromium HEVC feature      |
| `scripts/start-electron-h265.js`                          | 选择定制 Electron、验证产物清单并在进程创建前强制 Intel-only |
| `scripts/verify-electron-h265.js`                         | 对真实 Annex-B GOP验证逐帧输出、ImageBitmap 与 WebGL         |
| `packages/suite-desktop/src/preload/NativeH265Decoder.ts` | 旧 ffmpeg 兼容桥；当前 H.265 主路径不调用                    |
| `packages/suite-base/.../ElectronH265Decoder.ts`          | 旧 Electron/ffmpeg 兼容封装；当前面板主路径不引用            |

## 数据流

```text
CompressedVideo(format="h265")
  -> H265.ParseDecoderConfig() 解析 SPS
  -> ImageRenderable
  -> VideoPlayer.init({ requireHardware: true })
  -> VideoDecoder.isConfigSupported(prefer-hardware)
  -> Intel VAAPI 解码 NV12 surface
  -> VAImage 映射 + libyuv NV12 -> ARGB
  -> VideoFrame -> ImageBitmap
  -> Image 面板：Three.js texture / WebGL
```

编码 chunk 必须完整、有序地送入 `VideoDecoder`，渲染层可以丢弃过时的已解码输出，
但不能在解码前按 render tick 抽样，否则 delta 帧参考链会断裂。

## 旧 ffmpeg 兼容桥（非当前主路径）

仓库仍保留 `DesktopH265Decoder`、preload `NativeH265Decoder` 和 transferable buffer
pool，供历史兼容性实验使用。以下内容只描述这条旧链路，不属于当前 Electron H.265
硬解实现、打包门禁或验收标准。

## 为什么使用 transferable buffer pool

这条链路移除了原来的 `mjpeg -> image2pipe -> JPEG Blob -> contextBridge structured clone`：

- ffmpeg 不再做 JPEG 编码，renderer 不再做 JPEG 解码；
- `MessagePort` 传输的是固定大小的 `ArrayBuffer`，帧数据不经过 `contextBridge` 返回值；
- 三块 buffer 由 renderer 持有，preload 只在空闲 buffer 可用时写入；消费完成后 renderer 将 buffer 转回 preload；
- 没有空闲 buffer 时返回 `drop`，不阻塞 ffmpeg 输出线程；
- 当前实现使用可转移 `ArrayBuffer`，而不是 `SharedArrayBuffer`。这适配现有 Electron 的隔离与资源加载配置，同时仍避免 JPEG 和大块结构化克隆。

ffmpeg 在解码后完成 NV12→RGBA 转换，renderer 只把 RGBA buffer 包装为 `ImageData` 再生成 `ImageBitmap`。因此相比真正的 DMA-BUF/共享纹理仍有一次 CPU 可见的帧交接，但避开了 Electron 43/Linux NV12→ImageBitmap 的黑帧路径，并且已经去掉 JPEG 编解码和重复的 Blob/图片解析步骤。

## 旧版面板提交策略

旧 Three.js `Image` native 路径同样按序提交异步结果，只拒绝已经落后于当前已显示
序号的帧；不能要求结果精确匹配最新 render tick，否则解码进行时后续消息会把前一帧
全部判为过期，造成明显卡顿。该实现已不在当前 Image/3D 主路径中。

## 旧 ffmpeg 后端与命令

后端优先级为 `cuvid > vaapi > software`：

1. `cuvid`：NVIDIA NVDEC，使用 `hevc_cuvid`；
2. `vaapi`：Intel/AMD，使用 `/dev/dri/renderD*`，缩放时先执行 `scale_vaapi`；
3. `software`：libavcodec HEVC 解码，启用 `-threads auto`。

VAAPI 的核心输出链路如下：

```bash
ffmpeg \
  -hwaccel vaapi \
  -hwaccel_device /dev/dri/renderD128 \
  -hwaccel_output_format vaapi \
  -f hevc -i pipe:0 \
  -vf scale_vaapi=w=320:h=180:format=nv12,hwdownload,format=nv12,format=rgba \
  -pix_fmt rgba -f rawvideo pipe:1
```

缩放在 VAAPI surface 上完成，然后才 `hwdownload`；源尺寸不超过上限时省略 `scale_vaapi`。X11/Wayland 只影响窗口系统，不再决定 H.265 是否能使用 ffmpeg 硬解。

## 帧顺序与丢帧

每个输入 H.265 帧仍然写入 ffmpeg，以保持解码器参考帧/GOP 连续性。renderer 侧最多保留两个等待结果；超过上限的输入会增加有序丢弃计数，stdout 对应的固定大小 RGBA 输出被消费后直接丢弃，避免旧输出错配给新的 request。

如果 renderer 缓冲池没有空闲 buffer，已解码的请求通过 `drop` 完成；这只丢显示结果，不影响 ffmpeg 的解码状态。这样播放会跳过中间帧，但不会因队列无限增长而持续落后。

## 旧兼容桥的打包与路径

- ffmpeg 查找顺序：`LICHTBLICK_FFMPEG_PATH` → 系统 PATH/常见路径 → `resources/ffmpeg/ffmpeg`；
- `deb` 包声明系统 `ffmpeg` 依赖；
- 硬解需要宿主机动态链接的 VAAPI/NVIDIA 驱动库，静态 ffmpeg 通常只能软件解码；
- `tar.gz` 环境需要自行安装 ffmpeg，或显式设置 `LICHTBLICK_FFMPEG_PATH`。

## 旧兼容桥的已知限制

- 当前 rawvideo parser 假设 ffmpeg 按固定尺寸连续输出 RGBA 帧；
- B-frame reorder 仍依赖输入流和 ffmpeg 当前行为，没有额外的时间戳重排层；
- `ArrayBuffer` pool 仍会发生一次 RGBA 到 `ImageData`/`ImageBitmap` 的构造，不等同于 DMA-BUF/共享纹理零拷贝；
- Image/Three.js 路径在纹理替换、异步结果过期和 renderable 销毁时显式关闭 `ImageBitmap`，避免 native/GPU 图像对象随播放时间累积；
- 如果后续要进一步降低 CPU 拷贝，可评估 Linux DMA-BUF、WebGPU external texture 或 Electron 原生模块共享纹理路径；
- 诊断日志每秒输出 `backend/fps/avgDecode/pending/dropped`，用于区分 ffmpeg 解码瓶颈与 renderer 消费瓶颈。
