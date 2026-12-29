# 06 — 数据流与异步链路（adc-portal）

> 路径约定见 [AGENT.md](AGENT.md)。本文聚焦数据「怎么流动」：异步消息、定时任务、Feign 出入站、Redis/PG 读写分工、跨项目共享存储。

## 1. 存储总览

| 存储 | 用途 | 连接来源 |
|---|---|---|
| PostgreSQL（单数据源） | 41 表业务数据（system_*/infra_*/system_open_*） | Nacos 下发 JDBC（仓库 yaml 无连接串） |
| Redis | Spring Cache（TTL 1h）+ OAuth2 token（动态 TTL）+ 开放平台共享键 + 验证码 + 幂等键 | Nacos 下发 |
| IDaaS 用户中心 | 出站 Feign（社交登录换用户信息） | `idaas.api-url`（Nacos） |
| 短信渠道/SMTP | 出站 HTTP SDK / 邮件发送 | 渠道配置存 PG system_sms_channel/system_mail_account |

- **无 SelectDB/ClickHouse**（与 mining 不同）；**无真 MQ**（RocketMQ/Kafka 配置存在但业务消息走 Spring Event）；websocket sender-type=local。
- MyBatis-Plus id-type NONE + `@KeySequence` PG 序列；逻辑删 1/0；`TenantDatabaseInterceptor` 自动拼 tenant_id。

## 2. Spring Event 进程内异步（mail/sms「MQ」）

**不是跨进程 MQ**，而是 `ApplicationContext.publishEvent` + `@EventListener @Async` 同进程异步。

```mermaid
flowchart LR
    SVC[MailSendService/SmsSendService 业务入口] --> P[MailProducer/SmsProducer]
    P -->|applicationContext.publishEvent| EVT((Spring Event))
    EVT -->|@EventListener @Async| C[MailSendConsumer/SmsSendConsumer]
    C --> DO[doSendMail/doSendSms 实际发送]
    DO --> SMTP[SMTP 服务器]
    DO --> SMS[短信渠道 HTTP SDK]
    DO --> LOG[PG system_mail_log/system_sms_log 回写发送结果]
```

| 组件 | 路径 | 关键方法 |
|---|---|---|
| MailProducer | `J/mq/producer/mail/MailProducer.java` | sendMailSendMessage(L38)：组装 MailSendMessage → publishEvent(L47) |
| SmsProducer | `J/mq/producer/sms/SmsProducer.java` | 同构 publishEvent |
| MailSendConsumer | `J/mq/consumer/mail/MailSendConsumer.java` | onMessage(L26，`@EventListener @Async`)→ mailSendService.doSendMail |
| SmsSendConsumer | `J/mq/consumer/sms/SmsSendConsumer.java` | onMessage(L26，`@EventListener @Async`)→ smsSendService.doSendSms |
| Message | `J/mq/message/{mail,sms}/` | MailSendMessage/SmsSendMessage（POJO，非 MQ 消息体） |

- **异步语义**：Spring Event 默认在 Producer 线程同步执行，`@Async` 使其异步（需框架 `@EnableAsync`）。发送失败不回滚业务事务（事件已发布）。
- **短信回调**：`J/controller/admin/sms/SmsCallbackController.java` 4 渠道（aliyun/tencent/huawei/qiniu，@PermitAll @TenantIgnore）接收送达回执 → 回写 system_sms_log.receiveStatus。
- **短信渠道客户端**：`J/framework/sms/core/client/impl/`（AliyunSmsClient/TencentSmsClient/HuaweiSmsClient/QiniuSmsClient/DebugDingTalkSmsClient），SmsClientFactoryImpl 按 channelCode 路由。
- **websocket**：sender-type=local（`R/application.yaml` L202），`J/api/websocket/WebSocketSenderApiImpl.java` 经 `/rpc-api/infra/websocket/send` 接收其他服务推送请求，本地会话发送（path /infra/ws）。

## 3. XXL-Job 定时任务（4 个）

> 与 mining 的 `@Scheduled` 不同，本服务用 **XXL-Job**（executor appname=adc-portal，accessToken=default_token，`R/application.yaml` L117-122）。调度中心 XXL-Job Admin 配置 cron。

| Job | 路径 | handler | 注解 | 逻辑 |
|---|---|---|---|---|
| TokenCleanJob | `J/job/token/TokenCleanJob.java` | tokenCleanJob(L33) | @TenantIgnore | cleanRefreshToken + cleanAccessToken（保留 14 天 JOB_CLEAN_RETAIN_DAY，每批 100 DELETE_LIMIT，循环删至底） |
| AccessLogCleanJob | `J/job/logger/AccessLogCleanJob.java` | accessLogCleanJob(L33) | @TenantIgnore | apiAccessLogService.cleanAccessLog（14 天/100） |
| ErrorLogCleanJob | `J/job/logger/ErrorLogCleanJob.java` | errorLogCleanJob(L33) | @TenantIgnore | apiErrorLogService.cleanErrorLog（14 天/100） |
| DemoJob | `J/job/demo/DemoJob.java` | demoJob(L10) | **@TenantJob** | 示例（按租户分片执行） |

