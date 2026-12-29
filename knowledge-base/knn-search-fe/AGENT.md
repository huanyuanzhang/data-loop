# AGENT.md — knn-search-fe 知识库入口（AI Agent 必读）

> 本文件是其他 AI Agent 理解本项目的**唯一入口**。先读本文件，再按需跳转专题文档。
> 所有结论均基于真实代码勘探，引用路径可跳转验证。

## 1. 项目一句话定位

**knn-search-fe 是自动驾驶数据闭环中的「多模态数据挖掘平台」前端**：面向智驾路采帧/Clip 片段提供文搜图、文搜 Clip（整段驾驶行为）、图搜图三种 KNN 检索工作台，配套模型/策略 A/B 对比、检索历史重现，以及「向量数据源 / Embedding 与 Reranker 模型 / 检索索引绑定 / 融合策略 / 对象存储」五类挖掘基建配置管理。可独立运行，也可作为 wujie 微前端子应用嵌入公司门户。

- package 名：`mining-platform-fe`（仓库目录名 knn-search-fe，2026-12-22 从 knn_search 仓 `mining-platform-fe/` 拆分独立）
- 技术栈：**React 19 + TypeScript 6 + Vite 8 + Ant Design 6 + React Router 7 + Axios + Vitest 4**（注意：是 React，不是 Vue）
- 后端：`knn-search`（Spring Boot 3，本地默认 `127.0.0.1:18090`），本前端消费其 `/api/search/**`、`/api/config/**`、`/api/media/frame` 共 **35 个端点**
- 部署：DO 前端构建机产出 `dist/` → nginx:static-v3 镜像托管（`/data/web`），前后端各自一个 DO 应用

## 2. 路径约定（全知识库通用）

前端项目根：`/Users/deepway/self-test/data-loop/knn-search-fe`

| 缩写 | 展开 |
|---|---|
| `S` | `src` |
| `P` | `src/pages` |
| `C` | `src/components` |
| `A` | `src/api` |
| `B` | 后端 `/Users/deepway/self-test/data-loop/knn-search/mining-platform/mining-platform-backend/mining-interfaces/src/main/java/com/deepway/mining/interfaces/rest` |

例：`A/http.ts` = `/Users/deepway/self-test/data-loop/knn-search-fe/src/api/http.ts`。行号以勘探时快照为准，可能随代码演进漂移，定位以函数名/组件名为准。

## 3. 文档导航（按需读取）

| 文档 | 内容 | 什么时候读 |
|---|---|---|
| [01-overview.md](01-overview.md) | 定位、技术栈版本、39 文件目录结构、启动/构建/测试 | 初次接触项目 |
| [02-architecture.md](02-architecture.md) | 路由/组件树/请求层/状态管理、wujie 嵌入态双形态架构 + mermaid | 改代码前理解架构约束 |
| [03-data-model.md](03-data-model.md) | `S/types.ts` 全部 TS 类型、枚举、SearchPage 状态结构、密钥不回传约定 | 涉及类型/状态字段 |
| [04-api.md](04-api.md) | 9 条前端路由 + 35 个 API 端点全清单（→ 后端 knn-search Controller 对应） | 对接接口/改 API 层 |
| [05-business-flows.md](05-business-flows.md) | 6 大核心用户流函数级调用链 + mermaid 时序图 | 理解/修改业务逻辑 |
| [06-data-flows.md](06-data-flows.md) | Axios 拦截器、ApiEnvelope 解包、401 单飞刷新、blob 取图缓存/限流、错误处理 | 排查请求/鉴权/取图问题 |
| [07-config-deploy.md](07-config-deploy.md) | vite.config.ts、5 个 VITE_* 环境变量、nginx.conf、DO 构建部署 | 改配置/排障/部署 |
| [08-glossary.md](08-glossary.md) | 领域术语表（clip/帧/RRF/BM25/精排/embedding_ver/wujie…）带代码锚点 | 遇到不懂的黑话 |

## 4. 模块地图（速查）

```
knn-search-fe/
├── index.html                 # SPA 入口（#root + /src/main.tsx）
├── vite.config.ts             # base/端口5290//api 代理/Vitest 配置合一
├── nginx.conf                 # 生产静态托管（history 兜底 + wujie 跨域脚本头）
├── package.json               # mining-platform-fe，Node>=20.19
├── tsconfig.json / .app.json / .node.json   # project references，strict
├── public/                    # logo.png/svg + scenes/*.jpg（演示图，src 未引用）
└── S/                         # 39 个源码文件（含 9 个 *.test.*）
    ├── main.tsx               # createRoot + applyEmbeddedDocumentClass
    ├── App.tsx                # ConfigProvider(zhCN/主题) + BrowserRouter + 9 路由
    ├── runtime.ts             # wujie 嵌入态判定：apiBase/basename/弹层容器/高度链
    ├── types.ts               # 全部后端契约 TS 类型（314 行，唯一类型源）
    ├── styles.css             # 978 行全局样式（含 mp-embedded 高度链修复）
    ├── A/                     # 请求层：http.ts(拦截器) / search.ts / config.ts / frameImage.ts(blob取图)
    ├── P/                     # SearchPage(918行核心) / ComparePage / HistoryPage
    │   └── config/            # Datasources / Models / Indexes / Strategies / Storages 五配置页
    ├── C/                     # AppLayout / ClipResultCard / ClipStackViewer / FrameDetailDrawer
    │                          # FrameResultCard / FrameImage / KnnScoreRow / frameSort
    │                          # ScalarFilterPanel / OverflowPopover / BrandLogo
    └── test/setup.ts          # Vitest jsdom 环境（matchMedia mock）
```

