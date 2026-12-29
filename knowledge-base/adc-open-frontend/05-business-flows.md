# 05 — 核心业务流（adc-open-frontend）

> 路径约定见 [AGENT.md](AGENT.md)。每条流给出：入口 → 函数级调用链 → mermaid 时序图 → 数据去向/边界。
> 行号为勘探快照，定位以函数/组件名为准。后端对端锚点：adc-portal `controller/open/`、adc-data-collection `TagStationApiImpl`（经 adc-open 网关转发）。

## 流 1：打标台登录与打开作业（访问码 → 选车 → 面板）

### 时序图

```mermaid
sequenceDiagram
    participant U as 打标人员
    participant L as P/station/login.tsx
    participant SV as P/station/service.ts
    participant SG as P/station/sign.ts
    participant RQ as umi request+拦截器
    participant GW as adc-open 网关
    participant CO as adc-data-collection TagStationApiImpl
    U->>L: 输入 8 位访问码（URL :token=planNo）
    L->>L: normalizedCode 归一化 + CODE_RE 校验
    L->>SV: stationLogin({accessCode, planNo})
    SV->>SG: signRequest('POST', path, bodyStr)
    SG-->>SV: X-App-Key/X-Timestamp/X-Nonce/X-Signature
    SV->>RQ: signedPost → request(BASE/login)
    RQ->>RQ: 拦截器改写 baseURL→adc-open 域（dev 走 proxy）
    RQ->>GW: POST /open/rpc-api/collection/tagging-station/login
    GW->>GW: 验签/防重放/应用鉴权（open:app/open:auth 缓存）
    GW->>CO: 转发 /rpc-api/collection/tagging-station/login
    CO-->>L: LoginResp{stationToken, vehicleScope, dateFrom/To…}
    L->>L: setStage('vehicles') 渲染车辆白名单
    U->>L: 点选车辆
    alt 当日未二级校验
        L->>U: 要求重输车编号确认（confirmOk）
        U->>L: handleConfirmVehicle
    else isVerifiedToday 命中
        L->>L: handleSelectVehicle 直接 openTask
    end
    L->>SV: stationOpenTask({stationToken, vehicleNo})
    SV->>GW: POST …/open-task（签名）
    GW->>CO: openTask
    CO-->>L: OpenTaskResp{taskId, runningItems…}
    L->>SV: saveStationToken + saveTaskInfo（sessionStorage）
    L->>L: markVerifiedToday（localStorage）
    L->>L: history.push(/station/{planNo}/panel)
```

### 函数级调用链

1. 入口 `P/station/login.tsx` StationLogin：useParams 取 `:token` 作 planNo；`normalizedCode = code.toUpperCase().replace(/[\s-]/g,'')`；`CODE_RE=/^[A-HJ-NP-Z2-9]{8}$/`（去 I/O）校验提示 codeTip。
2. `handleLogin` → `stationLogin({accessCode, planNo})`（`P/station/service.ts`）→ USE_MOCK=false → `realLogin` → `signedPost(BASE+'/login', req)`：JSON.stringify(body) → `signRequest('POST', path, bodyStr)`（`P/station/sign.ts`：timestamp=Date.now()、genNonce 16 字节 hex、bodyMd5=CryptoJS.MD5、六段 `\n` 拼接、HmacSHA256→Base64）→ request 带四签名头 → `unwrap`（code!==0 throw msg）。
3. 请求经 `S/requestErrorConfig.ts` 拦截器：`/open/` 前缀命中 API_DOMAINS → 非 dev 改写 baseURL 为 adc-open 域；dev 保持相对路径走 `C/config.ts` proxy（避免 OPTIONS 预检被签名拦截）。打标台无 Wujie token，不加 Bearer。
4. 成功 → setLoginData/setStage('vehicles')；失败含「失效」→ 渲染链接已失效 deadState。
5. 选车 `handleSelectVehicle`：`isVerifiedToday(normalizedCode)`（localStorage `station_verified_{code}_{今日}`）命中 → 直接 `openTask(vehicleNo)`；否则要求 `confirmInput === selectedVehicle` 后 `handleConfirmVehicle` → openTask。
6. `openTask` → `stationOpenTask` → realOpenTask → signedPost(`/open-task`) → 成功后 `saveStationToken(loginData.stationToken)` + `saveTaskInfo(task)`（sessionStorage）→ `markVerifiedToday` → `history.push('/station/{planNo}/panel')`；失败 message.error 并退回 vehicles。
7. 后端对端：`TagStationApi.login/openTask`（adc-data-collection-api `api/tagging/TagStationApi.java`），server `TagStationApiImpl` 实现；同车同业务日期仅一个进行中作业（login.tsx 页面提示 + 后端约束）。