- **清理算法**（`OAuth2TokenServiceImpl.cleanRefreshToken` L247/cleanAccessToken L263）：expireDate=now-14 天，for 循环 deleteByExpiresTimeLt(expireDate, 100)，deleteCount<100 即到底退出（防单次删除压垮 DB）。
- **@TenantIgnore**：清理跨全租户数据，豁免租户过滤；**@TenantJob**（框架）：按租户列表逐个切换上下文执行（demo）。
- **物理删**：令牌/日志清理为物理删除（deleteByExpiresTimeLt 手写 SQL），非逻辑删。

## 4. Feign 出站

| 客户端 | 路径 | 目标 | 端点 | 触发场景 |
|---|---|---|---|---|
| IdaasFeignClient | `J/feign/IdaasFeignClient.java` | `@FeignClient(name="idaas-service", url="${idaas.api-url}")` | GET /idaasweb/user/getOne（头 Appcode/Authorization/Poolcode） | IDaaS 社交登录换用户信息（流 4） |
| 框架 CommonApi 出站 | 框架 jar | 本服务自身不发起；其他服务调本服务 | — | 见 §5 |

- IdaasFeignClient 是**唯一业务出站 Feign**（url 直连，非 Nacos 服务发现）。响应 IdaasUserRespDTO（`J/feign/dto/IdaasUserRespDTO.java`），code=="00000" 为成功。
- 短信/邮件出站走 HTTP SDK / JavaMail，非 Feign。
- 社交平台（钉钉/微信等）走 JustAuth HTTP，非 Feign。

## 5. Feign 入站（被调方，核心角色）

本服务是其他服务的**认证/权限/租户/字典/日志提供方**。入站 RPC 全部 `/rpc-api/**` permitAll（内网）。

### 5.1 框架 CommonApi（7 接口，其他服务经 security/tenant starter 间接调用）

| CommonApi | 端点 | 调用方触发点 |
|---|---|---|
| OAuth2TokenCommonApi | POST /rpc-api/system/oauth2/token/create、GET /check、DELETE /remove、PUT /refresh | 各服务 TokenAuthenticationFilter 每请求 check（URL_CHECK=http://adc-portal/rpc-api/system/oauth2/token/check） |
| PermissionCommonApi | GET /rpc-api/system/permission/has-any-permissions、/has-any-roles、/get-dept-data-permission | 各服务 @ss.hasPermission / 数据权限规则 |
| TenantCommonApi | GET /rpc-api/system/tenant/id-list、/valid | 各服务 TenantSecurityWebFilter 校验租户 |
| DictDataCommonApi | GET /rpc-api/system/dict-data/list | 各服务字典翻译/校验 |
| ApiErrorLogCommonApi | POST /rpc-api/infra/api-error-log/create | 各服务全局异常处理器上报错误日志 |
| ApiAccessLogCommonApi | POST /rpc-api/infra/api-access-log/create | 各服务访问日志切面上报 |
| OperateLogCommonApi | POST /rpc-api/system/operate-log/create | 各服务 @OperateLog 操作日志上报 |

> 接口定义在框架 `adc-framework-common` jar，本服务 `J/api/` 提供实现（见 [04](04-api.md) §二）。`RpcConstants.SYSTEM_NAME=INFRA_NAME=adc-portal`（infra 合并）。

### 5.2 本地 Feign 接口（19 个，业务服务直接调用）

AdminUserApi/DeptApi/PostApi/RoleApi/PermissionApi/DictDataApi/SocialUserApi/SocialClientApi/SmsCodeApi/SmsSendApi/MailSendApi/NotifyMessageSendApi/LoginLogApi/OperateLogApi/ConfigApi/WebSocketSenderApi/OpenAppApi/OpenAuthApi/OpenCatalogApi（端点全清单见 [04](04-api.md)）。

### 5.3 开放平台网关 adc-open 入站

| 接口 | 端点 | 用途 |
|---|---|---|
| OpenAppApi | GET /rpc-api/system/open/app/get-by-app-key | 拉应用凭证（appKey→appSecret/enabledStatus），查不到返回 null 由网关折算「应用无效」 |
| OpenAuthApi | GET /rpc-api/system/open/auth/list-api-route | 拉应用鉴权路由（三步聚合，1 次 RPC） |
| OpenAuthApi | GET /rpc-api/system/open/auth/is-tenant-authorized | 租户授权校验 |
| OpenCatalogApi | GET /rpc-api/system/open/catalog/page-api、/list-group、/get-by-api-code | 公开 API 目录（门户导航/文档） |

> Open*ApiImpl 类级 `@TenantIgnore`+`@DataPermission(false)`（adc-open 无租户 starter）。

## 6. Redis 读写分工

### 6.1 本服务自有键（`J/dal/redis/RedisKeyConstants.java`，13 类）

