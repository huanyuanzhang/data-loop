# 08 — 术语表（knn-search-fe）

> 路径约定见 [AGENT.md](AGENT.md)。每条术语带代码锚点，可跳转验证。

## 检索领域

| 术语 | 释义 | 代码锚点 |
|---|---|---|
| **帧（Frame）** | 单张相机画面，检索最小单元；业务键 docKey，含 frameTs/clipId/cameraView/frameId/frameUri/captionZh 等 | `S/types.ts` FrameDocument L187-206 |
| **Clip / 片段** | 一段路采数据（clipId + cameraView 标识）；结果卡按 `clipId::cameraView` 聚帧 | `C/ClipResultCard.tsx` groupResultsByClip L77-101 |
| **文搜 Clip / 整段驾驶行为** | CLIP 模式：按整段行为描述（如「左侧轿车切入加塞」）检索片段，返回 clip 文档 + 段内帧序列 | `P/SearchPage.tsx` runSearch CLIP 分支 L304-319；`S/types.ts` ClipSearchItem L251-261 |
| **clipBehavior** | Clip 整段行为元信息：captionZh/tags/scene/整段分 scoreItem/封面 coverIndex | `C/ClipResultCard.tsx` ClipBehaviorMeta L11-17 |
| **三路召回 / 通道（Channel）** | IMAGE_VEC 图向量、TEXT_VEC 文向量、FULLTEXT_BM25 中文分词；≥2 路才融合 | `S/types.ts` SearchChannel L25；SearchPage activeChannelCount L289-292 |
| **KNN 图 / KNN 文** | 图/文向量余弦相似度（向量 L2 归一化后内积即余弦），卡片分数徽章 | `C/KnnScoreRow.tsx` L33-42 |
| **BM25** | 中文分词全文检索得分，尺度与余弦不同（保留 2 位小数展示） | `C/KnnScoreRow.tsx` L43-47；FulltextMatchMode `S/types.ts` L24 |
| **分词模式** | MATCH_ANY 任一词 / MATCH_ALL 全部词 / MATCH_PHRASE 短语 | `S/types.ts` L24；SearchPage 分词 Select L684-697 |
| **融合（Fusion）** | 多路结果合成一条排序：WEIGHTED_RRF 加权倒数排名融合（常数 k 越大越削弱名次差异）/ MINMAX_WEIGHTED 归一化线性加权 | `S/types.ts` FusionMethod L23；SearchPage 融合面板 L659-683 |
| **RRF 常数 k** | 加权 RRF 的平滑常数，默认 60 | SearchPage override 默认 L101；StrategiesPage rrfK 表单 L210 |
| **精排（Rerank）** | 融合后用 Reranker 模型对 Top-N 再排；rerankScore/rankDelta（位次变化）；rerankFailOpen=失败降级不阻塞 | `S/types.ts` FusedResultItem L216-225、SearchStrategyConfig L140-143 |
| **Reranker 输入模态** | IMAGE_TEXT（缩略图+描述）/ TEXT_ONLY（仅文本） | `S/types.ts` RerankerInputMode L22；ModelsPage L381-388 |
| **finalScore / fusedScore** | finalScore=当前生效排序分（精排开即精排分）；fusedScore=融合分 | `S/types.ts` L219-220；FrameDetailDrawer L51-57 |
| **channelScores 拆解** | 每路 rank/rawScore/normalizedScore/contribution（加权贡献） | `S/types.ts` ChannelScoreDetail L208-214；FrameDetailDrawer 拆解表 L85-98 |
| **最低余弦相似度（minCosine）** | 纯前端过滤：取图/文 rawScore 最大值 ≥ 阈值（+1e-6 容差）；0=不限 | `C/KnnScoreRow.tsx` cosineSimilarity/passesCosine L4-16 |
| **TopK** | 返回条数（搜索页默认 30 上限 500；对比页默认 15 上限 100）；recallTopK=单路召回数（默认 100） | SearchPage L132/L559；ComparePage L63 |
| **耗时拆解（latency）** | 编码/各路召回/融合/精排/总耗时 ms，结果区耗时条展示 | `S/types.ts` SearchLatencyBreakdown L227-236；SearchPage L744-787 |
| **以图搜图** | 用结果帧 frameUri 作参考图立即再检索（免上传），handleSearchSimilar 闭环 | `P/SearchPage.tsx` L387-394 |
| **frameUri** | 帧图对象存储地址，形如 `bos://<bucket>/.../data.tar#data/xxx.jpg`（tar 内偏移） | SearchPage placeholder L496；StoragesPage 副标题 L81 |
| **标量过滤（ScalarFilter）** | 智驾属性预过滤：时间窗/相机视角/城市/车辆/车速/接管/送标/天气/光照/道路/标签等 | `S/types.ts` L168-185；`C/ScalarFilterPanel.tsx` |
| **送标（labeled）/ 接管（hasTakeover）** | 帧是否已送人工标注 / 是否发生人工接管 | `S/types.ts` FrameDocument L200-201；ScalarFilterPanel L86-109 |
| **相机视角（cameraView）** | front_wide 前广 / front_tele 前长焦 / rear 后视 / side_left / side_right；默认过滤仅前广 | `C/ScalarFilterPanel.tsx` CAMERA_OPTIONS L14-20、DEFAULT_SCALAR_FILTER L10-12 |

