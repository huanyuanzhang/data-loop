# 06 — 数据流：请求/鉴权/错误/代理（logsim-platform-frontend）

> 路径约定见 [AGENT.md](AGENT.md)。

## 1. 请求全链路

```mermaid
flowchart LR
    Page["页面/hooks"] --> Mod["api 模块<br/>DTO→视图模型"]
    Mod --> Inst{"选择实例"}
    Inst -->|logsim 业务| H["A/http.ts<br/>baseURL /logsim"]
    Inst -->|ADC 数据集/字典/用户| AH["A/adc/http.ts<br/>baseURL /admin-api"]
    H --> RI["请求拦截器<br/>Authorization: Bearer"]
    AH --> RI2["请求拦截器<br/>Authorization + tenant-id"]
    RI --> AX["axios 30s"]
    RI2 --> AX
    AX -->|dev 相对路径| Proxy["Vite server.proxy<br/>/logsim→127.0.0.1:7100<br/>/admin-api→测试网关"]
    AX -->|build 绝对地址| GW["ADC 统一网关"]
    Proxy --> BE["logsim-platform / ADC 后端"]
    GW --> BE
    BE --> Resp["响应拦截器<br/>success/code 校验"]
    Resp -->|业务失败| Notify["notifyApiError<br/>去抖2500ms"]
    Notify --> Toast["ApiErrorToastBridge<br/>App.message.error 5s"]
    Resp -->|成功| Unwrap["getData/postData<br/>返回 data.data"]
```

## 2. token 与租户（`A/http.ts` L15-30、`A/adc/http.ts` L15-36）

**三级 token 来源（两实例一致，优先级从高到低）**：

1. Wujie 宿主注入：`globalThis.$wujie.props.token`（主应用 adc-portal-admin 登录后传入）；
2. `localStorage.getItem('ACCESS_TOKEN')`；
3. `sessionStorage.getItem('ACCESS_TOKEN')`。

`normalizeBearerToken`：已有 `Bearer ` 前缀则原样，否则补前缀；空值不设置 Authorization 头。**无登录页、无 token 刷新、无 401 跳转**——ADC 侧 401 仅 toast「登录已过期，请重新登录」（`A/adc/http.ts` formatAdcError L67），logsim 侧按通用错误文案处理。

**租户头（仅 ADC 实例）**：`resolveTenantId` = `VITE_ADC_TENANT_ID`（构建时烘焙）|| `localStorage['tenant-id']`；非空时设 `tenant-id` 头（yudao 多租户约定）。`withCredentials: false`（不携带 cookie）。

**用户身份（非鉴权）**：`U/simProjectsStorage.ts` currentUserId/currentUserLabel：`$wujie.props.userId/userName` → localStorage `USER_ID`/`userId` → 随机 `local-xxxxxxxx`（持久化 `logsim.localUserId`）。仅用于 creator/createdBy 展示字段。

## 3. 响应校验与错误处理

### logsim 实例（`A/http.ts`）

- 成功响应但 `body.success === false` → `notifyApiError(body.message || body.code)` + `Promise.reject(new Error(text))`（L105-114）。
- HTTP/网络错误 → `formatHttpError`（L56-95）：
  | 情形 | 文案 |
  |---|---|
  | ECONNABORTED / timeout | 「后端服务不可用或未启动（请求超时）…本机可检查 7100：bash bash_script/start_backend.sh start」 |
  | ERR_NETWORK / Network Error | 同上（无法连接） |
  | 无 response | 同上（无响应） |
  | 502/503/504 | 同上（网关 {status}） |
  | 404 或 body.message 含「No static resource」 | 「后端接口不存在或未部署：{path}…请重启 start_backend.sh restart」 |
  | 有 body.message | 原样透传 |
  | 500 | 后端不可用（HTTP 500） |
  | 其他 status | 「请求失败（HTTP {status}）」 |
  > 注：7100/start_backend.sh 文案是单体仓库时代遗留，独立仓库无该脚本；本地后端仍需自行在 7100 启动 logsim-platform。
- 自动 toast 可退出：请求 config 挂 `skipErrorToast: true`（shouldAutoToast L98-103）。
- 非 axios 错误也 toast（L121-123）。

### ADC 实例（`A/adc/http.ts`）

- `body.code !== 0 && body.code !== 200` → toast `body.msg || 请求失败（code N）` + reject（L74-83）。
- formatAdcError（L56-72）：优先 body.msg；401→登录已过期；超时/网络→「请求超时」/「数据平台网络连接失败」。
- 无 skipErrorToast 机制（一律 toast）。

### 全局 toast 桥

