# 02 — 前端架构（knn-search-fe）

> 路径约定见 [AGENT.md](AGENT.md)。行号为勘探快照，定位以函数名/组件名为准。

## 1. 总体分层

```mermaid
graph TD
    subgraph 入口层
        HTML[index.html] --> MAIN[S/main.tsx<br/>applyEmbeddedDocumentClass + createRoot]
        MAIN --> APP[S/App.tsx<br/>ConfigProvider zhCN/主题 + AntApp + BrowserRouter]
    end
    subgraph 路由与布局
        APP --> LAYOUT[C/AppLayout.tsx<br/>侧栏Menu + Outlet<br/>嵌入态隐藏侧栏]
        LAYOUT --> SP[P/SearchPage.tsx]
        LAYOUT --> CP[P/ComparePage.tsx]
        LAYOUT --> HP[P/HistoryPage.tsx]
        LAYOUT --> CFG[P/config/* 五配置页]
    end
    subgraph 共享组件
        SP --> CRC[C/ClipResultCard.tsx]
        SP --> CSV[C/ClipStackViewer.tsx]
        SP --> FDD[C/FrameDetailDrawer.tsx]
        SP --> FRC[C/FrameResultCard.tsx]
        CP --> FRC
        CP --> FDD
        CRC --> FI[C/FrameImage.tsx]
        CSV --> FI
        FRC --> FI
        FDD --> FI
        CRC --> KSR[C/KnnScoreRow.tsx]
        SP --> FS[C/frameSort.ts]
        SP --> SFP[C/ScalarFilterPanel.tsx]
    end
    subgraph 请求层
        SP --> SAPI[A/search.ts searchApi]
        CP --> SAPI
        HP --> SAPI
        CFG --> CAPI[A/config.ts configApi]
        SP --> CAPI
        CP --> CAPI
        SAPI --> HTTP[A/http.ts axios实例+拦截器]
        CAPI --> HTTP
        FI --> FIMG[A/frameImage.ts loadFrameImage]
        FIMG -->|fetch blob| MEDIA[/api/media/frame/]
        HTTP -->|axios| BE[后端 knn-search :18090<br/>/api/search /api/config]
    end
    subgraph 运行时基座
        RT[S/runtime.ts<br/>isEmbedded/resolveApiBase/resolveBasename<br/>getPopupMountNode/getModalContainer]
        HTTP --> RT
        FIMG --> RT
        APP --> RT
        LAYOUT --> RT
    end
```

## 2. 路由架构（`S/App.tsx` L41-56）

- `BrowserRouter basename={resolveBasename()}`：独立态 `''`；嵌入态按 iframe pathname 剥宿主 innerPath 自适应（`S/runtime.ts` resolveBasename L59-81），`VITE_EMBED_BASENAME` 可强制纠偏。
- 全部路由嵌套在 `<Route element={<AppLayout/>}>` 布局路由下，`Outlet` 渲染子页。
- 9 条路由：`/`→Navigate `/search`；`/search`、`/compare`、`/history`、`/config/datasources`、`/config/models`、`/config/indexes`、`/config/strategies`、`/config/storages`；`*`→Navigate `/search`。**无懒加载、无路由守卫**（鉴权在请求层，见 06 文档）。
- 菜单与路由同源：`C/AppLayout.tsx` MENU_ITEMS（L17-33）key 即路径，`onClick` navigate；`selectedKeys=[location.pathname]`。嵌入态（isEmbedded）隐藏整个侧栏避免与宿主双菜单（L39-58）。

## 3. 组件架构

### 3.1 页面组件（`S/pages/`）

