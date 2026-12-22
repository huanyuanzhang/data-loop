---
status: done
owner: team
source_paths:
  - packages/ws-protocol/src/FoxgloveServer.ts
  - packages/ws-protocol/src/FoxgloveClient.ts
  - packages/ws-protocol/src/types.ts
  - packages/ws-protocol/src/parse.ts
  - e2e/fixtures/launch-websocket.ts
last_updated: 2026-06-16
---

# WebSocket 协议实现细节

> 产品设计见 [design.md](./design.md)
> 整体概览见 [README.md](./README.md)

## 协议总览

协议名：**Foxglove WebSocket Protocol**
子协议：`foxglove.sdk.v1`

两种消息格式：
- **JSON 文本** — 控制面（serverInfo、subscribe、advertise 等）
- **二进制** — 数据面（消息数据、时间戳、服务调用响应）

## 消息类型

### 服务器 → 客户端（ServerMessage）

JSON 消息（`op` 字段标识操作类型）：

| 操作 | 方向 | 说明 |
|------|------|------|
| `serverInfo` | 连接建立后立即发送 | 服务器名称、能力列表、支持的编码、sessionId |
| `status` | 任意时刻 | 日志/警告/错误信息，可用于通知客户端 |
| `removeStatus` | 任意时刻 | 清除之前发送的状态消息 |
| `advertise` | 频道新增时 | 发送 `Channel[]` 列表 |
| `unadvertise` | 频道移除时 | 发送 `channelIds[]` |
| `advertiseServices` | 服务新增时 | 发送 `Service[]` 列表 |
| `unadvertiseServices` | 服务移除时 | 发送 `serviceIds[]` |
| `parameterValues` | 参数查询/更新响应 | 参数键值对列表 |
| `connectionGraphUpdate` | 拓扑变化时 | 发布/订阅图更新 |
| `serviceCallFailure` | 服务调用失败 | 错误信息 |

二进制消息（首字节为 opcode）：

| Opcode | 名称 | 说明 |
|--------|------|------|
| `1` | `MESSAGE_DATA` | 频道消息数据（订阅者收到） |
| `2` | `TIME` | 时间同步 |
| `3` | `SERVICE_CALL_RESPONSE` | 服务调用响应 |
| `4` | `FETCH_ASSET_RESPONSE` | 资源获取响应 |

### 客户端 → 服务器（ClientMessage）

JSON 消息：

| 操作 | 说明 |
|------|------|
| `subscribe` | 按 channelId 订阅频道 |
| `unsubscribe` | 取消订阅 |
| `advertise` | 广告输出通道（需 `clientPublish` 能力） |
| `unadvertise` | 取消广告 |
| `getParameters` / `setParameters` | 参数读写（需 `parameters` 能力） |
| `subscribeParameterUpdates` / `unsubscribeParameterUpdates` | 参数变更订阅（需 `parametersSubscribe` 能力） |
| `subscribeConnectionGraph` / `unsubscribeConnectionGraph` | 拓扑订阅（需 `connectionGraph` 能力） |
| `fetchAsset` | 资源请求（需 `assets` 能力） |

二进制消息：

| Opcode | 名称 | 说明 |
|--------|------|------|
| `1` | `MESSAGE_DATA` | 客户端发布消息（需 `clientPublish` 能力） |
| `2` | `SERVICE_CALL_REQUEST` | 客户端发起服务调用（需 `services` 能力） |

## 二进制消息布局

所有多字节整数使用 **小端序 (Little Endian)**。

### MESSAGE_DATA（服务器 → 客户端, op=1）

```
[1B opcode=1][4B subscriptionId][8B timestamp(ns)][...data]
```

- `subscriptionId`: 客户端在 `subscribe` 时提交的 id
- `timestamp`: 纳秒级 BigInt 时间戳
- `data`: 剩余字节为消息载荷

### TIME（服务器 → 客户端, op=2）

```
[1B opcode=2][8B timestamp(ns)]
```

### SERVICE_CALL_RESPONSE（服务器 → 客户端, op=3）

```
[1B op=3][4B serviceId][4B callId][4B encodingLen][encoding][...data]
```

- `encoding`: UTF-8 编码的字符串，长度由 encodingLen 指定

### FETCH_ASSET_RESPONSE（服务器 → 客户端, op=4）

```
[1B op=4][4B requestId][1B status][4B errorMsgLen][errorMsg][...data]
```

