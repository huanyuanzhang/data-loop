# 06 — 数据流：请求拦截 / 错误处理 / 取图通道（knn-search-fe）

> 路径约定见 [AGENT.md](AGENT.md)。行号为勘探快照，定位以函数名为准。

## 1. 请求主通道（`A/http.ts`）

### 1.1 实例与基址

- `http = axios.create({baseURL: resolveApiBase(), timeout: 120_000, headers: {'Content-Type':'application/json'}})`（L18-22）。**baseURL 在模块加载时求值一次**。
- `resolveApiBase()`（`S/runtime.ts` L39-52）：
  - 嵌入态：`VITE_EMBED_API_BASE`（去尾斜杠）优先；缺省回落 `$wujie.location.origin || window.location.origin` + `/api` 并 **console.error 响亮报错**（门户域大概率 404，提示检查构建注入）。
  - 独立态：`VITE_API_BASE_URL || '/api'`（去尾斜杠）。

### 1.2 请求拦截器（L25-31）

嵌入态且宿主 `getAccessToken()` 有值 → 注入 `Authorization: Bearer <token>`；独立态不带头（行为与改造前一致）。**无其他请求拦截**（无租户/签名/重试头）。

### 1.3 响应拦截器：信封解包（L51-68）

```mermaid
graph TD
    R[axios response] --> V{data 是对象且<br/>success 为 boolean?}
    V -->|否| E1[抛 ApiError INVALID_RESPONSE<br/>『服务返回了无法识别的数据格式』]
    V -->|是| S{envelope.success?}
    S -->|false| E2[抛 ApiError<br/>message/code/requestId/status/data]
    S -->|true| U[response.data = envelope.data<br/>业务层拿到裸 data]
```

后端契约 `ApiEnvelope{success,code,message,data,timestamp,requestId}`（`S/types.ts` L1-8）。业务 API 模块全部 `.then(r=>r.data)`，因此**页面 catch 到的要么是 ApiError 要么是网络错误包装**。

### 1.4 错误拦截器：401 单飞刷新 + 统一包装（L69-94）

```mermaid
sequenceDiagram
    participant P as 页面
    participant H as http 拦截器
    participant W as 宿主 $wujie.props
    participant BE as 后端
    P->>H: 请求失败 401（嵌入态）
    H->>H: config._retriedAfterRefresh = true（只重试一次）
    H->>H: refreshAccessTokenOnce()
    alt refreshInFlight 已存在（并发 401）
        H->>H: 共享同一 Promise（单飞）
    else 首个 401
        H->>W: refreshAccessToken()
        W-->>H: 新 token（finally 清 refreshInFlight）
    end
    H->>BE: http.request(config) 重试一次
    alt 重试成功
        BE-->>P: 正常数据
    else 刷新失败 / 重试仍 401
        H-->>P: 抛 ApiError（原始 401 统一包装）
    end
```

- `refreshAccessTokenOnce`(L36-45)：模块级 `refreshInFlight` 保证并发 401 只触发一次宿主刷新；宿主未提供 refresher → reject。`__testResetRefreshInFlight`(L47) 仅测试用。
- 独立态 401：**不刷新**，直接包装抛出。
- 兜底包装(L83-93)：`ApiError(envelope?.message || '请求失败（HTTP {status}）' || '网络连接失败，请稍后重试', envelope?.code || error.code || 'NETWORK_ERROR', requestId, status, data)`。
- `getErrorMessage`(L97-99)：Error→message，否则「发生未知错误」。**页面统一 `message.error(getErrorMessage(e))`**，无全局错误边界/重试 UI。

### 1.5 ApiError 结构（L5-16）

`{name:'ApiError', message, code(默认'UNKNOWN_ERROR'), requestId?, status?, data?}`——code 来自后端信封（如 INVALID_RESPONSE/NETWORK_ERROR/后端业务码），requestId 可用于后端排障对账。

## 2. 帧图 blob 通道（`A/frameImage.ts` + `C/FrameImage.tsx`）

**为什么独立通道**：`<img src>` 无法携带 Authorization 头，门户门禁下必 401；且需要 blob 缓存与并发控制，axios JSON 通道不适用。

### 2.1 URL 拼装

`buildFrameMediaUrl`（`A/search.ts` L57-70）：`{resolveApiBase()}/media/frame?uri=<frameUri>&storageCode=<优先>|indexCode=<回落>&width=<可选>`。uri 空返回 ''（组件渲染「无帧图」兜底）。

### 2.2 loadFrameImage 管线（L70-107）

