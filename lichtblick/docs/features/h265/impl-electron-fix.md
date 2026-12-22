# Electron 中 H.265 播放问题排查

> 当前 Linux x64 生产路径优先使用定制 Electron 的 Chromium WebCodecs/VA-API 硬解；本文件记录 Electron GPU/SharedImage 相关的实现与修复。兼容性回退不属于本次硬解验收范围。

## Runtime 注入时机

Chrome 与 Electron 使用相同的 Intel VA-API 驱动时，关键不只是 Electron
二进制中编译了 HEVC delegate，还必须在 GPU 进程创建前设置私有 runtime 的
`LD_LIBRARY_PATH`、`LIBVA_DRIVERS_PATH` 和 `LIBVA_DRIVER_NAME`。仅在 Electron
主进程的 JavaScript `ready`/初始化阶段设置环境变量已经太晚，GPU 进程可能已经
加载了系统 `iHD`，随后退回 CPU 图像转换，表现为首帧成功但播放卡顿。

当前实现有两层保护：开发启动脚本在 `spawn` 前先验证系统 runtime，再按 Ubuntu 版本和架构选择 private fallback；
Linux x64 `afterPack` 将已校验的 bundle 放入 `resources/vaapi/`，生成的 `dviz`
launcher 在 `exec dviz.bin` 前再次执行相同选择。生产 launcher 会清理遗留的 private
loader 变量，让系统 libva 自动选驱动并验证 HEVC VLD profile；系统候选成功时设置
`LICHTBLICK_DISABLE_PRIVATE_VAAPI=1`，失败后才逐个验证 private bundle，避免旧 iHD
覆盖机器已经可用的系统驱动。没有安装 `vainfo` 的极简系统保留系统驱动选择并交给
Chromium 最终验证。

开发启动脚本还会在启动 Electron 前将 Electron 自带的 `libEGL.so` 和 `libGLESv2.so`
加入 `LD_PRELOAD`。安装包的 `afterPack` launcher 必须保持同样的行为：Electron 的 ANGLE
库以局部符号加载时，Chromium GPU 进程可能找不到 EGL 入口，随后以
`--use-gl=disabled` 启动，表现为安装包白屏而开发版正常。当前 `dviz` wrapper 会在
VA-API runtime 配置前预加载这两个库，并继续把私有 Intel runtime 放入
`LD_LIBRARY_PATH`。

此外，安装包 wrapper 会在 `exec` 前扫描可访问的 Intel render node；存在时同步设置
`LIBVA_DRM_DEVICE`、`DRI_PRIME`、`MESA_VK_DEVICE_SELECT`、GLVND/Mesa 和 Vulkan 选择变量，
没有 Intel 节点时不强制 Chromium 使用 Intel。MPV 是独立进程，由主进程 spawn 时剥离
Chromium 的 GPU 选择变量，继续自动选择自己的硬解后端和设备。这些变量不能只依赖主进程
启动后的设置，因为 GPU/媒体子进程可能已经在此之前创建。

## 启动时序约束

Electron 的 GPU/媒体进程可能在 `ready` 事件前启动。因而
`enableHardwareHevcDecoding()` 必须在主进程模块加载阶段执行，先于
`main()` 中的 `initI18n()` 等异步初始化；如果这些开关设置得太晚，renderer
仍可能得到 `VideoDecoder.isConfigSupported()` 的成功结果，但 GPU/VA-API
进程已经按默认配置初始化，实际解码容易表现为只有首帧或无法持续输出。
验证脚本也必须在 `app.whenReady()` 前设置相同的开关。

## 当前 Chromium 150 的运行时开关

当前定制 Electron 只启用以下解码相关 feature：

```text
PlatformHEVCDecoderSupport
VaapiIgnoreDriverChecks
AcceleratedVideoDecodeLinuxGL
```

`VaapiVideoDecoder` 和 `AcceleratedVideoDecoder` 曾被当作兼容旧版 Chromium 的
开关加入，但在本项目的 Chromium 150 中不能再额外打开。对同一份 320x180 HEVC
样本的对照结果是：只启用上面三项时，VA-API trace 出现
`vaCreateContext`、`vaRenderPicture` 和 `vaEndPicture` 并输出首帧；额外加入任意
一个旧开关时，仍可能返回 `isConfigSupported().supported: true`，但不会创建 VA-API
context，也不会输出首帧。因此“支持能力返回成功”不能替代真实的 context/首帧验收。

