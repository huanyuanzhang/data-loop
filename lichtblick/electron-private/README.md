# 定制 Electron 构建记录

这个目录保存支持 HEVC 硬解的 Electron 构建入口、固定配置和本地已验证产物。
Electron/Chromium 只在运行时版本、GN 参数或目标平台变化时重新构建；普通
Linux x64 打包会自动复用 `dist/` 中的 zip；也可以通过
`LICHTBLICK_ELECTRON_DIST` 显式指定其他构建目录。

## 当前产物

```text
dist/electron-v43.2.0-linux-x64.zip
SHA256: bf0e68bccc140b296a80635260102e753b1f3070236ccfa9555eb4ffd86418a1
```

这是在 `deepway` 构建机重新编译并传回的产物；本机另行确认了 Intel Mesa/VA-API
驱动可用。远端构建使用：

- `enable_hevc_parser_and_hw_decoder=true`
- `enable_platform_hevc=true`
- `use_vaapi=true`
- `chrome_pgo_phase=0`

同时应用六个 Chromium Linux 修复：

- `0001-synchronous-x11-gbm-init.patch`：native pixmap 开启时同步初始化 GBM
- `0004-fallback-x11-gbm-to-render-node.patch`：X11 DRI3 无法返回 DRM fd 时，使用
  `LIBVA_DRM_DEVICE` 指定的同一 render node
- `0007-fallback-to-libyuv-for-vaapi-output.patch`：VAAPI VPP 没有可用输出格式时，
  使用 Chromium 的 libyuv image processor 完成 NV12 到 ARGB 转换
- `0008-use-mappable-gbm-output-for-libyuv.patch`：image processor 输出使用可映射的
  GBM buffer，解码器辅助帧池仍使用 VA surface
- `0011-map-vaapi-libyuv-input.patch`：tiled VA surface 通过 VAAPI mapper 转为可读
  VAImage 后再交给 libyuv
- `0012-create-vaapi-image-mapping-wrapper.patch`：VAImage 映射不再要求驱动提供
  VideoProc entrypoint 或额外 codec 配置

构建输出中的 `h265_vaapi_video_decoder_delegate.o` 包含
`H265VaapiVideoDecoderDelegate`，最终 stripped Electron 包含 `VaapiVideoDecoder`
和 HEVC 标记；由于 ThinLTO/strip，不能要求类名文字继续出现在最终二进制中。

## 固定构建配置

- Electron：`v43.2.0`
- Chromium：`150.0.7871.129`
- `proprietary_codecs=true`
- `ffmpeg_branding="Chrome"`
- `enable_hevc_parser_and_hw_decoder=true`
- `enable_platform_hevc=true`
- `use_vaapi=true`（Linux x64）
- `override_electron_version="43.2.0"`
- Linux x64，Release，official/component-disabled 构建
- 运行时 feature：`PlatformHEVCDecoderSupport`、
  `VaapiIgnoreDriverChecks`、`AcceleratedVideoDecodeLinuxGL`；不要额外打开旧版
  `VaapiVideoDecoder` 或 `AcceleratedVideoDecoder`，当前 Chromium 150 会因此阻止
  VA-API context 创建。Linux 同时启用 `ignore-gpu-blocklist` 和
  `enable-native-gpu-memory-buffers`，会自动选择可访问的 Intel/AMD DRM render node，
  同时设置 `render-node-override`、`hardware-video-device-path` 和
  `LIBVA_DRM_DEVICE`，并在混合显卡上用 `DRI_PRIME`/`MESA_VK_DEVICE_SELECT`
  将 Chromium 图形合成固定到同一块物理 GPU

