# H.265 视频解码支持 — 产品思考

> 技术实现见 [README.md](./README.md)

## 解决了什么问题

车辆摄像头使用 H.265（HEVC）编码传输视频流。之前只能播放 H.264，H.265 视频在 Lichtblick 中显示空白帧。通过新增 H.265 解码器支持，解决了车辆摄像头视频无法播放的问题。

## 为什么这样设计

**自实现 HEVC SPS 解析器**：不在项目中引入大型依赖，手写 Annex B NAL unit 解析 + HEVC profile_tier_level 解码，保持包体积可控。

**统一使用浏览器解码数据流，按展示场景选择渲染路径**：Web 端和定制 Linux Electron 的 Image/3D 面板复用 `VideoPlayer/WebCodecs`；Linux Electron 强制请求 Chromium 硬解，不再先经过 Electron 专用 wrapper 或 preload ffmpeg bridge。独立直播放场景使用 `DirectH265Video`，不再维护 Electron-only 的 `NativeH265Image`。

**为什么保留直播放面板**：当面板只需要显示一张相机图像时，Three.js 的 canvas、纹理创建和每帧纹理上传没有额外收益。`DirectH265Video` 负责这种独立播放场景：优先通过 WebCodecs 硬解后把 `VideoFrame` 写入视频轨道并直接交给 `<video>`，避开 ImageBitmap、Three.js 纹理上传和 ffmpeg RGBA IPC；运行环境缺少视频轨道 API 或不支持对应 HEVC 配置时，在同一面板自动退回 MSE 转封装。原有 Image 面板继续服务需要 3D 标注/叠加的场景。

**非关键帧静默降级**：视频流中只有关键帧包含 SPS，非关键帧无法初始化解码器。选择静默显示空白帧而非报错，避免在关键帧到达前的等待期间刷屏干扰。

**Linux Electron 优先使用定制 Chromium 管线**：专用 Electron 通过 `proprietary_codecs=true`、`ffmpeg_branding="Chrome"`、`enable_hevc_parser_and_hw_decoder=true`、`enable_platform_hevc=true` 和 `use_vaapi=true` 构建。`desktop:start` 的 wrapper 默认按 DRM 节点厂商和 PCI `boot_vga` 自动选择优先 GPU；只有选到 Intel/AMD 时才启用 `PlatformHEVCDecoderSupport` 对应的 VA-API feature、`render-node-override`、`hardware-video-device-path`、`LIBVA_DRM_DEVICE`、`DRI_PRIME` 和 Mesa Vulkan device selection。NVIDIA 节点保留 X11 `ANGLE + GL`，H.265 直播放由原生 mpv/NVDEC 负责；`LICHTBLICK_FORCE_INTEL_GPU=1` 仅作为兼容性的显式强制选项。验证应读取 WebGL 的 unmasked renderer；`app.getGPUInfo()` 仍可能把 NVIDIA 标为 active，因为该字段反映 GPU 枚举而非当前 ANGLE renderer。H.265 路径严格请求 `hardwareAcceleration: "prefer-hardware"`，只有配置探测、实际 picture 提交和输出帧都成功后才能记录硬解生效。`VaapiVideoDecoder` 和 `AcceleratedVideoDecoder` 是旧版 Chromium 兼容开关，在当前 Chromium 150 上不能额外打开，否则会阻止 VA-API context 创建。

**编码输入连续，显示输出可按需丢弃**：H.264/H.265 的 delta 帧依赖前序参考图像，不能在送入 WebCodecs 前按 render tick 抽样。图像订阅和 Renderer 队列会保留完整、有序的编码输入；`VideoPlayer` 只串行提交 chunk，不会在等待单帧输出时阻塞后续输入；渲染层可以只显示最新完成的解码结果，从而兼顾参考帧正确性与实时性。

**直播放能力检测而不是环境硬编码**：`VideoTrackGenerator` 仍存在浏览器实现差异，Direct 面板同时探测当前 API 与 Chromium 旧版 `MediaStreamTrackGenerator`，并通过 `VideoDecoder.isConfigSupported()` 检查实际 HEVC 配置。探测期间保留有界的起始 GOP；失败后将其回放给 MSE，避免为了选择后端额外等待一个关键帧。