**数据去向**：stationToken/task 存 sessionStorage；二级校验标记存 localStorage；作业数据落 collection 侧。
**边界**：访问码错误/链接失效在 login 阶段拦截；open-task 失败不写 session。

## 流 2：打标面板加载与时钟治理

### 时序图

```mermaid
sequenceDiagram
    participant P as P/station/panel.tsx
    participant T as useTagTimer
    participant SV as service.ts
    participant GW as adc-open→collection
    P->>P: useState 惰性读 getStationToken/getTaskInfo
    alt 无 token/task
        P->>P: history.replace(/station/{planNo})
    end
    P->>SV: Promise.all([stationPanel, stationClock])
    SV->>GW: GET /panel?stationToken + GET /clock?stationToken（signedGet）
    GW-->>P: PanelResp{groups, runningItems} + ClockResp{serverTime}
    P->>P: skew=Date.now()-serverTime → level OK/WARN/ERROR
    P->>T: initTimers(panel.runningItems ?? task.runningItems)
    P->>SV: stationRecordList → setRecords
    loop 每 30s
        P->>SV: stationClock 校准
        alt 失败
            P->>P: level=NETWORK_ERROR（不阻塞，离线队列兜底）
        end
    end
    loop 每 1s
        P->>P: liveServerTime=Date.now()-clockSkewMs
        T->>T: forceUpdate 驱动计时显示
    end
```

### 函数级调用链

1. `P/station/panel.tsx` StationPanel：`useState(() => getStationToken())`/`getTaskInfo<OpenTaskResp>()` 惰性初始化；缺失 → useEffect `history.replace` 回登录页并渲染 403 占位。
2. `loadPanel`：`Promise.all([stationPanel(stationToken), stationClock(stationToken)])`（service.ts signedGet：`buildPathWithQuery` 编码查询串后签名，**签名路径与实际 URL 一致**）→ setPanelData；`skew=Date.now()-clockRes.serverTime`，`level = |skew|≤2000?'OK':≤60000?'WARN':'ERROR'` → setClock。
3. `timer.initTimers(panelRes.runningItems ?? taskInfo.runningItems ?? [])`（`P/station/hooks/useTagTimer.ts`）：以服务端盖章 startMillis 恢复运行中计时（断线重连/刷新恢复）。
4. `loadRecords` → `stationRecordList` → setRecords（失败静默）。
5. 时钟循环：useEffect setInterval 30000 `refreshClock`；失败置 NETWORK_ERROR（时钟基于上次同步值继续走秒）；另一 useEffect 每 1s `setLiveServerTime(Date.now()-clock.clockSkewMs)`。
6. 渲染：`blocked = clock?.level==='ERROR'` → TagPanel 全部 TagButton disabled + 顶部 Alert「校准本机时间后刷新面板」；WARN 提示时长误差；横幅高度 bannerPadding 参与 scrollHeight 计算（移动端 ≤768px 不设固定高度）。
7. `TagPanel.tsx`：由 groups[].categoryPath 构建目录树 → flatten 合并上层路径为前缀 → 按 tagName 聚合为可折叠项（foldKey=`{categoryCode}@{tagName}`）→ TagButton 网格；空 groups 提示「联系运营确认标签集合是否已发布」。

**数据去向**：panelData/clock/records 均为页面 useState；runningItems 以 panel 实时响应优先。
**边界**：panel/clock 任一失败 → deadMsg 失效态（作业已提交/作废提示，已落库记录不受影响）。

## 流 3：打点计时与离线队列重放（核心交互）

### 时序图

