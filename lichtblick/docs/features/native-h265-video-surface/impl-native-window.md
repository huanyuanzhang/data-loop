# Native window and mpv session

Capability 检查要求：`process.platform === linux`、X11 或启动阶段确认存在 XWayland、`DISPLAY` 和可执行的 `mpv`。Wayland 桌面默认检查 `DISPLAY` 对应的本地 XWayland socket；设置 `LICHTBLICK_FORCE_XWAYLAND=0` 可关闭自动切换。启动器优先在当前用户的 `~/.local/share/Dviz/mpv/usr/bin/mpv` 安装并使用 MPV；用户目录中的 MPV 从中国大陆公共 Ubuntu 镜像下载，不访问私有 Nexus；下载失败时使用 `LICHTBLICK_MPV_PATH`、`/usr/bin/mpv`、`/usr/local/bin/mpv` 和 `PATH` 中已有的系统 MPV。主进程创建一个无边框、透明、鼠标穿透、初始隐藏的 `BrowserWindow`（窗口参数的两个硬约束见下文），用其 X11 native handle 启动 mpv：

`native-video-surface-capability` 同时扫描当前用户可访问的 DRM render node。`DirectH265Video` 的 `auto` 在检测到 NVIDIA 或非 `boot_vga` 的 AMD 节点时选择 native MPV；纯 Intel/集成显卡则保留浏览器 Chromium VA-API 路径。显式 `native` 仍会强制创建 MPV，显式 `browser` 不创建原生 surface。

```text
mpv --wid=<XID> --vo=gpu-next --hwdec=vaapi-copy --hwdec-codecs=hevc
    --profile=low-latency --untimed
    --cache=no --demuxer-lavf-format=hevc --no-audio --osd-level=0 -
```

旧版 MPV 不提供 `gpu-next` 时，主进程会自动改用 `--vo=gpu`。

硬解后端在主进程启动时按驱动状态选择（`resolveHwdec()`）：检测到 NVIDIA 专有驱动（`/proc/driver/nvidia/version` 存在；nouveau 不会创建该文件）用 `nvdec-copy`，否则用 `vaapi-copy`；`LICHTBLICK_MPV_HWDEC` 环境变量可强制覆盖（非法值会让 mpv 退出并在面板报错）。选 copy 变体的原因：gpu-next 在 X11 下只经 Vulkan 渲染，VA-API 分支下 ffmpeg 直接输出带 DRM modifier 的 nv12 dmabuf 时，Mesa ANV 驱动无法导入多平面 modifier 纹理（stderr 见 `MESA-INTEL ... FINISHME: support more multi-planar formats with DRM modifiers`），mpv 会退而走 VA-API 色彩转换，Intel iHD 的 VPP 又不支持该 profile（`Failed to create processing pipeline config: 12 (the requested VAProfile is not supported)` / `Cannot convert decoder/filter output to any format supported by the output.`），最终无帧输出；`--hwdec-software-fallback=no` 下还会直接退出。copy 变体仍是硬件解码，只是把 nv12 帧回拷系统内存后由 gpu-next 上传纹理，绕开该路径。NVDEC 分支用 `nvdec-copy` 而非零拷贝 `nvdec`，是因为混合 GPU 机器（NVIDIA 解码、Intel/AMD 出显示）上零拷贝 CUDA-Vulkan interop 不可用，copy 路径与解码/渲染设备解耦；纯 NVIDIA 机器可用 `LICHTBLICK_MPV_HWDEC=nvdec` 省掉回拷。系统 MPV 是否提供 `hevc-nvdec`、`hevc-vaapi` 等能力以 `mpv --hwdec=help` 的实际输出为准；若驱动能力不足，mpv 会在日志中报告并按自身配置回退。VA-API 分支已实测 640x480 nv12 正常出图，不传 `--vaapi-device` 时用系统默认解码设备同样成功。

mpv 是独立渲染进程，整个解码/渲染都不经过 Chromium，renderer 只把压缩的 H.265 访问单元交给主进程。因此不需要、也不应该跟随 Chromium 的 GPU 选择：主进程 spawn mpv 时会剥离 Chromium 为自身 VA-API/合成器设置的 `DRI_PRIME`、`MESA_VK_DEVICE_SELECT`、`VK_DRIVER_FILES` 等环境变量，以及打包启动器仅供 Electron 使用的 ANGLE `LD_PRELOAD` 库，让 mpv 用自己探测到的解码与渲染设备组合（混合 GPU 机器上也可自行选择）。Chromium 侧在启动前单独检查可访问的 Intel render node；存在时绑定浏览器 VA-API，不存在时不强制 Intel。两条链路的设备选择互不复用。