**运行期失败优先自恢复**：API/codec 确实不支持与运行期 GPU/轨道抖动是不同状态。前者直接缓存为 MSE 回退，后者在下一关键帧有限重试 WebCodecs Track；decoder 故障只重建 decoder 并保留原视频轨道的最后画面，只有 writer 或实际呈现链路失活才重建整个轨道。连续失败超过预算后再降级，避免一次瞬时错误永久丢失低延迟主路径。

## 局限与后续方向

- **Linux 打包依赖**：Linux x64 打包在仓库存在 `electron-private/dist/electron-v*.zip` 时默认使用定制 Electron，也可通过 `LICHTBLICK_ELECTRON_DIST` 显式指定。当前 Image/3D 硬解路径不调用 ffmpeg。
- **Electron 产物门禁**：Linux x64 打包会校验 `manifest.txt` 中的 HEVC/VA-API GN 参数、delegate 编译标记和六个 Chromium 修复补丁；旧 zip 或普通 Electron 不会被静默打包。
- **Electron 现场验收**：auto GPU 选择已通过 WebGL renderer 和 NVIDIA `/dev/dri/renderD128` 验证；1920x1536 HEVC Main 现场 GOP 已完成 5 个 access unit 输入、5 帧输出以及 ImageBitmap/WebGL 上传。`isConfigSupported()` 仍只作为前置检查，最终必须以连续帧输出为准。
- **VAAPI 依赖宿主环境**：浏览器内 H.265 硬解需要宿主机存在可读写的 Intel/AMD `/dev/dri/renderD*` 和对应 VA-API 驱动；没有兼容 VA-API 节点时，Chromium 仍保留硬件 ANGLE 供 3D，原生 mpv 可使用 NVIDIA NVDEC。选中 Intel 时优先验证系统 libva/iHD，失败后再使用打包的私有 bundle；`vaInitialize` 失败时自动回退系统驱动。
- **Safari 兼容性**：仅 macOS/iOS Safari 原生支持 HEVC WebCodecs，其他浏览器需要 HEVC 支持的启动参数
- **视频轨道 API 差异**：WebCodecs 可用不代表视频轨道生成器可用；Direct 面板已提供 MSE 回退，但实际是否走主路径仍取决于 Electron/浏览器暴露的 `VideoTrackGenerator` 或 `MediaStreamTrackGenerator`。
- **Linux Web 端 X11 限制**：Google Chrome 在 X11 中依赖 GPU 后端和混合显卡设备选择。当前默认使用 GL + `AcceleratedVideoDecodeLinuxGL`；Vulkan/VAAPI 在 Ubuntu 20 等旧图形栈上可能在解码开始后破坏 WebGL，面向不受控客户端时，仍应提供 H.264 流或原生解码路径，不能把 X11 H.265 WebCodecs 硬解作为无条件能力。
- **Runtime ABI 隔离**：Ubuntu 20/22/24 的私有 VAAPI bundle 必须按 `manifest.txt` 与宿主版本匹配；安装器发现缺少当前版本时才下载对应 bundle，禁止用新发行版的 glibc/libstdc++ 依赖覆盖旧系统。
- **B-frame 处理**：当前 MVP 不处理 B-frame 重排，MPEG-TS 流可能输出乱序帧
- **传输实现**：当前 Electron 43 的 renderer 不直接依赖 `SharedArrayBuffer`，而是使用三块可转移 `ArrayBuffer` 组成的固定缓冲池；这消除了 JPEG 和大块 `contextBridge` 返回值，但仍有一次 NV12 到 Chromium `VideoFrame` 的帧构造。
- **后续方向**：将当前六个 Chromium 修复持续跟随 Electron/Chromium 版本升级，并在升级后重新执行真实 GOP 的逐帧、ImageBitmap 和 WebGL 验收；不以 codec 探测结果代替运行时验收。