| 页面 | 职责 | 关键内部结构 |
|---|---|---|
| `P/SearchPage.tsx`（918 行） | 三模式检索工作台 | mode Segmented；override/clipOverride 双策略覆盖态；runSearch 三分支；结果区 Clip/帧双视图；FrameDetailDrawer + ClipStackViewer 两抽屉 |
| `P/ComparePage.tsx` | A/B 对比 | variants 数组（2~3 组）；sharedDocKeys useMemo 计共同命中；后端 overlaps 统计展示 |
| `P/HistoryPage.tsx` | 历史分页 | load(page) + Table pagination；replayStateFor → navigate('/search',{state}) |
| `P/config/DatasourcesPage.tsx` | 数据源 CRUD | 探活 handleTest / 表集合 handleBrowseCollections；引擎切换联动默认端口（SELECTDB 9030 / MILVUS 19530） |
| `P/config/ModelsPage.tsx` | 模型 CRUD | Embedding/Reranker 双 Tab 双 Form 双 Modal；试跑 testEmb/testRr |
| `P/config/IndexesPage.tsx` | 索引绑定 CRUD | load 四资源 Promise.all 联查；dsMap/modelMap/storageMap 渲染关联名 |
| `P/config/StrategiesPage.tsx` | 策略模板 CRUD | 通道开关/权重/融合/精排全字段表单 |
| `P/config/StoragesPage.tsx` | 对象存储 CRUD | BOS/OSS；secretKey 留空不变 |

五配置页共享同一模式：`load(useCallback)` + `useEffect(load)` + Table + Modal(Form.useForm) + `handleSave`（validateFields → create/update → message → load）+ Popconfirm 删除 + `getModalContainer` 弹层挂载。表单校验失败（`errorFields` in e）静默返回不弹错。

### 3.2 共享组件（`S/components/`）

| 组件 | 职责 | 要点 |
|---|---|---|
| `C/AppLayout.tsx` | 布局壳 | 嵌入态 `app-shell-embedded` 类 + 隐藏侧栏 |
| `C/ClipResultCard.tsx` | Clip 结果卡 | 导出纯函数 `clipItemsToGroups`（CLIP 模式）/`groupResultsByClip`（帧聚合模式）；悬停 800ms 轮播 + loadFrameImage 预热；胶片条/左右步进/播放暂停 |
| `C/ClipStackViewer.tsx` | 帧堆叠查看抽屉 | Drawer width 760；键盘 ←/→ 翻页（输入框聚焦时豁免）；后两张 640px 叠影 + 160px 缩略图条；「以此图搜图」 |
| `C/FrameDetailDrawer.tsx` | 帧详情抽屉 | Drawer width 680；Descriptions 全字段 + 各路召回得分拆解 Table（rank/rawScore/normalizedScore/contribution） |
| `C/FrameResultCard.tsx` | 单帧卡片 | sharedHighlight 共同命中绿框；onSelect 开详情；onSearchSimilar 以图搜图 |
| `C/FrameImage.tsx` | 鉴权图片 | useEffect loadFrameImage(src)→objectURL；disposed 防卸载后 setState；失败回调 onError |
| `C/KnnScoreRow.tsx` | 分数行 | KNN图/KNN文/BM25/融合/精排/帧排名；当前排序键高亮 is-sort-key；导出 cosineSimilarity/passesCosine |
| `C/frameSort.ts` | 排序纯函数 | 6 键；defaultFrameSort/rankSortKey/frameSortAvailable/sortFrames/compareByFrameSort/frameSortBadge |
| `C/ScalarFilterPanel.tsx` | 标量过滤 | 13 个字段控件；DEFAULT_SCALAR_FILTER={cameraViews:['front_wide']}；patch 合并 |
| `C/OverflowPopover.tsx` | 溢出全文气泡 | 克隆节点测量 + ResizeObserver + fonts.ready 复测；溢出才包 Popover |
| `C/BrandLogo.tsx` | 品牌 logo | `import.meta.env.BASE_URL` 感知，防 VITE_APP_BASE 下绝对路径 404 |

## 4. 请求层架构（`S/api/`）

