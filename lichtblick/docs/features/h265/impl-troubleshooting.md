# H.265 Electron 硬解排查与交付记录

> 技术实现入口见 [README.md](./README.md)。本文记录 2026-08-03 至 2026-08-05 在 Ubuntu x64/Intel GPU 上的完整排查过程，方便后续复现、交付和回归。

## 结论

最终可用路径是：定制 Electron 的 Chromium WebCodecs H.265/VA-API + 匹配 Chrome
验证过的 Intel `libva`/`iHD` runtime + 启动 Electron 前注入环境变量。

最终不依赖 ffmpeg 解码，也不需要每次手工运行 runtime 脚本：

```text
yarn desktop:start
        │
        ├─ 选择自编译 Electron
        ├─ 固定 Intel DRM render node
        ├─ 选择 Ubuntu 版本匹配的私有 VA-API runtime
        └─ exec Electron（无 sandbox helper 时自动回退 --no-sandbox）

yarn package:ubuntu
        │
        ├─ 复用同一 Electron zip
        ├─ 有可用 bundle 时内置 resources/vaapi/<ubuntu-version>-amd64
        └─ 生成 dviz launcher，启动时自动设置 VA-API 环境
```

真实验证结果：`hvc1.1.6.L156`、1920x1536，5 个 access unit 输入，5 帧输出，
`ok: true`；VA-API trace 出现 `VAEntrypointVideoProc`、`vaCreateContext`、
`vaBeginPicture`、`vaRenderPicture` 和 `vaEndPicture` 成功记录。

## 排查时间线与尝试结果

### 1. 先确认浏览器基线

执行 `scripts/install-chrome-h265.sh` 后，Chrome 可以稳定播放现场 H.265。
这证明码流、Intel GPU、权限和私有 VA-API runtime 本身可用，问题集中在
Electron 的进程启动环境和 WebCodecs 输入管线。

### 2. 直接使用普通 Electron

普通 `node_modules/electron` 能启动，但 `VideoDecoder` 的 H.265 行为不可靠，
不能作为验收基线。它没有本项目定制 Chromium 中的 HEVC parser/delegate 和对应
Linux VA-API 修复，因此仅修改 JavaScript 或启动 feature flag 不能补齐能力。

### 3. 重新编译 Electron，并验证补丁

在另一台构建机完成 Linux x64 Electron 构建，产物为 Electron 43.2.0 zip。构建
打开了 HEVC parser/platform decoder、Chrome ffmpeg branding 和 VA-API，并应用六个
Linux/VA-API 补丁：X11/GBM 初始化和 render-node 选择、VA-API VPP/libyuv 输出
回退、GBM 输出映射、VA surface 映射和 VAImage mapping wrapper。

这一步解决了“Electron 没有编译进 HEVC delegate”的问题，但没有单独解决现场
播放卡顿。原因是编译能力和运行时驱动是两件事：Electron 仍可能加载系统 `iHD`。

### 4. 尝试 ffmpeg/native decoder bridge

曾使用 native `cuvid`/ffmpeg 路径验证硬解，日志显示类似：

```text
backend=cuvid out=320x180 fps=1 avgDecode=618ms pending=1 inFlightDrops=8
```

它能解出部分帧，但延迟高、丢帧并且不能复用浏览器的 WebCodecs/渲染路径；这条
路径复杂度和性能都不满足目标，因此最终明确排除，不再作为 Electron H.265 方案。

### 5. WebCodecs 能配置成功但只有首帧

Electron 日志曾显示 `VideoDecoder accepted H.265 hardware configuration`，随后
出现 `EncodingError: Decoding error`。`isConfigSupported()` 成功不等于 GPU context、
surface 和输出链路真的工作。

