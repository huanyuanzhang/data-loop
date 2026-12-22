---
status: done
owner: dw
source_paths:
  - packages/suite/src/index.ts
  - packages/suite-base/src/components/PanelExtensionAdapter/renderState.ts
  - packages/suite-base/src/components/PanelExtensionAdapter/useSubscribeMessageRange.ts
  - packages/den/video/h265/
  - packages/den/video/VideoPlayer.ts
  - packages/den/video/index.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/Images/
  - packages/suite-base/src/panels/ThreeDeeRender/IRenderer.ts
  - packages/suite-base/src/panels/ThreeDeeRender/ThreeDeeRender.tsx
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/Images/ElectronH265Decoder.ts
  - packages/suite-base/src/panels/DirectH265Video/
  - packages/den/video/h265/Fmp4Muxer.ts
  - packages/suite-desktop/src/common/types.ts
  - packages/suite-desktop/src/preload/
  - packages/suite-desktop/src/electronBuilderConfig.js
  - packages/suite-desktop/src/afterPack.ts
  - packages/suite-desktop/src/main/index.ts
  - scripts/install-chrome-h265.sh
  - scripts/install-electron-vaapi-runtime.sh
  - scripts/build-chrome-h265-runtime.sh
  - runtime/README.md
  - package.json
  - scripts/build-electron-h265.sh
  - scripts/fetch-electron-h265.js
  - scripts/start-electron-h265.js
  - scripts/verify-electron-h265.js
  - electron-private/
last_updated: 2026-09-22
---

# H.265/HEVC 视频解码支持

> 产品思考见 [design.md](./design.md)

> 用户帮助文档见 [H.265 视频解码](../../user-guide/business/panels/h265-video.md)，其中包含 Linux 原生 MPV 兼容后端说明。

## 背景

车辆摄像头使用 H.265（HEVC）编码传输视频流。Lichtblick 原有的 `foxglove.CompressedVideo` 只实现了 H.264 解码（通过 WebCodecs API），H.265 虽然在 schema 定义中存在（`format: "h265"`），但实际代码无法处理。

## 当前验收状态

应用侧的 WebCodecs 硬解优先路径、Linux GPU/VA-API 绑定和构建门禁已经接入；
Linux x64 定制 Electron 也已按显式 GN 参数构建。`desktop:start` 现在会在 Electron
进程创建前按 DRM 节点厂商、PCI `boot_vga` 和显式覆盖选择优先 GPU；只有 Intel/AMD
节点启用浏览器 VA-API 绑定，NVIDIA 保留 ANGLE 默认设备并由原生 mpv 使用 NVDEC。
验证器的 WebGL 实测为
`ANGLE (Intel, Mesa Intel(R) UHD Graphics (CML GT2), OpenGL 4.6)`，不能用
`app.getGPUInfo().gpuDevice[].active` 的 PCI 枚举结果判断实际渲染 GPU。
`package:ubuntu` 生成的安装包通过 `afterPack` wrapper 注入同一组 Intel/VA-API 环境，
不需要安装后再手工执行启动脚本。Linux x64 的 deb 构建不再要求构建机必须是 Ubuntu：
Ubuntu 构建机如果有已验证 bundle 会将其作为离线/快速启动兜底，Debian 或缺少 bundle
时跳过构建期内置，安装阶段仍由 `postinst` 按目标 Ubuntu 版本下载 runtime。

Deb 安装阶段会执行包内 runtime 安装器，按目标 Ubuntu 版本下载并校验对应的 Intel
VA-API bundle 到应用资源目录；因此在 Ubuntu 22.04 上不会错误复用 Ubuntu 24.04 runtime。
重复安装时，安装器会检查已有 bundle 的 manifest 和 `iHD_drv_video.so`；两者完整时直接
复用现有 runtime，不再重复下载 Ubuntu 软件包索引。

生产 launcher 会在使用内置 VA-API bundle 前运行 `vainfo --display drm` 验证
`iHD` 能否完成 `vaInitialize`。如果内置 `libva/iHD` 与宿主 GPU 不兼容，会清理
私有 runtime 环境并回退系统 VA-API；主进程也会遵守该回退决定，不会再次注入失败的
私有驱动。系统 VA-API 也无法初始化时，launcher 会设置不可用状态，主进程弹窗提示
缺少或不可用的硬解依赖。这样 `video_decode=enabled` 不再被误认为 VA-API 解码上下文
已经创建成功。
在混合显卡机器上，生产 launcher 会独立扫描可访问的 Intel VA-API render node，并通过
`vainfo --device` 显式传给私有和系统 runtime 预检；没有可访问 Intel 节点时不强制
Chromium 绑定 Intel，MPV 仍由独立进程按自身能力选择解码设备。
DirectH265Video 的 `auto` 还会按可访问 DRM 节点判断是否存在独显：纯 Intel/集成显卡优先
Chromium VA-API，检测到 NVIDIA 或非 `boot_vga` 的 AMD 节点时优先 native MPV；显式
`native`/`browser` 仍覆盖该自动策略。