## 配置领域

| 术语 | 释义 | 代码锚点 |
|---|---|---|
| **向量数据源（Datasource）** | SelectDB/Doris（MySQL JDBC，默认端口 9030）或 Milvus（REST v2，默认 19530）连接配置 | `S/types.ts` VectorDatasourceView L50-68；DatasourcesPage L60/L221 |
| **探活（test）** | 一键连通性检查，返回 ConnectionCheckResult{ok,message,latencyMs,details}；数据源另存 lastCheckStatus | `A/config.ts` test* 方法；DatasourcesPage handleTest L91-106 |
| **表/集合探测（collections）** | 列出数据源内表（SelectDB）或集合（Milvus） | `A/config.ts` listCollections L34-35 |
| **Embedding 模型** | 向量化服务：QWEN3_VL_HTTP（/embed/base64）或 OPENAI_COMPAT（/v1/embeddings）；dimension（MRL 维度）/normalize（L2）/modalities/默认 Instruction | `S/types.ts` EmbeddingModelView L70-89；ModelsPage L314-327 |
| **Instruction** | 多模态 Embedding 的指令前缀（文搜图/图搜图各一默认值），检索时可覆盖 | ModelsPage 默认值 L151-152；TextSearchPayload.instruction `A/search.ts` L19 |
| **检索索引绑定（Index）** | 数据源+表/集合+图/文 Embedding 模型+embedding_ver+对象存储 绑成的可检索视图；检索请求只带 indexCode | `S/types.ts` RetrievalIndexConfig L108-123；IndexesPage 副标题 L88 |
| **embedding_ver / embeddingVerFilter** | 同表多模型向量隔离版本号；索引绑定过滤值 | `S/types.ts` L114；IndexesPage L225-227 |
| **fieldMappingJson** | 字段映射 JSON，`{}`=按 SelectDB/Milvus 默认表结构自动映射 | `S/types.ts` L118；IndexesPage L235-237 |
| **策略模板（Strategy）** | 通道开关/权重/融合/精排的可复用配置；isDefault 全局默认 | `S/types.ts` SearchStrategyConfig L125-148；StrategiesPage |
| **StrategyOverride** | 搜索页对模板的会话级覆盖（全 optional），随请求下发不落库；TEXT/IMAGE 用 override，CLIP 用 clipOverride 双态隔离 | `S/types.ts` L150-166；SearchPage L93-126/L284-288 |
| **对象存储（Storage）** | BOS（百度云，支持 data.tar+index.parquet 字节范围读）/ OSS（阿里云）；帧图预览代理与以图搜图用 | `S/types.ts` ObjectStorageView L34-48；StoragesPage 副标题 L81 |
| **留空不变** | 密钥编辑约定：视图只回 has* 布尔，编辑表单密钥置空，提交空值=保持原密钥 | ModelsPage L207/L277；DatasourcesPage L66；StoragesPage L126 |
| **Clip 索引启发式（isClipIndex）** | code 含 `-clip-` 或 collectionOrTable 含 `mining_clip_di` → 归入 Clip 索引下拉 | `P/SearchPage.tsx` L56-58 |