现场还发现了会放大问题的输入管线缺陷：订阅的 `latest-per-render-tick` 和 renderer
的 latest-only 会丢掉关键帧后的参考 delta；reset/configure 后第一块可能是 delta；
异步回调并发 `decode()` 会打乱参考帧；现场时间戳有重复或倒退；池化 `Uint8Array`
跨 `await` 后可能被覆盖；反复 configure 会销毁刚创建的 VA-API context。

对应修复是保留完整 H.265 消息序列、等待下一 IRAP、串行提交 chunk、生成单调时间戳、
在入口复制 access unit，并按 timestamp 映射异步输出。这些修复解决了输入时序问题，
但仍不能解释 Electron 比 Chrome 卡顿的剩余差异。

### 6. 定位 Electron 与 Chrome 的 runtime 差异

对比 GPU/VA-API 日志后发现：Chrome 使用
`~/.local/share/lichtblick/chrome-h265-runtime/.../iHD_drv_video.so`，而 Electron
初始使用 `/usr/lib/x86_64-linux-gnu/dri/iHD_drv_video.so`。系统 runtime 没有可用的
`VAEntrypointVideoProc`，私有 Chrome runtime 提供该 entrypoint。

因此 Electron 会进入 Chromium 的 libyuv NV12→ARGB CPU fallback，表现为首帧可见但
CPU/GPU 占用高、播放卡顿。单纯在主进程 `ready` 后设置环境变量太晚，因为 GPU/media
进程可能已经创建；必须在 `spawn/exec Electron` 之前设置 loader 环境。

### 7. 自适应选择 GPU 并在进程创建前注入 runtime

最终启动器按 DRM 节点厂商和 PCI `boot_vga` 自动选择优先 GPU。只有选中 Intel/AMD 时才
绑定 Chromium VA-API；NVIDIA 跳过 Chromium VA-API 绑定并保留 ANGLE，原生 mpv 自行使用
NVDEC。选中 Intel 时先固定该 DRM 节点并验证系统 libva/iHD；系统候选必须在该节点完成
`vaInitialize` 并列出 HEVC VLD profile，失败后才按 Ubuntu `VERSION_ID` 和架构查找私有
runtime，并为该候选设置 `LD_LIBRARY_PATH`、`LIBVA_DRIVERS_PATH`、`LIBVA_DRIVER_NAME=iHD`。

开发启动器和打包后的 `dviz` launcher 都先验证系统 runtime，再尝试匹配的私有 runtime；
两条路径都调用 `vainfo --display drm --device <node>` 验证初始化和 HEVC 解码入口。系统
候选成功时设置 `LICHTBLICK_DISABLE_PRIVATE_VAAPI=1`，阻止主进程覆盖已经验证的系统选择；
private 候选成功时才把整套私有 libva/iHD 注入 Electron。选中 Intel 时也会在 Electron
启动前设置 Intel render node、`LIBVA_DRM_DEVICE`、`DRI_PRIME`、Mesa/GLVND 和 Vulkan
设备选择变量，避免 GPU/media 子进程选到不同显卡。

### 8. 生产包私有 VA-API 初始化失败

在 `deepway` 的 Intel Arrow Lake（`8086:7d51`）机器上，系统驱动可以正常返回
HEVC profile，但打包进 `/opt/Dviz/resources/vaapi/` 的私有 `iHD` runtime 返回：

```text
iHD_drv_video.so init failed
vaInitialize failed: operation failed
```

卸载重装不会改变这个结果，因为问题来自 runtime ABI/驱动初始化，而不是 deb 残留。
旧 launcher 会输出：

```text
Private Intel VA-API runtime failed vaInitialize; falling back to system libraries.
```

随后 GPU 进程实际加载 `/usr/lib/x86_64-linux-gnu/dri/iHD_drv_video.so`，并继续使用
`/dev/dri/renderD128`。新 launcher 会先验证并直接选择这套系统 runtime，不再先加载两份
已知失败的 24.1 private runtime。因此内置 runtime 不是硬解的强制依赖；应以实际
`vaInitialize`、HEVC VLD profile 和连续解码帧为验收标准，而不能只看
`video_decode=enabled`。