在 `sk` 的一次现场对照中（Intel-only、单路 H.265、同一布局和倍速、各采样 10 秒），native
MPV 的 `vaapi-copy` 路径进程 CPU 合计约 `112.6%`，Chromium VA-API 路径约 `80.8%`，浏览器
路径低约 `28%`；renderer CPU 约为 `68.6%` 对 `60.1%`，进程 RSS 合计约 `1.83 GiB` 对
`1.70 GiB`。这只是该机器和该样本的端到端结果，不代表 MPV 或 VA-API 在所有 GPU、分辨率、
布局下的绝对优劣；尤其要记录 `vaapi-copy`/`nvdec-copy` 的回拷成本和 3D 面板负载。

Linux deb 包名统一为 `dviz`，并声明 `vainfo`、`libva2`、`libva-drm2`、`libva-x11-2`、
`libgbm1` 和 `libdrm2` 依赖；执行 `sudo apt install ./dviz-*.deb` 时由系统 apt 源
自动补齐，不访问 Nexus。

当前 Linux x64 桌面客户端已经完成真实现场 GOP 验收。保存的 1920x1536 HEVC Main
GOP 在 Intel-only 环境中输入 5 个 access unit、输出 5 帧，
`VideoDecoder.flush()`、ImageBitmap 转换和 WebGL 上传均成功；活动渲染器为
`ANGLE (Intel, Mesa Intel(R) UHD Graphics (CML GT2), OpenGL 4.6)`，
`video_decode=enabled`。该路径由 Chromium VA-API 完成 HEVC 硬解，不调用 ffmpeg。
原先的 `kFailedToCreateImageProcessor` 已通过 VAImage 输入映射、libyuv NV12→ARGB
转换和可映射 GBM 输出修复。
图像订阅会为 H.264/H.265 保留有界的连续编码帧序列，不使用
`latest-per-render-tick` 粗暴截断参考帧链。每个 ImageRenderable 最多并发 4 个解码任务，
待解码区最多保留 24 帧或 16 MiB；过载时丢弃旧 delta 帧、重置 WebCodecs 并等待下一关键帧，
WebCodecs 内部待处理 chunk 达到 12 个或连续 5 次解码超时时执行同样恢复，避免播放速度高于
解码速度时 Promise、编码帧和 decoder 内部队列无界增长导致 renderer/GPU 进程 OOM。
浏览器 H.265 的单帧输出等待窗口为 250 ms（Electron 强制硬解为 1000 ms）；H.264 保留
原 30 ms 低延迟窗口。单帧 timeout 不再逐条写 console，仅连续失败时显示聚合告警。
DirectH265Video 在首个包含 SPS 的关键帧到达后先探测 `VideoDecoder` 与视频轨道生成器，
支持时使用 WebCodecs 硬解并把 `VideoFrame` 直接写入 `<video>` 的 `MediaStreamTrack`；API、
codec 配置或建链不支持时，自动把探测期间缓存的 GOP 交给原 MSE 转封装路径，无需新增面板或
用户手动切换。MSE 播放在媒体解码错误后会销毁旧会话；用户 seek 时先保留当前画面，等可独立
解码的关键帧（MSE 优先选择包含 VPS/SPS/PPS 的关键帧）再重建，避免 backfill 只返回 delta 帧时先出现黑屏。
Track 主路径分别监控编码输入、decoder 输出、轨道写入和 `<video>` 实际呈现；输入持续但任一
阶段 2.5～3 秒无进展时，会在下一关键帧恢复。decoder 故障会保留现有视频轨道和最后画面，
连续运行期恢复超过 2 次才降级 MSE；关键帧 SPS 显示配置变化时也只重建 decoder。
面板会完整处理每个 render tick 内到达的 H.265 access unit，只有相互独立的 JPEG 帧采用
latest-only；编码队列过载、任意 append/SourceBuffer 错误或持续 1.5 秒的播放停滞都会整段
重建 MSE 会话并等待新的随机访问点，不再删除单个 delta fragment 后继续破坏参考帧链。用户
seek 时 WebCodecs 只重置 decoder 并保留视频轨道，MSE/JPEG 保留最后画面直到新的关键帧或
图片加载成功。暂停状态下 `<video>` 不会推进 MediaStreamTrack 的呈现时钟，因此 WebCodecs
会把 seek 重放得到的解码帧同步绘制到预览 canvas；MSE 则只推进到首个目标帧后立即恢复暂停。
为保证时间轴 seek 后能得到可解码画面，直播放面板通过带 `start/end` 的消息范围迭代器读取目标
之前最多 15 秒的数据，只保留最近一个 GOP（最多 600 帧或 32 MiB）。正常订阅保持
`preload: false`，不会把完整视频放入 `allFrames` 或长期缓存。
当尚未 append 的数据超过 12 帧且当前批次已经包含更新的关键帧时，会直接丢弃旧的未提交 GOP，
从该批次最新关键帧追赶直播边缘；如果初始化段已交给 MSE，则复用现有会话以减少黑屏和转圈。

