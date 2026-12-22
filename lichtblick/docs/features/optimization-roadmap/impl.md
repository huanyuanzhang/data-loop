> 产品思考见 [design.md](./design.md) · 返回 [README.md](./README.md)

# 实现

## 评估边界

本文档基于公开信息整理，不代表当前 fork 已逐项复现。  
引用依据主要来自：

- Lichtblick 仓库 discussions / PR / issues
- Foxglove 公开背景信息
- 仓库首页与公开 release / PR 活跃度

在真正立项前，仍应对每一类问题做本地 profiling 和最小复现。

## 优先级总览

| 优先级 | 方向                                | 预期收益                               | 主要入口                                                                                |
| ------ | ----------------------------------- | -------------------------------------- | --------------------------------------------------------------------------------------- |
| P0     | 播放管线 / 缓存 / preload           | 降低全局 buffering、seek 卡顿、长任务  | `players/{IterablePlayer,FoxgloveWebSocketPlayer,RosbridgePlayer,Ros1Player}`           |
| P0     | 3D 渲染调度                         | 降低 CPU/GPU 空转和高频重渲染          | `panels/ThreeDeeRender/`                                                                |
| P1     | User Script Worker 模型             | 降低 RPC、序列化和 seek 后内存泄漏风险 | `players/UserScriptPlayer/`                                                             |
| P1     | Raw Messages / Virtual Raw Messages | 提升大消息体可读性与稳定性             | `panels/RawMessages/`, `panels/RawMessagesVirtual/`                                     |
| P2     | 构建系统与 dev server               | 提升开发体验和 CI 时长                 | `suite-web/src/webpackConfigs.ts`, `web/webpack.config.ts`, `desktop/webpack.config.ts` |
| P2     | 嵌入式 / 白标化能力                 | 提升平台化和二开能力                   | 相关 issue 对应模块                                                                     |

## P0. 播放管线 / 缓存 / preload

### 公开信号