如果机器已经通过 `scripts/install-chrome-h265.sh` 安装了匹配的私有 VA-API
runtime，开发 launcher 会在 Electron 启动前复用它，并设置
`LIBVA_DRIVER_NAME`、`LIBVA_DRIVERS_PATH` 和 `LD_LIBRARY_PATH`，从而让 Chromium
GPU 进程直接使用与已验证 Chrome 相同的驱动栈。打包时 `afterPack` 会校验并复制
匹配 bundle 到 `resources/vaapi/`，最终 `dviz` launcher 在启动真实 Electron
二进制前自动选择该目录；不需要再手工运行 runtime 脚本。生产 launcher 会先用
`vainfo --display drm` 验证私有 bundle 能否初始化；如果 `iHD` 返回
`vaInitialize failed`，会清除私有 VA-API 环境变量并回退到系统 runtime，避免“GPU
能力显示 enabled 但实际解码上下文创建失败”。

如果目标机的 DRM 编号或桌面 GPU 选择异常，可显式指定经过 `vainfo` 验证的节点：

```bash
LICHTBLICK_RENDER_NODE=/dev/dri/renderD128 /opt/Dviz/dviz
```

源码快照没有 Electron git tag，因此必须保留
`override_electron_version`；否则二进制版本会变成
`v0.0.0-no-git-tag-found`，electron-builder 也无法稳定匹配产物。

## 重新构建

本地或已同步项目源码的构建机上执行：

```bash
./electron-private/rebuild-linux-x64.sh
```

如果源码快照和 `depot_tools` 位于项目目录之外（例如本次构建机），显式指定：

```bash
LICHTBLICK_ELECTRON_SOURCE_DIR=/home/replay/lichtblick-electron-h265-archive/src \
LICHTBLICK_ELECTRON_DEPOT_TOOLS=/home/replay/lichtblick-electron-h265/depot_tools:/home/replay/lichtblick-electron-h265-archive/depot_tools \
./electron-private/rebuild-linux-x64.sh
```

首次构建需要准备 Electron 源码、Chromium 依赖、`depot_tools`、GN、Ninja、
Rust 工具链和 Linux sysroot；这些下载和初始化只属于一次性构建阶段。
构建完成后，脚本会把 Chromium 的 `dist.zip` 规范化为
`electron-v43.2.0-linux-x64.zip`，并生成 `manifest.txt` 与 `SHA256SUMS`。

### 从构建机回传产物

构建机上不要只回传 zip；`manifest.txt` 和 `SHA256SUMS` 是本地启动/打包门禁所需的
配套文件。以构建机工作区为例，回传到本项目的 `electron-private/dist/`：

```bash
mkdir -p /path/to/lichtblick/electron-private/dist
scp /home/replay/lichtblick-electron-h265-archive/electron-private/dist/electron-v43.2.0-linux-x64.zip \
    /home/replay/lichtblick-electron-h265-archive/electron-private/dist/manifest.txt \
    /home/replay/lichtblick-electron-h265-archive/electron-private/dist/SHA256SUMS \
    /path/to/lichtblick/electron-private/dist/
```

如果构建机上的脚本输出目录不是工作区内的 `electron-private/dist`，以
`LICHTBLICK_ELECTRON_DIST` 指向的目录为准。回传后在项目机器校验：

```bash
cd /path/to/lichtblick
cd electron-private/dist
sha256sum -c SHA256SUMS
cd ../..
unzip -p electron-private/dist/electron-v43.2.0-linux-x64.zip electron | sha256sum
rg -n 'electron_version|gn_args|chromium_patches|hevc_vaapi_delegate_compiled|sha256' \
  electron-private/dist/manifest.txt
```

`manifest.txt`、zip 和 `SHA256SUMS` 必须来自同一次构建；不要只替换 zip 而保留旧
manifest。若 zip 的 SHA256 与 manifest 中的 `sha256` 不一致，应停止使用并重新回传。

构建脚本会在 `gn gen` 前自动应用 `electron-private/patches/` 中的 Chromium
补丁，已应用的补丁会跳过；如果源码自带 `third_party/ninja/ninja`，优先使用该
原生 Ninja，避免 depot_tools 的 Python wrapper 与构建机 Python 版本不兼容。

重建脚本显式打开 Chromium 的 Linux HEVC 平台解码和 VA-API 编译开关；不要只
修改 `proprietary_codecs` 后复用旧的 `out/Release`，否则可能得到能够创建
WebCodecs 配置、但没有编译进 HEVC VA-API delegate 的 Electron。