## 架构概览

```
CompressedVideo 消息到达（format="h265")
    │
    ├─ 订阅与 Renderer 队列保留编码帧顺序
    │    ├─ 每个 ImageRenderable：4 个并发解码 + 24 帧/16 MiB 待解码上限
    │    ├─ JS 队列超限、WebCodecs ≥12 chunks 或连续 5 次超时：resetForSeek
    │    │    └─ 清空旧 delta 帧 → 等待下一关键帧
    │    └─ 静态/原始图片仍只处理每个 topic 的最新帧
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
    ├─ VideoPlayer(WebCodecs)
    │    ├─ Linux Electron → 强制 prefer-hardware
    │    │    └─ Chromium VAAPI → VideoFrame → ImageBitmap
    │    └─ Web → VideoDecoder → VideoFrame → ImageBitmap
    │
    ├─ Image/3D → ImageBitmap → Three.js texture
    │
    └─ DirectH265Video
         ├─ 首选：VideoDecoder → VideoFrame → 视频轨道 → <video>.srcObject
         └─ 不支持：Annex B → fMP4 mux → MediaSource → <video>.src
```

## 设计决策

| 决策                          | 说明                                                                                                                                                |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| H.264/H.265 共享 VideoPlayer  | 同用 WebCodecs，解码器由 codec 参数区分                                                                                                             |
| HEVC SPS 解析器自实现         | 不依赖外部库，Annex B 解析 + profile_tier_level 解码                                                                                                |
| Codec 字符串 level 用十进制   | Chrome 要求 level 为十进制，不能用 hex                                                                                                              |
| 非关键帧静默降级              | 无 decoder 时显示空白帧，不抛错误避免刷屏                                                                                                           |
| Linux Electron WebCodecs 优先 | 使用定制 Electron 的 `VideoDecoder` + `prefer-hardware` 进入 Chromium HEVC/VA-API 硬解管线；1920x1536 现场 GOP 已完成 5 入 5 出及 WebGL 上传验收    |
| 编码输入有界且 GOP 感知       | 正常负载下按序送入 H.264/H.265 帧；积压超限时不能任意保留 delta 帧，必须丢弃旧队列、重置 decoder，并从下一关键帧恢复                                |
| 独立 H.265 直播放             | `DirectH265Video` 优先把 WebCodecs 输出写入视频轨道，能力检测失败时自动回退同面板内的 MSE；过时的 Electron-only `NativeH265Image` 已下架            |
| 直播放按最新 GOP 追赶         | Direct 面板仅对 JPEG 取最新帧；H.265 正常保持顺序，积压时 WebCodecs/MSE 都从批次最新关键帧继续；MSE append 错误、硬上限或持续停滞后再等待随机访问点 |
| Track 有限自恢复              | 输入、解码输出、轨道写入和实际呈现均有活性监控；decoder 保留轨道重建，轨道故障最多重试 2 次，稳定运行后清零计数，再失败才回退 MSE                   |
| Auto GPU 绑定                 | 启动 wrapper 按 DRM 厂商和 PCI `boot_vga` 选择优先 GPU；仅 Intel/AMD 绑定 VA-API，NVIDIA 保留系统 ANGLE 并由原生 mpv 使用 NVDEC                     |
| ffmpeg 仅保留为旧兼容路径     | 当前 Electron Image/3D 硬解与本轮验收不进入 ffmpeg bridge；硬件配置失败会直接报告，避免把软件回退误判为硬解成功                                     |

## 新增文件

| 文件                               | 说明                          |
| ---------------------------------- | ----------------------------- |
| `packages/den/video/h265/SPS.ts`   | HEVC SPS 解析器               |
| `packages/den/video/h265/H265.ts`  | HEVC Annex B 解析器           |
| `packages/den/video/h265/index.ts` | 导出                          |
| `packages/den/video/index.ts`      | 新增 `export * from "./h265"` |

## 修改文件