- `A/apiNotify.ts`：模块级 `notifyError` 函数槽 + **同文案 2500ms 去抖**（lastText/lastAt）；未注册 notifier 时静默。
- `C/ApiErrorToastBridge.tsx`：App 根部挂载，`App.useApp().message` 注入 notifier（duration 5s），卸载置 null。
- 页面级 catch 通常只做状态回退（如 setConfigs([])），不重复弹错。

## 4. 非 axios 数据通道（重要）

| 通道 | 说明 | 锚点 |
|---|---|---|
| 下载/预览直链 | `buildApiUrl(path)` 拼同一 API 根（`A/http.ts` L32-36），保证网关环境下不请求前端域名；用于 `<a href>`/媒体 src | buildSimArtifactDownloadUrl/PreviewUrl、buildArtifactDownloadUrl/PreviewUrl |
| **原生 fetch 预览** | 产物 JSON/文本预览与 nn_eval.json 用 `fetch(buildArtifactPreviewUrl(uri))`，**不带 Authorization 头**（依赖网关/后端放行 GET 预览）；kind=external 响应视为不可读 | `C/ReplayArtifactBrowser.tsx` L534、`C/sim/SimCaseArtifactsDrawer.tsx` L369、`U/nnEvalReport.ts` fetchNnEvalReport L83 |
| blob 打包下载 | POST batch-download responseType blob timeout 0 → URL.createObjectURL → a.click → revoke | `A/onnxReplay.ts` downloadArtifactArchive L323 |
| 签名 URL 下载 | GET signed-download-url 返回临时 HTTPS（expiresInSeconds）→ a.click/window.open | fetchArtifactSignedDownloadUrl、fetchSimArtifactSignedDownloadUrl、triggerHbmPackDownload |
| 文件上传 | FormData multipart + onUploadProgress（封顶 99→100）；超时放宽：模型产物 10min、HBM bundle 30min、算法整包 60min | uploadReplayModelArtifact、uploadHbmBundle、uploadAlgoPackage |
| 可视化外链 | GET /sim/cases/{pk}/viewer → window.open(viewerUrl, '_blank', 'noopener,noreferrer') | openSimCaseViewer |

## 5. Vite 代理配置（`vite.config.ts`）

```ts
const apiBaseUrl = env.VITE_API_BASE_URL || '/api';      // 实际 .env 给 /logsim
const adcApiBaseUrl = env.VITE_ADC_API_BASE_URL || '/admin-api';
// 仅当 base 是相对路径且配置了对应 target 才生成代理项
if (proxyTarget && apiBaseUrl.startsWith('/')) proxy[apiBaseUrl] = { target: proxyTarget, changeOrigin: true };
if (adcProxyTarget && adcApiBaseUrl.startsWith('/')) proxy[adcApiBaseUrl] = { target: adcProxyTarget, changeOrigin: true };
```

| 环境 | /logsim | /admin-api |
|---|---|---|
| 本地 dev（.env/.env.local） | 代理 → `http://127.0.0.1:7100`（VITE_PROXY_TARGET） | 代理 → 测试网关（VITE_ADC_PROXY_TARGET） |
| dev/test/prod 构建 | 绝对地址 `https://<网关>/logsim`，**不生成代理**（base 非相对路径） | 绝对地址 `https://<网关>/admin-api` |

- 无 rewrite：后端 Controller 前缀本身就是 `/logsim`，代理原样透传。
- server：host 0.0.0.0、port VITE_PORT||5180、strictPort、open=VITE_OPEN==='true'。
- 生产 Nginx **不代理 API**（纯静态站），跨域由网关/后端配置（docs §8）。

## 6. 超时矩阵

| 场景 | 超时 | 锚点 |
|---|---|---|
| 默认请求 | 30s | 两个 http.ts axios.create |
| 创建回灌/评测任务、取消任务/批次 | 120s | createOnnxReplayTask/createReplayEvaluationTask/createHbmReplayTask/cancel* |
| 板卡 provision/bootstrap | 5min | `A/runtime.ts` |
| 模型产物上传、HBM/对比产物打包 | 10min | uploadReplayModelArtifact、pack* |
| HBM bundle 上传/替换 | 30min | uploadHbmBundle/replaceHbmBundle |
| 算法整包上传 | 60min | uploadAlgoPackage |
| 产物批量打包下载 | 0（不限） | downloadArtifactArchive |

## 7. 启动期数据迁移

`S/App.tsx` useEffect → `U/migrateLocalProjects.ts` migrateLocalProjectBindings：读 localStorage 历史本地项目（logsim.customProjects）与归属（logsim.projectMembership）→ fetchSimProjects 比对 → 逐条 createSimProject（带原 projectKey）→ assignJobProject/assignSetProject 迁移归属 → 删除旧 key、打 flag `logsim.projectMembership.migrated.v1`（幂等，仅一次）。失败逐条吞掉（已存在/无效跳过）。