## 问题

ebag 解析出的 H.265 视频流在 Chrome 中可以播放，但在 Electron 打包应用中不能。

## 启动调试环境

### 1. 启动 webpack dev server

```bash
yarn desktop:serve
```

会在 `localhost:8080` 启动 webpack dev server，watch 模式下自动重编译代码变更。

### 2. 启动 Electron（带 CDP 远程调试端口）

```bash
yarn desktop:start:debug
```

Linux x64 的 `desktop:start` 和 `desktop:start:debug` 会从
`electron-private/dist/electron-v43.2.0-linux-x64.zip` 解压并缓存自编译 Electron，
不会调用 `node_modules/electron/dist/electron`。缓存目录默认为
`.cache/electron-h265/runtime/`；如果产物缺失或 manifest 缺少 HEVC/VA-API
构建标记，启动会直接失败，避免误用普通 Electron。

zip 解压不会保留 `chrome-sandbox` 的 root-owned setuid 权限。启动脚本会在启动前
检查该 helper，并优先复用本机已安装的 `/opt/Dviz/chrome-sandbox`；也可以通过
`LICHTBLICK_CHROME_SANDBOX` 指定其他权限为 root-owned/4755 的 helper。没有可用
helper 时开发启动自动追加 `--no-sandbox`，保证 `yarn desktop:start` 不需要额外手工
步骤；若要强制权限修复并拒绝该回退，可设置 `LICHTBLICK_ALLOW_NO_SANDBOX=0`。

定制 Electron 的 WebCodecs H.265 首帧允许最多 1 秒返回。通用 `VideoPlayer` 的默认
30ms 超时适合低延迟视频，但不足以覆盖 GPU/VA-API 首次创建 context、surface 和
硬件解码队列的初始化时间；如果仍然发生连续超时，日志会输出具体的 WebCodecs
配置或解码错误，再决定是否进入兼容性回退。

Image/3D 当前直接使用与浏览器一致的 `VideoPlayer/WebCodecs`
路径，并在 Linux Electron 中传入 `requireHardware: true`。这样既保留真实消息时间戳、
关键帧处理和既有队列策略，也移除了 Electron wrapper 在首批并发消息之间反复初始化
以及切换到 native decoder 的可能性。

现场码流若仍触发 Chromium `EncodingError`，可使用
`LICHTBLICK_H265_VERBOSE=1 yarn desktop:start` 打开 media、H.265 parser 和 VA-API
模块日志。`VideoPlayer` 同时会在错误中附带最后提交 chunk 的类型、字节数和时间戳，
用于区分参数集/关键帧输入问题与 GPU 后端失败。

现场日志最终显示 VA-API `vaCreateContext` 成功，但订阅从 GOP 中间开始，第一块输入是
`delta chunk timestamp=0`。WebCodecs 要求 `configure()` 或 `reset()` 后的第一块输入
必须是关键帧；直接提交该 delta 会立刻产生 `EncodingError`。`VideoPlayer` 现在会在
初始化和 seek/reset 后跳过 delta，等待下一 IRAP 帧再重置并恢复；H.265 关键帧识别
覆盖完整的 IRAP NAL type 16..23。

该现场 topic 的后续帧仍报告 `timestamp=0`。`VideoPlayer` 会保留正常递增的源时间戳，
但对重复或倒退值生成单调递增的微秒时间戳，避免 WebCodecs 队列中的多个 chunk 与
输出帧全部使用同一个时间标识。

从现场 `nn.mcap` 提取的 IDR + 7 个 delta 使用同一定制 Electron 独立验证全部成功，
VA-API 每帧均完成 `vaBeginPicture` / `vaRenderPicture` / `vaEndPicture`。因此现场剩余
错误不是码流或驱动兼容性，而是 Image panel 的独立异步回调并发调用 `decode()`，可能
让依赖前序参考帧的 chunk 越过 key/reference picture。`VideoPlayer` 现在只串行执行
chunk 提交，并按唯一 timestamp 将异步 `VideoFrame` 映射回对应请求；等待输出期间继续
允许硬件管线接收后续输入，避免需要多块输入才能产出画面时发生流水线饥饿。

