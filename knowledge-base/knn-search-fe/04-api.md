# 04 — 路由与 API 清单（knn-search-fe）

> 路径约定见 [AGENT.md](AGENT.md)。`B` = 后端 knn-search 的 `mining-interfaces/.../interfaces/rest`（绝对路径见 AGENT.md §2）。
> 前端所有请求经 `A/http.ts` axios 实例，baseURL = `resolveApiBase()`（独立态默认 `/api`，Vite 代理到 `http://127.0.0.1:18090`）。后端 Controller 的 `@RequestMapping` 自带 `/api` 前缀，故前端路径 = 后端路径去掉 `/api`。

## 1. 前端路由清单（`S/App.tsx` L42-54）

| 路径 | 页面组件 | 说明 |
|---|---|---|
| `/` | Navigate → `/search` | 重定向 |
| `/search` | `P/SearchPage.tsx` | 多模态检索工作台（TEXT/CLIP/IMAGE） |
| `/compare` | `P/ComparePage.tsx` | 模型/策略 A/B 对比 |
| `/history` | `P/HistoryPage.tsx` | 检索历史 + 重现 |
| `/config/datasources` | `P/config/DatasourcesPage.tsx` | 向量数据源 |
| `/config/models` | `P/config/ModelsPage.tsx` | Embedding / Reranker 模型 |
| `/config/indexes` | `P/config/IndexesPage.tsx` | 检索索引绑定 |
| `/config/strategies` | `P/config/StrategiesPage.tsx` | 检索与融合策略 |
| `/config/storages` | `P/config/StoragesPage.tsx` | 对象存储 |
| `*` | Navigate → `/search` | 兜底重定向 |

布局路由 `AppLayout`（侧栏 + Outlet）；basename 由 `resolveBasename()` 决定（嵌入态纠偏）。生产 nginx `try_files ... /index.html` 兜底 history 路由（`nginx.conf` L37）。

## 2. 检索 API（`A/search.ts` searchApi，5 个）

| 前端函数（锚点） | 方法 + 路径 | 请求体 | 响应 data | 后端对应 |
|---|---|---|---|---|
| `searchByText`（L73） | POST `/search/text` | TextSearchPayload | SearchResponse | `B/SearchController.java` L31 `searchByText` |
| `searchClips`（L76） | POST `/search/clip` | ClipSearchPayload | ClipSearchResponse | L38 `searchClips` |
| `searchByImage`（L79） | POST `/search/image` | ImageSearchPayload（base64/url/frameUri） | SearchResponse | L52 `searchByImage` |
| `compare`（L82） | POST `/search/compare` | ComparePayload（2~3 variants） | CompareResponse | L91 `compare` |
| `listHistory`（L85） | GET `/search/history?page&pageSize` | query 参数（默认 1/20） | PageResult\<SearchHistoryRecord\> | L98 `history` |

**媒体代理（非 axios，fetch blob 通道）**：

| 前端函数 | 方法 + 路径 | 参数 | 后端对应 |
|---|---|---|---|
| `buildFrameMediaUrl`（`A/search.ts` L57-70） | GET `/media/frame` | `uri`（必填）+ `storageCode` 或 `indexCode`（storageCode 优先）+ `width`（可选缩略宽） | `B/MediaController.java` L33 `readFrame`（返回 image bytes，后端代理 BOS/OSS，支持 data.tar 字节范围读） |

消费方：`C/FrameImage.tsx` → `A/frameImage.ts` loadFrameImage（鉴权 fetch→blob）；调用点为 ClipResultCard（480px 缩略/预热）、ClipStackViewer（原图/640 叠影/160 条图）、FrameResultCard（480）、FrameDetailDrawer（原图）。

## 3. 配置 API（`A/config.ts` configApi，29 个）

统一模式：list=GET 集合；create=POST 集合；update=POST `/{id}/update`；delete=POST `/{id}/delete`；test=POST `/{id}/test`。**全部写操作用 POST（无 PUT/DELETE）**，与后端 `B/ConfigController.java` 一一对应。

### 3.1 对象存储 Storages（5）

| 前端函数 | 端点 | 后端锚点（ConfigController.java） |
|---|---|---|
| `listStorages` | GET `/config/storages` | L28 |
| `createStorage` | POST `/config/storages` | L33 |
| `updateStorage` | POST `/config/storages/{id}/update` | L38 |
| `deleteStorage` | POST `/config/storages/{id}/delete` | L43 |
| `testStorage` | POST `/config/storages/{id}/test` → ConnectionCheckResult | L49 |

