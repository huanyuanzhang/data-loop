# 05 — 核心业务流（clip-viewer / cloud_viewer）

> 路径约定见 [AGENT.md](AGENT.md)。每条流给出：入口 → 函数级调用链 → 竞态/失败语义 → 数据去向。
> 行号为勘探快照，定位以函数名/组件名为准。主编排文件：`S/pages/ViewerPage/index.tsx`（1406 行）。
> **说明**：任务模板中的「布局保存/恢复」流在本项目**不存在**（无后端布局接口消费，面板宽度内存态）；按实际代码以「GT 真值发现与关键帧播放」「Dataset 入口与队列切换」等流替代。唯一持久化布局类配置是 GT 自车区域（regionSlice → localStorage，见 03 文档 §8）。

## 流 1：Clip 队列获取 → 加载解析 → 索引就绪

### 时序图

```mermaid
sequenceDiagram
    participant U as 用户/外部平台
    participant DS as DataSidebar
    participant CQ as useClipQueue
    participant DP as useDatasetClipPager
    participant VP as ViewerPage(handleScan)
    participant API as services/api
    participant VIZ as adc-data-management viz
    U->>DS: 输入 PingCode / 路径 / ?src=dataset
    alt pingcode
        DS->>CQ: fetch('pingcode', ids)
        CQ->>API: fetchClipsBySourceRefs(≤1000, signal)
        API->>VIZ: POST /admin-api/data/clip/list-by-source-refs
        CQ->>CQ: 过滤 STANDARDIZED + 空 clipPath 计未找到
    else dataset 入口
        DP->>API: fetchDatasetVersions / fetchDatasetClips(cursor,limit=15)
        API->>VIZ: GET /admin-api/data/dataset/versions|clips
        DP->>CQ: applyExternal(items)（草稿确认→整批替换+激活首条）
    else path
        CQ->>CQ: normalizeClipRoot(bos://→bos:/) 直接入队
    end
    CQ->>VP: onActivate(clipRoot) = handleClipActivate
    VP->>VP: playback.pause() + handleScan(clipRoot)
    VP->>API: fetchVersions → POST /clips/versions
    VP->>VP: setRootPath + 选 latest + 清 customCalib
    VP->>API: fetchProfiles → POST /clips/profiles（默认 label_10hz）
    VP->>VP: deriveSource → source 变化触发索引 effect
    VP->>API: fetchClipIndex(topics=TOPIC_CHANNELS, calibOverride?)
    API->>VIZ: POST /clips/index
    VIZ-->>VP: DatasetIndex（相机/lidar/帧/成员句柄/topics 句柄）
    VP->>VP: 自动选 front_wide + 首个有数据 lidar + frame_sid 定位
    VP->>API: fetchTree → GET /clips/tree（文件树/GT 发现复用）
```

### 逐步调用链

1. **入口解析**：`S/App.tsx` parseEntrySource(L40) → entrySource 注入 ViewerStoreProvider（一次解析恒稳，router 仅创建一次）。
2. **队列获取**：`S/hooks/useClipQueue.ts` fetch（请求序号+AbortController 防竞态）；pingcode 走 `api.fetchClipsBySourceRefs`(L155)（**后端不过滤状态，前端只留 STANDARDIZED**）；dataset 手动输入暂未开放，跳转入口走 `S/hooks/useDatasetClipPager.ts`（cursorStack 游标表 + pageCache 已访问页缓存；条件切换提交制重置第 0 页；isActive 守卫防旧页覆盖）。
3. **激活**：requestSwitch → hasEditingDrafts()（标注草稿/active/打标守卫）→ 需确认弹 ClipSwitchConfirmDialog 或 TaggingTaskConfirmDialog → confirmSwitch → onActivate = handleClipActivate（ViewerPage L1000：pause + handleScan）。Q/E 热键走 `useClipSwitchHotkeys`。
4. **扫描**：handleScan(L235)：fetchVersions → setRootPath（source 派生）→ 清 customCalib → 选 isLatest 版本；空列表 toast「未找到标准化版本」。standard 入口 effect(L260) 自动触发一次。
5. **Profile**：effect(L293)：fetchProfiles → 默认 `label_10hz`，无则 primary/第一个。
6. **索引**：effect(L327)：先 clearLabelSignedUrlCache + **立即 setDatasetIndex(null)**（防旧句柄+新 source 时间窗闪烁）→ AbortController → label 走 fetchLabelIndex(raw)，clip 走 fetchClipIndex(clipRoot, version, profile, TOPIC_CHANNELS, signal, calibOverride)。成功：setDatasetIndex → calibWarnings 分级 toast → 自动选相机（front_wide 优先）/lidar → pendingSeekSidRef 消费 frame_sid（命中跳帧/未命中首帧+toast）。失败：AbortError 静默；带自定义标定失败 → 清 customCalib 自动以默认标定重载；否则 toast「数据加载失败」。
7. **文件树**：effect(L269) 随 effectiveClipRoot（label 用索引返回 clipRoot）+ treeNonce 重拉 fetchTree。
8. **下游启动**：索引就绪 → useFramePlayer 主相机预下载链（0→300 帧）+ useCameraVideo 预拉 manifest + topic 第 0 帧预取（触发后端 parquet 全量缓存）。

