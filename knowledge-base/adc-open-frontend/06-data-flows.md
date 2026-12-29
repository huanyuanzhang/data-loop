# 06 — 数据流（adc-open-frontend）

> 路径约定见 [AGENT.md](AGENT.md)。本文覆盖：请求拦截器链、token 数据流、签名数据流、错误处理双轨、权限数据流、离线/时钟数据流、代理配置。

## 1. 请求拦截器链（`S/requestErrorConfig.ts` requestInterceptors，单拦截器）

```mermaid
flowchart TD
    A["request(config) 发起"] --> B{"ENABLE_DOMAIN_REWRITE?<br/>C/env-config.ts（四环境均 true）"}
    B -- 否 --> E
    B -- 是 --> C["按 Object.keys(API_DOMAINS) 找 config.url 前缀命中<br/>/admin-api/ | /web/ | /open/"]
    C --> D{"dev(NODE_ENV=development) 且前缀=/open/？"}
    D -- 是 --> E["不改写 baseURL（相对路径）<br/>→ devServer proxy 转发，规避 CORS 预检"]
    D -- 否 --> F["config.baseURL = API_DOMAINS[prefix]<br/>/admin-api/→adc-gw[-test|-pre].deepway-inc.com<br/>/web/、/open/→adc-open[-test|-pre].deepway.com"]
    E --> G
    F --> G["getWujieAccessToken()（S/utils/microApp.ts）"]
    G --> H{"token 有值？"}
    H -- 是 --> I["headers.Authorization = Bearer token"]
    H -- 否 --> J["不加头（门户公开/打标台签名自足）"]
    I --> K["发出请求"]
    J --> K
```

- 域名映射来源 `C/env-config.ts`：dev/test 同指测试域；pre/prod 各自域；`UMI_ENV` 决定（`C/config.ts` 手动解析 `.env.{UMI_ENV}` 注入）。
- **dev 例外**：`/open/` 在开发态不改写，走 `C/config.ts` proxy `'/open/': {target:'https://adc-open-test.deepway.com', changeOrigin:true}`——因签名请求自定义头会触发浏览器 OPTIONS 预检，而预检不带签名会被网关拦截（config.ts 注释）。
- 响应拦截器为空（responseInterceptors: []）；无响应级 token 刷新/401 跳转逻辑（模板 REDIRECT 分支指向已删除的 /user/login，实际不触发）。

## 2. token 数据流（管理后台）

```
adc-portal-admin 登录 → 平台 token
  ├─ Wujie 加载子应用：props.token ──────────────┐
  ├─ 宿主写 localStorage.ACCESS_TOKEN（同域共享）─┤→ getWujieAccessToken()
  └─ sessionStorage.ACCESS_TOKEN ───────────────┘   优先级：props.token(trim 非空) > localStorage > sessionStorage
                                                      ↓
                                          拦截器 Authorization: Bearer <token>
                                                      ↓
                                  adc-gw 网关 / portal 校验平台登录态（未登录 401）
```

- 锚点：`S/utils/microApp.ts` getWujieAccessToken / getWujieProps / isWujieEmbedded；`S/requestErrorConfig.ts` L112-118。
- 本仓**只读不写** ACCESS_TOKEN；无登录页、无 token 刷新、无退出登录（管理后台退出由宿主承担）。
- 打标台不使用 Bearer：身份=stationToken（请求体/查询参数），接口准入=HMAC 应用签名（§3）。

## 3. 打标台签名数据流（`P/station/sign.ts` + `service.ts`）

```mermaid
flowchart LR
    A[".env.{UMI_ENV}<br/>STATION_APP_KEY/SECRET"] -->|"C/config.ts 手动解析+define"| B["编译期常量<br/>process.env.STATION_APP_KEY/SECRET"]
    B --> C["sign.ts APP_KEY/APP_SECRET<br/>（缺省回退开发兜底默认值，安全隐患见 07）"]
    D["请求 method/path/body"] --> E["buildPathWithQuery（GET 查询串 encodeURIComponent）"]
    E --> F["stringToSign = appKey\\nMETHOD\\npathWithQuery\\ntimestamp\\nnonce\\nMD5(body)<br/>空 body MD5 固定 d41d8cd9…427e"]
    C --> F
    F --> G["CryptoJS.HmacSHA256(stringToSign, APP_SECRET) → Base64"]
    G --> H["四头：X-App-Key / X-Timestamp(ms) / X-Nonce(32hex) / X-Signature"]
    H --> I["adc-open 网关：时间窗≤300s、nonce 600s 防重放(open:nonce:)、<br/>open:app:{appKey} 取凭证验签、open:auth:{appId} 鉴权、<br/>tenantCheck=1 校验 X-Tenant-Id + open:tenant"]
    I --> J["按 API 注册寻址转发（HTTP serviceUrl / FEIGN serviceName）<br/>打标台 path → adc-data-collection /rpc-api/collection/tagging-station/*"]
```

- 签名窗口/防重放参数来源：`P/portal/sign.tsx` HEADERS 表（X-Timestamp 偏差≤300 秒、X-Nonce 600 秒内不可重复）；Redis open:nonce 键由 adc-open 本地管理（portal `OpenCacheKeyConstants.java` 注释明确 portal 不读不写不删）。
- **关键一致性约束**：签名的 pathWithQuery 必须与实际请求 URL 完全一致（含查询串编码）——signedGet 先 buildPathWithQuery 再对同一字符串签名与请求；stopAllBeacon 用原生 fetch 也复用 signRequest。
- 打标台请求不携带 X-Tenant-Id（collection rpc-api 免租户，TagStationApi.java 注释）。

