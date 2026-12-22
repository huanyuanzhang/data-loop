---
status: done
owner: dw
source_paths:
  - packages/suite-base/src/components/Panel.tsx
  - packages/suite-base/src/players/IterablePlayer/IterablePlayer.ts
  - packages/suite-base/src/messageConverters/laneAndPathConverters.ts
  - packages/suite-base/src/messageConverters/obstacleConverters.ts
  - packages/suite-base/src/messageConverters/markerHelpers.ts
  - packages/suite-base/src/panels/ThreeDeeRender/ThreeDeeRender.tsx
  - packages/suite-base/src/panels/ThreeDeeRender/RendererOverlay.tsx
  - packages/suite-base/src/panels/ThreeDeeRender/Stats.tsx
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/Markers.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/TollGates.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/markers/RenderableLineStrip.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/markers/RenderableTriangleList.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/markers/MarkerPool.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/Markers.ts
  - packages/suite-base/src/panels/ThreeDeeRender/ros.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/markers/RenderableMeshResource.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/primitives/RenderableModels.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/primitives/RenderableTriangles.ts
  - packages/suite-base/src/players/normalizeMessageFrameIds.ts
  - packages/mcap-support/src/parseProtobufSchema.ts
  - packages/threepro/src/SmoothPolyline.ts
last_updated: 2026-08-20
---

# 播放性能与内存峰值治理

> 用户帮助文档：[playback-performance 使用说明](../../user-guide/playback-and-timeline/playback-performance.md)

> 产品思考见 [design.md](./design.md)，技术实现见 [impl.md](./impl.md)

## 架构概览

```text
Remote MCAP
   ├─ RemoteFileReadable / CachedFilelike
   ├─ BufferedIterableSource ── 前台播放缓冲
   └─ BlockLoader ── 后台反序列化预加载（有上限）
          │
          ▼
     IterablePlayer / MessagePipeline
          │
          ▼
     ThreeDeeRender
          ├─ 高频消息处理与 10 Hz 信息层刷新
          ├─ MeshResource 替换后延迟释放材质
          ├─ 图片 Marker 共享有界纹理缓存
          ├─ 文本 Marker 批量预热共享 SDF 字体图集
          ├─ 3D 30 Hz 帧预算 + 无 framebuffer MSAA
          ├─ 每个 renderer 独立 Stats，仅绘制当前可见 canvas
          └─ LINE_STRIP
              ├─ mesh_resource="dviz://line/ribbon" → SmoothPolyline
              └─ 其他线 → THREE.Line
```

## 设计决策

| 决策         | 选择                                                                 | 原因                                                      |
| ------------ | -------------------------------------------------------------------- | --------------------------------------------------------- |
| 高频日志     | 删除消息处理热路径上的 `console.warn`                                | 控制台格式化和 DevTools 记录会同步放大每条消息的成本      |
| 折线 Buffer  | BufferAttribute 按容量增长并复用，共享 CPU 构建 scratch arena        | 避免高频更新反复分配 TypedArray 和积累旧 WebGL Buffer     |
| 渐变纹理     | 按归一化 texel 比较并原地更新 DataTexture                            | 避免线长变化导致无效上传和 GPU 纹理反复创建/销毁          |
| 点数据更新   | 点位和颜色未变化时复用现有数据                                       | 减少高频 marker 消息的 tuple、字符串和 gradient stop 分配 |
| 后台预加载   | 上限为 512 MiB                                                       | 限制反序列化对象长期驻留，降低大 MCAP 播放后的内存峰值    |
| 材质更新     | 只在 shader 变体变化时设置 `needsUpdate`                             | 颜色、透明度等 uniform 更新不应触发重复 program 检查      |
| 材质释放     | 立即隐藏旧 mesh，新 mesh 首帧后再释放                                | 防止池复用闪错图，同时保持 shader program 引用            |
| 图片资源     | 最多缓存 64 张共享纹理，短生命周期 mesh 延迟 1 秒释放                | 避免同一 PNG/SVG 每帧解码、上传并重新链接相同 shader      |
| Mesh 对象池  | `MESH_RESOURCE` 优先匹配相同资源 URL，再回退到普通类型池复用         | 避免 DELETEALL 后 fence 与 icon 互换实例并异步闪烁        |
| 文本图集     | 每批 MarkerArray 合并新字符后只预热一次共享 SDF atlas                | 避免多个新字逐个重建、上传 1024×1024 字体纹理             |
| 归一化遍历   | 原地遍历数组和自有属性，避免中间 Map/Object.values 分配              | 降低播放期间消息反序列化和帧 ID 归一化的主线程成本        |
| 信息浮层     | 高频消息只更新引用，最多每 100 ms 刷新显示                           | 避免播放 tick 触发整块 React/MUI overlay 重渲染           |
| Stats 绘制   | 每个 renderer 独立计数，隐藏 panel 只维护 min/max                    | 避免 3D 与 Image 帧数叠加虚报，并去掉不可见 canvas 重绘   |
| 时间驱动帧   | 最小间隔从 66 ms 调整为 16 ms                                        | 移除 transform/时间插值路径约 15 Hz 的人为上限            |
| 3D 帧调度    | 3D scene 按最多 30 Hz 合并绘制请求，Image 不额外限帧                 | 给消息、React 和视频解码保留主线程预算，减少连续长帧      |
| Framebuffer  | 关闭默认 4× MSAA                                                     | 大画布持续播放时减少 GPU 像素采样与视频纹理合成竞争       |
| 折线后端     | converter 显式标记宽度线使用 `SmoothPolyline`，其余使用 `THREE.Line` | 保留 path/轨迹宽度并降低普通线的 CPU 三角化成本           |
| 三角形边界   | 仅按当前 draw range 计算 TRIANGLE_LIST 法线和包围球                  | 避免动态缓冲历史最大容量放大每帧 CPU 扫描                 |
| 开发性能角标 | React Profiler 角标使用 `textContent` 更新                           | 避免每个 Panel 提交时由 `innerText` 强制布局              |
| 高频 Marker  | 完整 points/colors 复用输入数组；ribbon 使用 miter/bevel join        | 降低逐点规范化复制和 round triangle fan 分配              |
| 状态调试日志 | 前车日志只按离散状态迁移输出                                         | 避免连续角度/时间生成带调用栈的逐帧 console 记录          |
| 功能取舍     | 保留预加载能力                                                       | 不牺牲 Plot 等依赖全量预加载的面板                        |

## 子文档

| 文档                     | 内容                             |
| ------------------------ | -------------------------------- |
| [design.md](./design.md) | 问题范围、取舍与局限             |
| [impl.md](./impl.md)     | 根因、数据流、验证结果与维护要点 |