- **唯一 axios 实例** `http`（`A/http.ts` L18-22）：`baseURL=resolveApiBase()`（模块加载时求值一次）、timeout 120s、JSON 头。
- **两个 API 模块**：`A/search.ts` searchApi（5 方法）+ buildFrameMediaUrl；`A/config.ts` configApi（29 方法）。全部 `.then(r=>r.data)` 返回裸数据（信封已被拦截器解包）。
- **独立 fetch 通道**：`A/frameImage.ts` 不走 axios（需要 blob + 自定义并发控制），但复用 `refreshAccessTokenOnce` 与 runtime 鉴权判定。
- 详见 [04-api.md](04-api.md)（端点清单）与 [06-data-flows.md](06-data-flows.md)（拦截器/错误/取图）。

## 5. 状态管理架构

**无全局 store**。状态三类：

1. **页面局部态**（useState）：SearchPage 约 25 个 useState（mode/indexCode/clipIndexCode/strategyCode/override/clipOverride/queryText/imageBase64/imageUrl/frameUri/topK/filter/minCosine/searching/response/clipResponse/selectedItem/clipViewer/resultView/frameSort…，`P/SearchPage.tsx` L85-142）。派生数据一律 useMemo（visibleItems/sortedFrames/clipGroups/visibleClipItems/behaviorClipGroups/behaviorRankSort，L181-206）。
2. **模块级单例态**：`A/http.ts` refreshInFlight（401 单飞）；`A/frameImage.ts` cache/inflight/running/queue（取图缓存与限流）。
3. **跨页一次性传参**：React Router navigate state。`SearchReplayState`（`P/HistoryPage.tsx` L10-20）→ SearchPage useEffect 消费（L149-170）：存入 replayRef → 立即 `navigate(pathname,{replace:true,state:null})` 清残留防刷新重放 → 恢复 mode/queryText/filter；异步加载的默认索引/策略用 replayRef 守卫不覆盖重放值（L219-258）。

## 6. wujie 嵌入态双形态架构（`S/runtime.ts`）

```mermaid
graph LR
    subgraph 独立调试台
        A1[无 $wujie] --> A2[apiBase=/api 或 VITE_API_BASE_URL]
        A1 --> A3[basename='']
        A1 --> A4[弹层挂 document.body]
        A1 --> A5[显示自带侧栏]
        A1 --> A6[请求不带 Authorization]
    end
    subgraph wujie 嵌入态
        B1[window.__POWERED_BY_WUJIE__ / $wujie] --> B2[apiBase=VITE_EMBED_API_BASE<br/>缺省回落 wujie origin+/api 并 console.error]
        B1 --> B3[basename=pathname 剥 innerPath<br/>VITE_EMBED_BASENAME 纠偏]
        B1 --> B4[Popup 挂触发点父级<br/>Modal/Drawer 挂 #root]
        B1 --> B5[隐藏侧栏 app-shell-embedded]
        B1 --> B6[Bearer 门禁卡 + 401 单飞刷新]
        B1 --> B7[html.mp-embedded 高度链修复]
    end
```

- 判定：`isEmbedded()` = `window.__POWERED_BY_WUJIE__ || window.$wujie`（L23-25）。
- 宿主契约 `WujieProps`（L6-14）：`getAccessToken()/getAccessTokenExpiresAt()/refreshAccessToken()/innerPath/basePath`。
- 弹层：`getPopupMountNode`（ConfigProvider getPopupContainer，嵌入态挂触发点父级保证落在 wujie 隔离罩内）；`getModalContainer`（Modal/Drawer getContainer，嵌入态挂 `#root`）。
- 高度链：`applyEmbeddedDocumentClass` 给 `<html>` 打 `mp-embedded`；`S/styles.css` L964-978 补 `#root/.ant-app{height:100%}`、清 `body min-height:100vh`，否则内部滚动失效/双滚动条。

## 7. 主题与样式

- antd 主题 token 在 `S/App.tsx` L20-38：主色 `#165DFF`、圆角 12、布局底色 `#f5f7fa`、Table 头 `#f7f8fa`；locale zhCN。
- 手写全局样式 `S/styles.css`（978 行）：app-shell 布局、frame-gallery-grid/clip-gallery-grid 结果网格、clip-stack 叠卡、knn-score 分数徽章、mp-embedded 修复等。无 CSS Modules / Tailwind。