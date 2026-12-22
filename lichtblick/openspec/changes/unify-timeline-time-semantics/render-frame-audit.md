# 渲染帧协调审计

日期：2026-08-31

`Renderer` 在单次渲染循环中取得一次 `currentTime`，并把同一值传给全部 `SceneExtension.startFrame()` 调用。`queueAnimationFrame()` 仅在没有待处理 RAF 时排队，因此突发消息合并到同一帧。3D 模式使用现有 `MIN_3D_FRAME_INTERVAL_MS` 节流，图像模式不节流；空闲时没有新的队列请求不会持续调度。

时间 seek 会通过 `setCurrentTime()` 的状态变化路径刷新 TF 和 renderable，即使 seek 目标与上一值相同也不依赖新的消息到达。该机制本 change 未改变；审计确认新的 `messageTime` 消费只影响 TF/业务窗口，不额外申请 RAF 或改变同帧 `currentTime` 的一致性。