- Discussion [#1017](https://github.com/lichtblick-suite/lichtblick/discussions/1017) 直接把缓存清空、主线程反序列化、block preload 复杂度列为高优先级问题。
- PR [#1012](https://github.com/lichtblick-suite/lichtblick/pull/1012) 的说明也把 “topic 变化导致大缓存被整体丢弃” 列为用户可感知的关键瓶颈。

### 应先验证的点

1. 增减 topic / panel 时，是否仍会触发大范围缓存失效。
2. seek / scrub 时，是否会触发全量 backfill 和明显主线程长任务。
3. block preload 后段是否明显变慢，出现近似 `O(n²)` 的加载曲线。

### 建议拆解

1. 先做缓存保留策略验证。
2. 再看 block loader 的数据结构与比较逻辑。
3. 最后把重型反序列化和 preload 拆离 UI 主线程。

## P0. 3D 渲染调度

### 公开信号

- Discussion [#1017](https://github.com/lichtblick-suite/lichtblick/discussions/1017) 指出 3D panel 存在 `useEffect` 触发 WebGL draw、无保护 `setState` 等高频渲染问题。
- PR [#1012](https://github.com/lichtblick-suite/lichtblick/pull/1012) 给出的修复方向是 `requestAnimationFrame` 调度和减少 pipeline tick 上的 React commit。

### 应先验证的点

1. 静态场景下，hover toolbar / sidebar 是否也会触发 draw。
2. topic 数增加时，React commit 次数是否近似随 pipeline tick 放大。
3. 摄像机交互迟滞是 GPU 瓶颈还是 React 状态扩散引起。

### 建议拆解

1. 收敛 `requestRender` 入口，统一改为 RAF 合并。
2. 审查 render callback 内所有 `setState`，只保留真正需要驱动 React 视图的状态。
3. 把高频 frame 数据尽量放在 ref / renderer 内部状态，而不是 React context 扩散。

### 2026-07-02 本地 profiling 记录

- 使用 CDP 在 `localhost:8080` 对 `towing.mcap` 播放过程录制 trace，结果显示页面卡顿主要来自主线程渲染延迟，而不是网络或单次点击处理。
- `HoverTooltip` 在 render 期同步读取 `getBoundingClientRect()` / `offsetWidth` / `offsetHeight`，会和 MUI `Tabs` / `Autocomplete` 的布局计算叠加，形成明显的 forced reflow。
- `RendererOverlay` 在 `hoverMoved` 上逐次 `setState`，会把鼠标移动直接放大成 React 高频重渲染。
- `ThreeDeeRender` 播放刷新和 `Renderer` 的 hover / selection 刷新原先都存在直接同步调用 `animationFrame()` 的路径；本地修复方向是统一改为 `queueAnimationFrame()`，把 draw 合并到浏览器帧边界。
- 额外 trace 显示 `FireAnimationFrame` 的长任务主要落在 `Renderer.animationFrame()`，而且“只有 `currentTime` 推进、没有新消息”的场景也会持续请求重绘；本地修复方向是保留 seek/消息驱动重绘，但对纯时间驱动重绘做限频，避免播放时把主线程持续打满。
- 已落地且保留的改动：`ThreeDeeRender` 对“只有 `currentTime` 推进、没有新消息”的额外重绘做了限频；seek 和消息驱动重绘保持原行为。
- 已尝试但回退的改动：把 `currentTime` / `currentFrame` / preload 处理前移到 `context.onRender` 同步路径，虽然减少了 React state 传递，但会引入明显卡顿，当前不作为继续优化方向。

## P1. User Script Worker 模型

### 公开信号

- Discussion [#1017](https://github.com/lichtblick-suite/lichtblick/discussions/1017) 提到：
  - 每条消息一次 worker RPC
  - seek 后旧 worker port 未清理
  - Transferable 没在调用侧用起来
- PR [#1012](https://github.com/lichtblick-suite/lichtblick/pull/1012) 也把 block 级并发处理列为关键收益项。

### 应先验证的点

1. 大包 + 多脚本时，CPU 时间是否主要花在 RPC/clone 而不是脚本逻辑本身。
2. 连续 seek 后，SharedWorker 端口和内存是否持续增长。
3. 图像 / 点云 topic 是否明显受 structured clone 成本拖累。

### 建议拆解

1. 先做批处理和并行化。
2. 再补 Transferable 路径，优先覆盖大 buffer。
3. 最后清理 seek 生命周期中的旧 worker / 旧 port。

## P1. Raw Messages / Virtual Raw Messages

### 公开信号

- Open issue 列表仍能看到 Raw Messages 相关显示问题，例如 [#927](https://github.com/lichtblick-suite/lichtblick/issues/927) 的 typed array / covariance 展示缺陷。
- PR [#998](https://github.com/lichtblick-suite/lichtblick/pull/998) 说明 Raw Messages 修复不仅要覆盖普通树，还要覆盖虚拟化版本；review 中还特别指出 typed array 转换若不缓存，会带来高分配成本。

### 应先验证的点

1. 大消息体默认是否仍容易把非虚拟化树打爆。
2. typed array 在两套实现中的行为是否一致。
3. “expand all” 和 hover action 在虚拟化路径下是否还有行为差异。

### 建议拆解

1. 明确默认推荐虚拟化版本。
2. 把 typed array 归一化逻辑提成共享 helper，并带缓存。
3. 对两套 Raw Messages 建一组行为对齐清单，减少后续双份修 bug。

## P2. 构建系统 / 开发体验

### 公开信号

- Discussion [#854](https://github.com/lichtblick-suite/lichtblick/discussions/854) 提出将构建系统从 webpack 迁移到 rspack，并给出外部 fork 的量化收益：
  - `yarn web:serve` 从 `20s+` 降到 `2-3s`
  - 总体 build 时间下降约 `25%`

### 风险判断

这类改动收益高，但它横跨：

- Web
- Desktop
- Storybook
- loader / plugin 兼容性
- Electron 打包链路

因此它更适合作为单独项目立项，而不是夹带在性能修 bug 里一起做。

### 低风险先行项（已交付）

在迁移打包器之前，已先完成不改变工具链的产物体积收敛：关闭生产 source map、开启
`splitChunks: { chunks: "all" }`、为无副作用 workspace 包声明 `sideEffects`。
实测 web 生产产物从 181 MB / 419 文件降到 45 MB / 227 文件。详见
[build-bundle-optimization](../build-bundle-optimization/README.md)。

### 建议拆解

1. 先做 Web 端最小 POC。
2. 再验证 Desktop renderer / preload / main 的兼容性。
3. 最后迁移 CI、storybook 和打包。

## P2. 嵌入式 / 白标化能力

### 公开信号

当前公开 issue 里还能看到若干平台化诉求：

- `postMessage` 驱动的时间轴同步 [#1048](https://github.com/lichtblick-suite/lichtblick/issues/1048)
- 可配置白标 / 主题层 [#1046](https://github.com/lichtblick-suite/lichtblick/issues/1046)
- 运行时附加额外数据源 [#1045](https://github.com/lichtblick-suite/lichtblick/issues/1045)

### 判断

如果目标是“更好用的单机诊断工具”，这些优先级低于性能主线。  
如果目标是“企业内部可嵌入的机器人可视化底座”，这些能力优先级会显著上升。

## 建议排期

### 第一阶段

- 播放管线缓存失效
- block preload / seek 卡顿
- 3D 面板高频 React commit

已落地的局部修复：3D legacy 信息覆盖层改为 partial subscription，在前向播放时逐条维护状态，不再通过 `allFrames` 持有整段原始消息；`BlockLoader` 在 full-preload topic 取消后立即清理对应 block 数据并发布缓存进度。该路径同时覆盖通过 `IterablePlayer` 接入的 MCAP 和 ebag。全局 preload 上限及其他面板的 full-preload 语义保持不变。

### 后台标签页内存保护（2026-09-28）

本地用 `alg_E2521_2221_pavaro_record_20260917100609_20260917100809.ebag` 验证时，Chrome 后台标签页的 `setTimeout` / `requestAnimationFrame` 会降频到约 1 秒级。此时播放仍在推进，而渲染确认、WebSocket 发帧和 3D 消费速度下降，原实现会让缓存逐步积压；Rosbridge 的解析队列此前没有硬上限。

- `IterablePlayer` 监听 `visibilitychange`。页面隐藏时暂停并清空 `BlockLoader` 的反序列化 full-preload 缓存，但不暂停用户主动播放；页面恢复可见后按原订阅重新预加载。
- Foxglove WebSocket、Rosbridge 和 ROS 1 socket 在页面隐藏时将待发解析队列限制为 64MB，并从旧消息开始淘汰到 80% 水位。前台仍沿用原有 Foxglove 400MB 上限，其余两个实时入口只在后台启用该保护。
- 该策略只影响不可见期间无法及时呈现的中间消息；恢复前台后会继续消费最新队列。实时数据在后台可能丢失部分中间帧，这是防止浏览器进程被大对象队列拖垮的明确取舍。
- 文件播放的 300MB serialized read-ahead buffer、前台播放和 seek 语义没有改动；后台恢复时 full-preload 需要重新建立，因此首次回到前台可能有短暂加载成本。

### 第二阶段

- User Script batching / Transferable / 生命周期清理
- Raw Messages 虚拟化默认化与 typed array 路径统一

### 第三阶段

- rspack POC
- 嵌入式 API、白标能力、第二数据源注入

## 公开依据

- Lichtblick 仓库首页：<https://github.com/lichtblick-suite/lichtblick>
- Performance analysis discussion [#1017](https://github.com/lichtblick-suite/lichtblick/discussions/1017)
- Performance PR [#1012](https://github.com/lichtblick-suite/lichtblick/pull/1012)
- Typed array / Raw Messages PR [#998](https://github.com/lichtblick-suite/lichtblick/pull/998)
- Rspack proposal discussion [#854](https://github.com/lichtblick-suite/lichtblick/discussions/854)
- Foxglove open-source 背景：<https://foxglove.dev/blog/foxglove-vs-foxglove-studio-two-years-on>
