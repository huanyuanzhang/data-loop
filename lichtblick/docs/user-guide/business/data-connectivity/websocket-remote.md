---
title: WebSocket 远程数据源
feature_id: data-socket
order: 2
source_paths:
  - packages/suite-base/src/players/FoxgloveWebSocketPlayer/
  - packages/ws-protocol/src/
ai:
  capabilities:
    - data-source.connect
    - data-source.status
    - topic.list
---

# WebSocket 远程数据源

![打开实时连接的数据源入口](../../images/data-source-dialog.png)

## 功能是什么

通过 **Foxglove WebSocket 协议**（`foxglove.sdk.v1`）连接车端 Bridge、自研数据服务或任何兼容服务端，实时接收 topic 通道、消息与状态：这是"连一辆活车/活服务"的主通道。协议细节与自研扩展（服务调用、原始 JSON 命令透传等）在同一套 ws-protocol 包里维护。

## 入口与按钮位置

1. 「文件 → 打开连接…」（⌘/Ctrl+Shift+O）→ 选 **Foxglove WebSocket**。
2. 填服务端地址，如 `ws://<车端IP>:8765`，点连接。
3. 连接状态在底部播放条左侧与 AppBar 有指示；断开后自动按指数退避重连。

## 展示逻辑与"为什么看不到"排查

1. **连不上**：
   - 地址/端口错、车端 Bridge 未启动；
   - **HTTPS 页面连 `ws://`** 会被浏览器按混合内容拦截——云端页面必须用 `wss://`，或改用 HTTP 部署/桌面端；
   - 公司网络代理拦截 WS 升级请求。
2. **连上了没有 topic**：服务端还没 `addChannel`；或 topic 是服务端后发通道，重新进入连接对话框刷新。
3. **画面卡顿/延迟大**：大 topic（点云、视频）走 WebSocket 带宽敏感，先在设置里关掉不必要图层；持续卡参考[播放性能](../playback-and-timeline/playback-performance)。
4. **断流后图层消失**：实时数据超 1s 未更新被过期隐藏，属预期，见 [Topic 过期隐藏](../3d-visualization/common/topic-staleness)。
5. **消息时间跳变**：实时消息时间归一策略见[时间轴](../playback-and-timeline/timeline)。

## 技术备注

- 协议实现：`packages/ws-protocol`（FoxgloveServer/FoxgloveClient/parse/types）；播放端 `FoxgloveWebSocketPlayer`（socket 在 Web Worker 内，主线程只收反序列化结果）。
- 数据采集调试面板的命令即复用这条 WS 通道下发，见[数据采集调试面板](../panels/data-collection-debug)。
- 兼容服务端开发请参考 `packages/ws-protocol` 中的协议实现和类型定义。
- 功能文档：`docs/features/data-socket/`（协议扩展细节见 impl-websocket-protocol.md）