开发启动器默认使用 auto GPU 策略：按 DRM render node 的厂商评分和 PCI `boot_vga` 选择优先设备；显式设置 `LICHTBLICK_RENDER_NODE` 时优先使用该节点，`LICHTBLICK_FORCE_INTEL_GPU=1` 仍可兼容旧的 Intel 强制策略。选到 Intel/AMD 时才启用浏览器 VA-API 的 render-node 绑定；选到 NVIDIA 时保留原浏览器的 X11 ANGLE 参数（`use-gl=angle`、`use-angle=gl`），由 Chromium/系统选择 NVIDIA，native MPV 使用 `nvdec-copy`。启动日志记录 Ozone、GL、ANGLE、render node 和 VA-API 设备，并在 GPU 子进程意外退出时记录 reason/exitCode；首次页面加载后还会检查 `webgl2`。如果没有任何可访问的 render node，开发启动器仍然失败并报告设备权限问题。

针对启动时 WebGL2 正常、随后 GPU 子进程反复以 139 退出的目标机，可在**完全退出 Dviz 后**分别做一次诊断启动：`LICHTBLICK_DISABLE_CHROMIUM_VAAPI=1 dviz` 不启用浏览器 VA-API，也不为它强制绑定 Intel/AMD GPU；`LICHTBLICK_DISABLE_ANGLE_PRELOAD=1 dviz` 保留其余设置但不全局预加载 Electron ANGLE 库。两项仅用于隔离浏览器解码设备绑定与 GL 库预加载的影响，不改变默认启动策略。每次都应从新进程开始，记录启动时 `webglInfo` 和出现故障时的 `Chromium GPU process gone`；在同一已崩溃进程里切换 MPV/浏览器后端不能作为排除 GPU 问题的依据。

布局数据来自 placeholder 的 viewport CSS rect。主进程使用 parent `getContentBounds()` 与 renderer `innerWidth/innerHeight` 换算为实际坐标，因而能随窗口缩放和 Chromium zoom 改变；主进程保存 surface 相对 parent 内容区的偏移，parent 的 `move` 事件只调用 `setPosition` 重新组合绝对坐标，不重设视频尺寸，保证移动 Dviz 窗口时视频同步移动且不触发 MPV swapchain 重建。每个 session 会在 owner、native child 或 mpv 退出时释放：停止时先关闭 stdin 并发送 SIGTERM，等待 MPV 退出后再销毁 surface，1 秒未退出才发送 SIGKILL；退出码为 0 的 MPV 不作为错误上报。MPV 提前关闭 stdin 时，写入回调或 stream 的 `EPIPE` 会进入 session 错误清理，不再成为主进程未捕获异常。若 mpv 异常退出，主进程会将最后 2 KiB stderr 附在面板状态和 warning 日志中，便于定位 GPU、显示服务或解码器初始化失败的具体原因。

surface `BrowserWindow` 的构造参数有两个不能回退的硬约束（均在 Electron 43 / GNOME mutter X11 上用 xwininfo 实测验证）：

1. **必须 `transparent: true`**。普通 frameless 窗口在 Linux X11 下自带每边 10px 的隐形非客户区：真实 X 窗口比 Electron 报告的 bounds 大 20px 且向左上偏移 10px（未映射、WM 未参与的窗口同样膨胀，说明是 Chromium 创建窗口时的行为，与 WM 无关；`thickFrame`、`titleBarStyle`、`resizable` 均不影响）。mpv 会把视频铺满整个 X 窗口，于是画面恒比 placeholder 大一圈。`transparent: true` 的 frameless 窗口走精确几何路径，setBounds 与 X 几何一一对应；mpv 的子窗口照样能在透明父窗口上正常渲染（视频像素实测可见），代价可忽略。
2. **不能 `focusable: false`**。Electron 在 Linux 上会让 focusable:false 的窗口脱离 WM 管理：永远置顶于所有工作区、其他软件无法遮挡、父窗口最小化时也不隐藏（Electron 文档明示该行为）。改为默认可聚焦 + `setIgnoreMouseEvents(true)` 鼠标穿透 + `showInactive()` 不抢焦点即可，层级交回 WM 按普通 transient 子窗口处理。