进一步对 `front_long`（3840x2160）和 `front_short`（1920x1536）分别提取连续的
IDR + 7 个 delta，独立验证器均成功硬解，确认两路现场码流本身都有效。UI 仍失败的
根因位于解码器上游：面板订阅默认设置 `sampling: latest-per-render-tick`，Renderer
图像队列又使用 latest-only 过滤。两层抽样会让 IDR 后的任意 delta 缺少前序参考帧，
即使 `decode()` 内部已串行仍会触发 `EncodingError`。

`RendererSubscription.requiresAllMessages` 现在允许视频图像订阅关闭上游抽样；进入
Renderer 后，`preserveVideoFrameSequence()` 对 `encoding`/`format` 为 `h264` 或
`h265` 的 topic 保留当前批次全部消息，普通静态和 raw 图像仍只处理最后一条。对于
这份以 `sensor_msgs.msg.Image`、`encoding="h265"` 存储的 MCAP，这一步是持续播放
所必需的。修复后的订阅日志中，对应视频 topic 不应再出现
`"sampling":{"mode":"latest-per-render-tick"}`。

应用路径还曾在 `configure()` 后把 `skipUntilKeyframe` 设为 true，并在第一块 key 到达时
执行 `reset()` + `configure()`。这不是 WebCodecs 的要求：configure/reset 后只需要下一块
输入是 key。重复重配会销毁刚创建的 VA-API context，现场表现正是
`vaCreateContext` 后立即 destroy、没有 `vaBeginPicture`/`vaRenderPicture`，随后 key chunk
报 `EncodingError`。当前实现遇到 key 时只解除等待状态并直接提交，不再重复重配。

如果错误只在某一份现场数据出现，可用以下命令启动：

```bash
LICHTBLICK_H265_DUMP_FAILURE=1 LICHTBLICK_H265_VERBOSE=1 yarn desktop:start
```

错误文本会附带 H.265 NAL types、提交前 `decodeQueueSize`、等待输出数量和实际 codec/
尺寸配置。每个 `ImageRenderable` 第一次失败时还会把前一 GOP 与当前失败 GOP 保存到
`~/.config/Dviz Dev/studio-datastores/h265-debug/`，便于交给
`scripts/verify-electron-h265.js` 使用同一 Electron 离线复现。不开启该环境变量时不会
复制或保存视频数据。

一次真实失败样本的日志为 NAL types `[32,33,34,19]`、queueBefore `0`、配置
`hvc1.1.6.L156/1920x1536`。保存出的同一 156518-byte IDR 经 `ffprobe` 确认为
HEVC Main 8-bit、无 B-frame，并在同一 Electron/iHD/VA-API 环境中成功硬解；启用
`optimizeForLatency` 以及同时创建 2/4/8 个硬件 decoder 也都成功。因此该问题不属于
码流结构、低延迟配置或硬件会话上限。

应用路径与离线验证的剩余差异是输入数据所有权：MCAP/worker 的 `Uint8Array` 可能引用
池化或可复用存储，而 `isConfigSupported()`、decoder 初始化和有序提交 mutex 都会产生
异步让步。若直到提交时才由 `EncodedVideoChunk` 复制数据，底层字节可能已被后续消息
复用。`ImageRenderable` 现在会在处理 access unit 的入口、任何 `await` 之前复制并持有
该帧数据，保证 SPS 解析、诊断和实际提交使用同一份稳定内容。

> `desktop:start:debug` 会通过 `ELECTRON_REMOTE_DEBUGGING_PORT=9222` 自动设置该端口，
> 不需要手工追加启动参数。

### 3. 确认 CDP 可用

```bash
# 查看浏览器版本和 WebSocket 端点
curl -s http://127.0.0.1:9222/json/version

# 列出所有 CDP target（页面、worker、extension）
curl -s http://127.0.0.1:9222/json/list | jq '.[] | {id, type, title}'
```

### 4. 通过 CDP 在 renderer 中执行 JS

拿到 renderer page 的 id 后，通过 Node.js WebSocket 执行代码：

