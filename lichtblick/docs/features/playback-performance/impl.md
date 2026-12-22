# 播放性能与内存峰值治理：实现细节

## 根因

本次使用用户提供的远程 MCAP 在 Chrome/CDP 中验证。浏览器响应头显示源文件约 `252,623,763` bytes。源码和运行时采样确认了多个互相叠加的成本：

1. `TollGates.#handleTollAccess` 对 `/perception/nn/tan` 的每条消息执行 `console.warn`，同时构造摘要对象。
2. `SmoothPolyline.buildGeometry()` 原先直接替换全部 `BufferAttribute` 和 index；Three.js 的 WebGL attribute 缓存不会因为替换 geometry attribute 自动删除旧 GPU Buffer。
3. `RenderableLineStrip` 的渐变路径每次更新都重新烘焙并替换 `DataTexture`，即使 stop 内容没有改变。
4. `IterablePlayer` 同时维护前台播放缓存、文件缓存和后台反序列化预加载缓存；后台缓存过大时会和反序列化临时对象叠加形成峰值。当前后台 deserialized-message cache 上限为 512 MiB。
5. Chrome CPU profile 还定位到 `normalizeMessageFrameIds.visit()` 和 `normalizeBytesInPlace()` 的递归对象遍历，以及 `RenderableModels.#updateModel()`、`RenderableTriangles.#updateTriangleMeshes()` 对材质 `needsUpdate` 的过度触发。
6. `RenderableMeshResource` 在替换 billboard 时先释放旧 `SpriteMaterial`。新 mesh 尚未参与渲染，Three.js 的 program 引用计数会短暂归零，导致相同 shader 在 10 秒内创建 52 次；`getProgramInfoLog` 累计约 701 ms，单次最高约 57 ms。
7. Stats 每帧重绘所有 canvas，包括当前不可见的 panel；信息浮层则在每个播放 tick 重新取 message path，并带动整块 `RendererOverlay` 的 React/MUI 更新。
8. 渐变折线将累计距离直接作为 stop offset 比较；线长轻微变化会销毁并新建 `256×1` DataTexture，即使归一化后的纹理没有视觉变化。车道点转换还会先复制全部点，再通过 `slice()` 二次分配后降采样。
9. 高频 Marker 会删除并重新创建相同图片资源。图片平面原先每次调用 `TextureLoader`，而 `RenderableMeshResource.dispose()` 又立即释放材质和纹理，使 `MeshBasicMaterial + USE_MAP` 的 program 引用计数周期性归零，反复触发 `getShaderInfoLog/getProgramInfoLog`。
10. `Label#setText()` 会在遇到新字符时同步重建共享的 `1024×1024` SDF 字体图集。一个 MarkerArray 含多个新中文字符时，原先每个文本 Marker 都可能各自重建并上传一次图集，造成 100–400 ms 长帧。
11. `RenderableTriangleList` 使用可增长不收缩的 `DynamicBufferGeometry`，但 Three.js 的通用 `computeVertexNormals()` / `computeBoundingSphere()` 按 BufferAttribute 历史容量扫描，不遵守当前 draw range。OCC 等多边形曾出现大顶点集后，后续小多边形仍反复扫描旧容量。
12. 非 production 页面为每个 Panel 启用 React Profiler 角标，并在每次提交时写入 `innerText`。`innerText` 会同步读取样式和触发布局；多面板高频更新时，调试信息本身会持续占用主线程。
13. 前车缓存的 debug 日志虽然名为状态变化日志，但 trailer 签名包含连续变化的角度，selection 签名包含每帧变化的 `nowNs`。开发构建会持续生成带调用栈的 console 记录，造成 JS heap 快速增长并增加主线程压力。
14. Marker 标准化对已完整的 protobuf/converter points 和 colors 仍逐元素复制；宽轨迹的 `SmoothPolyline` round join 又会为每个拐点生成两个三角扇。CDP allocation sampling 中，10 秒内 `normalizeMarker` 分配约 42.6 MiB，`buildGeometry` / `emitRoundJoin` 合计约 52.4 MiB。

## 修改

