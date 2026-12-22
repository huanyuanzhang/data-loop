---
status: done
owner: team
source_paths:
  - packages/ws-protocol/src/FoxgloveServer.ts
  - packages/ws-protocol/src/FoxgloveClient.ts
  - packages/suite-base/src/players/FoxgloveWebSocketPlayer/index.ts
  - packages/suite-base/src/dataSources/FoxgloveWebSocketDataSourceFactory.ts
last_updated: 2026-06-16
---

# Data Socket — 设计思考

> 技术实现见 [README.md](./README.md)
> 协议细节见 [impl-websocket-protocol.md](./impl-websocket-protocol.md)

## 解决什么问题

Lichtblick 需要支持**远程数据源**——数据不是本地文件（bag、db3），而是通过 WebSocket 从远程设备、仿真系统或数据平台实时推送的。典型场景：

1. **实车数据**：自动驾驶车辆实时发送传感器、定位、规划数据到桌面端
2. **云端回放**：数据平台通过 WS 协议推送历史数据切片
3. **仿真数据**：仿真引擎实时输出感知/规划结果供可视化

## 为什么这样设计

### 选择 WebSocket 而非 HTTP/REST

- **低延迟双向通信**：服务器可以主动推送消息（每秒数百帧），无需客户端轮询
- **浏览器原生 API**：`WebSocket` 是 Web 标准，无需额外依赖
- **单一长连接**：避免 HTTP 的握手开销和连接池管理

### 为什么使用子协议（Subprotocol）

`Sec-WebSocket-Protocol: foxglove.sdk.v1`：

- 协议版本协商：兼容未来的 `v2`、`v3`
- 服务端可以按协议版本决定能力范围
- `FoxgloveServer.handleProtocols()` 负责协商

### 为什么控制面和数据面分离

- **JSON 控制面**（serverInfo、subscribe、advertise）：消息量小，JSON 可读性好，易于调试
- **二进制数据面**（消息数据、时间戳）：大流量场景（激光雷达点云、摄像头图像）下 JSON 序列化开销不可接受；自定义二进制布局比 msgpack/flatbuffer 更轻量（无 schema 头部）

### 为什么用 Web Worker

- WebSocket `onmessage` 在主线程触发二进制解析和大块数据拷贝
- 高频消息（每帧 > 1000 条）会阻塞 UI 渲染
- WorkerSocketAdapter 将原始连接和数据接收移至 Worker，主线程只接收已解析的结构化消息
- 利用 `Transferable` 零拷贝传递 ArrayBuffer

### IWebSocket 抽象

`FoxgloveServer` 不依赖任何具体 WebSocket 库：

```typescript
interface IWebSocket {
  binaryType: string;
  send(data: string | ArrayBuffer | ArrayBufferView, options?: { fin?: boolean }): void;
  close(): void;
  onopen / onclose / onerror / onmessage: callbacks;
}
```

这种设计允许 `FoxgloveServer` 用于 Node.js（`ws` 库）、浏览器（原生 `WebSocket`）、甚至 Worker 内（`WorkerSocketAdapter`）。

## 局限与方向

### 当前局限

1. **协议版本固定**：仅支持 `foxglove.sdk.v1`，不支持较老的 `foxglove.websocket.v1` 子协议
2. **单端口单服务**：一个 `FoxgloveServer` 实例绑定一个端口；多数据源需启动多个服务
3. **无内置安全**：协议本身无加密或认证（依赖 wss 和上层鉴权）
4. **无背压机制**：生产端和消费端速率不匹配时，可能积压消息或丢帧
5. **连接恢复不支持**：断线重连后丢失订阅状态，需客户端重新订阅

### 未来方向

- 支持 `foxglobe.websocket.v1` 回退兼容
- 引入流控或滑动窗口机制
- 支持 session 恢复（reconnect 时恢复之前的订阅）
- 提供内置的 WS 服务 Docker 镜像或 SDK