```mermaid
sequenceDiagram
    participant U as 用户
    participant P as panel.tsx handleTagClick
    participant T as useTagTimer
    participant Q as offlineQueue(sessionStorage)
    participant SV as service.ts
    participant GW as adc-open→collection
    U->>P: 点击标签按钮
    alt 未运行
        P->>T: startTimer(planItemId)
        T->>T: 乐观启动 timers[id]={startTime:Date.now()}
        T->>SV: stationStart({stationToken, planItemId, clientStartMillis})
        SV->>GW: POST /start（签名）
        alt 成功
            GW-->>T: startMillis（服务端盖章）
            T->>T: 用盖章值替换本地 startTime
        else 网络错误
            T->>Q: addToQueue({type:'start', clientStartMillis…})
            T->>T: 本地计时继续（isOnline=false 横幅）
        else 业务错误
            T->>T: 撤销本地计时器
        end
    else 运行中
        P->>T: stopTimer(planItemId)
        T->>T: 乐观移除计时器，算 durationMs/clientRequestId/clockOffset
        T->>SV: stationStop({…, clientRequestId, clientEndMillis, clockOffsetMillis})
        SV->>GW: POST /stop
        alt 成功
            GW-->>P: StationRecord（duplicate=幂等命中）
            P->>SV: loadRecords 刷新
        else 网络错误
            T->>Q: addToQueue({type:'stop', clientRequestId…})
            T-->>P: 合成 StationRecord（recordId=0）显示时长
        end
    end
    Note over T,Q: window 'online' 事件 / 初始化在线且队列非空
    T->>T: flushQueue 逐条重放
    loop 队列每条
        alt token 不一致
            T->>Q: removeFromQueue（残留丢弃）
        else start
            T->>SV: stationStart(clientStartMillis) → syncStart 盖章值
        else stop
            T->>SV: stationStop(clientRequestId)（后端幂等去重）
        end
        alt 仍网络错误
            T->>T: break 等下次 online
        else 业务错误
            T->>Q: removeFromQueue 继续
        end
    end
    T->>P: onSyncComplete → loadRecords
```

### 函数级调用链

1. 入口 `panel.tsx handleTagClick(button)`：`timer.isRunning(planItemId)` 分支 → stopTimer（成功 message.success(fmtDuration) + loadRecords）或 startTimer。
2. `useTagTimer.startTimer`：pending 集合防重入 → **乐观更新**先置本地 timers → `stationStart` → 成功用服务端 startMillis 替换；`isNetworkError(e)`（offlineQueue.ts：navigator.onLine / 'Network Error' / ERR_NETWORK）→ `addToQueue`（genOpId、clientRequestId=`cli-{clientStart}-{planItemId}`）+ refreshPendingCount；业务错误 → 删除本地计时器返回 false；finally 清 pending。
3. `useTagTimer.stopTimer`：读 localStart 算 `durationMs=max(0,clientEnd-localStart)`、`clientRequestId=cli-{clientEnd}-{planItemId}`、`clockOffset=Date.now()-getServerNow()` → 乐观移除 → `stationStop` → 成功返回 StationRecord；网络错误入队并返回**合成记录**（recordId=0，供 UI 显示时长）；业务错误返回 null。
4. `getServerNow = serverTimeRef + (Date.now()-wallRef)`（时钟偏差补偿的服务器时间估算）；`getElapsed` 驱动 TagButton 实时计时；每秒 forceUpdate tick。
5. 重放 `flushQueue`：loadQueue 逐条——token 不一致 removeFromQueue 跳过；start → stationStart + `syncStart`（仅当计时器仍在运行才更新盖章值）；stop → stationStop（clientRequestId 后端幂等，`StationRecord.duplicate` 标记命中）；成功 removeFromQueue；网络错误 break 等下次 online；业务错误移除继续。结束 refreshPendingCount，有 stop 同步成功 → `options.onSyncComplete()` → panel.loadRecords。
6. 触发点：window 'online' 事件（flushQueueRef 防闭包过期）、挂载时在线且队列非空、提交前手动 flushQueue。'offline' 事件 → setIsOnline(false) → panel 离线横幅「操作已暂存，恢复后自动提交」。
7. 页面关闭兜底：panel useEffect 监听 beforeunload/pagehide → `timer.getRunningPlanItemIds()` → `stopAllBeacon(stationToken, ids, getServerNow)`（service.ts：逐 id 构造 stop body + signRequest + **fetch keepalive**，确保卸载时请求发出）。