```bash
PAGE_ID="<从 json/list 中获取的 page id>"
WS_URL=$(curl -s http://127.0.0.1:9222/json/list | jq -r ".[] | select(.id==\"$PAGE_ID\") | .webSocketDebuggerUrl")

node -e "
const WebSocket = require('ws');
const ws = new WebSocket('$WS_URL');
let msgId = 1;
ws.on('open', () => {
  // 先启用 Runtime domain
  ws.send(JSON.stringify({id: msgId++, method: 'Runtime.enable'}));
});
ws.on('message', (data) => {
  const msg = JSON.parse(data.toString());
  if (msg.id === 1) {
    // 执行任意 JS 表达式
    ws.send(JSON.stringify({id: msgId++,
      method: 'Runtime.evaluate',
      params: {
        expression: \"VideoDecoder.isConfigSupported({codec:'hvc1.1.6.L93'}).then(r=>JSON.stringify(r))\",
        awaitPromise: true,
        returnByValue: true
      }
    }));
  }
  if (msg.id === 2) {
    console.log('Result:', msg.result?.result?.value);
    ws.close(); process.exit(0);
  }
});
"
```

### 5. 查看进程信息

```bash
# 查看 Electron 进程树
pstree -p $(pgrep -f "electron/dist/electron$" | head -1)

# 查看渲染进程命令行参数（确认 Chromium flag 生效）
RENDERER=$(pgrep -f "electron.*type=renderer" | head -1)
xargs -0 printf '%s\n' < /proc/$RENDERER/cmdline | grep -E "enable-features|render-node|type="

# 查看 DRI 设备访问情况
ls -la /proc/$RENDERER/fd/ | grep "dri\|renderD"
```

### 6. 测试文件

```
/home/bai/pavaro_record_1_2026-05-18-17:20:29.ebag
```

## 环境信息

- Electron 39.2.7（Chromium 142）
- Webpack dev server: `localhost:8080`
- CDP: `http://127.0.0.1:9222`
- GPU: Intel UHD Graphics (CML GT2)
- VAAPI 驱动: intel-media-va-driver 已安装
- DRI 设备: `/dev/dri/renderD128`（ACL: user:bai:rw-）

## 排查过程

### 1. 确认 WebCodecs 解码器状态

通过 CDP 在 Electron renderer 中执行 `VideoDecoder.isConfigSupported()`：

| 格式                   | No-preference   | Prefer-hardware |
| ---------------------- | --------------- | --------------- |
| H.264 (`avc1.42E01E`)  | supported:true  | supported:false |
| H.265 (`hvc1.1.6.L93`) | supported:false | supported:false |

H.264 在软件解码模式下可用，硬件解码返回 false；H.265 无论软硬均不可用（没有软件解码路径，必须走硬解）。

### 2. 排查 `PlatformHEVCDecoderSupport` 标志

文档 [h265-video-support.md](./h265-video-support.md) 指出 Chrome 需 `--enable-features=PlatformHEVCDecoderSupport` 才能启用 HEVC 硬解。Chrome 默认开启此标志（Google 支付了专利费），但 Electron 基于开源 Chromium，不默认开启。

**修复**：在 `packages/suite-desktop/src/main/index.ts` 添加：

```ts
app.commandLine.appendSwitch("enable-features", "PlatformHEVCDecoderSupport");
```

验证：Electron renderer 进程参数中已出现 `--enable-features=...PlatformHEVCDecoderSupport`，但 `isConfigSupported` 仍返回 false。

### 3. 排查 GPU 进程

对比 Chrome 和 Electron 的进程树：

- **Chrome**：有独立的 `--type=gpu-process` 进程，带有 `--render-node-override=/dev/dri/renderD128` 参数，打开了 `/dev/dri/renderD128` 的 fd
- **Electron**：没有 `type=gpu-process`，所有渲染在 `--type=renderer` 中完成

### 4. 排查 DRI 设备权限

`/dev/dri/renderD128` 权限为 `crw-rw----+ root:render`（660）。通过 ACL 检查：

```
# file: dev/dri/renderD128
user:bai:rw-      ← ACL 授予用户直接读写权限
```

用户 `bai` 有 ACL 权限，所以 Chrome GPU 进程（Gid=1000:bai）可以打开 DRI fds（17-21 → `/dev/dri/renderD128`）。

但 Electron renderer（PID 427406）没有打开任何 DRI fd —— 它没有 `--render-node-override` 参数。

用户曾不在 `video`/`render` 组中（已通过 `sudo usermod -aG video,render bai` 添加），但 ACL 权限使得组权限问题并非根因。

### 5. 添加 render-node-override

**修复**：在 `packages/suite-desktop/src/main/index.ts` 添加：

```ts
if (process.platform === "linux") {
  app.commandLine.appendSwitch("render-node-override", "/dev/dri/renderD128");
}
```