本次实际构建机的工作区为：

```text
/home/replay/lichtblick-electron-h265-archive
```

该工作区包含为离线/受限网络构建准备的依赖缓存和补齐的嵌套仓库。不要对它
执行会重置源码的 `gclient sync` 或清理 `out/Release`；直接在现有配置上重新
执行 Ninja 才能复用已完成目标。

## 开发环境启动

如果当前机器没有构建机生成的 zip，或本地 zip 缺少顶层 `electron` 可执行文件，脚本会从
Nexus npm group 自动下载已验证的 Linux x64 Electron 包并放入 `electron-private/dist/`。
只有归档内容、manifest 和校验文件都完整时才会直接复用，不会重复下载：

```bash
yarn electron:h265:fetch
yarn desktop:start
yarn package:ubuntu
```

默认使用 `lichtblick-electron-h265-linux-x64@43.2.0-h265.20260805`。需要切换版本或
仓库时可覆盖环境变量；脚本对 Nexus 域名会绕过本机 HTTP/SOCKS 代理，仓库认证仍由
本机 npm 配置负责：

```bash
LICHTBLICK_ELECTRON_NPM_VERSION=43.2.0-h265.20260805 \
LICHTBLICK_ELECTRON_NPM_REGISTRY=http://nexus.deepway-inc.com/repository/npm-group/ \
yarn electron:h265:fetch
```

Linux x64 下，开发启动命令会自动使用这里的自编译 Electron，而不是
`node_modules/electron/dist/electron`：

```bash
yarn desktop:serve
yarn desktop:start

# 带 CDP 端口
yarn desktop:start:debug
```

首次启动会把 zip 解压到 `.cache/electron-h265/runtime/`，按产物大小和修改时间
建立版本缓存；如果上次解压中断留下不完整目录，启动脚本会自动重新解压。若要使用其他已验证产物，可设置：

```bash
LICHTBLICK_ELECTRON_ARCHIVE=/path/to/electron-v43.2.0-linux-x64.zip yarn desktop:start
```

zip 解压不会保留 `chrome-sandbox` 的 root-owned setuid 权限。启动脚本会优先复用
本机已有的 `/opt/Dviz/chrome-sandbox`；也可以显式指定一个权限正确的 helper：

```bash
LICHTBLICK_CHROME_SANDBOX=/path/to/chrome-sandbox yarn desktop:start
```

如果没有可复用的 helper，开发启动会自动追加 `--no-sandbox`，因此仍可直接执行
`yarn desktop:start`；生产安装包优先使用系统/user namespace 或安装后的 SUID helper。
若需要强制阻止无沙箱启动，可设置 `LICHTBLICK_ALLOW_NO_SANDBOX=0`，再执行上述
`sudo chown root:root <runtime>/chrome-sandbox` 和 `sudo chmod 4755 <runtime>/chrome-sandbox`。

## 应用打包

Linux Debian 包名统一为 `dviz`，生成文件形如
`dist/dviz-1.24.7-linux-amd64.deb`，安装和卸载使用：

```bash
sudo apt install ./dist/dviz-1.24.7-linux-amd64.deb
sudo apt remove dviz
```

deb 已声明 VA-API/DRM/GBM 运行时依赖（`vainfo`、`libva2`、`libva-drm2`、
`libva-x11-2`、`libgbm1`、`libdrm2`、`curl`、`ca-certificates`）。安装时，包内的
`install-electron-vaapi-runtime.sh` 会根据目标 Ubuntu 版本下载并校验对应的 Intel
VA-API runtime 到 `/opt/Dviz/resources/vaapi/`；客户端不会访问 Nexus。下载失败时不阻断
deb 安装，启动器会回退到系统 VA-API 并输出明确告警。

从旧版 `lichtblick` 包升级时，需要先执行 `sudo apt purge lichtblick`，再安装新包。

```bash
yarn package:ubuntu

# 等价的显式写法
LICHTBLICK_ELECTRON_DIST="$PWD/electron-private/dist" yarn package:ubuntu
```