| 文件                                   | 修改                                                                                                                                                                                                                                |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ImageRenderable.ts`                   | H.265 直接复用浏览器 `VideoPlayer`；Linux Electron 强制硬件配置，不经过 ffmpeg bridge                                                                                                                                               |
| `decodeImage.ts`                       | `isVideoKeyframe` / `getVideoDecoderConfig` 增加 H.265 分支                                                                                                                                                                         |
| `DesktopH265Decoder.ts`                | 旧 Linux Electron ffmpeg 兼容桥；当前主路径不引用                                                                                                                                                                                   |
| `ElectronH265Decoder.ts`               | 旧 Electron/native 兼容封装；当前 Image/3D 主路径不再引用                                                                                                                                                                           |
| `DirectH265Video/`                     | H.265/JPEG 直播放面板；浏览器 backend 优先走 WebCodecs 视频轨道，不支持时回退 MSE；Linux X11 可选的原生 mpv surface 见 `native-h265-video-surface` feature                                                                          |
| `preload/NativeH265Decoder.ts`         | 旧 `ffmpeg` 持久化解码会话；当前主路径不调用                                                                                                                                                                                        |
| `common/types.ts`                      | 新增 native video decoder bridge 类型                                                                                                                                                                                               |
| `electronBuilderConfig.js`             | 选择并校验定制 Electron 产物；Deb 安装包携带按目标 Ubuntu 版本下载 MPV runtime 的安装器，下载与契约见 `native-h265-video-surface` feature                                                                                           |
| `main/index.ts`                        | 为定制 Electron 启用 HEVC、VAAPI、Linux 视频解码 feature，并按 DRM GPU 能力选择 VA-API render node 与 X11 `ANGLE + GL`；Wayland 检测到 XWayland 时自动切换到 X11 以支持原生 MPV surface                                             |
| `afterPack.ts`                         | Linux 安装包生成 `dviz` 启动 wrapper；启动前检测可访问的 Intel render node，存在时为 Chromium 绑定 VA-API、Mesa/GLVND/Vulkan 环境，不存在时不强制 Intel；MPV 仍由独立进程自动选择硬解后端，并预加载 Electron 自带 ANGLE EGL/GLES 库 |
| `package.json`                         | 移除 `ffmpeg-static` 依赖，安装阶段不再联网下载二进制                                                                                                                                                                               |
| `scripts/install-chrome-h265.sh`       | 根据 X11/Wayland 会话选择 Chrome H.265 启动参数；安装时下载并验证当前 Ubuntu 版本的 VAAPI runtime，启动前再次实际初始化 VAAPI 并检查 HEVC 能力；默认在 `127.0.0.1:9222` 开启 CDP，安装失败时输出可复制的完整 `vainfo` 诊断命令      |
| `scripts/build-chrome-h265-runtime.sh` | 下载源代码并构建对应版本的私有 runtime，仅作为没有可用预编译包时的兜底方案                                                                                                                                                          |

## 子文档路由

| 文档                                                                | 内容                                                         |
| ------------------------------------------------------------------- | ------------------------------------------------------------ |
| [impl-electron-fix.md](./impl-electron-fix.md)                      | Electron 中 H.265 播放问题排查（GPU 进程缺失、VAAPI 初始化） |
| [impl-troubleshooting.md](./impl-troubleshooting.md)                | 完整排查时间线、失败尝试、最终方案与交付回归记录             |
| [impl-linux-hevc.md](./impl-linux-hevc.md)                          | Linux Electron WebCodecs 主路径及旧 ffmpeg 兼容桥            |
| [impl-mpv-decoder-plan.md](./impl-mpv-decoder-plan.md)              | 早期 ffmpeg 绕行方案草案，已被当前实现取代                   |
| [design.md](./design.md)                                            | 产品思考：为什么支持 H.265、局限与后续方向                   |
| [`runtime/README.md`](../../../runtime/README.md)                   | 预编译 VAAPI runtime 的构建、目录布局与分发方式              |
| [`electron-private/README.md`](../../../electron-private/README.md) | 定制 Electron/Chromium 构建、产物回传、校验与接入方式        |

## 浏览器兼容性

| 浏览器       | H.265 WebCodecs 支持                                          |
| ------------ | ------------------------------------------------------------- |
| Chrome 107+  | 需硬件解码、浏览器构建和 GPU 后端共同支持；Linux X11 不可保证 |
| Edge 107+    | 需硬件解码 + 启动参数                                         |
| Safari 16.4+ | 原生支持                                                      |
| Firefox      | 不支持                                                        |

> Linux X11 的 Google Chrome 仍需匹配 GPU 后端；当前脚本默认使用官方 Linux VAAPI 文档对应的 GL 路径，Vulkan 只在目标机实测稳定时通过 `LICHTBLICK_CHROME_BACKEND=vulkan` 启用。完整实测见 [impl-h265.md](./impl-h265.md#2026-07-13-linux-x11-google-chrome-webcodecs-实测)。
