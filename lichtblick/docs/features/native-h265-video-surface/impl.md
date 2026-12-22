# Implementation overview

> 技术入口和产品边界见 [README.md](./README.md)。

`NativeVideoSurfaceManager` 在主进程拥有 session、子 `BrowserWindow`、mpv 和输入 stdin。preload 仅把 renderer 的 `MessagePort` 转交给主进程；session ID 与 `webContents.id` 绑定，其他窗口不能更新布局、绑定端口或释放该 session。

面板配置新增 `playbackBackend`：

- `auto`：在 Linux X11 或检测到 XWayland 的 Wayland 桌面上，先通过 capability IPC 扫描当前用户可访问的 DRM render node。检测到 NVIDIA 或非 `boot_vga` 的 AMD 独显且发现 mpv 时选原生；纯 Intel/集成显卡优先 Chromium VA-API。Wayland 自动切换 Electron 到 X11，并通过内部标记让能力检查允许 `mpv --wid`；原生能力失败后保留 WebCodecs/MSE。
- `native`：显示不可用原因，不静默回退。
- `browser`：禁用原生 surface。

性能比较应在同一台机器、同一份 MCAP、同一窗口尺寸和相同播放倍速下进行。把配置切换为 `native` 或 `browser` 后重新从关键帧开始播放，分别记录 CPU/GPU 占用、内存、丢帧/追帧次数、首帧延迟和与 3D 面板同时运行时的帧率。MPV 当前默认使用 `vaapi-copy` 或 `nvdec-copy`，仍属于硬件解码，但包含解码帧回拷；因此 MPV 的主要确定性收益是独立进程和更少的 Chromium 视频合成依赖，最终性能必须以现场测量为准。

现场参考（`sk`，Intel-only，单路 H.265、同一窗口/布局/倍速、各采样 10 秒）显示，当前 Intel 上浏览器 VA-API 路径并不比 MPV 慢：Chromium 路径进程 CPU 合计约 `80.8%`，native MPV `vaapi-copy` 路径约 `112.6%`；前者约低 `28%`。renderer CPU 分别约 `60.1%` 与 `68.6%`，进程 RSS 合计约 `1.70 GiB` 与 `1.83 GiB`。这是一次现场样本，不是跨 GPU、分辨率和布局的普遍结论；`vaapi-copy` 的帧回拷、3D 面板和视频尺寸都会改变结果。

`NativeH265SurfaceController` 没有 Electron import，因此 Web bundle 仍可加载。它在桥存在时创建 session、转移 `MessagePort`、同步 placeholder 的 CSS rect，并只把完整压缩 access unit 交给 native host。

### Session 生命周期

`NativeVideoSurfaceManager` 负责 session、原生 child window、MPV 进程和 `MessagePort` 的完整生命周期。renderer 请求关闭、owner 窗口销毁、原生 surface 退出或 MPV 退出时，都会进入同一个 `#dispose()` 路径，避免某一方提前销毁留下孤儿进程或窗口。

清理顺序是关闭 `MessagePort`、结束 MPV stdin、发送 `SIGTERM` 并等待最多 1 秒；MPV 仍在运行时才发送 `SIGKILL`，随后销毁原生 surface。MPV 以退出码 0 正常结束时只记录普通日志；异常退出会保留 stderr 诊断并更新 session 错误状态。这样可以避免先销毁 X11 surface、再收到 MPV `BadWindow` 的竞态。

详细的窗口与输入协议分别见 [impl-native-window.md](./impl-native-window.md) 和 [impl-data-pipeline.md](./impl-data-pipeline.md)。