**数据去向**：store.data（versions/profiles/datasetIndex/treeRoots/source）；内存缓存（签名/manifest）。**失败语义**：扫描/Profile/索引失败均 toast，不白屏（hasDataset=false 时空态）。

## 流 2：多相机同步播放（起播缓冲 → 合并追帧 → 门控推进）

### 时序图

```mermaid
sequenceDiagram
    participant U as 用户(空格/播放键)
    participant VP as ViewerPage(handleTogglePlay)
    participant FP as useFramePlayer
    participant API as fetchMembersBySource
    participant BOS as BOS/后端代理
    participant PB as usePlayback(rAF 主时钟)
    participant TC as TopicFrameCache
    U->>VP: handleTogglePlay / handleSpacePlay
    alt 有活跃次相机且非视频模式
        VP->>FP: setPrefetchPaused(true) + startSecondaryPlaybackMulti(ids, from)
        FP->>API: 合并批 POST（7帧×多路, 480p）
        API->>BOS: sign-members→Range GET / members BIMG
        FP->>FP: 起播加载 30 帧 → ok
        VP->>FP: setPrefetchPaused(videoModeActiveRef)
        VP->>PB: play()
    else 无次相机/视频模式
        VP->>PB: play()
    end
    loop rAF 每 100ms/speed（GT 500ms）
        PB->>PB: isFramePlayable(next)?（GT 非关键帧/失败哨兵跳过, ≤maxSkips）
        PB->>FP: isAllCamerasReady(next, coreCameraIds)
        PB->>TC: isTopicHandlesReady(next)（hasOrMissing 零网络）
        alt strictWait 且未就绪
            PB->>PB: setIsWaiting(true) 停住
            Note over PB: resumeReady：min(图片连续就绪, topic连续就绪) ≥ 10 或到末尾
        else 就绪
            PB->>VP: onAdvance(next) → setCurrentFrameIndex
            VP->>FP: 水位线 <4 帧 → 补拉下一批
        end
    end
```

### 逐步调用链

