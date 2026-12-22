---
status: done
owner: desktop-video
source_paths:
  - packages/suite-desktop/src/common/types.ts
  - packages/suite-desktop/src/main/nativeVideo/NativeVideoSurfaceManager.ts
  - packages/suite-desktop/src/main/index.ts
  - packages/suite-desktop/src/afterPack.ts
  - packages/suite-desktop/src/preload/index.ts
  - packages/suite-base/src/panels/DirectH265Video/
  - scripts/install-user-mpv.sh
  - scripts/start-electron-h265.js
  - packages/suite-desktop/resources/linux/deb/postinst
  - packages/suite-desktop/src/electronBuilderConfig.js
last_updated: 2026-09-22
---

# Native H.265 video surface

Electron/X11 下为 `DirectH265Video` 提供一个独立于 Chromium 合成器的原生视频窗口。Wayland 桌面检测到可用 XWayland 时，启动阶段自动切换 Electron 到 X11，复用同一套 `mpv --wid` 嵌入路径。Web 面板保留位置占位和消息订阅；mpv 直接读取 H.265 Annex-B access unit 并负责硬件解码、GPU 呈现。

> 用户帮助文档已并入 [H.265 视频解码](../../user-guide/business/panels/h265-video.md)；MPV 是该功能的 Linux 兼容播放后端。

> 产品边界见 [design.md](./design.md)，实现入口见 [impl.md](./impl.md)。

```text
ROS / player events
        │ H.265 access units
        ▼
DirectH265Video ── MessagePort ── preload ── IPC ── NativeVideoSurfaceManager
     │ CSS rect                                      │ BrowserWindow child + stdin
     └──────────────────────────────────────────────▼
                                               mpv / GPU decoder
```

| Decision          | Choice                        | Reason                                                                                                                                        |
| ----------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Initial platform  | Linux X11 or Wayland+XWayland | mpv `--wid` 需要 X11 Window ID；Wayland 无 XWayland 时继续使用浏览器后端。                                                                    |
| Renderer boundary | compressed H.265 only         | avoids the old FFmpeg → RGBA → renderer memory copy.                                                                                          |
| Backend selection | `auto`, `native`, `browser`   | auto 按 DRM 节点识别独显：NVIDIA/非 `boot_vga` AMD 优先 MPV，纯 Intel/集成显卡优先 Chromium VA-API；native 用于诊断，browser 保留为兼容对照。 |
| Recovery unit     | whole GOP                     | a discarded delta frame must not continue the reference chain.                                                                                |
| Session lifecycle | 主进程统一释放 session        | 关闭 stdin 后先等待 MPV 退出，再销毁原生 surface；正常退出不报告错误，超时才强制结束。                                                        |

| Subdocument                                      | Scope                                                 |
| ------------------------------------------------ | ----------------------------------------------------- |
| [impl-native-window.md](./impl-native-window.md) | IPC ownership, X11 child window and mpv process       |
| [impl-data-pipeline.md](./impl-data-pipeline.md) | MessagePort protocol, keyframe and congestion rules   |
| [impl-delivery.md](./impl-delivery.md)           | rollout, system MPV dependency and runtime validation |