**数据去向**：队列 sessionStorage `station_offline_queue`；记录落 collection 侧（stop 结算）。
**边界/幂等**：clientRequestId 是 stop/delete 的幂等键；start 重放以 syncStart 收敛盖章值；队列与 stationToken 同生命周期，clearStationToken 联动 clearQueue。设计文档 `.trae/documents/offline-operation-queue.md` 与实现一致。

## 流 4：提交作业与退出

### 时序图

```mermaid
sequenceDiagram
    participant U as 用户
    participant P as panel.tsx
    participant T as useTagTimer
    participant SV as service.ts
    participant GW as adc-open→collection
    U->>P: JobInfoSidebar 点「提交作业」
    P->>T: runningCount>0 → stopAll()（Promise.allSettled 逐个 stopTimer）
    P->>T: pendingCount>0 → flushQueue()（确保离线操作全部落库）
    P->>SV: stationSubmit({stationToken})
    SV->>GW: POST /submit
    GW-->>P: SubmitResp{discardedCount, recordCount, taskStatus=2}
    alt discardedCount>0
        P->>U: warning「N 个未结束计时被废弃」
    else
        P->>U: success「共 N 条记录」
    end
    P->>SV: clearStationToken（联动 clearQueue）+ clearTaskInfo
    P->>T: clearOfflineQueue
    P->>SV: stationLogout(stationToken)（失败忽略）
    P->>P: history.replace(/station/{planNo})
```

### 函数级调用链

1. `panel.tsx handleSubmit`：setSubmitting → `timer.stopAll()`（useTagTimer：Object.keys(timers) → Promise.allSettled(stopTimer)）→ `timer.flushQueue()`（pendingCount>0 时）→ `stationSubmit({stationToken})` → 按 discardedCount 分支提示 → `clearStationToken()`（sessionStorage 移除 + clearQueue）→ `clearTaskInfo()` → `timer.clearOfflineQueue()` → `stationLogout`（try/catch 忽略）→ `history.replace` 回登录页。
2. `handleExit`（不提交直接退出）：stationLogout → 清 session/队列 → 回登录页。**已落库时段记录不受退出影响**（deadState 文案亦注明）。
3. 后端对端 `TagStationApi.submit/logout`；submit 将仍未结束的打点废弃（discardedPlanItemIds），taskStatus=2 已提交。

**边界**：提交前强制收敛所有运行中计时与离线队列，保证「全部计时结束后才能提交」（TagPanel 底部提示）；logout 失败不阻塞本地清理。

## 流 5：管理后台应用管理与密钥生命周期（Wujie 嵌入态）

### 时序图

```mermaid
sequenceDiagram
    participant H as adc-portal-admin(Wujie 宿主)
    participant A as P/admin/apps/index.tsx
    participant M as AppFormModal/SecretModal
    participant RQ as request 拦截器
    participant GW as adc-gw 内网网关
    participant PO as adc-portal AppController
    H->>A: 加载子应用（props.token 注入）
    A->>A: shouldUseEmbeddedOpenPlatformAdminLayout → pure 布局
    A->>RQ: ProTable.request → pageApps({pageNo,pageSize,…}, skipErrorHandler)
    RQ->>RQ: /admin-api/ 前缀改写 baseURL→adc-gw 域
    RQ->>RQ: getWujieAccessToken() → Authorization Bearer
    RQ->>GW: POST /admin-api/open/app/page
    GW->>PO: pageApps（平台登录态校验）
    PO-->>A: {code:0, data:{list,total}} → unwrapResult → ProTable
    Note over A,M: 创建应用
    A->>M: AppFormModal(onSubmit) → mutateCreate
    M->>RQ: createApp(values)
    RQ->>PO: POST /admin-api/open/app/create
    PO-->>A: AppSecretRespVO（完整 appSecret 仅此一次）
    A->>M: showSecret → SecretModal 一次展示（复制+我已保存）
    A->>A: actionRef.reload()
    Note over A,PO: 重置密钥
    A->>RQ: mutateResetSecret → resetSecret({id})
    RQ->>PO: PUT /admin-api/open/app/reset-secret
    PO->>PO: 原密钥立即失效，DEL open:app:{appKey}（授权保留）
    PO-->>A: 新 AppSecretRespVO → SecretModal
    Note over A,PO: 启用/禁用
    A->>RQ: mutateStatus → updateStatus1({id, enabledStatus})
    RQ->>PO: PUT /admin-api/open/app/update-status
    PO->>PO: 签名验证实时生效（DEL open:app）
```