1. **起播**：handleTogglePlay(L702)：playbackLockedRef（漏检标注锁）拦截 → 已播放则 pause；hasSecondary && !videoModeActive → setPrefetchPaused(true) + `startSecondaryPlaybackMulti(activeSecondaryIds, currentFrameIndex)`（合并起播 30 帧 SECONDARY_START_FRAMES，一个 POST 含所有次相机）→ ok 后按 videoModeActiveRef 最新值恢复预取 → playback.play()。
2. **主时钟**：`S/hooks/usePlayback.ts` start(L143)：rAF loop 累加器，interval=frameInterval/speed；跳过不可播帧（isFramePlayable：GT 非关键帧/gtMainBridge 失败哨兵/无图全失败）；strictWait 分支未就绪 break+setIsWaiting，恢复需 resumeReady；非严格分支软等待 150ms 超时强推（连续 3 次 onStall）。
3. **就绪门控**：ViewerPage isFrameReady(L633) = framePlayer.isAllCamerasReady(coreCameraIds=选中+前 2 路次相机，防慢相机卡死) && isTopicHandlesReady(L603：按 frames[i].topics 句柄 frameId 查 topicFrameCache.hasOrMissing；**句柄 null 放行防死锁**；索引无 topics 字段退化整路判定) && GT 时 gtMainBridge.pcdReady/gtJsonReady（未就绪幂等 kickPrefetch）。
4. **追帧与续传**：`S/hooks/useFramePlayer.ts` 次相机串行追帧（领先上限 50、批 7、轮询 50ms、generation 作废令牌）；主相机水位线 LOW_WATERLINE=4 补拉；ensureFrames 兜底超时 10s。
5. **视图切换重启**：effect(L730) 播放中 activeSecondaryIds 变化 → startSecondaryPlaybackMulti 新清单重启（已缓存相机续播不清缓存）。
6. **seek/切相机**：handleSeek(L906)/handleSelectCamera(L918)：pause + resetSecondaryPlaybackMulti(true, ids) 作废追帧清缓存 + 写帧索引/相机。
7. **视频模式（R8）**：videoModeActive = viewMode==='main' && cameraVideo.expected（**含加载中**，防图片洪泛抢带宽自强化卡死）→ 门控放宽 `()=>true`、小图冻结 pausedFrames、setPrefetchPaused(true)；GT 页例外仍严格等待。
8. **帧消费**：播放中 playingFrames 从 framePlayer.getFrameOf 同步构建；暂停 mergedPausedFrames 优先播放缓存（width>0 防 LRU 已关闭位图黑屏）回退 useCurrentFrames（防抖 600ms）；useLayoutEffect 桥接写 store.camera.currentFrames。

**数据去向**：ImageBitmap 分区 LRU（主 300/次 100，淘汰即 close）；store.frameClock/camera。**失败语义**：失败帧 failedFrames 永久哨兵播放跳过；段失败 0 长度帧同语义。

## 流 3：主画面视频流式播放（manifest → pts → 签名 → 从属同步）

### 时序图

```mermaid
sequenceDiagram
    participant VP as ViewerPage
    participant CV as useCameraVideo
    participant CVA as cameraVideoApi
    participant VIZ as viz /clips/file + /clips/sign-file
    participant V as <video>(CameraStage 常驻)
    participant VS as useVideoSync
    VP->>CV: clipRoot 变化（常驻探测，不受视图门控）
    CV->>CVA: fetchViewerManifest（缓存优先）
    CVA->>VIZ: GET /clips/file?path=viewer/viewer_manifest.json
    CV->>CVA: fetchFrameMap（按相机懒加载, frameMapCache）
    CVA->>VIZ: GET /clips/file?path=viewer/camera_video/<cam>/frame_map.json
    CV->>CVA: buildPtsTable 五重校验
    alt 校验通过且 bos:
        CV->>CVA: signVideoFile（TTL 缓存, 余量 60s）
        CVA->>VIZ: POST /clips/sign-file {clipRoot, path}
        VIZ-->>CV: SignedFileVO {expireSeconds, url}
        CV-->>V: videoUrl=预签名 URL（BOS 原生 Range 流式）
    else 本地
        CV-->>V: videoUrl=/clips/file URL（渲染层 Blob 降级）
    end
    VS->>V: 起播权威 resync currentTime=pts[i] + play()
    loop 播放中每 250ms
        VS->>V: |currentTime - pts[frameIndex]| > 150ms → 校正（300ms 写冷却）
    end
    Note over CV,V: 任一环节失败 → markFailed → unavailable → 降级 canvas 图片机器
```

### 逐步调用链