## 4. 错误处理双轨（`S/requestErrorConfig.ts` + `S/utils/openResult.ts`）

| 轨道 | 约定 | 处理 | 使用方 |
|---|---|---|---|
| 模板轨（errorThrower/errorHandler） | `{success,errorCode,errorMessage,showType}` | success=false 抛 BizError；showType 0 静默/1 warning/2 error/3 notification/9 redirect(/user/login 已不存在)；axios 错误按 response.status / navigator.onLine / request 分级 message | 仅未传 skipErrorHandler 的调用（模板遗留页/mock 路径） |
| **业务轨（实际主轨）** | `{code,msg,data}` | 页面传 `{skipErrorHandler:true}` → errorHandler 直接 rethrow → `unwrapResult`（code=0 或 200 取 data，否则 throw Error(msg)）→ 页面 catch：message.error / ProTable 返回空态(success:true) / react-query onError | P/admin/* 全部、P/portal/apis.tsx、ApiDetail.tsx |
| 打标台轨 | `{code,msg,data}` | service.ts 私有 `unwrap`（仅 code===0）；网络错误走离线队列（isNetworkError），业务错误撤销乐观更新/提示 | P/station/* |

- 离线兜底：errorHandler 中 `!navigator.onLine` → 国际化文案 app.request.offline；全局 `S/components/OfflineBanner/index.tsx`（useSyncExternalStore 监听 online/offline）顶部横幅；`S/components/ErrorBoundary/index.tsx` 区分 ChunkLoadError（离线/在线两套文案 + 重试/刷新/回首页），替换 ProLayout 默认 ErrorBoundary（S/app.tsx layout.ErrorBoundary + rootContainer 双层包裹）。
- 门户详情降级：ApiDetail 的 /web/api-detail 失败静默降级为列表行信息（docs/features/adc-open-portal/README.md 页面行为要点，代码 useQuery 失败分支）。

## 5. 权限数据流

```
门户：无权限数据流（公开静态 + /web 公开端点）
管理后台：宿主 token（§2）→ 后端鉴权；前端无 RBAC
  - S/access.ts canAdmin 依赖 currentUser，但 getInitialState 仅返回 settings → 恒 false（遗留，无路由消费）
  - 菜单/路由无 access 属性；数据权限全部由 portal 后端承担
打标台：访问码（人员身份）→ login 签发 stationToken（会话）→ 每请求携带
  - 二级校验：选车重输车编号（防选错车）；localStorage station_verified_{code}_{date} 当日免重复
  - 车辆白名单 vehicleScope / 日期范围 dateFrom~dateTo 由 login 响应下发，前端仅渲染约束
  - 时钟 ERROR（偏差>60s）→ blocked → 全部按钮禁用（数据质量门禁，panel.tsx）
```

## 6. 离线队列与时钟数据流（打标台）

- 队列：`P/station/offlineQueue.ts` 纯函数 CRUD sessionStorage `station_offline_queue`；入队时机=start/stop 捕获 isNetworkError；重放时机=online 事件/挂载在线非空/提交前 flushQueue；幂等=stop.clientRequestId（后端 duplicate 标记）；丢弃=token 不一致残留/业务错误条目；清空=clearStationToken 联动。
- 时钟：`/clock` 30s 校准 → clockSkewMs=Date.now()-serverTime → liveServerTime 每秒走秒；useTagTimer.getServerNow=serverTimeRef+(Date.now()-wallRef) 用于计时与 clockOffsetMillis 上报；NETWORK_ERROR 不阻塞打点（离线队列兜底），ERROR 阻塞（blocked）。
- 卸载兜底：beforeunload/pagehide → stopAllBeacon（fetch keepalive 逐条 stop）。
- 详细时序见 [05-business-flows.md](05-business-flows.md) 流 2/3/4。

## 7. 代理与跨域配置汇总

| 场景 | 机制 | 锚点 |
|---|---|---|
| 本地 dev `/open/` | devServer proxy → adc-open-test（changeOrigin），拦截器不改写 | `C/config.ts` proxy + `S/requestErrorConfig.ts` isDevProxy |
| dev/test `/admin-api/`、`/web/` | 拦截器直接改写 baseURL 跨域直连（后端 CORS 放行本地 origin，docs 验证节实测） | `C/env-config.ts` devConfig/testConfig |
| 生产部署 | 拦截器改写到生产域（enableDomainRewrite=true）；页面域与接口域分离 | env-config.ts prodConfig |
| Wujie 宿主跨域加载子应用 | nginx 全资源 CORS：Access-Control-Allow-Origin * + Cross-Origin-Resource-Policy cross-origin + OPTIONS 204（Allow-Headers 含 Authorization/Content-Type） | `nginx.conf` |
| 深链/静态缓存 | exportStatic 每路由 index.html；try_files $uri $uri/index.html /index.html；html no-store、hash 资产长缓存 | `C/config.ts` exportStatic + `nginx.conf` |

## 8. 服务端状态同步策略

- React Query：授权页 grant/revoke 成功 → refetch 对应 `['authz',…]`；门户 groups 一次拉取缓存；AppFormModal/ApiFormModal/GroupFormModal 编辑态 `['app-detail',id]` 等重拉详情防脏读。
- ProTable 列表（apps/apis/groups/portal apis）不走 query 缓存，mutation 成功 → `actionRef.current?.reload()` 重新 request。
- 打标台记录列表：stop 成功/删除成功/队列同步完成（onSyncComplete）/切到 records Tab → loadRecords 全量重拉。
- 后端缓存传导：portal 管控变更 DEL Redis open:* → adc-open 下次调用重建（见 05 流 6），前端无感知。