### 函数级调用链

1. 布局：`S/app.tsx` layout → `shouldUseEmbeddedOpenPlatformAdminLayout()`（`S/utils/microApp.ts`：isWujieEmbedded + innerPath/currentPath/浏览器路径命中 `/open-platform-admin`）→ pure:true 隐藏自身导航；rootContainer EmbeddedAdminBodyState 切 body 类。
2. 列表：`P/admin/apps/index.tsx` ProTable.request → `pageApps({pageNo:params.current, pageSize, appName?, appCode?, enabledStatus?}, {skipErrorHandler:true})`（`V/adc-open/guanlihoutaikaifangpingtaiyingyong.ts`）→ 拦截器（域名改写 + `getWujieAccessToken()`：props.token → localStorage ACCESS_TOKEN → sessionStorage ACCESS_TOKEN → Bearer 头）→ adc-gw → portal `AppController.pageApps` → `unwrapResult` → {data:list,total}；失败 message.error + 空态（success:true 防 ProTable 报错）。
3. 创建/编辑：AppFormModal 编辑态 useQuery `['app-detail',editingId]` → `getApp` 重拉详情（不沿用列表行）；appCode 编辑禁改；onSubmit → 有 id 走 `mutateUpdate`（updateApp）否则 `mutateCreate`（createApp）→ 成功 reload + 创建时 `showSecret(data)` → SecretModal 完整密钥一次展示。
4. 重置密钥：Popconfirm → `mutateResetSecret` → `resetSecret({id})` → 成功提示「原密钥立即失效，授权关系保留」+ reload + showSecret。后端联动 DEL `open:app:{appKey}`（portal `OpenCacheKeyConstants.APP_CREDENTIAL` 契约）。
5. 启停：`mutateStatus` → `updateStatus1({id, enabledStatus: next})`（1⇄2 翻转）→ 提示「签名验证实时生效，授权关系保留」。
6. 密钥脱敏：列表 render `****${appSecret.slice(-4)}`（后端本身仅返回后 4 位）。

**数据去向**：应用数据落 portal 侧 DB；缓存失效经 Redis open:app 键传导至 adc-open 数据面。
**边界**：应用不允许删除（下线即禁用）；未登录（独立访问无 token）接口 401 → toast+空态不白屏。

## 流 6：API 注册→发布→门户展示 与 授权管理

### 时序图

```mermaid
sequenceDiagram
    participant AD as P/admin/apis/index.tsx
    participant PO as adc-portal ApiController
    participant RD as Redis(open:auth)
    participant PT as P/portal/apis.tsx
    participant DT as ApiDetail.tsx
    participant OG as adc-open /web/*
    Note over AD,PO: ① 注册（草稿）
    AD->>PO: createApi(ApiSaveReqVO)（ApiFormModal：HTTP⇄FEIGN 互斥、schema 文本校验）
    PO-->>AD: id（publishedStatus=1 草稿）
    Note over AD,PO: ② 发布拦截 + 发布
    AD->>AD: hasSchemas=isSchemaRegistered(request/responseSchema)
    alt 未登记
        AD->>AD: message.error 拦截，不发请求
    else 已登记
        AD->>PO: publishApi({id})
        PO->>PO: 校验转发目标完整性 → publishedStatus=2
        PO->>RD: DEL open:auth:{appId}（相关应用鉴权缓存失效）
    end
    Note over PT,OG: ③ 门户展示（外网公开）
    PT->>OG: useQuery listPublishedGroups → GET /web/groups
    PT->>OG: ProTable.request pagePublishedApis → POST /web/apis
    OG-->>PT: 目录行（无 schema 大字段）+ 各组 apiCount
    PT->>DT: 点击 API 名称 → setSelected
    DT->>OG: getPublishedApiDetail → GET /web/api-detail?apiCode
    OG-->>DT: PublicApiDetailRespVO（requestSchema/responseSchema）
    DT->>DT: parseSchemaJson→flattenSchema 参数表 + buildCurl/buildResponseExample
    Note over AD,RD: ④ 授权（authorization/index.tsx）
    AD->>PO: grantServiceGroup / grantTenant（expireAt 经 toIsoDateTime）
    PO->>RD: DEL open:auth:{appId} / open:tenant:{appId}:{tenantId}
    AD->>PO: revokeServiceGroup / revokeTenant（逻辑删除，复活语义）
    PO->>RD: 同步 DEL
```