编译后验证：renderer 进程参数中未出现 `render-node-override`，但 utility 进程（PID 427393）有了。renderer 仍无 DRI fd。**未解决。**

> **分析**：renderer 不需要直接持有 DRI fd。在 Chromium 架构中，GPU/utility 进程负责硬件解码，renderer 通过共享内存获取解码后的帧。`render-node-override` 到 utility 进程是正确的行为。

### 6. 修正 Chromium 150 的 VA-API feature 组合

早期排查把 `VaapiVideoDecoder` 和 `AcceleratedVideoDecoder` 当成了必需开关。这个
判断来自旧版 Chromium 的命名，不能直接套用到当前 Chromium 150。对照样本显示，
这两个开关各自都会让 VA-API 停在能力查询阶段：`isConfigSupported()` 仍可能返回
成功，但 trace 中没有 `vaCreateContext`，也没有首帧。

当前正确组合是 `PlatformHEVCDecoderSupport`、`VaapiIgnoreDriverChecks` 和
`AcceleratedVideoDecodeLinuxGL`。其中前者开放 HEVC 平台能力，后者允许 X11 +
ANGLE/GL 路径选择 VA-API；VA-API delegate 是否编译进 Electron 由构建参数
`use_vaapi=true`、`enable_hevc_parser_and_hw_decoder=true` 和
`enable_platform_hevc=true` 决定，而不是由旧 feature 名称决定。

开源 Chromium 不包含本项目需要的软件 HEVC 解码回退，Linux 上的 Electron WebCodecs
路径必须最终进入 VA-API 硬件解码。

另外添加 `--ignore-gpu-blocklist`，因为 Intel UHD Graphics 等集成显卡经常被 Chromium 的 GPU 兼容性黑名单标记为软件渲染模式，导致 VAAPI 不可用。

## 最终修改

**`packages/suite-desktop/src/main/index.ts`**（启动时序、feature 合并和 Linux GPU
绑定）：

```ts
const features = new Set(["PlatformHEVCDecoderSupport"]);
if (process.platform === "linux") {
  features.add("VaapiIgnoreDriverChecks");
  features.add("AcceleratedVideoDecodeLinuxGL");
  app.commandLine.appendSwitch("render-node-override", "/dev/dri/renderD128");
  app.commandLine.appendSwitch("ignore-gpu-blocklist");
}
app.commandLine.appendSwitch("enable-features", [...features].join(","));
```

## 根因总结

| 层级          | 问题                                                                                                                      | 状态                          |
| ------------- | ------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| Chromium 特性 | `PlatformHEVCDecoderSupport` 在 Electron 中默认关闭                                                                       | 已修复                        |
| VAAPI 后端    | Chromium 150 需要 `AcceleratedVideoDecodeLinuxGL`；旧 `VaapiVideoDecoder` / `AcceleratedVideoDecoder` 会阻止 context 创建 | 已修复                        |
| GPU 黑名单    | Intel UHD Graphics 可能在 Chromium 软件渲染黑名单中                                                                       | 已添加 `ignore-gpu-blocklist` |
| DRI 设备      | Electron utility 进程需指定 render node 才能访问 VAAPI                                                                    | 已添加 `render-node-override` |

## 验证步骤

```bash
# 1. 编译
cd packages/suite-desktop && yarn build:main

# 2. 启动 Electron（带 CDP）
yarn desktop:start:debug

# 3. 验证
curl -s http://127.0.0.1:9222/json/list | jq '.[] | {id, type, title}'

# 4. 在 renderer 中执行 isConfigSupported
PAGE_ID="<renderer page id>"
WS_URL=$(curl -s http://127.0.0.1:9222/json/list | jq -r ".[] | select(.id==\"$PAGE_ID\") | .webSocketDebuggerUrl")

node -e "
const WebSocket = require('ws');
const ws = new WebSocket('$WS_URL');
let msgId = 1;
ws.on('open', () => {
  ws.send(JSON.stringify({id: msgId++, method: 'Runtime.enable'}));
});
ws.on('message', (data) => {
  const msg = JSON.parse(data.toString());
  if (msg.id === 1) {
    ws.send(JSON.stringify({id: msgId++,
      method: 'Runtime.evaluate',
      params: {
        expression: \"VideoDecoder.isConfigSupported({codec:'hvc1.1.6.L93'}).then(r=>JSON.stringify(r))\",
        awaitPromise: true,
        returnByValue: true
      }
    }));
  }
  if (msg.id === 2) {
    console.log('Result:', msg.result?.result?.value);
    ws.close(); process.exit(0);
  }
});
"

# 5. 查看进程是否获取了 DRI fd
RENDERER=$(pgrep -f "electron.*type=renderer" | head -1)
# GPU 解码相关进程打开 DRI 设备
for pid in $(pgrep -f "electron"); do
  fds=$(ls -la /proc/$pid/fd/ 2>/dev/null | grep -c "dri\|renderD")
  if [ "$fds" -gt 0 ]; then
    echo "PID $pid has $fds DRI fd(s)"
    xargs -0 printf '%s\n' < /proc/$pid/cmdline | grep -E "type=|render-node"
  fi
done
```