- `status`: `0`=SUCCESS, `1`=ERROR
- SUCCESS 时剩余字节为数据；ERROR 时只有 errorMsg

### MESSAGE_DATA（客户端 → 服务器, ClientOp=1）

```
[1B op=1][4B channelId][...data]
```

- `channelId`: 客户端广告通道时分配的 id

### SERVICE_CALL_REQUEST（客户端 → 服务器, ClientOp=2）

```
[1B op=2][4B serviceId][4B callId][4B encodingLen][encoding][...data]
```

## 握手流程

```
1. 客户端 WebSocket 连接，携带头: Sec-WebSocket-Protocol: foxglove.sdk.v1
2. 服务端 handleProtocols() 检查，返回协议名或 false(拒绝)
3. 服务端 handleConnection()
   ├─ 设置 binaryType = "arraybuffer"
   ├─ 发送 serverInfo JSON 消息
   ├─ 发送 advertise JSON 消息（已有频道列表）
   ├─ 发送 advertiseServices JSON 消息（已有服务列表）
   └─ 注册 onclose / onmessage 回调
4. 客户端收到 serverInfo 后，可以开始 subscribe
5. 服务端收到 subscribe 后，开始发送 MESSAGE_DATA 二进制消息
```

## 关键数据流

### 消息发送路径

```
FoxgloveServer.sendMessage(channelId, timestamp, payload)
  └─ 遍历所有客户端
       └─ 有订阅该 channel → #sendMessageData(conn, subId, ts, payload)
            └─ 拼装二进制头 (op + subId + timestamp) + payload
                 ├─ 如果 conn.send 支持 {fin: false}(ws库特性)
                 │    → 分两次 send: 头(fin=false) + 载荷(fin=true)，零拷贝
                 └─ 否则 → 合并到一个 Uint8Array 后 send
```

### 消息接收路径

```
Connection.onmessage(event)
  ├─ event.data 是 ArrayBuffer → parseClientMessage(buffer)
  │    └─ parse.ts: 读首字节 opcode，按格式解析二进制
  └─ event.data 是 string → JSON.parse(event.data)
       └─ 统一进入 #handleClientMessage(client, message)
            └─ switch(message.op):
                 subscribe → 记录订阅; 首订阅触发 "subscribe" 事件
                 unsubscribe → 移除订阅; 无订阅者触发 "unsubscribe" 事件
                 advertise → 触发 "advertise" 事件
                 message(二进制) → 触发 "message" 事件
                 serviceCallRequest(二进制) → 触发 "serviceCallRequest" 事件
                 ...
```

### 客户端侧接收路径

```
WorkerSocketAdapter → Web Worker → new WebSocket(url, subprotocols)
  └─ onmessage(event) → postMessage({type: "message", data}) 回主线程
       └─ WorkerSocketAdapter.onmessage
            └─ FoxgloveClient.#reconnect().onmessage
                 ├─ 二进制 → parseServerMessage(event.data)
                 └─ JSON → JSON.parse(event.data)
                      └─ EventEmitter.emit("advertise"/"message"/"serverInfo"...)
                           └─ FoxgloveWebSocketPlayer 的事件处理器
                                └─ parsedChannel.deserialize(data)
                                     └─ normalizeMessageFrameIdsInPlace()
                                          - 统一 `frameId/commonFrameId/...` → `frame_id/common_frame_id/...`
                                          - 对空字符串或模型路径型 `header.frame_id` 回落到 `vehicle`
                                          - 每个 header 同时写入 `frame_id_origin`，保留线上原始值（不做 trim/加工），
                                            仅供展示与排查；渲染仍只读 `frame_id`，不读 `frame_id_origin`
                                     └─ PlayerState
```

## 能力（Capabilities）系统

服务器在 `serverInfo` 中声明支持的能力，客户端据此决定展示哪些 UI 功能：

```typescript
enum ServerCapability {
  clientPublish = "clientPublish",       // 允许客户端反向发布消息到服务器
  time = "time",                          // 服务器会广播时间同步消息
  parameters = "parameters",             // 支持参数读写
  parametersSubscribe = "parametersSubscribe", // 支持参数变更订阅
  services = "services",                 // 支持 RPC 服务调用
  connectionGraph = "connectionGraph",   // 支持发布/订阅拓扑查询
  assets = "assets",                     // 支持资源获取（图片、URDF 等）
}
```

未声明某能力时，对应的操作会被 `FoxgloveServer` 静默忽略（日志 warning）。

## 搭建 WS 服务的完整指南