```mermaid
graph TD
    A[loadFrameImage url] --> K["cacheKey = token尾8位 + '::' + url"]
    K --> C{LRU 缓存命中?}
    C -->|是| MR[delete+set 提升热度<br/>返回 objectUrl]
    C -->|否| I{inflight 同 key 在飞?}
    I -->|是| SH[共享同一 Promise 去重]
    I -->|否| Q[acquireSlot 并发限6 FIFO]
    Q --> F["fetch(url, {Authorization?})"]
    F --> S{401 且嵌入态?}
    S -->|是| RF[refreshAccessTokenOnce<br/>新 token 重试一次]
    S -->|否| OK
    RF --> OK{response.ok?}
    OK -->|否| ERR[抛错 不落缓存 可重试]
    OK -->|是| B[blob → URL.createObjectURL]
    B --> EV[evictIfNeeded: ≥128 淘汰最旧并 revoke]
    EV --> SET[cache.set key,objectUrl]
    SET --> FIN[finally: inflight.delete + releaseSlot]
```

关键机制（均有测试覆盖 `A/frameImage.test.ts`）：

| 机制 | 实现 | 锚点 |
|---|---|---|
| LRU 128 | Map 插入序即热度序；命中 delete+set 提升；超限 revoke 最旧 objectURL | L12/L53-61/L74-78 |
| 并发限 6 | `running` 计数 + FIFO `queue`；**槽位交接模型**：releaseSlot 直接把槽位转让给队首（running 不变），杜绝「递减→微任务恢复」空隙被抢占突破上限 | L34-51 |
| 同 key 去重 | `inflight` Map 共享 Promise，finally 删除 | L21/L79-80/L101/L105 |
| token 感知缓存 | 键含 token 尾 8 位：刷新后旧缓存自然失效（旧条目 LRU 淘汰），新调用按新尾缀另建 | L25-32/L96-98 |
| 401 重试 | 复用 http.ts 单飞刷新，新 token 重试一次；刷新失败走统一失败路径（不落缓存、不死循环） | L86-91 |
| 失败可重试 | 非 2xx 抛错且不落缓存 | L92 |
| 全量清理 | `clearFrameImageCache()` revoke 全部 objectURL | L109-112 |

### 2.3 组件侧（`C/FrameImage.tsx`）

useEffect[src]：重置态 → loadFrameImage → disposed 守卫防卸载后 setState → 成功 setObjectUrl / 失败 setFailed + onError 回调（父组件换「无帧图」兜底）。渲染 `<img src={objectUrl}>`。

### 2.4 预热

ClipResultCard 悬停播放时批量 `loadFrameImage(url).catch(()=>{})` 预热整段帧（`C/ClipResultCard.tsx` L139-153），失败静默——正式渲染帧自带 onError 兜底；并发由 frameImage 内部限流。

## 3. 开发代理与生产转发

- **开发**：`vite.config.ts` L15-21 `server.proxy['/api'] → env.VITE_DEV_PROXY_TARGET || 'http://127.0.0.1:18090'`，changeOrigin、secure:false。前端请求 `/api/**` 同源免跨域。
- **生产独立态**：`VITE_API_BASE_URL` 可指向网关绝对地址；默认 `/api` 需部署侧网关把 `/api` 转发到后端（本仓 nginx.conf 只做静态托管，**不含 /api 反代**）。
- **生产嵌入态**：`VITE_EMBED_API_BASE` 必须是含 `/api` 段的绝对网关地址（脚本 origin 是门户域，相对路径会打错）。
- **帧图跨域**：nginx 对 `.js/.mjs` 加 `Cross-Origin-Resource-Policy: cross-origin` + CORS map 头（wujie 脚本加载用，`nginx.conf` L40-46）；`/media/frame` 图片走 fetch blob，不受 img 跨域限制。

## 4. 错误处理全景

| 场景 | 处理 | 锚点 |
|---|---|---|
| 业务失败（success=false） | ApiError → 页面 message.error | `A/http.ts` L57-65 |
| 非法响应格式 | ApiError INVALID_RESPONSE | L54-56 |
| 嵌入态 401 | 单飞刷新 + 重试一次，仍败抛 ApiError | L74-82 |
| 网络错误/超时(120s) | ApiError NETWORK_ERROR「网络连接失败」 | L83-93 |
| 取图 401 | 单飞刷新重试一次 | `A/frameImage.ts` L86-91 |
| 取图非 2xx | 抛错不落缓存；FrameImage onError → 「无帧图」/「缩略图加载失败（检查对象存储配置）」 | frameImage L92 / FrameResultCard L55-58 |
| 表单校验失败 | `errorFields` in e → 静默（antd 表单自显红） | 五配置页 handleSave |
| 历史 filterJson 损坏 | JSON.parse catch 静默，保持默认筛选 | `P/SearchPage.tsx` L162-169 |
| 后端 warnings[] | Alert type=warning 展示（如精排降级提示） | SearchPage L736-743/L764-771 |
| 嵌入态缺 VITE_EMBED_API_BASE | console.error 响亮报错 + 回落（大概率 404 便于定位） | `S/runtime.ts` L45-49 |

**无全局 ErrorBoundary、无请求自动重试（除 401 一次）、无离线缓存**；列表页失败仅 toast，保留旧数据。