- 移除 `TollGates` 消息热路径日志和摘要构造。
- `SmoothPolyline` 在顶点数、attribute 尺寸和 index 类型一致时复用现有 BufferAttribute，并通过 `copyArray()` 标记更新；结构变化时先 `geometry.dispose()` 再安装新 attribute。
- `SmoothPolyline.setGradient()` 按最终 256 texel 的归一化 stop 位置比较；需要变化时复用原 DataTexture 和数据缓冲，只有最终 RGBA 字节变化才上传。
- `RenderableLineStrip` 在点位和颜色未变化时复用已有点数据与渐变状态，避免重复构造点 tuple、点位字符串和 gradient stop。
- `RenderableLineStrip` 将几何更新推迟到 renderer 的 `startFrame`，同一消息批次内只在一帧开始前 flush 一次；`SmoothPolyline` 的 round join/cap 改为按弧度自适应分段。
- 将 `IterablePlayer` 后台预加载缓存上限固定为 512 MiB，保留预加载能力但限制长期驻留对象。
- `normalizeMessageFrameIds` 和 `normalizeBytesInPlace` 使用直接数组/自有属性遍历，去掉递归路径上的临时 `Map`、`Object.values` 和 `Object.entries`。
- `RenderableModels` 以及 `RenderableTriangles` 仅在透明度或 vertex-color shader define 改变时设置 `material.needsUpdate`；颜色和 opacity 作为 uniform 更新。
- `RenderableMeshResource` 在资源切换开始时立即隐藏旧 mesh，先挂载新 mesh，再在该渲染帧结束后释放旧 mesh。这样既避免共享 shader program 的引用计数降为零，也防止 MarkerPool 把 fence plane 复用为 billboard 时短暂显示错误长宽比。
- 图片类型的 `RenderableMeshResource` 按规范化 URL 共享纹理 Promise 和最终 `Texture`，缓存最多保留 64 项并只淘汰无引用项；材质销毁前先解绑共享 map。被删除或替换的图片 mesh 延迟 1 秒批量释放，让相邻 Marker 生命周期保持 shader program 引用连续；`dispose()` 同时使尚未完成的异步加载失效。
- `MarkerPool` 获取 `MESH_RESOURCE` 时从同类型池尾部优先寻找 `mesh_resource` 完全相同的实例，找不到才按普通 LIFO 复用。这样 planning 的 `DELETEALL → ADD` 周期不会逐帧交换 fence plane 与 billboard icon，也就不会为稳定资源重复进入异步替换和隐藏窗口。
- `SmoothPolyline` 使用模块级同步 scratch arena 复用顶点、索引、方向和法线数组；BufferAttribute/index 改为按 2 的幂容量增长，拓扑在已有容量内变化时只更新有效数据和 draw range。`RenderableLineStrip` 可直接移交已经规范化的三维 tuple，EM 车道线使用 miter join，避免每个内点生成双 round fan。
- `Markers` 在处理 MarkerArray 和合成 Marker 批次前先合并所有 `TEXT_VIEW_FACING` 文本，一次性预热共享字体图集；之后逐个 `Label#setText()` 只做布局，不再按 Marker 重复重建 atlas。
- Stats 隐藏 panel 只更新 min/max；只有当前可见 panel 执行 canvas 绘制。
- 信息浮层将高频消息保存在 ref 中，最多每 100 ms 计算并提交一次显示值；`RendererOverlay` 使用稳定回调和 `memo` 隔离无关的播放状态更新。
- `normalizeMessageFrameIds` 只在对象实际含 camelCase alias 时执行映射，并跳过已处理 header 的二次递归。protobuf 解析器仅在 schema 确实包含 bytes 类型 frame-id 字段时执行兼容遍历。
- 障碍物 lead-state 调试记录在 debug level 关闭时立即返回，避免生产播放热路径上的状态比较。
- protobuf bytes frame-id 兼容处理按 schema 预先标记有效路径，只访问可能包含目标字段的分支；通用 frame-id 归一化对纯标量点/颜色数组采用单循环快速路径。
- 车道点转换在一次循环中完成数字转换和降采样，不再创建完整 points 副本和 `slice()` 中间数组。
- 时间/transform 驱动的最小渲染间隔从 66 ms 调整为 16 ms；重复请求仍由 `requestAnimationFrame` 合并。
- `RenderableLineStrip` 按 converter 写入的 `mesh_resource="dviz://line/ribbon"` 显式选择后端：匹配时使用 `SmoothPolyline`，未设置时使用原生 `THREE.Line`。`LINE_STRIP` 本身不使用 `mesh_resource`，选择标准 Marker 字段可确保提示穿透 schema 归一化。`makeWideLineStrip()` 负责生成宽度线；planning path、planning/NN/control trajectory、预测障碍物与领航车轨迹使用该入口。原生线保留逐点 RGB、透明、虚线和 EmLanes overlay 深度策略，但接受 WebGL 原生线通常固定为 1px、逐点 alpha 退化为统一 opacity 的限制，以去掉车道线、边界和 polygon 的 ribbon 三角化。
- `RenderableTriangleList` 不再调用 Three.js 的全容量法线/包围球计算；非索引 TRIANGLE_LIST 直接按当前三点一组写入面法线，并只遍历当前 marker points 计算包围球。动态 attribute 仍保留容量复用，但历史峰值不再进入每帧 CPU 成本。
- 开发环境的 Panel React Profiler 角标改用 `textContent`；计数和提交耗时展示保持不变，但不再为纯文本赋值强制执行样式/布局计算。
- 前车 debug 日志只按离散状态去重：trailer 仅在 valid 状态切换时记录，selection 仅在选中 ID、条目数或失败状态变化时记录；连续角度和播放时间仍显示在消息内容中，但不再触发逐帧日志。
- Marker points/colors 已完整时直接复用输入数组，只有缺失字段的原始 Marker 才逐元素规范化；动态 ribbon 使用带 miter-limit 的 miter join，在尖角处自动退化 bevel，避免宽轨迹逐点构建 round triangle fan。
- Stats 改为组件实例级资源；3D 和 Image renderer 分别统计 FPS、draw call 和显存对象，卸载时使用 `Element.remove()` 清理所属 DOM，不再共享模块级单例。
- ThreeDee renderer 关闭默认 framebuffer MSAA，并只对 3D 模式按最多 30 Hz 合并绘制请求；Image 模式不增加该限制，仍按解码帧到达速度呈现。