## 运行形态与请求层

| 术语 | 释义 | 代码锚点 |
|---|---|---|
| **wujie / 嵌入态** | 公司门户微前端框架；`window.__POWERED_BY_WUJIE__/$wujie` 判定；宿主经 props 提供 token 与 innerPath | `S/runtime.ts` isEmbedded L23-25、WujieProps L6-14 |
| **独立调试台** | 无 $wujie 的独立运行形态，所有 runtime 函数保持改造前行为 | `S/runtime.ts` 头注释 L1-4 |
| **门禁卡 / Bearer** | 嵌入态宿主 getAccessToken() 注入 Authorization 头 | `A/http.ts` L25-31 |
| **401 单飞刷新** | 并发 401 共享一次宿主 refreshAccessToken，成功后重试一次 | `A/http.ts` refreshAccessTokenOnce L36-45、L74-82 |
| **ApiEnvelope / 信封解包** | 后端统一响应壳；拦截器校验 success 并把 data 替换为 envelope.data | `S/types.ts` L1-8；`A/http.ts` L51-68 |
| **ApiError** | 统一错误类：message/code/requestId/status/data | `A/http.ts` L5-16 |
| **blob 取图通道** | fetch→blob→objectURL 的鉴权帧图加载（img 直连必 401） | `A/frameImage.ts` loadFrameImage L70-107；`C/FrameImage.tsx` |
| **LRU 128 / 并发限 6** | 帧图缓存上限与全局并发上限；槽位交接模型防限流突破 | `A/frameImage.ts` L12-13/L34-51/L53-61 |
| **token 尾缀缓存键** | 缓存键含 token 尾 8 位，刷新后旧缓存自然失效 | `A/frameImage.ts` L25-32 |
| **媒体代理（/media/frame）** | 后端代理读 BOS/OSS 帧图；前端拼 uri+storageCode|indexCode+width | `A/search.ts` buildFrameMediaUrl L57-70；后端 `B/MediaController.java` L33 |
| **basename 纠偏** | 嵌入态按 iframe pathname 剥宿主 innerPath 得路由前缀；VITE_EMBED_BASENAME 强制 | `S/runtime.ts` resolveBasename L59-81 |
| **mp-embedded 高度链** | html 打标修复 #root/.ant-app 100% 高度断裂与 wujie 双滚动条 | `S/runtime.ts` applyEmbeddedDocumentClass L100-104；`S/styles.css` L964-978 |
| **弹层容器纠偏** | Popup 挂触发点父级 / Modal、Drawer 挂 #root，保证落在 wujie 隔离罩内 | `S/runtime.ts` getPopupMountNode L84-87、getModalContainer L90-93 |
| **历史重现（Replay）** | navigate state 一次性传参恢复检索条件；不自动执行、图搜参考图不可还原 | `P/HistoryPage.tsx` SearchReplayState L10-20；SearchPage L149-170 |
| **共同命中（sharedHighlight）** | A/B 对比中 ≥2 组命中的 docKey，绿框+徽章 | `P/ComparePage.tsx` sharedDocKeys L103-115；FrameResultCard L43/L72 |
| **重合率 / Jaccard** | 后端计算的两组 Top-K 交集占比 / 交并比 | `S/types.ts` CompareResponse.overlaps L287-297；ComparePage L331-337 |
| **排序键（FrameSortKey）** | image/text/bm25/fusion/rerank/time 六种；缺分沉底、同分按 finalRank、时间升序 | `C/frameSort.ts` L3、compareFrameSort L111-131 |
| **rankSortKey** | CLIP/对比页沿用后端名次的排序键推断：精排优先→单路→融合 | `C/frameSort.ts` L34-49 |
| **DO / DO 前端构建机** | 公司部署平台；前端独立构建（nvm+nexus），产物 dist 由 nginx:static-v3 托管 | `README.md` L5/L10；`nginx.conf` 头注释 |