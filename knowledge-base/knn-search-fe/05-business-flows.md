# 05 — 核心用户流（knn-search-fe）

> 路径约定见 [AGENT.md](AGENT.md)。每条流给出：入口 → 函数级调用链 → 数据去向。
> 行号为勘探快照，定位以函数名/组件名为准。后端内部实现见 knn-search 知识库（本文件只到 HTTP 边界）。

## 流 1：文搜图（TEXT 模式，三路召回 + 融合 + 精排）

### 时序图

```mermaid
sequenceDiagram
    participant U as 用户
    participant SP as SearchPage
    participant SA as searchApi(A/search.ts)
    participant HT as http(A/http.ts)
    participant BE as knn-search /api/search/text
    participant FS as frameSort.ts
    participant CRC as ClipResultCard
    participant FI as FrameImage/frameImage
    U->>SP: 输入场景描述 + 回车/执行检索
    SP->>SP: runSearch() 校验 indexCode/queryText
    SP->>SA: searchByText({indexCode,strategyCode,strategyOverride,queryText,filter,topK})
    SA->>HT: POST /search/text
    HT->>BE: axios（嵌入态带 Bearer）
    BE-->>HT: ApiEnvelope<SearchResponse>
    HT-->>SA: 拦截器解包 → SearchResponse
    SA-->>SP: setResponse(res)
    SP->>FS: defaultFrameSort({searchKind:'TEXT',通道开关,items})
    SP->>SP: useMemo visibleItems=passesCosine 过滤
    SP->>SP: clipGroups=groupResultsByClip / sortedFrames=sortFrames
    SP->>CRC: 渲染 Clip 卡片（或 FrameResultCard 帧视图）
    CRC->>FI: buildFrameMediaUrl(width 480) → loadFrameImage
    FI->>BE: GET /media/frame（fetch blob，鉴权）
    BE-->>FI: image bytes → objectURL → <img>
```

### 函数级调用链（`P/SearchPage.tsx`）

1. 挂载 `useEffect`(L208-261)：`Promise.all([configApi.listIndexes(), listStrategies(), listRerankerModels()])` → 仅留 enabled 索引/精排模型 → 默认索引 `defaultFrame = activeIdxs.find(!isClipIndex)`、默认策略 `isDefault ?? strats[0]` → `applyStrategyPreset(def,false)`(L263-282) 写入 override（通道重置为仅图向量）。
2. 输入：`Input.onPressEnter` / Button onClick → `runSearch()`(L295-376)。
3. `runSearch` TEXT 分支(L320-343)：校验 targetIndex（空则 warning「请先创建检索索引」）与 text 非空 → `searchApi.searchByText({indexCode, strategyCode, strategyOverride:override, queryText, filter, topK})` → `setResponse(res)` + `setClipViewer(null)` → `setFrameSort(defaultFrameSort({searchKind:'TEXT', enableImageVec/TextVec/Fulltext, rerankEnabled, items}))`。
4. 排序默认值语义（`C/frameSort.ts` defaultFrameSort L56-79）：精排开且有分→`rerank`；仅一路有分→该路；多路→`fusion`。
5. 派生渲染：`visibleItems`(L181-184)=`response.items.filter(passesCosine(item,minCosine))`（`C/KnnScoreRow.tsx` L12-16：取 IMAGE_VEC/TEXT_VEC rawScore 最大值，+1e-6 容差）→ `clipGroups=groupResultsByClip(visibleItems,frameSort)`(L186) / `sortedFrames=sortFrames(...)`(L185)。
6. `groupResultsByClip`（`C/ClipResultCard.tsx` L77-101）：按 `clipId::cameraView` 聚帧 → 帧按 frameTs/frameOffsetMs 时间序 → best=当前排序键最优帧 → 组间按 best 排序。
7. 结果区(L792-897)：resultView='clip' → ClipResultCard 网格；'frame' → FrameResultCard 网格；耗时条(L772-787) 展示 latency 拆解 + channelRecallCounts + warnings Alert。
8. 失败：catch → `message.error(getErrorMessage(e))`；finally `setSearching(false)`（searching 期间 GallerySkeleton 骨架屏）。

**数据去向**：请求体含 StrategyOverride（会话级调参不落库）；后端落检索历史（见流 6）。

## 流 2：文搜 Clip（CLIP 模式，整段驾驶行为）

### 时序图