## CDP 验证

本轮改用 Chrome DevTools Protocol 的 V8 CPU profile 和 3D renderer Stats 验证，而不是把页面 `requestAnimationFrame` 当成 3D FPS。profile 的代表性热点包括：

- `visit@normalizeMessageFrameIds.ts`、`normalizeBytesInPlace@parseProtobufSchema.ts`：消息处理主线程开销；
- `buildGeometry@SmoothPolyline.ts`、`#flushGeometry@RenderableLineStrip.ts`：折线 CPU 三角化；
- `projectObject`、`WebGLRenderer.renderBufferDirect`：场景遍历和绘制；
- 首轮 shader 变体建立时的 `getProgramInfoLog → WebGLProgram → acquireProgram → getProgram → setProgram` 调用链；
- React commit 与 DOM mutation：当前布局同时打开 3D、CPU 图表和错误表格时，会额外争用主线程。

同一远程页面在重新启动的可见 Chrome 中保持自动播放和循环，console 错误为 0。最终直接读取 3D renderer Stats 连续采样 15 秒，结果为 `30, 34, 36, 34, 34, 35, 31, 33, 32, 31, 32, 31, 31, 33, 32 FPS`，范围 30–36 FPS，平均 32.6 FPS；同一窗口 Long Task 数为 0。WebGL clear pass 会包含一帧内的多次 clear，不能直接当作 renderer FPS。

shader program 的 10 秒采样由修复前创建 52 次、删除 44 次、`getProgramInfoLog` 约 701 ms，降为创建 1 次、删除 0 次、约 3 ms。渐变优化前 5 秒创建/删除纹理各 324 次、渐变上传 274 次；复用纹理后分别降至 58、51、117 次。剩余约 20 次/秒的图片纹理上传对应实际画面帧更新，未做跳帧处理。

在 2026-07-22 的实时 WebSocket Drive 布局复测中，修复前 8 秒内相同图片 Marker 触发 18 次 shader program 创建和 18 次删除，6 秒内重复设置图片源约 100 次；共享缓存热稳定后两个指标分别为 `0/0` 和 `0`。V8 profile 中 `SmoothPolyline.buildGeometry` 的 self samples 从 147 降至 33。继续排查个位数帧时发现 `createImageBitmap`、`texSubImage2D` 和 `LabelPool.#updateAtlasTexture` 同时出现在长帧热点；文本批量预热后，单个可见 Dviz 标签页在同一 Drive 数据段连续 12 秒页面帧率为 29.9 FPS，`p50=33.3 ms`、`p95=66.7 ms`，超过 100 ms 的帧由 11 次降至 2 次。开发模式下 React DevTools、protobuf 转换和 H265 解码仍会争用主线程。

