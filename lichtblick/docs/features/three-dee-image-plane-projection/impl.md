# 图像平面投影实现

> 产品思考见 [README.md](README.md)。

## 输入、关联与输出契约

- 输入：Images 现有 ROS Image/CompressedImage、Foxglove RawImage/CompressedImage/CompressedVideo
  schema 订阅。仅订阅可见图像；视频保留有序完整解码队列，非视频沿用现有采样。
- 辅助输入：ALL_CAMERA_INFO_SCHEMAS，仅订阅可见图像配置选中的 cameraInfoTopic；TF 沿用
  Renderer 的坐标树订阅。SensorParams 经已有别名和转换器进入 CameraInfo/TF。
- 关联键：图像 topic 设置中的 cameraInfoTopic；内参重复消息按内容比较后复用模型。
- 标定：最新已交付快照，记录有效事件时间和 receiveTime；静态配置无最大年龄限制，
  receiveTime 晚于 currentTime 时不接受，seek/换源清空缓存并等待回填。
- 权威图像时间：解码完成、已显示纹理所对应图像的有效事件时间；TF 在该时刻同时查询
  camera 和 projection frame，不用最近收到但尚未解码的消息时间。
- 输出：原图像 topic 的纹理网格；无 synthetic marker topic，不新增图例颜色/语义或布局版本。
- 消息回调缓存输入并发起解码；标定关联、TF 查询、投影网格更新在 startFrame 中完成。

## 几何与接口

设置增加 renderMode（default / plane）、projectionFrame、projectionHeight（默认 0）、
projectionDistance（可选，有限且 ≥1 米）。默认模式继续用 distance/planarProjectionFactor。

每个像素通过相机模型得到单位射线 r，TF 得到相机在目标 frame 下的位置 o 和旋转 R：

```text
d = R r
t = (projectionHeight - o.z) / d.z
p_camera = t r
```

保留 t>0、有限、与平面不过度平行且满足可选距离限制的交点。三角形三个顶点都有效才绘制，
UV 继续使用原像素位置。网格保存在相机 frame；从图像时刻的相机 frame 经 Fixed frame 放到
当前 Display frame。模式为 plane 时强制使用图像时间定位，不沿用默认模式的 frame lock。
网格仅在相机模型、平面设置或相对 TF 改变时重算，纹理更新复用几何；材质深度偏移防止与
共面网格闪烁，并让共面的车道线/Marker 保持在图像前方。

## 故障和生命周期

- 未匹配/无效标定、未选择投影 frame、缺失 TF、无交点：隐藏旧输出，在 topic 设置提示原因。
- 空/错误图像沿用现有解码错误处理，不额外推断图像内容。
- 设置隐藏图像：沿用 topic 可见性及订阅规则；修改设置时读取当前 renderer.config。
- 回退到默认模式：恢复原几何生成和 frame lock，移除平面投影错误。
- seek/换源：释放 renderables 和 GPU 资源，清空标定、关联及已解码时间缓存；旧异步解码不得
  更新新 renderable。未来图像 receiveTime 不允许在早期回放帧显示。

## 验收

采用几何 POC、定向类型检查与脚本 smoke check，覆盖平面高度、相机旋转、地平线、背向射线、
距离裁剪、鱼眼、多 topic 回调顺序、缺失标定/TF、seek 清理和默认模式兼容。
浏览器验收仅在用户明确要求 CDP 时执行；不默认运行 Jest。

2026-10-10 验收记录：

- `node scripts/check-image-plane-projection.mjs` 通过。使用真实 Images、ImageRenderable、
  TransformTree 和针孔/Equidistant/Mei 模型，仅替换浏览器解码后端和控制解码完成顺序。
  检查地面高度/距离与有效顶点、输入顺序、已解码图像时间、几何复用、模式/标定/TF 设置变化、
  缺失及无效标定、未来数据保护、seek 清理、清理后迟到解码和监听器释放。
- 入口为 Images、中英文 threeDee 和全局 typings 的定向 `tsc --noEmit` 通过；
  suite-base 全包检查仍有 11 项既有测试/story 依赖缺失和隐式 any 报错，未修改这些文件。
- 修改源码 ESLint、`git diff --check`、feature 文档与用户文档断链检查通过。
- `yarn docs:build` 通过。未进行浏览器渲染/交互及实际 GPU 视频解码验收。

2026-10-13 发布版本确认为 `1.25.14`，发布说明见
[v1.25.14](../../user-guide/releases/v1.25.14.md)。
