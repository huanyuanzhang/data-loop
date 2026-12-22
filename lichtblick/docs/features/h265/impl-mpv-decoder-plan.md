# MPV/FFmpeg H.265 解码适配器 — 早期方案草案

> 当前仓库已落地的 Linux Electron 方案见 [impl-linux-hevc.md](./impl-linux-hevc.md)。本文件保留为早期设计草案。

## 背景

Electron 39 (Chromium 142) 在 Linux 上无法播放 H.265：
- libffmpeg.so 不带 `ff_hevc_decoder`（开源 Chromium 裁掉了）
- 无 GPU 进程，VAAPI 硬件解码不可用
- castlabs/electron 也不包含 HEVC

系统已有 ffmpeg 6.1.1，支持 HEVC 软解。本方案绕开 Chromium 解码管线，用外部 ffmpeg 进程做解码。

## 架构

```
┌─────────────────────────────────────────────────┐
│  ImageRenderable                                 │
│  decodeCompressedVideoToBitmap()                 │
│    │                                              │
│    ├─ H.264 → VideoPlayer (WebCodecs)            │
│    │             → VideoFrame → ImageBitmap       │
│    │                                              │
│    ├─ H.265 + browser → VideoPlayer (WebCodecs)  │
│    │                      → VideoFrame            │
│    │                                              │
│    └─ H.265 + electron → FfmpegDecoder ──────────┐
│                           (子进程 ffmpeg)         │
│                           → raw RGBA              │
│                           → ImageBitmap           │
│                                                   │
│  ┌──────────────────┐                            │
│  │  FfmpegDecoder    │                            │
│  │                   │                            │
│  │  stdin: H.265帧   │                            │
│  │  stdout: raw RGBA │                            │
│  │  持久化子进程      │                            │
│  └──────────────────┘                            │
└─────────────────────────────────────────────────┘
```

## 核心模块

### 1. `FfmpegDecoder` — 持久化 ffmpeg 子进程 (`packages/den/video/ffmpeg/`)

新建文件：
- `FfmpegDecoder.ts` — 主类
- `index.ts` — 导出

**接口设计**：

```ts
class FfmpegDecoder {
  // 启动 ffmpeg 子进程，配置为从 stdin 读 HEVC Annex B 数据，
  // 从 stdout 输出原始 RGBA
  async init(config: { codedWidth: number; codedHeight: number }): Promise<void>

  // 发送一帧 H.265 数据给 ffmpeg，返回解码后的 RGBA 像素
  async decode(data: Uint8Array, keyframe: boolean): Promise<Uint8Array | undefined>

  // 检查 ffmpeg 是否可用
  static IsSupported(): boolean

  // 关闭解码器
  close(): void
}
```

**ffmpeg 子进程命令**：

```bash
ffmpeg \
  -f hevc -i pipe:0 \
  -f rawvideo -pix_fmt rgba -s WxH \
  pipe:1
```

**数据流**：
1. 主进程往 ffmpeg stdin 写入 H.265 Annex B 数据（NAL unit 序列）
2. 主进程往 stdin 写入 `end` 标记（special NAL marker）
3. ffmpeg 解码后往 stdout 输出 `W * H * 4` 字节 RGBA raw data
4. 主进程读取固定大小的 RGBA 数据

**帧同步**：由于 ffmpeg 是持续流式解码，需要解决"发送一帧 → 读回一帧"的同步问题：

- 方案：每发送一帧后，读取固定 `W×H×4` 字节输出
- ffmpeg 可能 buffering 导致输出延迟（B-frames 重排）
- 简化处理：每个 EncodedVideoChunk 解码后读一帧，如果 ffmpeg 还没输出就等待

### 2. 集成点修改

**`decodeImage.ts`**：