2026-08-13 在同一实时 WebSocket Drive 布局、主 3D + H265 Image 下进一步复测：旧 Stats
跨 renderer 累加时显示 53–67 FPS，但页面 RAF 只有约 20–22 FPS。目标 Chrome 的
1308×881 主画布启用了 4× MSAA，每帧约处理 460 万个采样点。关闭 framebuffer MSAA、
合并 3D 绘制请求并隔离 Stats 后，最终 6 秒页面 RAF 为 36.8 FPS，`p50=16.7 ms`、
`p95=50 ms`，长任务从 6–10 秒窗口内 14–20 次降至 1 次。按 canvas 坐标区分后的独立
角标显示主 3D renderer 约 21–23 FPS、Image renderer 约 30–37 FPS；前者与现场核心 Topic
约 20 Hz 的更新频率接近，后者包含同一已解码画面的重复绘制，不等于 H265 解码帧率，
H265 解码输出仍约 15 FPS。

冷启动加载和首次 shader 建立期间仍会短暂低帧，复杂场景也不能保证锁定 60 FPS。截图确认 3D、曲线、表格和播放控件正常渲染；本次结果针对该数据和布局，不应外推为所有场景的固定帧率。

## 维护要点

- 任何新增高频消息 handler 不应直接调用 `console.*`，调试信息应采样或走受控 logger。
- 调整 512 MiB 后应继续观察浏览器进程总内存，而不能只看后台预加载缓存；前台缓冲和远程文件缓存仍是独立预算。
- 修改 `SmoothPolyline` 的 geometry attribute 时必须保持 dispose/reuse 规则；不能仅调用 `setAttribute()` 覆盖旧对象。
- 新增必须保留宽度或渐变语义的线时必须使用 `makeWideLineStrip()`，或在手工构造 Marker 时设置 `mesh_resource: RIBBON_LINE_MESH_RESOURCE`；否则会按轻量原生线渲染。不要再依赖 namespace 推断。`MarkerPool` 会跨 namespace 复用实例，因此后端判断必须保留在 `update()` 路径。
- 修改渐变 stop 结构后要同步更新 `gradientsEqual()` 的比较字段。
- 替换动态 mesh 时不要在新材质首次渲染前释放最后一个同 shader 材质；否则会重新触发 Three.js program 编译。
- MarkerPool 复用 `RenderableMeshResource` 时，异步加载期间不能继续显示旧 child mesh；旧资源可能与新 marker 的形状、位置和缩放语义完全不同。
- 图片纹理缓存只能淘汰 `referenceCount === 0` 的条目；共享材质销毁前必须先把 `map` 置空，否则通用 dispose 会提前释放仍在使用的纹理。
- `SmoothPolyline` 的 geometry scratch 是模块级同步复用区，`buildGeometry()` 不得改成可重入或异步流程；draw range 必须继续使用实际 index 数量而不是 Buffer 容量。
- 动态几何调用 Three.js `computeVertexNormals()`、`computeBoundingBox()` 或 `computeBoundingSphere()` 前必须确认 attribute count 等于当前有效数据量；`setDrawRange()` 不会限制这些通用计算。
- 新增批量文本 Marker 入口时应先调用一次字体图集预热；不要在循环外缺少预热的情况下逐个调用 `Label#setText()`，否则首次出现多种 Unicode 字符时会重复生成整张 SDF atlas。
- 信息浮层刷新间隔是显示时效与主线程成本的取舍；新增字段不应绕过 100 ms 合并更新重新绑定到每个播放 tick。
- 如果调整缓存上限，需要同时观察前台缓冲、文件缓存、预加载消息和 `performance.memory`，避免只看单一 cache 数字。

## 远程 ebag 的读取预算（2026-10-09）

远程 ebag 的首帧等待门槛为 100ms，前台 read-ahead 目标恢复为 10 秒；暂停也继续填充，首帧或初始 URL seek 回填完成后启动 BlockLoader（512MiB 上限）。默认历史查询不裁剪。消息迭代的缓冲提示经 CachingIterableSource 传递，Worker 为首帧批次预留 17ms；首帧之后按物理相邻候选块合并最多 8MiB / 256 块。详情见 [ebag 缓存调度](../ebag-local/impl-buffering.md)。