## 5. 十条关键架构事实（改代码前必知）

1. **双运行形态**：独立调试台（无 `$wujie`，行为与改造前完全一致）与 wujie 嵌入态。一切差异收敛在 `S/runtime.ts`（isEmbedded/resolveApiBase/resolveBasename/getPopupMountNode/getModalContainer/applyEmbeddedDocumentClass），业务组件只调这些函数，勿在页面里直接判 `window.$wujie`。
2. **无全局状态库**：没有 Redux/Zustand/Context store，全部是页面级 `useState` + props 下钻 + `useMemo` 派生。跨页传参唯一通道是 React Router `navigate state`（历史重现 `SearchReplayState`，`P/HistoryPage.tsx` → `P/SearchPage.tsx` 一次性消费后 `replace` 清残留）。
3. **统一信封解包**：后端一律返回 `ApiEnvelope{success,code,message,data,timestamp,requestId}`；`A/http.ts` 响应拦截器校验 success 并把 `response.data` 替换为 `envelope.data`，业务层拿到的已是裸 data。失败统一抛 `ApiError(code,requestId,status,data)`。
4. **401 单飞刷新**：嵌入态并发 401 共享同一次宿主 `refreshAccessToken()`（`refreshAccessTokenOnce`，模块级 `refreshInFlight`），成功后原请求重试**一次**（`_retriedAfterRefresh` 标记）；独立态 401 不刷新直接抛错。
5. **帧图必须走 blob 通道**：`<img src>` 不能带 Authorization 头（门户门禁下必 401）。所有帧图经 `A/frameImage.ts` `loadFrameImage`：fetch→blob→objectURL，LRU 128、全局并发限 6（FIFO 槽位交接模型）、同 key 并发去重、缓存键含 token 尾 8 位。组件一律用 `C/FrameImage.tsx`，勿直接写 `<img src={mediaUrl}>`。
6. **帧图 URL 由前端拼**：`buildFrameMediaUrl`（`A/search.ts`）→ `{apiBase}/media/frame?uri=&storageCode=|indexCode=&width=`，后端代理读 BOS/OSS（支持 data.tar 字节范围读）。storageCode 优先于 indexCode。
7. **Clip 索引识别是前端启发式**：`isClipIndex`（`P/SearchPage.tsx` L56）= code 含 `-clip-` 或 collectionOrTable 含 `mining_clip_di`。索引命名不守约会被分错下拉框。
8. **排序/余弦过滤纯前端**：后端返回名次与各路分数；前端 `C/frameSort.ts` 按 image/text/bm25/fusion/rerank/time 重排（缺分沉底、同分按 finalRank），`passesCosine`（`C/KnnScoreRow.tsx`）取图/文向量 rawScore 最大值做最低余弦过滤（+1e-6 容差）。CLIP 模式沿用后端名次（`rankSortKey`）。
9. **密钥不回传**：数据源密码/模型 apiKey/存储 secretKey 后端加密落库，视图只回 `hasPassword/hasApiKey/hasSecretKey` 布尔；编辑表单打开时密钥字段置空，「留空不变」。
10. **嵌入态三处纠偏**：接口基址必须构建期注入 `VITE_EMBED_API_BASE`（缺省回落门户域大概率 404，console.error 响亮报错）；路由 basename 按 iframe pathname 剥宿主 innerPath 自适应（`VITE_EMBED_BASENAME` 可纠偏）；`html.mp-embedded` 类修复 100% 高度链与双滚动条（`S/styles.css` L964-978）。

## 6. 核心领域概念速览（详见 08-glossary.md）

- **帧（Frame）/ Clip**：帧是单张相机画面（docKey 唯一），Clip 是一段路采片段（clipId + cameraView 分组）；「文搜 Clip」检索整段驾驶行为描述。
- **三路召回**：IMAGE_VEC（图向量余弦）/ TEXT_VEC（文向量余弦）/ FULLTEXT_BM25（中文分词 BM25）。
- **融合**：WEIGHTED_RRF（加权倒数排名融合，常数 k）或 MINMAX_WEIGHTED（归一化线性加权）；≥2 路才生效。
- **精排（Rerank）**：融合后用 Reranker 模型对 Top-N 再排；rerankFailOpen 失败降级。
- **检索索引绑定**：数据源 + 表/集合 + Embedding 模型 + embedding_ver + 对象存储 的可检索视图。
- **StrategyOverride**：搜索页对策略模板的会话级覆盖，随请求下发，不落库。

## 7. 与其他项目的关系（详见 ../CROSS-PROJECT-MAP.md）

- **后端**：`knn-search`（本工作区 `../knn-search`）——消费 `B/SearchController.java`（/api/search）、`B/ConfigController.java`（/api/config）、`B/MediaController.java`（/api/media/frame）。后端另有 `/api/search/image/upload`（multipart）与 `B/InternalSemanticController.java`（/api/internal/semantic/**）**本前端未消费**。
- **宿主门户**：wujie 微前端主应用（公司门户，经 `$wujie.props` 提供 getAccessToken/refreshAccessToken/innerPath）；nginx CORS 白名单 `*.deepway-inc.com`。
- **同源先例**：技术栈参照 `machine-learning-platform-fe`；nginx 参照 `adc-portal-admin/nginx.conf`。
- **数据上游**：SelectDB / Milvus 向量库与 BOS/OSS 对象存储由后端 knn-search 直连，前端只经后端代理。