### 最小实现（参考 `e2e/fixtures/launch-websocket.ts`）

```typescript
import { FoxgloveServer } from "@lichtblick/ws-protocol";
import { WebSocketServer } from "ws";

// 1. 创建 FoxgloveServer 实例
const server = new FoxgloveServer({
  name: "my-robot-server",
  capabilities: ["time"],
  supportedEncodings: ["json"],
});

// 2. 创建 WS 服务器，绑定子协议协商
const wsServer = new WebSocketServer({
  port: 8765,
  handleProtocols: (protocols) => server.handleProtocols(protocols),
});

// 3. 接受客户端连接
wsServer.on("connection", (conn, req) => {
  const name = `${req.socket.remoteAddress}:${req.socket.remotePort}`;
  server.handleConnection(conn, name);
});

// 4. 添加频道
const channel = server.addChannel({
  topic: "/my_topic",
  encoding: "json",
  schemaName: "MyMessage",
  schema: JSON.stringify({
    type: "object",
    properties: { speed: { type: "number" } },
  }),
});

// 5. 发送数据
const textEncoder = new TextEncoder();
setInterval(() => {
  server.sendMessage(
    channel,
    BigInt(Date.now()) * 1_000_000n,
    textEncoder.encode(JSON.stringify({ speed: Math.random() * 100 })),
  );
}, 100);
```

### 监听事件

```typescript
server.on("subscribe", (chanId) => {
  console.log(`first client subscribed to channel ${chanId}`);
  // 开始数据采集/推送
});

server.on("unsubscribe", (chanId) => {
  console.log(`last client unsubscribed from channel ${chanId}`);
  // 停止数据推送，节省资源
});

server.on("error", (err) => {
  console.error("server error:", err);
});
```

### 当声明高级能力时需要监听的事件

```typescript
server.on("message", ({ client, channel, data }) => {
  // clientPublish: 客户端通过广告通道发布了消息
  console.log(`client ${client.name} published on ${channel.topic}`);
});

server.on("serviceCallRequest", (request, connection) => {
  // services: 客户端发起 RPC 调用
  server.sendServiceCallResponse({
    serviceId: request.serviceId,
    callId: request.callId,
    encoding: "json",
    data: textEncoder.encode(JSON.stringify({ result: "ok" })),
  }, connection);
});

server.on("fetchAsset", ({ uri, requestId }, connection) => {
  // assets: 客户端请求资源
  const data = await fetch(uri); // 代理请求
  server.sendFetchAssetResponse({
    requestId,
    status: 0, // SUCCESS
    data: new Uint8Array(await data.arrayBuffer()),
  }, connection);
});
```

## 已知坑

1. **时间戳精度**：时间戳是纳秒级 BigInt。JavaScript 的 `Date.now()` 是毫秒级，需乘以 `1_000_000n`。使用 `performance.now()` + `Date.now()` 组合可获得更高精度。

2. **{fin: false} 分片发送**：`#sendMessageData` 尝试通过分片发送（头 + 载荷）减少大消息的内存拷贝。但只有 `ws` 库的 `WebSocket.send()` 支持第二个 `{fin}` 参数。如果不支持，fallback 会合并到单个 Uint8Array —— 对于超大消息（> 100MB）可能有性能问题。

3. **subscriptionId 去重**：客户端提交的 `subscriptionId` 必须唯一。如果重复，服务器会发 `status(ERROR)` 并忽略。

4. **断线重连**：服务器侧 `onclose` 自动清理客户端订阅并触发 `unsubscribe` 事件。客户端 `FoxgloveWebSocketPlayer` 每 3 秒重试连接，但订阅状态不会自动恢复 —— 需等服务器重新 `advertise` 频道后客户端重新 `subscribe`。

5. **Worker 环境限制**：Web Worker 内的 `WebSocket` 在部分旧浏览器上不可用。`WorkerSocketAdapter` 通过 `typeof Worker !== "undefined"` 做了降级。

6. **服务端编码声明**：`supportedEncodings` 在 `serverInfo` 中发送给客户端，用于 UI 过滤。如果服务器只发某种编码（如 `"json"`），客户端不会去尝试订阅其他编码的频道。

## 参考

- 官方协议规范：<https://github.com/foxglove/ws-protocol/blob/main/docs/spec.md>
- E2E 测试示例：`e2e/fixtures/launch-websocket.ts`
- FoxgloveServer 测试：`packages/ws-protocol/src/FoxgloveServer.test.ts`