### 函数级调用链

**API 管理侧**（`P/admin/apis/index.tsx` + `components/ApiFormModal.tsx` + `schema.ts`）：
1. 列表 ProTable.request → `pageApis`（name/path/method/invokeType/publishedStatus 筛选）→ unwrapResult。
2. 创建/编辑：ApiFormModal 编辑态 `getApi` 重拉；`validateSchemaText`（合法 JSON 且根为 object）+ `prettySchema`/`compactSchema`（编辑格式化展示、存库紧凑串）；serviceName（FEIGN）与 serviceUrl（HTTP）互斥置空提交 → `mutateCreate`(createApi)/`mutateUpdate`(updateApi)。
3. 发布：操作列 onClick → `hasSchemas(record)`（`isSchemaRegistered` 双 schema 判定）不满足 → message.error「发布前必须填写入参与出参定义」**前端拦截**；满足 → `mutatePublish({id})` → `publishApi` → 成功提示「相关应用鉴权缓存已失效」（后端 DEL open:auth）。下架 `mutatePublish({id,unpub:true})` → `unpublishApi`（可重新发布）。
4. 参数定义列：hasSchemas → Tag 已登记/未登记。

**门户展示侧**（`P/portal/apis.tsx` + `components/ApiDetail.tsx` + `schema-doc.ts`）：
5. useQuery `['open','public','groups']` → `listPublishedGroups({skipErrorHandler:true})` → unwrapResult；groupMap（id→name）；totalApiCount=ΣapiCount。
6. ProTable.request → `pagePublishedApis({pageNo,pageSize,keyword?,groupId?})` → 目录行；路径列渲染 `/open{record.path}`；tenantCheck 列「需要/无需」+ X-Tenant-Id 说明（缺失 400/未授权 403，平台校验后以 tenant-id 头注入后端）。
7. 点击名称 → setSelected → 页内切换 `ApiDetail(apiCode, record, groupNameById)`：useQuery → `getPublishedApiDetail({apiCode})` → `parseSchemaJson` → `flattenSchema`（点号路径 `a.b`/数组 `a[].b`）→ ParamTable；`buildCurl`（GET 查询串/其余请求体）+ `buildResponseExample`（{code:0,msg:'',data:…}）→ CodeBlock 一键复制；详情失败静默降级为列表行信息；两态皆缺展示未登记警告。

**授权侧**（`P/admin/authorization/index.tsx` + GrantServiceGroupModal/GrantTenantModal）：
8. 选应用：useQuery `['apps','all']`（pageApps pageSize 200）→ Select；`requireAppId()` 守卫。
9. 已授权列表：useQuery `['authz','groups',appId]`/`['authz','tenants',appId]`（enabled:!!appId）→ `listServiceGroups`/`listTenants`；authorizedGroupIds/authorizedTenantIds Set 用于授予弹窗排除已授权。
10. 授予：`mutateGrantGroup` → `grantServiceGroup({appId,groupId,expireAt})`（expireAt 经 `S/utils/formatTime.ts` toIsoDateTime：缺秒补 :00、空格→T，空=永不过期）→ 成功提示「复活原授权行并更新有效期，鉴权缓存已失效」→ refetchServiceGroups；租户同理 `grantTenant`（后端校验租户合法性，实时校验立即生效）。
11. 撤销：Popconfirm → `revokeServiceGroup`/`revokeTenant` → 逻辑删除、缓存失效、重新授权复活原行。
12. 服务组禁用联动（`P/admin/groups/index.tsx` mutateStatus → updateStatus）：组内 API 对所有已授权应用立即不可调用（授权关系保留）；GroupApisModal 内 addApiToGroup/removeApiFromGroup/listApisByGroup 管理组内 API。

**数据去向**：注册/授权数据落 portal DB；每次管控变更 DEL Redis open:auth/open:app/open:tenant → adc-open 数据面下次调用重建缓存（最终一致，TTL 兜底）。
**边界**：发布双保险（前端 schema 拦截 + 后端完整性校验）；门户只读已发布数据，不暴露 serviceUrl/serviceName 内部寻址字段。