1. **探测**：`S/hooks/useCameraVideo.ts`（clipRoot 变化即预拉 manifest，结果 manifestCache 缓存；失败不缓存防瞬时错误永久降级）→ matchManifestCamera（dir 优先，`{id}_camera` 兜底，去后缀反查）。
2. **pts 表**：fetchFrameMap（schema 'clip-viewer-frame-map/v1'）→ `buildPtsTable`(cameraVideoApi L161) **五重校验**：schema / 帧数相等 / 逐项 anchor_index===i && anchor_frame_id===frames[i].timestamp && status∈{available,missing} / pts 严格单调递增 / 非负有限；任一不过 → null → 该相机降级 canvas。pts 微秒→秒。
3. **寻址**：bos: → signVideoFile(L224)（POST /clips/sign-file；signedUrlCache 键 clipRoot::path，expireAt 含 60s 余量）；本地 → buildFileUrl（渲染层 Blob）。readyCache（clipRoot::cameraId::frames 指纹）切视图/切回同步恢复 ready，`<video>` 常驻不卸载；expected 供渲染层异步等待期显示中性占位（杜绝先图片→闪→视频）。
4. **同步**：`S/hooks/useVideoSync.ts`：播放状态机（起播/恢复权威 resync+play；暂停/isWaiting → pause+精确定位）；暂停态帧变化 seekTo(pts[i])（幂等 <1ms 不写）；speed→playbackRate/defaultPlaybackRate；漂移检查 250ms 周期、150ms 阈值（>帧周期 100ms 防逐帧追抖）、seeking/readyState<2/写后 300ms 冷却跳过。
5. **投影叠加守卫**：isGeometryLinear（无 padding + content==encoded + source 均匀缩放）才允许点云投影叠画，否则跳过防错位。
6. **降级**：渲染层 error → markFailed（unavailable）→ videoModeActive=false → 图片追帧恢复；签名过期 → resign 重签一次。

**数据去向**：store.camera.cameraVideo；视频字节不经 JS 内存（`<video src>` 原生 Range）。**排障记录**：`studio/debug-video-stuck-loading.md`、`debug-video-image-fallback.md`、`debug-lidar-video-overlay-missing.md`。

## 流 4：打标工作台（计划 → 任务 → 草稿 → 入库 → 确认；摘要反馈）

### 时序图

```mermaid
sequenceDiagram
    participant U as 用户
    participant WB as WorkbenchPanel
    participant PP as useTaggingPlanPager/tagPanelApi
    participant TT as useTaggingTasks
    participant TD as useTagDrafts
    participant COLL as adc-data-collection
    participant MIN as adc-data-mining
    U->>WB: 标签 Tab → 打标面板
    WB->>PP: fetchTaggingPlans(pageNo, planStatus=2, pageSize=20)
    PP->>COLL: GET /collection/tagging/plan/page
    U->>WB: handleOpenPlan → fetchTaggingPlanDetail(id)
    PP->>COLL: GET /collection/tagging/plan/detail/{id} → toCards
    U->>WB: handleChipClick(chip, frame1) 起帧
    WB->>TT: toggleChip → running 任务
    U->>WB: 播放寻帧后再次点击同 chip 止帧
    WB->>TT: toggleChip → completed（起止自动交换）
    WB->>TD: addDraft(operationType=1, startTime/endTime=帧纳秒)
    U->>WB: 「已打标签」刷新 handleRefreshTags
    WB->>MIN: GET /mining/clips/tagSummary/byFullGroupKey?clipNo
    WB->>MIN: GET /mining/tag-tree/published → flattenTagTree
    U->>WB: handleSummaryFeedback(组键+区间, 改值/删除)
    WB->>TD: addDraft(op=2/3, groupKey) / removeDraftSegment 精确覆盖
    U->>WB: 打标记录 handleSaveDrafts
    WB->>TD: saveAll → submitTagModifyBatch
    TD->>MIN: POST /mining/tag-modify/submit（单事务整批回滚）
    U->>WB: handleConfirmAll → 拉全量待确认 id → handleConfirmExecute
    WB->>MIN: POST /mining/tag-modify/confirm/batch {ids}
    MIN-->>WB: successList/failureList（逐条独立事务）→ 结果弹框 + 刷新列表/摘要
```

### 逐步调用链（`S/pages/ViewerPage/components/workbench/WorkbenchPanel.tsx`）