| key | 写 | 读 | TTL/失效 |
|---|---|---|---|
| oauth2_access_token:%s | OAuth2AccessTokenRedisDAO.set（createAccessToken/getAccessToken 回填） | getAccessToken | 动态 TTL=剩余秒数；remove/refresh 双删 |
| user_role_ids:{userId} | @Cacheable 首次读回填 | getUserRoleIdListByUserIdFromCache | 1h；assignUserRole/processUserDeleted @CacheEvict |
| menu_role_ids:{menuId} | @Cacheable | getMenuRoleIdListByMenuIdFromCache | 1h；assignRoleMenu/processRoleDeleted allEntries |
| permission_menu_ids:{permission} | @Cacheable | MenuService.getMenuIdListByPermissionFromCache | 1h；assignRoleMenu allEntries |
| role:{id} | @Cacheable | RoleService | 1h；角色变更 evict |
| dept_children_ids:{id} | @Cacheable | DeptService.getChildDeptIdListFromCache | 1h；部门变更 evict |
| oauth_client:{clientId} | @Cacheable | OAuth2ClientServiceImpl.getOAuth2ClientFromCache | 1h；client CRUD evict |
| dict_data_list:{dictType} | @Cacheable | getDictDataListByDictType | 1h；create(key)/update/delete(allEntries) |
| dict_data:{dictType}:{value} | @Cacheable | getDictData | 1h；update/delete allEntries |
| notify_template/mail_account/mail_template/sms_template/wxa_subscribe_template | @Cacheable | 各 Service | 1h；CRUD evict |

- 验证码键（aj-captcha cache-type=redis）、幂等键（@Idempotent，protection starter）亦在 Redis。
- ignore-caches 7 项（user_role_ids/permission_menu_ids/oauth_client/notify_template/mail_account/mail_template/sms_template）：租户豁免，key 不拼 tenant_id。

### 6.2 开放平台共享键（与 adc-open 共享同一 Redis 实例+database）

`A/enums/open/OpenCacheKeyConstants.java`（契约 jar，两侧共同遵守）：

| key | 写/读 | 删 | 值结构 |
|---|---|---|---|
| open:auth:{appId} | **adc-open 写读** | **portal DEL**（OpenAuthCacheEvictor.evictByAppId/evictByGroupIds） | path:method→API 鉴权信息 JSON（单 key 存整应用映射，避免 SCAN） |
| open:app:{appKey} | adc-open 写读 | portal DEL（evictCredentialByAppKey，密钥重置/启停） | 应用凭证 JSON（含明文密钥） |
| open:tenant:{appId}:{tenantId} | adc-open 写读 | portal DEL（evictTenant，授权/撤销） | "1" |

- **portal 只 DEL 不读写值**（`J/service/open/support/OpenAuthCacheEvictor.java`），值结构完全内聚在 adc-open。TTL 仅作删除失败兜底（租户授权 60s）。
- adc-open 本地 `open:nonce:` 防重放键**不在共享契约**，portal 全程不碰。
- 失效时机：授权 grant/revoke、服务组启停/增删 API、API 发布/下架/修改（已发布）、应用密钥重置/启停 → 同步 DEL，避免 TTL 内按旧集合放行。

## 7. PG 读写分工与跨项目共享表

- **单数据源 PG**：所有 41 表同库。open 域经 `J/repository/open/` 6 仓储（Service 不直接触 Mapper）；其余域 Service 直接注入 `dal/mysql` Mapper。
- **手写 SQL**：`R/mapper/open/` 3 个 revive XML（AppServiceGroupMapper/AppTenantMapper/ApiServiceGroupMapper），绕过 @TableLogic 与 DefaultDBFieldHandler，updater 显式传（OpenOperator.currentName 昵称）。
- **跨项目共享表（mining 直读）**：`system_social_user`/`system_social_user_bind` 归属本服务，adc-data-mining 钉钉通知链路**直连 PG 读这两表**（creatorUserId→bind→social_user.openid），镜像 SocialTypeEnum.DINGTALK=20。本服务写（社交登录/绑定），mining 只读。
- **infra 合并表**：infra_config/infra_api_access_log/infra_api_error_log 在本服务，其他服务经 RPC 上报/读取（不直连）。
- **逻辑删 vs 物理删**：业务表逻辑删（deleted=1）；open 授权撤销逻辑删+revive 复活；令牌/日志清理物理删（XXL-Job）。

## 8. 数据流全景图

```mermaid
flowchart TB
    subgraph 入站
        BIZ[业务服务] -->|CommonApi Feign| RPC[J/api RPC实现]
        GW[adc-open网关] -->|Open*Api Feign| RPC
        FE[管理前端] -->|/admin-api| CTRL[Controller]
    end
    RPC --> SVC[Service]
    CTRL --> SVC
    SVC --> PG[(PostgreSQL 41表)]
    SVC --> RD[(Redis 自有键)]
    SVC -->|DEL 共享键| RD2[(Redis open:* 与adc-open共享)]
    GW -->|写读值| RD2
    SVC -->|publishEvent @Async| MQ[mail/sms Consumer] -->|SMTP/HTTP SDK| EXT[外部邮件/短信]
    MQ --> PG
    JOB[XXL-Job 4任务] -->|物理删14天前| PG
    SVC -->|IdaasFeignClient| IDAAS[IDaaS用户中心]
    MINING[adc-data-mining] -->|直连PG只读| PG
```