### 9. sandbox 权限问题

zip 解压不会保留 `chrome-sandbox` 的 root-owned/4755 权限，曾出现：

```text
The SUID sandbox helper binary was found, but is not configured correctly
```

现在开发启动器优先复用已有合法 helper；没有 helper 时自动追加 `--no-sandbox`，使
`yarn desktop:start` 可以直接运行。若生产环境要求强制启用 sandbox，可设置
`LICHTBLICK_ALLOW_NO_SANDBOX=0` 并修复 helper 权限。打包 launcher 也包含同等的 CWD、
sandbox、ANGLE preload 和 runtime 启动保护。

## 最终交付内容

Deb 安装包会携带 runtime 下载器。`postinst` 根据目标机的 Ubuntu 版本执行
`install-electron-vaapi-runtime.sh --runtime-only`，将匹配的 bundle 安装到
`/opt/Dviz/resources/vaapi/ubuntu-<version>-amd64/`。因此不要求 deb 必须在与目标机
相同的 Ubuntu 版本上构建；网络不可用时安装仍会完成，但启动器会回退系统 VA-API 并记录告警。
重复安装会通过 `<bundle>/manifest.txt` 和
`<bundle>/lib/x86_64-linux-gnu/dri/iHD_drv_video.so` 判断 runtime 已就绪并跳过下载；
检测路径不得在 `LIB_DIR=lib/x86_64-linux-gnu` 前再次拼接 `lib/`。
Arrow Lake (`8086:7d51`) 是例外：`iHD` 在 media-driver `24.3.4` 前尚未包含该 PCI ID，
因此 installer 会从 Intel 官方 Noble `unified` repository 取得新版完整依赖，并把实际 media-driver 版本写入
`manifest.txt`。目标机再次安装时，缺少该字段或版本低于 `24.3.4` 的 bundle 都会被替换，
避免旧的 Ubuntu 24.04 `24.1.0` runtime 因文件完整而永久复用。Chrome 启动器扫描全部
render node 识别 Arrow Lake，而不是假定第一块可用 VA-API GPU 就是 Intel。
启动前的 `vainfo` 预检必须同时传入 launcher 已选定的 Intel render node，例如
`vainfo --display drm --device /dev/dri/renderD129`。仅设置自定义的
`LIBVA_DRM_DEVICE` 环境变量不足以约束 `vainfo`，在 NVIDIA/Intel 混合显卡机器上可能
默认打开 `/dev/dri/renderD128` 并把可用的 Intel runtime 误判为失败。

- 定制 Electron：`electron-private/dist/electron-v43.2.0-linux-x64.zip`
- Linux deb：`dist/dviz-1.24.7-linux-amd64.deb`
- 私有 Intel runtime：`resources/vaapi/ubuntu-<version>-amd64/`
- 开发启动逻辑：`scripts/start-electron-h265.js`
- 打包启动逻辑：`packages/suite-desktop/src/afterPack.ts`

交付包中的 `SHA256SUMS` 同时覆盖 deb、Electron zip 和 runtime manifest。客户端启动
时不需要再运行 ffmpeg/native decoder 或额外 runtime 脚本。

本次生成的交付压缩包为：
`dist/lichtblick-h265-electron-1.24.7-linux-amd64.tar.gz`。

## 复现与回归

开发验证：

```bash
yarn desktop:start
```

独立硬解 smoke test：

```bash
LICHTBLICK_H265_CODED_WIDTH=1920 \
LICHTBLICK_H265_CODED_HEIGHT=1536 \
node scripts/start-electron-h265.js scripts/verify-electron-h265.js <sample.h265>
```

验收必须同时检查 WebCodecs 输出帧数和 VA-API trace；只看
`isConfigSupported().supported` 不足以证明硬解成功。