```ts
// 新增 FfmpegDecoder 路径
async function decodeH265FrameToBitmap(
  frameMsg: CompressedVideo,
  decoder: FfmpegDecoder,
): Promise<ImageBitmap> {
  const rawRGBA = await decoder.decode(frameMsg.data, isVideoKeyframe(frameMsg));
  if (rawRGBA) {
    const { codedWidth, codedHeight } = decoder.config();
    const imageData = new ImageData(
      new Uint8ClampedArray(rawRGBA),
      codedWidth,
      codedHeight,
    );
    return await createImageBitmap(imageData);
  }
  return emptyVideoFrame();
}
```

**`ImageRenderable.ts`**：

```ts
// 为 H.265 单独维护 FfmpegDecoder
private ffmpegDecoder: FfmpegDecoder | undefined;

// 在首次 H.265 帧到达时初始化
if (format === "h265" && !VideoPlayer.IsSupported()) {
  if (!this.ffmpegDecoder) {
    this.ffmpegDecoder = new FfmpegDecoder();
    await this.ffmpegDecoder.init(config);
  }
}
```

### 3. Electron 环境检测

```ts
// 仅在 Electron 且 H.265 不可用时使用 ffmpeg 解码
function isElectron(): boolean {
  return typeof process !== "undefined" 
    && process.versions?.electron != undefined;
}

function needFfmpegFallback(codec: string): boolean {
  return codec === "h265" && isElectron() && !hasWebCodecsHEVC();
}
```

## 关键风险与对策

| 风险 | 对策 |
|------|------|
| ffmpeg 子进程 B-frame 重排导致输出延迟 | 第一个 MVP 不支持 B-frame 流，只处理 IDR 关键帧 |
| 子进程 buffer 阻塞导致死锁 | stdin/stdout 设 non-blocking，加超时 |
| 进程频繁重启带来 latency | 保持 ffmpeg 进程常驻，仅 reset 时 restart |
| WebWorker 中无法运行子进程 | FfmpegDecoder 只在 main thread 实例化，通过 Comlink/message 与 worker 通信 |
| ffmpeg 大帧解码慢 | 异步解码，返回 Promise，不阻塞 UI 线程 |

## 实现步骤

### Phase 1：核心解码器
1. [ ] 创建 `FfmpegDecoder.ts` — 启动/管理 ffmpeg 子进程
2. [ ] 实现 `init()` — 配置编解码参数，启动 ffmpeg
3. [ ] 实现 `decode()` — stdin 发送帧 → stdout 读回 RGBA
4. [ ] 实现 `close()` — 关闭子进程
5. [ ] 单元测试：用已知 H.265 Annex B 数据测试解码

### Phase 2：集成
6. [ ] 修改 `decodeImage.ts` — 添加 ffmpeg 解码路径
7. [ ] 修改 `ImageRenderable.ts` — H.265 + Electron 时使用 FfmpegDecoder
8. [ ] 正确处理首次 keyframe 等待逻辑

### Phase 3：颜色空间与渲染
9. [ ] RGBA → ImageBitmap → Three.js texture 管线对接
10. [ ] 处理色彩空间转换（如 YUV→RGB 由 ffmpeg 完成）

### Phase 4：稳定化
11. [ ] 错误处理：子进程异常退出自动重启
12. [ ] 超时处理：解码超时返回空帧
13. [ ] 内存管理：及时 close VideoFrame/ImageBitmap

## 不做什么

- 不处理音频解码
- 不支持 B-frame reordering（MVP 阶段降级为输出可能乱序）
- 不替换 VideoPlayer（H.264 仍走 WebCodecs）
- 不做 GPU 硬解加速

## 文件清单

| 文件 | 操作 | 说明 |
|------|------|------|
| `packages/den/video/ffmpeg/FfmpegDecoder.ts` | 新建 | ffmpeg 子进程解码器 |
| `packages/den/video/ffmpeg/index.ts` | 新建 | 导出 |
| `packages/den/video/index.ts` | 修改 | 导出 ffmpeg 模块 |
| `packages/suite-base/.../decodeImage.ts` | 修改 | 添加 H.265 ffmpeg 解码路径 |
| `packages/suite-base/.../ImageRenderable.ts` | 修改 | 集成 FfmpegDecoder |