```mermaid
sequenceDiagram
    participant U as 用户
    participant SP as SearchPage
    participant SA as searchApi
    participant BE as knn-search /api/search/clip
    participant CG as clipItemsToGroups
    participant CRC as ClipResultCard
    participant CSV as ClipStackViewer
    U->>SP: Segmented 切「文搜 Clip」+ 输入行为描述
    SP->>SA: searchClips({indexCode:clipIndexCode,frameIndexCode:indexCode,strategyOverride:clipOverride,queryText,filter,topK})
    SA->>BE: POST /search/clip
    BE-->>SP: ClipSearchResponse{items:[{clip,frames[],channelScores}]}
    SP->>SP: visibleClipItems=passesCosine(整段分)
    SP->>CG: clipItemsToGroups(visibleClipItems)
    CG-->>SP: ClipGroup[]（含 clipBehavior 元信息）
    SP->>CRC: 渲染（封面=coverIndex，整段 caption/tags）
    U->>CRC: 点击卡片
    CRC->>SP: onOpen(frameIndex) → setClipViewer({group,frameIndex,order})
    SP->>CSV: 打开帧堆叠抽屉（整段行为盒 + 逐帧翻看）
```

### 函数级调用链

1. 模式切换 Segmented onChange(L409-413)：setMode + 清 clipViewer/selectedItem。CLIP 索引下拉用 `clipIndexes`（`isClipIndex` L56-58：code 含 `-clip-` 或表名含 `mining_clip_di`）。
2. `runSearch` CLIP 分支(L304-319)：text 空 → warning「请输入整段驾驶行为描述」→ `searchApi.searchClips({indexCode:clipIndexCode, frameIndexCode:indexCode||undefined, strategyOverride:clipOverride, queryText, filter, topK})`（**不传 strategyCode**，CLIP 只用 override）→ setClipResponse。
3. `visibleClipItems`(L188-204)：把 ClipSearchItem 临时包成 FusedResultItem（document=item.clip）过 passesCosine。
4. `clipItemsToGroups`（`C/ClipResultCard.tsx` L28-75）：frames 空则回落 `[item.clip]`；帧按 `compareFrameTime`(L103-107) 时间序；封面 cover=中间帧，若 clip.frameUri 命中某帧则用该帧；产出 `clipBehavior{captionZh,tags,scene,scoreItem,coverIndex}`。
5. `behaviorRankSort=rankSortKey(visibleClipItems)`(L206)：**沿用后端名次**——有精排分→rerank，单路→该路，多路→fusion（`C/frameSort.ts` L34-49）。
6. 渲染(L823-851)：ClipResultCard 传 `sortKey=behaviorRankSort`；卡片 body 显示整段 captionZh（OverflowPopover 全文）+ KnnScoreRow(整段分)。
7. 点击 → `onOpen(cursor)` → `setClipViewer` → ClipStackViewer（流 4）。

## 流 3：图搜图（IMAGE 模式）与「以图搜图」闭环

### 时序图

```mermaid
sequenceDiagram
    participant U as 用户
    participant SP as SearchPage
    participant FRC as FrameResultCard/抽屉
    participant SA as searchApi
    participant BE as knn-search /api/search/image
    U->>SP: 上传参考图（Upload.Dragger）
    SP->>SP: fileToBase64(FileReader.readAsDataURL) → setImageBase64
    U->>SP: 执行检索
    SP->>SA: searchByImage({indexCode,imageBase64|imageUrl|frameUri,queryText?,filter,topK})
    SA->>BE: POST /search/image
    BE-->>SP: SearchResponse → setResponse + defaultFrameSort('IMAGE')
    U->>FRC: 点结果卡「以图搜图」
    FRC->>SP: onSearchSimilar(item)
    SP->>SP: handleSearchSimilar：setMode('IMAGE')+setFrameUri(item.document.frameUri)
    SP->>SA: runSearch(frameUri) 立即再检索（免上传）
    SA->>BE: POST /search/image {frameUri}
    BE-->>SP: 新一轮 SearchResponse
```

### 函数级调用链

1. 三种参考图输入互斥（后填清前）：
   - 上传：`Upload.Dragger.beforeUpload`(L446-452) → `fileToBase64`(L75-82) → setImageBase64，清 imageUrl/frameUri，`return false` 阻止 antd 自动上传。
   - URL：Input onChange(L486-491) 清 base64/frameUri。
   - 已有帧 URI：Input onChange(L498-503) 清 base64/imageUrl（placeholder 提示 `bos://.../data.tar#data/xxx.jpg`）。
   - 可选组合文本 queryText（多模态「图+文」）。