1. **计划两级钻取**：useTaggingPlanPager（已访问页缓存，刷新清缓存回第 1 页）→ handleOpenPlan(L360) → fetchTaggingPlanDetail（详情按计划内存缓存；toCards 按 (categoryCode,tagCode) 拆折叠卡片，chips 按 sortOrder）。返回/切计划有进行中任务 → handleConfirmPending 确认丢弃。
2. **起帧/止帧**：handleChipClick(L419) → `useTaggingTasks.toggleChip`(L81)：chipKey=`tagCode::tagValue`；running 存在 → 止帧 completed（min/max 自动交换）；否则新建 running。完成 → 转草稿（仅前端内存）。
3. **草稿**：`useTagDrafts.addDraft`（operationType=1；startTime/endTime=getFrameTimestampNs(帧号) 纳秒字符串；startFrame/endFrame 1-based 展示）；草稿不可编辑只能删除；按 clipNo 隔离。
4. **摘要反馈**：handleRefreshTags(L233)：fetchClipTagSummary（竞态 seq+AbortController；切 clip 清空）+ fetchPublishedTagTree（会话级首次，失败降级 EMPTY_TAG_META → 反馈仅可删除）+ 在途待确认记录重建视觉。handleSummaryFeedback(L467)：按 summaryGroupKey+选定区间产生 op2 修改 / op3 删除草稿（tagValue 空），removeDraftSegment 组键+区间精确覆盖/撤销。
5. **保存入库**：handleSaveDrafts(L560) → draftsApi.saveAll(L117) → `submitTagModifyBatch` POST /mining/tag-modify/submit（后端单事务整批回滚；成功仅移除本次已保存草稿）。
6. **确认写回**：handleConfirmRecord(L597) 单条 POST /confirm?id=；handleConfirmAll(L607) 先 fetchTagModifyPage 拉全量待确认 id → handleConfirmExecute(L640) → confirmTagModifyBatch POST /confirm/batch（逐条独立事务部分成功）→ TagModifyBatchResultDialog 展示成功/失败明细 → 刷新记录+在途+摘要。
7. **守卫**：onRegisterTagGuard 注册 TaggingGuardApi（hasRunning/hasDiscard/discardItems/clearAll/clearDrafts）→ ViewerPage 切 clip 拦截确认（流 1 步骤 3）。

**数据去向**：mining PG（tag_modify_record → 确认后 infra_tag_result）；前端内存草稿。**对应后端流**：adc-data-mining 知识库 05 文档流 4（提交-确认两段式+并发裁决）。

## 流 5：快速标注提交 → BOS 直传 → 归档重建 → 平台回传

### 时序图

```mermaid
sequenceDiagram
    participant U as 用户
    participant UA as useAnnotation
    participant ABA as annotationBosApi
    participant VIZ as viz /sts/token + /clips/archive/sync
    participant BOS as BOS(BCE v1 签名)
    participant ARC as annotationGtArchive
    participant MGMT as adc-data-management /data/clip
    U->>UA: miss 拖拽 / fp 拾取 / hd 修正 → saveDraft
    U->>UA: 勾选草稿 submitDrafts
    UA->>ABA: saveBosAnnotations(clipRoot, generated)
    ABA->>VIZ: POST /sts/token（缓存优先, 提前 5min 刷新）
    ABA->>BOS: GET fz_annotations.json（远端基底, 404=[]）
    ABA->>BOS: PUT 按 gid 合并全量回写（403/401 清凭证重试一次）
    UA->>UA: setDrafts → status=generated
    UA->>ARC: rebuildArchiveFromMain(merged, version, tsOf, frameTopicIdOf)
    ARC->>BOS: bosRequest PUT v1/{帧时间戳}.json（并发 8, 无变化跳过）
    ARC->>VIZ: POST /clips/archive/sync（期望集外孤儿后端代删）
    UA->>MGMT: POST /data/clip/annotation/callback [{clipNo, fz_quick_label, labelStatus=2, gtVersion=V1, gtPath}]
    Note over MGMT: 平台经 MQ 登记 GT 产物（幂等）
    U->>UA: deleteResult(gid)
    UA->>ABA: deleteBosAnnotation → 重建归档
    alt merged 为空（全部删空）
        UA->>MGMT: POST /data/clip/gt/revoke {clipNo, taskType, gtVersion}
    end
```

### 逐步调用链（`S/hooks/useAnnotation.ts`，1593 行）