`electron-builder` 会按当前平台和架构选择对应 zip，不会重新编译 Chromium。
`dist/` 下的二进制产物由根目录忽略规则排除，不应把 120MB 级别的 zip 当作源码
提交；现在可由 `electron:h265:fetch` 从 Nexus npm group 自动恢复，也可以从构建机
重新生成或手工回传。
打包前会读取 `manifest.txt`，要求其中包含 HEVC/VA-API GN/delegate 构建标记和
上述六个 Chromium 补丁名；旧的
或普通 Electron zip 会被拒绝，不会被静默打进安装包。
Linux x64 打包在构建机上如果找到匹配 Ubuntu 版本的 Intel VA-API bundle 及其
`SHA256SUMS`，会将其内置到安装包，作为离线/快速启动兜底。Debian 构建机或本地没有
bundle 时会跳过构建期内置；安装包仍携带 runtime 安装器，由 `postinst` 按目标 Ubuntu
版本下载，网络不可用时回退到系统 VA-API。
Linux x64 打包前会自动执行 `electron:h265:fetch`；如果 Nexus 不可用且本地也找不到
匹配的定制 zip，会直接失败，避免静默打出不具备 H.265 能力的普通 Electron 包；只有设置 `LICHTBLICK_ALLOW_SYSTEM_ELECTRON=1` 才会
显式允许该回退用于非 H.265 诊断。Windows、macOS、Linux arm64 等平台需要各自构建并放入同一个 `dist/` 目录；
Linux x64 二进制不能直接跨平台运行。

回传并校验完成后，项目中的两个入口会自动使用该产物：

```bash
yarn desktop:start
yarn package:ubuntu
```

也可以显式指定包含该 zip、manifest 和校验文件的目录：

```bash
LICHTBLICK_ELECTRON_DIST="$PWD/electron-private/dist" yarn package:ubuntu
```

## 真实硬解 smoke test

在有 Intel/AMD VAAPI render node 的机器上生成 Annex-B H.265 样本后运行：

```bash
ffmpeg -y -f lavfi -i 'testsrc2=size=320x180:rate=1' -frames:v 3 \
  -pix_fmt yuv420p -c:v libx265 -preset ultrafast \
  -x265-params 'profile=main:keyint=30:min-keyint=30:scenecut=0:repeat-headers=1:bframes=0' \
  -f hevc /tmp/lichtblick-h265-smoke.h265
LIBVA_TRACE=/tmp/lichtblick-vaapi.trace \
LICHTBLICK_H265_CODED_WIDTH=320 LICHTBLICK_H265_CODED_HEIGHT=180 \
  electron scripts/verify-electron-h265.js /tmp/lichtblick-h265-smoke.h265
```

smoke test 必须同时看到 `ok: true`、首帧尺寸、输入/输出帧数一致和
`supportedConfig.hardwareAcceleration: "prefer-hardware"`；`LIBVA_TRACE` 中应出现
HEVC profile/context 初始化。只有静态符号检查而没有首帧和 VAAPI trace，不能视为硬解验收。
验收应使用安装后的 Linux Electron 应用或真实桌面会话；直接从未安装的 zip
启动时，`chrome-sandbox` 可能尚未配置为 root-owned setuid，`--no-sandbox` 会使
GPU 状态退化，不能代表最终安装包表现。

当前包已经完成远端静态 delegate 检查、本机包完整性检查，以及真实 GNOME X11
会话中的 WebCodecs 连续帧验收：保存的 1920x1536 HEVC Main 现场 GOP 输入 5 个
access unit、输出 5 帧，`ok: true`，且 ImageBitmap/WebGL 转换无错误。
`supportedConfig.hardwareAcceleration` 为 `prefer-hardware`，VA-API trace 记录了成功的
picture 提交，确认解码来自 Chromium 的 Intel VA-API 管线。该路径不调用 ffmpeg。

构建记录和运行时接入代码见：

- [构建脚本](../scripts/build-electron-h265.sh)
- [electron-builder 配置](../packages/suite-desktop/src/electronBuilderConfig.js)
- [HEVC Electron 实现说明](../docs/features/h265/impl-electron-fix.md)
