---
status: done
owner: team
source_paths:
  - packages/ws-protocol/src/FoxgloveServer.ts
  - packages/ws-protocol/src/FoxgloveClient.ts
  - packages/ws-protocol/src/types.ts
  - packages/ws-protocol/src/parse.ts
  - packages/ws-protocol/src/index.ts
  - packages/suite-base/src/players/FoxgloveWebSocketPlayer/index.ts
  - packages/suite-base/src/players/normalizeMessageTimestamps.ts
  - packages/suite-base/src/players/FoxgloveWebSocketPlayer/WorkerSocketAdapter.ts
  - packages/suite-base/src/players/FoxgloveWebSocketPlayer/worker.ts
  - packages/suite-base/src/dataSources/FoxgloveWebSocketDataSourceFactory.ts
  - e2e/fixtures/launch-websocket.ts
last_updated: 2026-09-04
---

# Data Socket — WebSocket 远程数据源

> 用户帮助文档：[data-socket 使用说明](../../user-guide/data-connectivity/websocket-remote.md)

> 产品思考见 [design.md](./design.md)
> 协议实现细节见 [impl-websocket-protocol.md](./impl-websocket-protocol.md)

## 架构图

```
外部 WS 数据源                            Lichtblick 客户端
 ┌──────────────────┐                    ┌──────────────────────────────────────┐
 │                  │   WebSocket        │  ┌──────────┐  ┌──────────────────┐  │
 │  FoxgloveServer  │◄──────────────────►│  │Web Worker│  │FoxgloveWebSocket │  │
 │  (ws://host:port)│   foxglove.sdk.v1  │  │socket.ts │  │Player            │  │
 │                  │                    │  └────┬─────┘  └────────┬─────────┘  │
 │  addChannel()    │                    │       │ WorkerSocket     │            │
 │  sendMessage()   │                    │       │ Adapter          │ PlayerState │
 │  broadcastTime() │                    │  ┌────▼─────┐  ┌────────▼─────────┐  │
 │  addService()    │                    │  │Foxglove  │  │ Channel解析       │  │
 └──────────────────┘                    │  │Client    │  │ deserialize()     │  │
                                         │  └──────────┘  └──────────────────┘  │
                                         └──────────────────────────────────────┘
```

## 设计决策

| 决策 | 选择 | 理由 |
|------|------|------|
| 通信协议 | WebSocket + 子协议 `foxglove.sdk.v1` | 浏览器原生支持，双向实时通信，比 HTTP 轮询延迟低 |
| 控制面 | JSON 文本消息 | 人类可读，易于调试；消息量小，开销可接受 |
| 数据面 | 自定义二进制格式 | 高性能，小端序紧凑编码；大流量数据（传感器、点云）效率关键 |
| 连接隔离 | Web Worker | 避免 WebSocket 消息风暴阻塞主线程 UI 渲染 |
| 服务端抽象 | `IWebSocket` 接口 | 框架无关，可接入 `ws`、`uWebSockets.js`、Deno 等任意 WS 库 |
| 编码支持 | JSON / Protobuf / ROS1 / CDR | 覆盖机器人领域主流序列化格式 |

## 全局时间与 V2V 消息边界

WebSocket 播放器只允许主定位消息推进 canonical clock。`/v2v/localization/output` 仍作为普通消息分发给订阅它的面板，但不参与全局时间更新，避免其他车辆的业务时间落后于自车定位时间时触发全局 seek/reset。

V2V 消息不能仅因为包含 localization 字段就改变整个播放器的时间轴。具体实现见 `packages/suite-base/src/players/FoxgloveWebSocketPlayer/index.ts`。

全局“消息时间基准”选择“落盘 / 到达时间”时，Foxglove WebSocket 在消息回调入口采样实际到达时间，并忽略定位 canonical clock 与服务端 TIME 帧。`common_header.timestamp_sec` 保持原值但不参与播放、TF、渲染或 stale 判定。设置在下一次建立连接时生效。

## 子文档

| 文档 | 内容 |
|------|------|
| [design.md](./design.md) | 产品思考：解决什么问题、为什么这样设计 |
| [impl-websocket-protocol.md](./impl-websocket-protocol.md) | 协议实现细节：消息格式、握手流程、二进制布局、服务端搭建指南 |

## 相关事件处理

`FoxgloveServer` 通过 EventEmitter 暴露的关键事件：

| 事件 | 触发时机 | 需声明的能力 |
|------|---------|-------------|
| `subscribe` | 第一个客户端订阅某频道 | 无 |
| `unsubscribe` | 最后一个客户端退订某频道 | 无 |
| `message` | 客户端反向发布消息 | `clientPublish` |
| `advertise` | 客户端广告输出通道 | `clientPublish` |
| `serviceCallRequest` | 客户端调用服务 | `services` |
| `getParameters` | 客户端请求参数 | `parameters` |
| `setParameters` | 客户端设置参数 | `parameters` |
| `fetchAsset` | 客户端请求资源 | `assets` |