### 3.2 向量数据源 Datasources（6）

| 前端函数 | 端点 | 后端锚点 |
|---|---|---|
| `listDatasources` | GET `/config/datasources` | L56 |
| `createDatasource` | POST `/config/datasources` | L61 |
| `updateDatasource` | POST `/config/datasources/{id}/update` | L66 |
| `deleteDatasource` | POST `/config/datasources/{id}/delete` | L71 |
| `testDatasource` | POST `/config/datasources/{id}/test` | L77 |
| `listCollections` | GET `/config/datasources/{id}/collections` → string[]（表/集合探测） | L82 |

### 3.3 Embedding 模型（5）

| 前端函数 | 端点 | 后端锚点 |
|---|---|---|
| `listEmbeddingModels` | GET `/config/embedding-models` | L89 |
| `createEmbeddingModel` | POST `/config/embedding-models` | L94 |
| `updateEmbeddingModel` | POST `/config/embedding-models/{id}/update` | L99 |
| `deleteEmbeddingModel` | POST `/config/embedding-models/{id}/delete` | L104 |
| `testEmbeddingModel` | POST `/config/embedding-models/{id}/test`（body 可带 `{sampleText}` 在线试跑） | L110 |

### 3.4 Reranker 精排模型（5）

| 前端函数 | 端点 | 后端锚点 |
|---|---|---|
| `listRerankerModels` | GET `/config/reranker-models` | L121 |
| `createRerankerModel` | POST `/config/reranker-models` | L126 |
| `updateRerankerModel` | POST `/config/reranker-models/{id}/update` | L131 |
| `deleteRerankerModel` | POST `/config/reranker-models/{id}/delete` | L136 |
| `testRerankerModel` | POST `/config/reranker-models/{id}/test` | L142 |

### 3.5 检索索引 Indexes（4）

| 前端函数 | 端点 | 后端锚点 |
|---|---|---|
| `listIndexes` | GET `/config/indexes` | L149 |
| `createIndex` | POST `/config/indexes` | L154 |
| `updateIndex` | POST `/config/indexes/{id}/update` | L159 |
| `deleteIndex` | POST `/config/indexes/{id}/delete` | L164 |

### 3.6 检索策略 Strategies（4）

| 前端函数 | 端点 | 后端锚点 |
|---|---|---|
| `listStrategies` | GET `/config/strategies` | L172 |
| `createStrategy` | POST `/config/strategies` | L177 |
| `updateStrategy` | POST `/config/strategies/{id}/update` | L182 |
| `deleteStrategy` | POST `/config/strategies/{id}/delete` | L187 |

## 4. 后端存在但本前端未消费的端点

| 端点 | 后端锚点 | 说明 |
|---|---|---|
| POST `/api/search/image/upload`（multipart） | `B/SearchController.java` L59 | 前端图搜图走 Base64 JSON（`/search/image`），未用 multipart 上传 |
| POST `/api/internal/semantic/recall` | `B/InternalSemanticController.java` L58 | 内部语义召回（供其他服务） |
| GET `/api/internal/semantic/history`、`/history/{id}` | 同上 L108/L118 | 内部历史查询 |

## 5. 页面 → API 消费矩阵

| 页面 | 消费端点 |
|---|---|
| SearchPage | 挂载：listIndexes + listStrategies + listRerankerModels；检索：searchByText / searchClips / searchByImage；取图：/media/frame |
| ComparePage | 挂载：listIndexes + listStrategies；对比：compare；取图：/media/frame |
| HistoryPage | listHistory（分页 20） |
| DatasourcesPage | datasources 全 6 |
| ModelsPage | embedding-models 全 5 + reranker-models 全 5 |
| IndexesPage | indexes 全 4 + listDatasources + listEmbeddingModels + listStorages（联查渲染关联名） |
| StrategiesPage | strategies 全 4 + listRerankerModels |
| StoragesPage | storages 全 5 |

## 6. 鉴权与错误契约

- 嵌入态：请求头 `Authorization: Bearer <宿主 getAccessToken()>`（`A/http.ts` L25-31）；401 → 宿主单飞刷新 → 重试一次（详见 06 文档）。
- 独立态：不带鉴权头，后端本地直连。
- 成功：`ApiEnvelope.success=true`，拦截器解包 data；失败：抛 `ApiError{message,code,requestId,status,data}`，页面 `message.error(getErrorMessage(e))` 统一提示。