1. **三类标注**：miss（startMiss → onMissDraw 拖拽向量生成中心/长度/朝向，宽高取车型默认 SUB_TYPE_DEFS → markCycle 止帧 → saveDraft）；fp（startFP/onFpPick 障碍物快照拾取 → 区间 → 提交后写 excludedIds 排除集）；hd（startHD → 改 heading/类型/尺寸 → 提交后写 headingFix 修正表）。saveWhy/draftWhy 完整性拦截（止帧>起帧、止坐标独立就位等）。
2. **提交**：submitDrafts(L980)：submittable = status!=='generated' && sel.has(gid) && !draftWhy → bos clip：动态 import annotationBosApi.saveBosAnnotations(L262)（**读-改-写**：远端基底 + 本地按 gid 覆盖 + toSorted 全量 PUT）→ setDrafts generated → rebuildArchiveFromMain → notifyAnnotationCallback(L935 postAnnotationCallback，clipNo 取 getClipNo() 桥接 ref，缺失 toast 跳过)。本地/label：annotationApi.saveDrafts localStorage。
3. **STS+签名**：annotationBosApi.getCredentials(L55)（POST /sts/token durationSeconds=3600；credCache 提前 5min 失效）→ signedFetch(L127) BCE v1（Web Crypto HMAC-SHA256；authStringPrefix=bce-auth-v1/AK/timestamp/1800；签名头 host+x-bce-security-token）→ signedFetchWithRetry 403/401 清缓存重试一次；bosGate 闸门（gt 优先级）。
4. **归档重建**：`S/services/annotationGtArchive.ts` rebuildArchiveFromMain：主文件唯一事实源 → 全量重建 `gt/fz_quick_label/v1/{帧时间戳}.json`（幂等自愈）；miss/hd 区间=起+止 2 文件，fp 区间=逐帧各 1 文件（坐标取 topic perception/em/obstacles 真实值，getFrameTopicId 优先对齐句柄；缺失跳过+ArchiveWarnings 告警不阻断）；同帧多标注合并 objects；REBUILD_CONCURRENCY=8；内容无变化跳过写；孤儿经 bosSyncArchive（POST /clips/archive/sync，后端全权限 LIST+DELETE——前端直连 DELETE 受桶 CORS 限制、STS 无 LIST 权限）。
5. **删除/撤销**：deleteResult(L1080 附近)：本地移除 + deleteBosAnnotation 读-改-写 → 重建归档 → **merged 为空才** notifyGtRevoke(L958) → revokeAnnotationGt POST /data/clip/gt/revoke（AVAILABLE→DEPRECATED + 删 label_status 明细；幂等返回 0）。修正保存（L860）同链路单条合并。
6. **刷新**：refreshResults(L1153)：BOS 主文件仅含已提交结果 → 保留本地未提交草稿仅替换 generated；重建 excludedIds/headingFix；gid 计数器取本地/远端最大值。

**数据去向**：BOS 主文件+归档 v1/；平台 GT 产物登记（MQ）。**失败语义**：归档/回传失败仅 toast 不阻断主流程（主文件已成功）；删除同步失败提示「刷新后将恢复」。默认用户 ME='张三'（TODO 对接登录）。

## 流 6：GT 真值目录发现 → 关键帧对齐 → 插件渲染（含外部兜底）

### 时序图

```mermaid
sequenceDiagram
    participant R as 路由 #/gt
    participant GF as useGtFrame
    participant GL as GtFrameLoader
    participant EXT as externalGt
    participant AL as GtFrameAligner
    participant ST as store.gt
    participant PL as gtPluginRegistry
    participant V as GtMainView/GtCameraGrid/GtThreeViewPanel
    R->>GF: 挂载（deps: clipRoot/source/treeRoots/frames）
    GF->>GL: discoverVersions()（遍历 treeRoots gt/{type}/{version}/）
    GL->>AL: alignGtDomain(plugin.align) → kfIndices/tsToIndex
    alt 本地 empty
        GF->>EXT: resolveExternalGt(clipNo)
        EXT->>EXT: POST /admin-api/data-label/batch-clip/page(REFLOWED)
        EXT->>EXT: 白名单 projectCode + gtPath → bos:/bucket/prefix
        EXT->>EXT: fetchTree 后端代理跨桶 → synthesizeGtTree
        EXT-->>GF: hit → 喂 discoverVersions（external 模式强制代理）
    end
    GF->>ST: gtDomain{kfIndices,type,version} + gtTypes/gtVersions
    GF->>GF: nearestKeyframe 吸附（等距取较早）
    loop 当前帧变化
        GF->>GL: loadFrame(type,version,realIndex)（LRU80, ±2 预取, epoch 防竞态）
        GL->>PL: plugin.parse → GtFramePayload（objects3d/avm2d/lane2d）
        GF->>ST: gtPayload（非关键帧=EMPTY_PAYLOAD）
        ST->>V: 窄 selector 订阅渲染（框层/相机 2D/三视图/Labels 列表）
    end
    Note over GF,V: 播放门控：gtMainBridge.pcdReady/gtJsonReady 并入 isFrameReady；<br/>失败哨兵 pcdFailed/gtJsonFailed → isFramePlayable 跳过
```

