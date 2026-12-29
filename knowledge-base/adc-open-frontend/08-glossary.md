# 08 — 术语表（adc-open-frontend）

> 路径约定见 [AGENT.md](AGENT.md)：项目根 `/Users/deepway/self-test/data-loop/adc-open-frontend`，`S`=src、`C`=config、`P`=src/pages、`V`=src/services。锚点为相对项目根路径。

## 开放平台域

| 术语 | 含义 | 代码锚点 |
|---|---|---|
| 开放平台（ADC Open） | 对外提供 API 调用能力的平台：应用凭证 + 服务组授权 + 租户隔离 + 签名准入 | `C/routes.ts`、`docs/features/adc-open-portal/README.md` |
| adc-open | 数据面网关服务（仓库不在本工作区）：/open/** 验签/防重放/鉴权/转发，/web/* 门户公开端点 | `C/env-config.ts`（adc-open 域）、`V/adc-open/openApiDispatcherController.ts` |
| adc-gw | 内网 API 网关：管理端 /admin-api/** 入口，校验平台登录态 | `C/env-config.ts`（adc-gw 域） |
| 应用（app） | 外部调用方身份实体；不允许删除，下线即禁用 | `V/adc-open/guanlihoutaikaifangpingtaiyingyong.ts`、`P/admin/apps/index.tsx` |
| appCode | 应用业务唯一标识，创建后不可变更（如 tms-partner-a） | `V/adc-open/typings.d.ts` AppSaveReqVO、`P/admin/apps/components/AppFormModal.tsx` |
| appKey / appSecret | 签名凭证对；完整 secret 仅创建/重置返回一次，列表脱敏后 4 位 | `P/admin/apps/index.tsx`（slice(-4)）、`components/SecretModal.tsx` |
| 重置密钥 | 原密钥立即失效、授权关系保留；portal DEL open:app:{appKey} | `P/admin/apps/index.tsx` mutateResetSecret |
| API（注册项） | 开放接口元数据：apiCode/path/method/寻址/超时/schema/租户校验 | `V/adc-open/typings.d.ts` ApiRespVO、`P/admin/apis/index.tsx` |
| apiCode | API 业务唯一标识，点分命名（如 order.list.query），不可变更 | `P/admin/apis/components/ApiFormModal.tsx`、typings.d.ts |
| invokeType | 转发寻址方式：HTTP=直连 serviceUrl（host:port）；FEIGN=Nacos serviceName 服务发现；互斥 | typings.d.ts ApiSaveReqVO、ApiFormModal.tsx |
| publishedStatus | API 状态：1 草稿 / 2 已发布 / 3 已下架（下架可重新发布） | typings.d.ts、`P/admin/components/status-tags.tsx` PublishedStatusTag |
| enabledStatus | 应用/服务组状态：1 启用 / 2 禁用 | status-tags.tsx EnabledStatusTag |
| tenantCheck | 1=需租户（请求带 X-Tenant-Id，平台校验后以 tenant-id 头注入后端）；2=无需 | typings.d.ts、`P/portal/apis.tsx` 提示条、status-tags.tsx TenantCheckTag |
| requestSchema / responseSchema | 入参/出参 JSON Schema 文本；发布前必填（前端拦截+后端校验）；responseSchema 只描述 data 字段 | `P/admin/apis/schema.ts` isSchemaRegistered、`P/portal/schema-doc.ts` |
| 服务组（service group） | API 的授权打包单位；禁用→组内 API 对所有应用立即不可调用（授权保留） | `V/adc-open/guanlihoutaikaifangpingtaifuwuzu.ts`、`P/admin/groups/index.tsx` |
| 授权（grant/revoke） | 应用↔服务组、应用↔租户的许可；撤销=逻辑删除，重新授权复活原行；expireAt 空=永不过期 | `V/adc-open/guanlihoutaikaifangpingtaishouquan.ts`、`P/admin/authorization/index.tsx` |
| open:auth / open:app / open:tenant | portal 与 adc-open 共享的 Redis 缓存键（鉴权映射/应用凭证/租户授权）；portal 管控变更 DEL，adc-open 读写 | adc-portal `adc-portal-system-api/.../enums/open/OpenCacheKeyConstants.java` |
| open:nonce | adc-open 本地防重放键（600s），portal 不读不写不删 | 同上注释、`P/portal/sign.tsx` HEADERS |
| 签名六段串 | appKey\nMETHOD\npathWithQuery\ntimestamp\nnonce\nMD5(body)，HMAC-SHA256→Base64 | `P/station/sign.ts` signRequest、`P/portal/sign.tsx` |
| X-App-Key/X-Timestamp/X-Nonce/X-Signature | 四个签名头；时间窗≤300s、nonce 600s 不重复 | `P/station/sign.ts` SignHeaders、`P/portal/sign.tsx` |
| /web/* | 门户公开端点（apis/groups/api-detail），无需签名无需登录；原 /open/public/* 于 2026-09-11 迁移 | `V/adc-open/kaifangpingtaimenhuduandi.ts` |
| /open/** | 开放 API 网关转发前缀（开发者调用入口）；前端仅打标台经此走签名请求 | `V/adc-open/openApiDispatcherController.ts`、`P/station/service.ts` BASE |
| unwrapResult | {code,msg,data} 解包：code=0（兼容 200）取 data，否则 throw msg | `S/utils/openResult.ts` |
| skipErrorHandler | 绕过模板全局错误处理，页面自管错误的请求选项 | `S/requestErrorConfig.ts` errorHandler、各页面 request 调用 |
| 1001008001 | 门户错误码：API 不存在或未发布 | `P/portal/errors.tsx` ERRORS、kaifangpingtaimenhuduandi.ts 注释 |

## 打标台域

| 术语 | 含义 | 代码锚点 |
|---|---|---|
| 打标台（采集车打标平台） | 外网打标人员按时段对采集车作业打点的站点 | `P/station/layout.tsx`（document.title）、`C/routes.ts` |
| planNo / 计划 | 打标计划编号，即路由 /station/:token 的 :token | `P/station/login.tsx` useParams、types.ts LoginReq |
| 访问码（accessCode） | 绑定人员身份的 8 位码（数字+大写字母，去 I/O），登录第一层 | login.tsx CODE_RE、types.ts LoginReq |
| stationToken | login 签发的会话令牌，后续所有请求携带；第二层访问控制 | `P/station/service.ts` saveStationToken/getStationToken、types.ts |
| 二级校验 | 选车后重输车编号确认（防选错车）；当日同访问码免重复（localStorage station_verified_{code}_{date}） | login.tsx isVerifiedToday/markVerifiedToday/confirmOk |
| open-task / 作业（task） | 选车打开打标作业；同车同业务日期仅一个进行中作业 | service.ts stationOpenTask、types.ts OpenTaskResp |
| planItemId | 计划明细按钮 ID，打点的最小单元（一个标签值按钮） | types.ts PanelButton/RunningItem、useTagTimer |
| 打点（start/stop） | 点一次开始计时、再点一次结束落一条时段记录；不同标签值可并行计时 | `P/station/components/TagPanel.tsx` 底部提示、useTagTimer startTimer/stopTimer |
| 服务端盖章 | start 以服务端 startMillis 为准替换客户端乐观值 | useTagTimer.startTimer/syncStart、types.ts StartResp |
| 时段记录（StationRecord） | 一次打点结算的记录：起止/时长/状态/来源/duplicate | types.ts StationRecord、`components/TimeRecords.tsx` |
| recordStatus | 1 待筛选 / 2 已筛选 / 3 已作废 | types.ts RecordStatus、TimeRecords.tsx STATUS_TEXT |
| inputMode | 1 实时打点 / 2 手工补录 | types.ts InputMode、TimeRecords.tsx INPUT_MODE_TEXT |
| clientRequestId | stop/delete 的幂等键（cli-{ts}-{planItemId} / del-{ts}-{recordId}），离线重放去重 | useTagTimer.stopTimer、TimeRecords.tsx handleDelete、types.ts StopReq |
| duplicate | 后端标记本次请求为幂等命中的重放 | types.ts StationRecord.duplicate |
| 手工补录（manual-record） | 补录历史时段；service 已封装，当前无 UI 入口 | service.ts stationManualRecord |
| 提交作业（submit） | 结算作业：未结束打点废弃（discardedCount），taskStatus=2 | panel.tsx handleSubmit、types.ts SubmitResp |
| runningItems | 进行中打点列表，断线重连/刷新恢复按钮状态 | types.ts RunningItem、panel.tsx loadPanel、useTagTimer.initTimers |
| 时钟偏差（clockSkewMs） | Date.now()-serverTime；≤2s OK / ≤60s WARN / >60s ERROR 禁用全部按钮 | panel.tsx loadPanel/refreshClock、types.ts ClockView |
| NETWORK_ERROR | 时钟拉取失败态：不阻塞打点（离线队列兜底），时钟按上次同步走秒 | panel.tsx refreshClock catch、useTagTimer |
| 离线队列（offlineQueue） | 断网期间 start/stop 暂存 sessionStorage，online 后逐条重放 | `P/station/offlineQueue.ts`、useTagTimer.flushQueue、`.trae/documents/offline-operation-queue.md` |
| stopAllBeacon | 页面关闭前 fetch keepalive 批量 stop，防计时悬挂 | service.ts stopAllBeacon、panel.tsx beforeunload/pagehide |
| categoryPath / 目录链 | 面板分组的根→叶标签目录快照，前端还原多级树并扁平化 | types.ts CategoryNode/PanelGroup、TagPanel.tsx tree/flatten |
| valueType | 标签值类型 ENUM/BOOL | types.ts PanelButton |

## 前端架构域

| 术语 | 含义 | 代码锚点 |
|---|---|---|
| Umi Max | 蚂蚁企业级 React 框架（Webpack 构建），插件化路由/请求/权限/数据流 | `C/config.ts`、package.json @umijs/max |
| ProLayout / ProTable | ProComponents 布局与表格；管理后台菜单布局、列表页 request 自管分页 | `C/defaultSettings.ts`、`P/admin/*/index.tsx` |
| Wujie（无界） | 微前端框架；adc-portal-admin 以 appKey=open 加载本仓管理后台 | `S/utils/microApp.ts`、`S/app.tsx` layout pure 分支 |
| 嵌入布局（pure） | Wujie 中仅 /open-platform-admin/* 隐藏自身侧栏/顶栏/页脚 | microApp.ts shouldUseEmbeddedOpenPlatformAdminLayout、app.tsx |
| ACCESS_TOKEN | 宿主平台登录 token 的存储键（localStorage/sessionStorage），本仓只读 | microApp.ts getWujieAccessToken |
| exportStatic | Umi 每路由生成独立 index.html，配合 nginx 深链回落 | `C/config.ts`、`nginx.conf` try_files |
| 域名改写 | 拦截器按前缀把相对 URL 改写到环境对应接口域 | `S/requestErrorConfig.ts`、`C/env-config.ts` API_DOMAINS |
| dev proxy 例外 | dev 下 /open/ 不改写走 devServer 代理，规避签名请求 CORS 预检 | `C/config.ts` proxy、requestErrorConfig.ts isDevProxy |
| React Query | 服务端状态缓存（useQuery/useMutation）；授权页/门户/编辑弹窗重拉 | `P/admin/authorization/index.tsx`、`P/portal/apis.tsx`、AppFormModal.tsx |
| 乐观更新 | 打标台先改本地计时器再调 API，失败入队/撤销 | useTagTimer.startTimer/stopTimer |
| 生成客户端 | openapi 插件由契约 JSON 生成的 services 目录，勿手改 | `V/adc-open/`、`V/ant-design-pro/`、`C/config.ts` openAPI |
| 契约重录 | openapi-merge.mjs 合并双 springdoc 源 → open-api.json → npm run openapi | `scripts/openapi-merge.mjs` |
| 拼音文件名 | swagger 中文 tag 转拼音的生成文件名（guanlihoutai…=管理后台…，kaifangpingtaimenhuduandi=开放平台门户端点） | `V/adc-open/` 目录 |
| md-raw-loader | .md 以文本导入的自定义 webpack loader | `C/md-raw-loader.cjs`、config.ts chainWebpack |
| fix-tpl-preload | Trae 环境 .tpl 透明编码修复（fs.readFileSync 拦截改读 JSON 模板） | `scripts/fix-tpl-preload.js`、`scripts/tpl-templates.json` |
| Biome | 本项目唯一 lint/formatter（非 ESLint/Prettier），排除生成物 | `biome.json`、`.lintstagedrc`、AGENTS.md |
| 模板遗留 | Pro 模板自带但未挂活跃路由的页面/服务/mock（Welcome/chatbot/table-list/access.canAdmin/service-worker 等） | `C/routes.ts`（未引用）、`S/access.ts`、`mock/` |
| formatDateTime / toIsoDateTime | 展示：T→空格截毫秒（兼容秒/毫秒时间戳）；提交：ISO yyyy-MM-dd'T'HH:mm:ss（缺秒补 :00） | `S/utils/formatTime.ts` |