## 历史排查记录（2026-05-22）

以下记录保留当时的实验过程；其中出现的 `VaapiVideoDecoder` 和
`AcceleratedVideoDecoder` 仅代表历史尝试，不是当前 Chromium 150 的启动配置。

### 7. 修复 `appendSwitch` 覆盖问题

第二次启动 Electron 前，查看 renderer 进程命令行发现：

```
--enable-features=PdfUseShowSaveFilePicker,VaapiVideoDecoder
```

**`PlatformHEVCDecoderSupport` 被覆盖了！** 原因是两次 `appendSwitch("enable-features", ...)` 调用，第二次覆盖了第一次的值。

**修复**：合并为单次调用：

```ts
app.commandLine.appendSwitch("enable-features", "PlatformHEVCDecoderSupport,VaapiVideoDecoder");
```

验证：renderer 进程参数更新为：

```
--enable-features=PdfUseShowSaveFilePicker,PlatformHEVCDecoderSupport,VaapiVideoDecoder
```

两者都在了，但 `isConfigSupported` 仍返回 false。

### 8. 尝试 `--in-process-gpu`

分析发现 Electron 没有独立 GPU 进程（与 Chrome 的关键区别）。Chrome 会创建 `--type=gpu-process` 并加载 VAAPI 库，Electron 不会。

尝试通过 `--in-process-gpu` 让 GPU 操作在浏览器进程中运行（浏览器进程已有 1 个 DRI fd）。

**结果**：Electron 崩溃，日志报 GPU context lost：

```
ERROR:gpu/command_buffer/service/shared_context_state.cc:957] Failed to make current since context is marked as lost
```

**结论**：`--in-process-gpu` 在 Electron 39 / Chromium 142 上导致 GPU context 冲突，不可用。

### 9. 通过 CDP 深度排查 GPU 状态

使用 `SystemInfo.getInfo` (CDP browser target) 获取完整 GPU 信息：

**首次检查（仅 PlatformHEVCDecoderSupport + VaapiVideoDecoder）**：

```json
{
  "videoDecoding": [],
  "featureStatus": {
    "video_decode": "enabled",
    "video_encode": "disabled_software",
    "gpu_compositing": "enabled"
  }
}
```

关键发现：

- `video_decode: "enabled"` — GPU 视频解码"名义上"已启用
- **`videoDecoding: []` — 但实际注册的编解码器数为零！**
- 所有 Electron 进程中 `libva` 库加载数为 0

**对比 Chrome**：Chrome GPU 进程加载了 10 个 libva 库映射，打开 7 个 DRI fd。Electron 浏览器进程虽然打开了 1 个 DRI fd，但从未加载 libva。

### 10. 尝试 `AcceleratedVideoDecodeLinuxGL`

搜索发现 Chromium 142 中 `VaapiVideoDecodeLinuxGL` 已废弃，替换为 `AcceleratedVideoDecodeLinuxGL`。尝试加入此 flag。

**结果**：`videoDecoding` 仍为空，H.265 仍 false。

### 11. 尝试 Vulkan + ANGLE 路径

系统运行 Wayland（Xwayland），尝试 Vulkan/ANGLE 渲染路径适配 Wayland：

```ts
app.commandLine.appendSwitch("use-gl", "angle");
app.commandLine.appendSwitch("use-angle", "vulkan");
app.commandLine.appendSwitch(
  "enable-features",
  "...Vulkan,DefaultANGLEVulkan,VulkanFromANGLE,UseMultiPlaneFormatForHardwareVideo",
);
```

**结果**：渲染切换到 **NVIDIA Quadro T2000**（独显），而不是 Intel UHD Graphics（核显）：