2. `runSearch` else 分支(L344-369)：三者皆空 → warning → `searchApi.searchByImage({indexCode, imageBase64:overrideFrameUri?undefined:..., imageUrl:..., frameUri:uriToUse, queryText:text||undefined, filter, topK})` → setResponse → `defaultFrameSort({searchKind:'IMAGE',...})`（有图向量分→image，否则 fusion）。
3. **以图搜图闭环** `handleSearchSimilar`(L387-394)：item.document.frameUri 存在 → setMode('IMAGE') + 清 base64/imageUrl + setFrameUri → `runSearch(item.document.frameUri)`（overrideFrameUri 参数绕过 mode 判断直接走图搜分支，且不带旧 base64/url）。
4. 触发点：FrameResultCard 底部按钮(L83-98)、FrameDetailDrawer extra 按钮(L30-42)、ClipStackViewer extra 按钮(L96-108)——抽屉先 onClose 再 onSearchSimilar。
5. `clearImageQuery`(L380-385)：一键清四种输入。

## 流 4：Clip 卡片交互 → 帧堆叠查看（ClipStackViewer）

### 函数级调用链

1. **悬停播放**（`C/ClipResultCard.tsx`）：onMouseEnter(L175-180) 多帧时 setCursor(0)+setPlaying(true) → useEffect(L139-153) 预热全部帧 `loadFrameImage(url).catch(()=>{})`（并发限流在 frameImage 内部）→ useEffect(L155-161) `setInterval 800ms` 轮播 cursor；onMouseLeave 停播回封面 poster。
2. 步进/胶片条：`step(±1)`(L163-170) 停播移 cursor；filmstrip 按钮(L257-273) 直达某帧；OverflowPopover onPeek 停播防遮挡。
3. 点击封面/body → `onOpen(cursor)` → SearchPage `setClipViewer({group,frameIndex,order})`(L834/L863)。
4. **ClipStackViewer**（`C/ClipStackViewer.tsx`）：
   - useEffect(L51-55)：group 变化时 clamp initialIndex、清 failed。
   - useEffect(L57-73)：window keydown ←/→ 翻页（INPUT/TEXTAREA/contentEditable 聚焦时豁免）。
   - 舞台：当前帧原图 + 后两张 640px 叠影（`behind=frames.slice(index+1,index+3)`）；底部 160px 缩略图条直达；封面帧徽标（behavior→coverIndex，否则 `bestFrameIndex` 按排序键）。
   - behavior 模式顶部「整段驾驶行为」盒（captionZh + tags + 整段 KnnScoreRow）；帧模式底部单帧 KnnScoreRow + captionZh。
   - extra「以此图搜图」→ onClose + onSearchSimilar(frame)（接流 3）。
   - 取图失败：failed[index] → 「无帧图」兜底（FrameImage onError 回调）。
5. 帧详情抽屉（帧视图点击卡片）：`setSelectedItem` → `C/FrameDetailDrawer.tsx`：原图 + Descriptions 全字段 + 各路得分拆解 Table（channel/rank/rawScore/normalizedScore/contribution）。

## 流 5：A/B 对比（ComparePage）

### 时序图

```mermaid
sequenceDiagram
    participant U as 用户
    participant CP as ComparePage
    participant SA as searchApi
    participant BE as knn-search /api/search/compare
    U->>CP: 统一 Query + 2~3 组 variants(indexCode+strategyCode)
    CP->>CP: runCompare() 校验每组 indexCode/查询非空
    CP->>SA: compare({mode,queryText|imageBase64|imageUrl,filter,topK,variants})
    SA->>BE: POST /search/compare（后端并发执行各组）
    BE-->>CP: CompareResponse{variants[],overlaps[],totalMs}
    CP->>CP: sharedDocKeys useMemo：docKey 出现≥2组 → 共同命中集
    CP->>CP: 渲染 overlaps 统计（重合率/Jaccard）+ 各列 FrameResultCard
    U->>CP: 点击某帧 → setDrawerState → FrameDetailDrawer
```

### 函数级调用链（`P/ComparePage.tsx`）

1. 挂载(L78-100)：listIndexes+listStrategies → 方案 A=索引[0]+策略[0]，方案 B=索引[1]+策略[1]（缺省回落）。
2. variants 编辑(L209-267)：label 可改名、索引/策略下拉；「增加第 3 组」(L297-313) 上限 3、>2 可删。
3. `runCompare`(L117-147)：校验 → `searchApi.compare({mode, queryText, imageBase64, imageUrl, filter, topK, variants})` → setResult。**并发与重合度计算在后端**，前端只展示。
4. `sharedDocKeys`(L103-115)：各组先 passesCosine 过滤再取 docKey 计数，≥2 组命中 → Set；FrameResultCard `sharedHighlight` 绿框 + 「共同命中」徽章。
5. 统计 Alert(L324-340)：`overlaps[].overlap.intersectionCount / overlapRatio*100 / jaccard*100`。
6. 各列排序键 `rankSortKey(v.response.items)`（沿用后端名次）；点击卡片 → drawerState{item,indexCode,storageCode} → FrameDetailDrawer（该列自己的索引/存储上下文）。