transient 子窗口不保证跟随父窗口最小化/隐藏（mutter 下 transparent 窗口不会被自动收起），因此主进程在 parent 的 `minimize`/`hide` 事件里无条件隐藏 surface，`restore`/`show` 时按 `lastLayoutVisible && videoDataReceived` 决定是否 `showInactive()`。注意必须按事件行动而非查询 `parent.isMinimized()`：`minimize` 事件触发瞬间该状态可能尚未翻转，轮询会漏掉隐藏。session 释放时会移除这些 parent 监听。

renderer 侧的布局循环有一个对应的坑：页面隐藏（最小化）时 rAF 被暂停，`visibilitychange` 里再调度 rAF 永远等不到执行，`visible=false` 的最终状态送不到主进程。因此 `scheduleLayout` 在 `document.hidden` 时必须同步调用一次 `updateLayout`，而不是排 rAF。

native surface 是独立 OS 窗口，位于整个 Chromium 窗口内容之上，应用的 DOM 弹层（MUI Menu/Popover/Select/Autocomplete/Dialog，均经 portal 挂到 body）物理上画不过它——这与 z-index 无关，是"原生窗口叠在 WebView 上"方案的固有约束。缓解方案在 renderer 侧：`NativeSurfaceOverlayTracker` 用 MutationObserver 跟踪 `[class*="MuiModal-root"]` / `[class*="MuiPopper-root"]` 的挂载与卸载（类名基于 @mui/material 7.x 的 utility class，v5 起一致），在布局循环里判断：打开的是 `MuiDialog-root` 一律隐藏（半透明遮罩盖全屏，视频亮在上面观感错误）；否则取弹层内 `MuiPaper-root` 的实时 rect 与 placeholder 求交，相交才隐藏。`MuiTooltip-*` 被显式排除——tooltip 随光标频繁出现，会让视频闪烁。若后续要无闪烁地保留弹层周围的视频，再评估 X11 Shape 挖孔（需在主进程引入 X11 客户端能力）。

数据通道有两个已踩过的坑，改动时不要重蹈：

1. **access-unit 的 postMessage 不要带 transferable**。该 port 是 renderer 经 `window.postMessage` 交给 preload、再由 `ipcRenderer.postMessage` 转给主进程的。带 `ArrayBuffer` transfer 列表的 postMessage 在这种转手端口上到不了主进程（同端口无 transfer 的 reset/playing 消息都正常），表现为主进程零日志。改用结构化克隆（`data: data.slice().buffer` 不放入 transfer 列表）。
2. **不要把 `mpv.stdin.write()` 的返回值当拥塞信号**。Node 的返回值基于 highWaterMark（默认 16KB），4K 高码流单帧可超过 1MB，写大帧时恒返回 false。此前误判为 congested 后置 `awaitingKeyframe=true` 丢关键帧、且 `videoDataReceived` 永不置位导致 surface 永不显示（mpv 其实一直在正常解码）。直接写即可，由 mpv 自己背压。

`--wid` 的实现仍不支持原生 Wayland，只支持 X11 和 Wayland+XWayland；自动切换后 Dviz 本身不是原生 Wayland 应用，也不能保证 Chromium 上方的 DOM overlay。Linux 启动器会把 MPV 安装到当前用户目录，不需要 sudo；公共 Ubuntu 镜像不可用时才依赖系统 `mpv` 命令。只安装 `libmpv` 仍不足以启动该路径。开发环境可通过 `LICHTBLICK_MPV_PATH` 覆盖可执行文件。

排查系统 MPV 时不要仅凭 `[vo/gpu-next/drm] VT_GETMODE failed` 或 `Failed to setup EGL` 判断最终失败：`--gpu-context=auto` 会探测多个输出上下文，某个候选失败后可能继续尝试 X11/Vulkan。结合后续的 MPV 退出码、stderr、首帧输出和真实画面判断。若同时看到 3D 的 WebGL 创建失败，先核对启动时 `Electron GPU info.webglInfo.webgl2` 是否为 true，以及后续是否出现 `Chromium GPU process gone`；启动成功与播放一段时间后的 context 丢失是两种不同故障。