```
glRenderer: ANGLE (NVIDIA, Vulkan 1.4.329 (NVIDIA Quadro T2000))
displayType: ANGLE_VULKAN
```

这是一个 **Optimus 双显卡系统**（Intel + NVIDIA）。Vulkan 路径选择了 NVIDIA，而 VAAPI 只能跑在 Intel 核显上（`/dev/dri/renderD128`）。两者的 DMABUF 共享不兼容。

去掉 Vulkan/ANGLE 覆盖后，渲染回到 Intel：

```
glRenderer: ANGLE (Intel, Mesa Intel(R) UHD Graphics (CML GT2), OpenGL ES 3.2 Mesa 25.2.8)
displayType: ANGLE_OPENGL
skiaBackend: GaneshGL
```

但 `videoDecoding` 依然为空。

### 12. 尝试 `--enable-gpu-rasterization`

尝试通过 `--enable-gpu-rasterization` 强制创建 GPU 进程（可能会触发 VAAPI 初始化）。

**结果**：依然没有 GPU 进程被创建。Electron 在 Linux 上不创建 GPU 进程是底层行为，flag 无法覆盖。

## 当前状态与根因（2026-08-04）

### 受控样本验证历史

定制 Electron 曾在真实 GNOME X11 会话中对 320x180 样本输出首帧，并在
`LIBVA_TRACE` 中出现完整的 `vaCreateContext`、`vaBeginPicture`、
`vaRenderPicture` 和 `vaEndPicture`。受控的 HEVC Main 8-bit、3840x2160 Level 5.2
三帧 Annex B 流也曾输出首帧。这些结果证明构建中的 HEVC parser、平台开关和 VA-API
delegate 确实可达，但不能替代每一份现场流的客户端验收。

### Electron 自适应选择 GPU

混合显卡机器上只设置 `render-node-override` 和 `LIBVA_DRM_DEVICE` 只能约束视频设备，
不能保证 ANGLE 也使用同一 GPU。现在 `scripts/start-electron-h265.js` 会在 Electron
可创建 GPU 进程之前枚举可访问的 DRM render node，按厂商和 PCI `boot_vga` 自动选择优先
设备；`LICHTBLICK_RENDER_NODE` 可显式覆盖，`LICHTBLICK_FORCE_INTEL_GPU=1` 保留旧的
Intel 强制策略。选中 Intel 后会设置：

```text
LICHTBLICK_RENDER_NODE=/dev/dri/renderD128
LIBVA_DRM_DEVICE=/dev/dri/renderD128
LIBVA_DRIVER_NAME=iHD
DRI_PRIME=8086:9bc4!
MESA_VK_DEVICE_SELECT=8086:9bc4!
MESA_VK_DEVICE_SELECT_FORCE_DEFAULT_DEVICE=1
__NV_PRIME_RENDER_OFFLOAD=0
__GLX_VENDOR_LIBRARY_NAME=mesa
```

如果系统存在对应文件，wrapper 还会将 GLVND EGL vendor 固定为 Mesa，并将 Vulkan ICD
固定为 Intel。主进程会再次校验 render node 的 PCI vendor，并把
`render-node-override` 与 `hardware-video-device-path` 都指向同一节点。

选中 Intel/AMD 时，主进程才会把 `render-node-override` 与
`hardware-video-device-path` 指向该 VA-API 节点；选中 NVIDIA 时跳过 VA-API 设备绑定，
让 Chromium 保留系统 ANGLE GPU，原生 mpv 独立使用 NVDEC。X11 最终保留
`--use-gl=angle --use-angle=gl`。两条替代路径均已排除：

- `ANGLE + gl-egl` 报 `No suitable EGL configs found`，随后退回软件合成；
- `ANGLE + Vulkan` 在当前 Electron 包和会话中同样无法建立 EGL surface。

`app.getGPUInfo("complete")` 仍把 NVIDIA `10de:1fb8` 标记为 active，但验证页读取到的
WebGL unmasked renderer 是：

```text
ANGLE (NVIDIA Corporation, Quadro T2000/PCIe/SSE2, OpenGL 4.5.0)
```

因此 `gpuDevice[].active` 在该 Electron 版本中只是设备枚举/默认设备信息，不能用来
判断 ANGLE 实际渲染 GPU；WebGL renderer 与 VA-API render node 才是本次绑定验收依据。