## 流 6：检索历史 → 一键重现（跨页 state 传参）

### 时序图

```mermaid
sequenceDiagram
    participant U as 用户
    participant HP as HistoryPage
    participant SA as searchApi
    participant BE as knn-search /api/search/history
    participant RR as React Router navigate state
    participant SP as SearchPage
    U->>HP: 进入/翻页
    HP->>SA: listHistory(page,20)
    SA->>BE: GET /search/history
    BE-->>HP: PageResult<SearchHistoryRecord>
    U->>HP: 点「重现」
    HP->>HP: replayStateFor(record)（IMAGE 只带 imageHint）
    HP->>RR: navigate('/search',{state:SearchReplayState})
    RR->>SP: location.state.replay
    SP->>SP: replayRef.current=replay → navigate(replace,state:null) 清残留
    SP->>SP: setMode/setQueryText/setFilter(JSON.parse 容错)
    SP->>SP: 配置加载回调按 replayRef 恢复索引/策略（守卫默认值不覆盖）
    U->>SP: 手动点「执行检索」完成重放
```

### 函数级调用链

1. `P/HistoryPage.tsx` `load`(L52-63)：`searchApi.listHistory(p,20)` → rows/total；Table pagination onChange → setPage → useEffect 重拉。
2. 「重现」按钮(L117)：`navigate('/search',{state:replayStateFor(r)})`。
3. `replayStateFor`(L22-43)：`IMAGE_TO_IMAGE` → mode:'IMAGE' + imageHint（**参考图不可还原**）；`TEXT_TO_CLIP` → mode:'CLIP'；其余 → 'TEXT'；携带 queryText/indexCodes/strategyCode/filterJson/historyId。
4. `P/SearchPage.tsx` 消费 useEffect(L149-170)：replayRef 存值 → **立即 `navigate(location.pathname,{replace:true,state:null})`** 防刷新重放 → setMode；IMAGE 模式 `message.info` 提示重新上传后 return；TEXT/CLIP 恢复 queryText + `JSON.parse(filterJson)`（损坏静默忽略，合并 DEFAULT_SCALAR_FILTER）。
5. 配置加载回调(L219-258)：replayIndex=indexCodes 首值；CLIP 重放写 clipIndexCode + clipOverride（不动 TEXT override）；TEXT/IMAGE 写 indexCode + `applyStrategyPreset(replayStrategy,false)`；重放值为空回落默认，避免死胡同。
6. **不自动执行检索**——恢复条件后由用户手动触发（图搜需重新上传）。

## 流 7：基建配置 CRUD + 探活试跑（五配置页通用模式）

### 函数级调用链（以 `P/config/DatasourcesPage.tsx` 为例，其余四页同构）

1. `load`(L42-51,useCallback) → `configApi.listDatasources()` → setRows；useEffect(load) 挂载拉取。
2. 新增 `openCreate`(L57-62)：resetFields + 默认值（engineType:'SELECTDB',port:9030）→ Modal；引擎切换联动端口（L221：MILVUS→19530）。
3. 编辑 `openEdit`(L64-68)：`setFieldsValue({...row, password:''})`——**密钥置空，留空不变**。
4. `handleSave`(L70-89)：`form.validateFields()` → create/update → message.success → 关 Modal → load()；`errorFields` 校验失败静默。
5. 删除：Popconfirm onConfirm → `configApi.deleteDatasource(id)` → load()。
6. 探活 `handleTest`(L91-106)：`testDatasource(id)` → ConnectionCheckResult.ok ? success(message+latencyMs) : error → load() 刷新 lastCheckStatus。
7. 表/集合探测 `handleBrowseCollections`(L108-115)：`listCollections(id)` → Modal List 展示。
8. 差异点：ModelsPage 双 Tab 双表单 + 试跑（testEmbeddingModel 可带 sampleText）；IndexesPage load 四资源联查 + Map 渲染关联名；StrategiesPage 表单含全部融合/精排字段；StoragesPage secretKey 留空不变。

**数据去向**：全部经 `/api/config/**` 落后端库；密钥后端加密存储，前端永不见明文回传。