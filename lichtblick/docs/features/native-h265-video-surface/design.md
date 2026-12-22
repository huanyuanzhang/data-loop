# Native H.265 video surface design

> 技术入口和约束见 [README.md](./README.md)。

`DirectH265Video` 的 WebCodecs 和 MSE 分支即使使用了硬解，也必须进入 Chromium 的视频/合成路径。高码率或多路 HEVC 时，主线程、VideoFrame 转换和浏览器合成都可能成为瓶颈。原生 surface 将最终播放移到独立的 mpv 进程，绕开浏览器视频轨道和合成器；当前兼容性优先的 `vaapi-copy` / `nvdec-copy` 路径可能发生一次帧回拷，因此不能仅凭后端名称断言它一定更快。

面板仍是数据和交互的权威：它订阅 topic、处理 seek、只在随机访问点开始、并以 DOM placeholder 计算原生窗口位置。原生窗口不能承载 HTML 悬浮控件，拖动或不可见期间会隐藏。原生窗口位于整个 Chromium 内容之上，应用的 MUI 弹层（菜单/下拉/对话框）无法画过它；面板在弹层与视频区域相交（或打开模态对话框）时主动隐藏 surface，关闭后恢复，以此在两者间取得平衡。

原生 surface 是独立的操作系统窗口，不能跟随 renderer 的 DOM 生命周期自动回收。因此所有者窗口、surface、MPV 进程或 renderer 关闭时都收敛到同一个 session 清理流程：先关闭 MPV 输入并等待进程退出，再销毁 surface；只有 MPV 超时未退出时才强制结束。MPV 以退出码 0 结束属于正常状态，不应被显示为播放错误。

后端选择采用 GPU-aware auto：检测到 NVIDIA 或非 `boot_vga` 的 AMD 独显时优先 native MPV，纯 Intel/集成显卡优先 Chromium VA-API；`native` 和 `browser` 仍可显式覆盖，用于诊断和性能对照。原因不是假定 MPV 一定更快，而是让独显机器避开 Chromium VA-API 不适用的路径，同时保留集成 Intel 上已经验证过的浏览器硬解链路。

首期只面向无音频、稳定时钟的实时或回放 HEVC。Linux Wayland 桌面在存在 XWayland 时由 Electron 启动阶段自动切换到 X11，继续使用 `--wid`；没有 XWayland 的纯 Wayland、JPEG、3D 纹理、macOS 和 Windows 保持浏览器渲染。后续若需要原生 Wayland 或页面内叠加，应评估 libmpv render API/N-API，而不是扩大 `--wid` 方案。