### 后端选择与现场资源对比

`DirectH265Video` 的 `auto` 不再简单等同于“发现 mpv 就使用 mpv”。主进程通过 capability
IPC 扫描当前用户可访问的 DRM render node：NVIDIA 或非 `boot_vga` 的 AMD 节点视为独显，优先
native MPV；纯 Intel/集成显卡优先 Chromium VA-API。显式 `native`/`browser` 仍用于复现和对照。
Chromium 的启动器只在发现可用 Intel/AMD VA-API 节点时绑定该节点，MPV 则在独立进程中自行
选择 `vaapi-copy`、`nvdec-copy` 等后端，两套 GPU 环境不互相污染。

`sk` 的现场基准（Intel-only、单路 H.265、同一布局/窗口/倍速、10 秒）如下：

| 路径                      | renderer CPU | GPU process CPU | 播放进程 CPU | 进程 CPU 合计 | 进程 RSS 合计 |
| ------------------------- | -----------: | --------------: | -----------: | ------------: | ------------: |
| native MPV (`vaapi-copy`) |        68.6% |           18.4% |        23.0% |        112.6% |   约 1.83 GiB |
| Chromium VA-API           |        60.1% |           19.3% |            — |         80.8% |   约 1.70 GiB |

该样本中 Chromium VA-API 的总 CPU 约低 28%，说明 Intel-only 机器不应默认强制 MPV。结果是
端到端现场数据，不是解码器名称的理论排名；视频尺寸、3D 面板、帧回拷和驱动版本都可能改变
结论，后续验收必须保留同布局、同数据、同倍速的对照条件。

### 现场 GOP 修复与最终验收

保存的 1920x1536 HEVC Main GOP（首 access unit 包含 NAL types
`[32,33,34,19]`）最初在 Intel-only 环境中仍得到 `ChromeosStatusCode::6` 和
`EncodingError`。Chromium 150 中该状态对应 `kFailedToCreateImageProcessor`。
进一步跟踪输出格式协商后确认：解码器候选格式为 NV12，而 renderer 只接受
AR24/BGR4；当前 Intel 驱动又没有向 Chromium 暴露可用的 VAAPI VPP 输出格式，导致
picture 提交前无法创建 image processor。

最终产物在 X11/GBM 两个设备选择补丁之外，增加四个连续修复：

1. VAAPI VPP 无可用输出格式时，允许回退到 Chromium 内置的 libyuv image
   processor，硬件解码仍由 VAAPI 完成；
2. libyuv 的 ARGB 输出使用可映射 GBM buffer，解码器辅助帧池仍使用 VA surface；
3. 对 Intel tiled NV12 解码 surface 使用 VAAPI mapper，先导出线性 VAImage，再交给
   libyuv，避免直接映射时 plane size 为 0 或错误解释 tiled layout；
4. 为只做 VAImage 映射的场景创建不要求 codec/VPP 配置的 `VaapiWrapper`，避免当前
   驱动缺少 VideoProc entrypoint 时再次初始化失败。

因此最终数据路径是：

```text
HEVC Annex B
  -> Chromium H265 parser
  -> Intel VAAPI hardware decode (NV12 tiled surface)
  -> VAImage linear mapping
  -> Chromium libyuv NV12 -> ARGB
  -> mappable GBM buffer
  -> VideoFrame -> ImageBitmap -> WebGL
```

libyuv 只负责解码后的颜色转换，不替代 VAAPI HEVC 硬件解码；该路径不启动或调用
ffmpeg。

最终使用项目默认 zip、启动 wrapper 和保存的现场 GOP 验证结果为：

```text
ok: true
inputChunkCount: 5
outputFrameCounts: [5]
firstFrame: 1920x1536
decoderErrors: [null]
conversionErrors: []
video_decode: enabled
WebGL: ANGLE (Intel, Mesa Intel(R) UHD Graphics (CML GT2), OpenGL 4.6)
```

这次验收同时覆盖连续帧输出、`VideoDecoder.flush()`、ImageBitmap 转换和 WebGL 上传，
不再以 `isConfigSupported()`、`video_decode=enabled` 或单独创建 VA context 作为成功
标准。X11 DRI3 fallback 补丁仍保留，用于 DRI3 没有返回 DRM fd 的会话；其职责是
获得与 `LIBVA_DRM_DEVICE` 相同的 Intel render node，后续四个补丁负责输出图像处理链。
