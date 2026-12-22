---
title: H.265 视频解码
feature_id: h265
order: 8
source_paths:
  - packages/den/video/
  - packages/suite-base/src/panels/DirectH265Video/
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/Images/
  - packages/suite-desktop/src/main/nativeVideo/NativeVideoSurfaceManager.ts
  - packages/suite-desktop/src/main/index.ts
  - packages/suite-desktop/resources/linux/deb/postinst
  - scripts/install-user-mpv.sh
ai:
  capabilities:
    - panel.create
    - topic.schema
---

# H.265 视频解码

![图像面板中的视频显示区域](../../images/h265only.png)

## 功能是什么

车辆摄像头以 H.265（HEVC）编码传输视频。本功能让 Image 面板、3D 面板相机图像以及独立 **DirectH265Video** 直播放面板都能播放 `format: "h265"` 的 `foxglove.CompressedVideo`。其中，Image/3D 面板使用浏览器或 Electron WebCodecs；DirectH265Video 在 Linux 桌面端额外支持原生 MPV 兼容后端。MPV 是同一 H.265 功能下的兼容播放路径，不是独立的视频功能。

**这个panel只显示图像，不会去畸变，不会叠加3d显示，不能显示标注信息**

## 入口与按钮位置

- **Image 面板 / 3D 面板图像图层**：正常订阅压缩视频 topic 即可，H.265 自动解码显示（3D 场景叠加选择 3D 面板的 Image 图层）。
- **只要一张相机画面、不叠加 3D**：添加面板 → 搜索 **DirectH265Video**，选择视频 topic 播放，链路更短。默认 `Auto (GPU-aware)` 会让 NVIDIA/非主显卡 AMD 独显优先使用原生 MPV，纯 Intel/集成显卡优先使用 Chromium VA-API。
- **切换同一功能的播放后端**：在 DirectH265Video 的 **General → H.265 playback backend** 中选择 `Auto (GPU-aware)`、`Native mpv hardware decode` 或 `Browser WebCodecs/MSE`。`Native` 用于 Linux 兼容性和诊断，`Browser` 用于兼容对照和性能比较。
- 桌面端请使用官方 Linux 安装包/`desktop:start` 启动的定制 Electron，硬解环境已自动绑定。

## 展示逻辑与"为什么看不到"排查

视频黑屏/空白帧时，按顺序排查：

1. **topic 的 `format` 不是 `h264`/`h265`**：不支持的编码格式不渲染。
2. **普通浏览器（非 Electron）**：
   - Chrome/Edge 需要 GPU 正常启用；Linux X11 混合显卡环境可能硬解失败并自动回退，画面应仍能出（软解/转封装），若整段黑屏请刷新面板；
   - Firefox 不支持 HEVC WebCodecs，走回退路径；回退也失败时建议换 Chrome 或桌面端。
   - 若需要强制启用实验性 WebCodecs 参数，参见参考文档的浏览器支持页。
3. **Electron 桌面端提示部分图像硬件解码不可用**：这只表示 Chromium 的 H.265 VA-API 路径不可用，不代表 Dviz 或 3D 渲染失败；原生 MPV 仍会按显卡自动选择硬解后端，NVIDIA 通常使用 NVDEC。
4. **MPV 后端没有画面**：原生路径依赖 Linux X11 的 `--wid`；Wayland 需要可用的 XWayland。纯 Wayland、Web 端、macOS 和 Windows 会使用浏览器后端。确认 MPV 可执行、桌面会话有 `DISPLAY`/XWayland 后，可切换为 `Auto` 或 `Browser`。
5. **MPV 窗口被菜单或对话框遮住**：原生视频位于 Chromium 内容之上，打开弹层时视频区域可能暂时隐藏，关闭弹层后恢复。
6. **播放一阵后画面冻结再恢复**：播放速率超过解码能力时的正常自恢复（丢弃旧 delta 帧、等待下一关键帧重置解码器）；持续劣化请降低倍速或关闭其他高负载面板。
7. **seek 后先黑一下**：正常，等待下一个可独立解码的关键帧重建流。
8. **只看到旧帧不更新**：GPU/解码器抖动后自动重试中，超过预算会切换或降级到兼容路径。

## 技术备注

- 统一解码数据流：`packages/den/video/VideoPlayer.ts` + `h265/`（Fmp4Muxer 用于 MSE 回退转封装）；Electron 侧 `ElectronH265Decoder.ts` 强制 `prefer-hardware`。
- 输入侧必须保留完整有序 GOP（delta 帧依赖参考帧），显示侧可只取最新完成帧。
- DirectH265Video 主路径：WebCodecs → `VideoFrame` 直写视频轨道 → `<video>`；探测期缓存起始 GOP，失败回放给 MSE。
- Linux X11 的 DirectH265Video 还支持独立 MPV 视频平面；`native`/`browser` 可显式覆盖 `auto`。MPV 直接接收 H.265 Annex-B access unit，负责独立进程中的解码和呈现；Deb 安装时会按目标 Ubuntu 版本准备 MPV/runtime，失败时回退系统 MPV 或浏览器后端。
- 现场参考：`sk` Intel-only 同布局单路 H.265 测试中，native MPV `vaapi-copy` 进程 CPU 合计约 `112.6%`、RSS 约 `1.83 GiB`，Chromium VA-API 约 `80.8%`、`1.70 GiB`；这是单机样本，不能外推到 NVIDIA 或其他分辨率/布局。
- 功能文档：`docs/features/h265/`