### 逐步调用链

1. **发现**：`S/pages/GtAnnotationPage/gt/GtFrameLoader.ts` discoverVersions(L150)：复用已加载 treeRoots（**零新端点、零 STS LIST**）；resolveFrameFiles 平铺快路径保 legacy，manifest.json 标记下探（GT_HDMAP_V4），clips_manifest.json BEV 子树整棵排除；类型/版本按目录树序不排序，无有效对齐帧的过滤。
2. **对齐**：alignGtDomain（GtFrameAligner，plugin.align 声明策略）→ GtDomain{kfIndices, tsToIndex, indexToOrdinal}；store.gtDomain 仅存可序列化子集，完整域归 loader（hook 局部 state 暴露句柄，同点写入不构成双事实源）。
3. **外部兜底**：仅本地 empty 触发 `externalGt.resolveExternalGt`(L163)：fetchBatchClipPage(L110，statuses=["REFLOWED"]) → 三条白名单门控（code=0 且 list 非空 / projectCode 精确 ∈ {tan_3d, autolabel_od, three_d_fusion} / gtPath 规整非空）→ parseGtPathToBosRoot（URL→bos:/bucket/prefix，组织段解析严禁硬编码）→ fetchTree 跨桶代理 → synthesizeGtTree 合成 gt/{projectCode}/{gtVersion}/ 层级；miss=真无 GT，error=可重试。
4. **供给**：`S/hooks/useGtFrame.ts`：当前帧精确关键帧 → loadFrame(L221)（JSON LRU 80、±2 关键帧预取、LOAD_TIMEOUT_MS=10s、超时退避 500ms 重试≤2 次才永久哨兵、网络重试 1 次/损坏 0 次、F4 逐帧隔离 failedFrames）；读取通道：本地 buildFileUrl / BOS bosRequest GET（STS）/ external 强制后端代理。非关键帧 EMPTY_PAYLOAD（空框）。
5. **切换**：switchType/switchVersion(L316)：暂停 + JSON LRU 清 + epoch bump + 重吸附 + selectedId 清空；域缺失回退旧选择+toast；PCD/相机 LRU 不在本加载器天然保留。
6. **渲染**：resolvePlugin（专用 avmPlugin/lanePlugin ?? objects3d 默认）；GtMainView（GtBoxLayer 框+拾取+框内点染色）、GtCameraGrid（焦点大图+六路 2D 框 gtBoxEdges）、GtThreeViewPanel、左栏 Labels（plugin.ListPanel lazyPanel）；selectedId 不在当前帧 selectableIds → 自动反选；imageOnly 模式右栏整体卸载（GtPcdLoader 随之销毁）。
7. **播放集成**：GT 主时钟仍在真实索引域（稀疏可播）；节拍 500ms（2Hz）、maxSkips≥gtMaxKfGap+1；Pager 喂序数 k → handleGtSeek 翻译真实索引；gtMainBridge（pcdReady/gtJsonReady/pcdFailed/gtJsonFailed/kickPcdPrefetch/kickGtPrefetch）并入流 2 门控；进入 GT 暂停播放，退出保留帧索引。

**数据去向**：store.gt；GT JSON/PCD 内存 LRU。**设计文档**：`studio/docs/gt-annotation-design.md`（代码注释引用「设计 §3.4/§4.7/§4.8/§4.9」）、`gt-annotation-dev-plan.md`（M1~M6 里程碑）、`studio/debug-bos-gt-load-fail.md`（bosGate 由来）。

## 附：Dataset 状态开关流（短链）

`S/hooks/useDatasetItemStatus.ts`：ClipStatusCheckbox（仅 usageType=ANNOTATION 且 itemStatus 存在）→ toggle → `api.updateDatasetItemStatus` POST /admin-api/data/dataset/items/update-status {datasetId, clipId(dm_clip 主键), status} → 成功返回受影响行数 → **双补丁不重查**：clipQueue.patchItemStatus（队列项）+ datasetPager.patchCachedItemStatus（页缓存/已提交页，游标/页码不动）；失败 toast 回滚受控值。
