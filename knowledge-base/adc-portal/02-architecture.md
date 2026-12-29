# 02 — 架构设计（adc-portal）

> 路径约定见 [AGENT.md](AGENT.md)。框架类（`com.deepway.adc.framework.*`）来自公司 Nexus jar（标注「框架 jar」），不在本仓库。

## 1. 分层架构

```mermaid
flowchart TB
    FE[adc-portal-admin 前端] -->|/admin-api/system/** & /admin-api/open/**| C
    GW[adc-open 网关] -->|/rpc-api/system/open/**| RPC
    BIZ[adc-data-mining / adc-data-management 等业务服务] -->|框架 CommonApi Feign /rpc-api/system|oauth2/token/check 等| RPC
    subgraph portal[adc-portal :8081]
        C[controller/admin 35 + controller/open 4] --> S[service 17 域]
        RPC[api/ 23 个 RPC 实现 @RestController] --> S
        S --> REPO[repository/open 6 仓储]
        S --> M[dal/mysql 35 Mapper + dal/mapper/open 6 Mapper]
        REPO --> M
        M --> PG[(PostgreSQL 单数据源)]
        S --> RD[(Redis: Spring Cache + token + 开放平台共享键)]
        S -->|Spring Event @Async| MQ[mq mail/sms 进程内异步]
        JOB[job 4 个 XXL-Job] --> S
        S -->|出站 Feign| IDAAS[IDaaS 用户中心 idaas.api-url]
    end
    FW[框架 starter 横切: security/tenant/data-permission/rpc/mybatis/redis/job/protection] -.-> C
    FW -.-> S
    FW -.-> M
```

- **Controller 层**：`J/controller/admin/`（35 个，前缀 `/admin-api/system/**` 与 `/admin-api/infra/**`）+ `J/controller/open/`（4 个，前缀 `/admin-api/open/**`）。前缀由 `adc.web.admin-api.controller="**.controller.{type:admin|open}.**"` 统一加 `/admin-api`（`R/application.yaml` L152-154）。
- **RPC 层**：`J/api/`（23 个 `@RestController implements Feign 接口`），前缀 `/rpc-api/system/**` 与 `/rpc-api/infra/**`，Security 显式 permitAll（内网免鉴权）。
- **Service 层**：`J/service/` 17 域。open 域 Service 不直接触 Mapper，经 `J/repository/open/` 6 仓储；其余域 Service 直接注入 `dal/mysql` Mapper。
- **DAL 层**：`J/dal/mysql/`（35 Mapper，包名 mysql 是历史遗留，实际 PostgreSQL）+ `J/dal/mapper/open/`（6 Mapper，含手写 revive XML）+ `J/dal/redis/`（OAuth2AccessTokenRedisDAO + RedisKeyConstants）。
- **横切框架**（jar）：security（TokenAuthenticationFilter + `@ss`）、biz-tenant（TenantContextWebFilter/TenantSecurityWebFilter/TenantDatabaseInterceptor/TenantRequestInterceptor/TenantIgnoreAspect）、biz-data-permission（DeptDataPermissionRule）、rpc（Feign + LoginUserRequestInterceptor）、mybatis（DefaultDBFieldHandler 自动填充 + 逻辑删 + 多租户拦截）、redis（Spring Cache TTL 1h）、job（XXL-Job）、protection（`@Idempotent`/限流）。

## 2. 认证授权体系

### 2.1 自研 OAuth2 授权服务器（非 Spring Authorization Server）

token 为 **UUID 不透明令牌**（`IdUtil.fastSimpleUUID`，`J/service/oauth2/OAuth2TokenServiceImpl.java` L238-244），PG + Redis 双写。核心方法：

| 方法 | 行号 | 事务 | 职责 |
|---|---|---|---|
| createAccessToken | L63 | `@Transactional(rollbackFor)` | validOAuthClientFromCache → createOAuth2RefreshToken(L199) → createOAuth2AccessToken(L179)：PG insert + Redis set |
| getAccessToken | L104 | 无 | Redis(L106) → PG selectByAccessToken(L112) → refreshToken 兜底(L117) → 回填 Redis(L125) |
| checkAccessToken | L131 | 无 | getAccessToken + 存在/过期校验，抛 UNAUTHORIZED |
| refreshAccessToken | L73 | `@Transactional(noRollbackFor=ServiceException)` | 删旧 access（PG+Redis L89-90）→ 过期删 refresh → createOAuth2AccessToken |
| removeAccessToken | L144 | `@Transactional(rollbackFor)` | PG+Redis 双删 access 与 refresh |

- **Redis TTL = 剩余秒数**：`J/dal/redis/oauth2/OAuth2AccessTokenRedisDAO.java` set(L35) 用 `LocalDateTimeUtil.between(now, expiresTime, SECONDS)` 动态过期，并清理 creator/updater/createTime/updateTime/deleted 多余字段（L38）。key=`oauth2_access_token:%s`。
- **tenantId 优先取 refreshToken**（L188-192），避免 ThreadLocal 被污染时为 null。
- **userInfo**：buildUserInfo(L223) 存 `{nickname, deptId}`（ADMIN 类型查 AdminUserDO；MEMBER 预留空 Map）。
- **refreshToken 兜底**：getAccessToken 在 PG 查不到 access 时，用同一字符串查 refresh_token（L117），解决积木报表/WebSocket 只传 token 不传 refresh_token 的场景。

### 2.2 Security 过滤链与放行清单

`J/framework/security/config/SecurityConfiguration.java`（Bean `systemAuthorizeRequestsCustomizer`）显式 permitAll：

| 放行路径 | 行号 | 说明 |
|---|---|---|
| `/v3/api-docs/**`、`/webjars/**`、`/swagger-ui`、`/swagger-ui/**` | L25-28 | 接口文档 |
| `/druid/**` | L30 | 监控 |
| `/actuator`、`/actuator/**` | L32-33 | 健康检查 |
| `ApiConstants.PREFIX + "/**"`（`/rpc-api/system/**`）、`RpcConstants.INFRA_PREFIX + "/**"`（`/rpc-api/infra/**`） | L35 | **RPC 内网免鉴权** |
| `/admin-api/system/auth/**` | L38 | 登录/注册/社交登录 |
| `/admin-api/system/captcha/**` | L40 | 验证码 |
| `/admin-api/system/tenant/get-id-by-name`、`/simple-list`、`/get-by-website` | L42-44 | 登录页取租户 |
| `/admin-api/system/oauth2/**` | L46 | OAuth2 授权端点 |

**TokenAuthenticationFilter**（框架 jar adc-spring-boot-starter-security）：构造注入 `OAuth2TokenCommonApi`，每请求从 `Authorization: Bearer` 取 token → Feign 调 `GET /rpc-api/system/oauth2/token/check` → 本服务 `J/api/oauth2/OAuth2TokenApiImpl.java` checkAccessToken（标 `@TenantIgnore` L33，解决上传文件前端不带 tenant-id）→ 构建 LoginUser 放入 SecurityContext。

**`@ss.hasPermission`**：框架 `SecurityFrameworkServiceImpl`（Bean 名 `ss`，Guava LoadingCache 短缓存）→ `PermissionCommonApi.hasAnyPermissions` → 本服务 `J/api/permission/PermissionApiImpl.java`（`@Primary`）→ `PermissionServiceImpl.hasAnyPermissions`（见 §5）。`@ss.hasScope` 用于 OAuth2 scope 控制（`J/controller/admin/oauth2/OAuth2UserController.java` L53/L73）。

### 2.3 登录入口（AdminAuthServiceImpl）

`J/service/auth/AdminAuthServiceImpl.java`：
- **login**(L123，`@DataPermission(false)`)：validateCaptcha(L316，aj-captcha，开关 `adc.captcha.enable` 默认 true) → authenticate(L101，BCrypt `isPasswordMatch`) → 可选 bindSocialUser → createTokenAfterLoginSuccess(L337：createLoginLog + updateUserLogin + createAccessToken，client=`default`)。
- **smsLogin**(L158)：smsCodeApi.useSmsCode → getUserByMobile → createTokenAfterLoginSuccess。
- **socialLogin**(L192)：getSocialUserByCode → 未绑定且 IDAAS 时按 username 匹配或 registerSocialUser(L231) → bindSocialUser → createTokenAfterLoginSuccess（详见 [05](05-business-flows.md) 流 4）。
- **logout**(L354)：removeAccessToken + createLogoutLog。
- **refreshToken**(L348)：oauth2TokenService.refreshAccessToken(client=`default`)。

### 2.4 OAuth2 授权端点（OAuth2OpenController）

`J/controller/admin/oauth2/OAuth2OpenController.java`（`/admin-api/system/oauth2`）：
- **POST /token**(L84)：Basic client 认证（obtainBasicAuthorization L290）→ validOAuthClientFromCache → 按 grantType 分发到 `OAuth2GrantServiceImpl`（authorization_code/password/client_credentials/refresh_token；implicit 不支持）。
- **DELETE /token**(L144)：revokeToken。
- **POST /check-token**(L162)：Basic client 认证 → checkAccessToken。
- **GET /authorize**(L182)：返回 client 信息 + 用户历史授权（getApproveList）。
- **POST /authorize**(L206，approveOrDeny)：autoApprove=true → checkForPreApproval（历史授权或 client autoApproveScopes）；false → updateAfterApproval（手动勾选）。code 模式 → grantAuthorizationCodeForCode 发 code 重定向；implicit → grantImplicit 直接发 token 重定向。前后端分离，返回重定向 URL 交前端处理（非 302）。

`J/service/oauth2/OAuth2GrantServiceImpl.java` 五种 grant：grantImplicit(L35)、grantAuthorizationCodeForCode(L41)、grantAuthorizationCodeForAccessToken(L49，consumeAuthorizationCode + clientId/redirectUri/state 三校验)、grantPassword(L73)、grantRefreshToken(L83)、grantClientCredentials(L88，userId=0)、revokeToken(L94)。

## 3. 多租户全链路（框架 biz-tenant starter）

```mermaid
flowchart LR
    REQ[请求 tenant-id 头] --> F1[TenantContextWebFilter 解析入 TenantContextHolder]
    F1 --> F2[TenantSecurityWebFilter 经 TenantCommonApi.validTenant 校验]
    F2 --> CTRL[Controller/Service]
    CTRL --> INT[TenantDatabaseInterceptor SQL 自动拼 tenant_id]
    CTRL --> FEIGN[TenantRequestInterceptor Feign 透传 tenant-id]
    INT --> PG[(PG WHERE tenant_id=?)]
```

- **TenantBaseDO**（框架 jar）带 `tenant_id`；继承它的 DO：AdminUserDO、DeptDO、RoleDO、RoleMenuDO、SocialClientDO、OAuth2AccessTokenDO、OAuth2RefreshTokenDO。其余 DO 继承 BaseDO（无 tenant_id）。
- **`@TenantIgnore`**（框架 `TenantIgnoreAspect`）豁免租户过滤：TenantApiImpl.validTenant/getTenantIdList（防递归）、OAuth2TokenApiImpl.checkAccessToken、SmsCallbackController 4 回调、CaptchaController、TenantController 3 个匿名端点、Open*ApiImpl 类级、TokenCleanJob/AccessLogCleanJob/ErrorLogCleanJob。
- **TenantUtils.execute(tenantId, runnable)**：临时切换租户上下文执行（createTenant 内建角色/用户、convertToAccessToken 内 buildUserInfo）。
- **租户套餐**：`system_tenant_package.menu_ids` 约束租户可用菜单上限。`J/service/tenant/TenantServiceImpl.java`：
  - createTenant(L100，`@DSTransactional`+`@DataPermission(false)`)：名称/域名查重 → validTenantPackage → insert → TenantUtils.execute{createRole(tenant_admin,SYSTEM)+assignRoleMenu(套餐 menuIds) → createUser+assignUserRole → update contactUserId}。
  - updateTenant(L144)：套餐变更 → updateTenantRoleMenu(L194)：tenant_admin=套餐全量，其他角色=自身∩套餐。
  - validTenant(L84)：存在/status/expireTime 三校验。
  - **系统租户 packageId=0**（`TenantDO.PACKAGE_ID_SYSTEM`）全量菜单；内置租户禁删（validateUpdateTenant L234 isSystemTenant）。
- **配置**：`adc.tenant.enable=true`；ignore-visit-urls=`/admin-api/system/user/profile/**`、`/admin-api/system/auth/**`；ignore-caches 7 项（user_role_ids/permission_menu_ids/oauth_client/notify_template/mail_account/mail_template/sms_template，`R/application.yaml` L177-184）。
- **回调**：handleTenantInfo(L283)/handleTenantMenu(L295) 函数式处理器（`J/service/tenant/handler/`）。

## 4. 缓存体系

Spring Cache type=REDIS，全局 TTL 1h（`R/application.yaml` L31-35）。`J/dal/redis/RedisKeyConstants.java` 13 类 key：

| key 前缀 | 格式 | 读写方 | 失效策略 |
|---|---|---|---|
| dept_children_ids | `:{id}` | DeptService.getChildDeptIdListFromCache | 部门变更 @CacheEvict |
| role | `:{id}` | RoleService | 角色变更 @CacheEvict |
| user_role_ids | `:{userId}` | PermissionServiceImpl.getUserRoleIdListByUserIdFromCache(L243) | assignUserRole/processUserDeleted @CacheEvict(key) |
| menu_role_ids | `:{menuId}` | getMenuRoleIdListByMenuIdFromCache(L199) | assignRoleMenu/processRoleDeleted @CacheEvict(allEntries) |
| permission_menu_ids | `:{permission}` | MenuService.getMenuIdListByPermissionFromCache | assignRoleMenu @CacheEvict(allEntries) |
| oauth_client | `:{clientId}` | OAuth2ClientServiceImpl.getOAuth2ClientFromCache(L112) | client CRUD @CacheEvict |
| oauth2_access_token | `:%s`（token） | OAuth2AccessTokenRedisDAO（RedisTemplate 动态 TTL） | create/set、remove/delete |
| notify_template | `:{code}` | NotifyTemplateService | CRUD @CacheEvict |
| mail_account | `:{id}` | MailAccountService | CRUD @CacheEvict |
| mail_template | `:{code}` | MailTemplateService | CRUD @CacheEvict |
| sms_template | `:{id}` | SmsTemplateService | CRUD @CacheEvict |
| wxa_subscribe_template | `:{userType}` | SocialClientService | CRUD @CacheEvict |
| dict_data_list | `:{dictType}` | DictDataServiceImpl.getDictDataListByDictType(L187，unless 空) | create(key)/update/delete(allEntries) |
| dict_data | `:{dictType}:{value}` | getDictData(L176，unless null) | update/delete(allEntries) |

- **RBAC 三级缓存**：user_role_ids + role → permission_menu_ids → menu_role_ids，交集判定（§5）。
- **`@ss` 短缓存**：框架 SecurityFrameworkServiceImpl Guava LoadingCache（进程内，秒级），叠在 Redis 缓存之上。
- **开放平台共享键**（与 adc-open 共享 Redis，见 §6）：`open:auth:{appId}`、`open:app:{appKey}`、`open:tenant:{appId}:{tenantId}`（`A/enums/open/OpenCacheKeyConstants.java`）。

## 5. RBAC 权限校验与数据权限

### 5.1 功能权限 hasAnyPermissions

`J/service/permission/PermissionServiceImpl.java` hasAnyPermissions(L63)：
1. permissions 为空 → true。
2. getEnableUserRoleListByUserIdFromCache(userId)（user_role_ids + role 缓存）→ 空则 false。
3. 遍历每个 permission → hasAnyPermission(L93)：menuService.getMenuIdListByPermissionFromCache(permission)（permission_menu_ids，**严格模式：无对应菜单=无权限** L96）→ 对每个 menuId 取 getMenuRoleIdListByMenuIdFromCache（menu_role_ids，经 getSelf() 代理保证 AOP 生效 L104）→ 与用户 roleIds 求交集，有交集即 true。
4. 兜底：roleService.hasAnySuperAdmin（super_admin 角色全通过 L83）。

hasAnyRoles(L114)：用户角色 code 集合与目标求交集。

**授权变更**：assignRoleMenu(L141，`@DSTransactional`+`@Caching` evict menu_role_ids/permission_menu_ids allEntries)；assignUserRole(L208，`@DSTransactional`+evict user_role_ids key)；processRoleDeleted(L170)/processMenuDeleted(L179)/processUserDeleted(L232)。

### 5.2 数据权限 getDeptDataPermission

getDeptDataPermission(L277，`@DataPermission(false)` 防递归)：
- 角色空 → self=true。
- Guava `Suppliers.memoize` 惰性查 userDeptId（L289，仅首次触发 DB）。
- 遍历角色 dataScope（`A/enums/permission/DataScopeEnum.java`）：ALL(1)→all=true；DEPT_CUSTOM(2)→dataScopeDeptIds+自己部门；DEPT_ONLY(3)→自己部门；DEPT_AND_CHILD(4)→getChildDeptIdListFromCache+自己（deptId 为 null 跳过防 null key 报错 L318）；SELF(5)→self=true。

**规则注册**：`J/framework/datapermission/config/DataPermissionConfiguration.java`：AdminUserDO.dept_id（addDeptColumn）+ AdminUserDO.id（addUserColumn）+ DeptDO.id（addDeptColumn "id"）。框架 DeptDataPermissionRule 据此在 SQL 拼 dept_id/user_id 过滤。

**角色/菜单枚举**：RoleCodeEnum super_admin/tenant_admin/crm_admin；MenuTypeEnum DIR(1)/MENU(2)/BUTTON(3)；RoleTypeEnum SYSTEM/CUSTOM。

## 6. 开放平台管控面（与 adc-open 网关协作）

管控面在本服务（`J/controller/open/` 4 Controller + `J/service/open/` + `J/repository/open/` 6 仓储），网关 adc-open 经 RPC 拉元数据、经共享 Redis 读鉴权缓存。

```mermaid
flowchart LR
    ADMIN[管理前端] -->|/admin-api/open/**| OC[open Controller]
    OC --> OS[open ServiceImpl]
    OS --> REPO[repository/open]
    REPO --> PG[(system_open_* 6 表)]
    OS -->|DEL 共享键| RD[(Redis)]
    GW[adc-open 网关] -->|写/读缓存值| RD
    GW -->|OpenAppApi/OpenAuthApi/OpenCatalogApi RPC| API[J/api/open/*ApiImpl @TenantIgnore @DataPermission false]
    API --> OQ[OpenQueryServiceImpl]
    OQ --> REPO
```

- **6 表**：system_open_app（appKey/appSecret HMAC 凭证）、system_open_api（路由定义）、system_open_service_group（API 分组授权单元）、system_open_api_service_group（api↔group）、system_open_app_service_group（app↔group 授权）、system_open_app_tenant（app↔tenant 授权）。建表约定见 `R/sql/open-management/system_open_tables.sql`（PG 显式序列、无外键、属主数据只禁用不删、授权撤销逻辑删+复活、唯一索引不带 deleted、状态 xx_status 从 1 起）。
- **RPC 查询**（`J/service/open/OpenQueryServiceImpl.java`，DO 不出本类）：
  - getAppCredential(L55)：查不到返回 **null**，由 adc-open 折算「应用无效」，不抛 OPEN_APP_NOT_EXISTS。
  - listApiRoute(L61)：**三步聚合**（有效授权 listEffectiveGroupIds → 启用组 listEnabledByIds → 已发布 API listPublishedByGroupIds），adc-open 重建鉴权缓存只需 **1 次 RPC**。
  - isTenantAuthorized(L73)、pagePublishedCatalog(L78)、listPublishedGroups(L90，只暴露含已发布 API 的启用组)、getPublishedCatalogDetail(L107，查不到返回 null)。
- **缓存失效**（`J/service/open/support/OpenAuthCacheEvictor.java`，4 个 ServiceImpl 复用，**只 DEL 不读写值**）：
  - evictByAppId(L32)：DEL `open:auth:{appId}`。
  - evictByGroupIds(L42)：反查 listAppIdsByGroupIds → 逐个 evictByAppId（组启停/成员变化影响所有授权该组的应用）。
  - evictCredentialByAppKey(L52)：DEL `open:app:{appKey}`（密钥重置/启停）。
  - evictTenant(L60)：DEL `open:tenant:{appId}:{tenantId}`（授权/撤销，避免 60s 兜底 TTL 内继续放行）。
- **授权撤销=逻辑删，重授权=复活**：`J/repository/open/AppServiceGroupRepository.java` grant(L32) 先 `appServiceGroupMapper.revive(...)`（手写 SQL 绕过 @TableLogic 与 DefaultDBFieldHandler，updater 显式传，`R/mapper/open/AppServiceGroupMapper.xml`），revive 命中 0 行才 insert；revoke(L47) 逻辑删（setUpdater=OpenOperator.currentName）。AppTenantRepository 同构（`R/mapper/open/AppTenantMapper.xml`）。ApiServiceGroupMapper.xml 同理。
- **API 生命周期**（`J/service/open/ApiServiceImpl.java`）：createApi(L58，草稿 DRAFT，超时未配落 `adc.open.api.default-timeout-ms`=5000) → publishApi(L126，校验 invokeTarget+request/response_schema 必填) → unpublishApi(L142，下架 UNPUBLISHED 可重发布)。published_status：DRAFT(1)/PUBLISHED(2)/UNPUBLISHED(3)。仅已发布 API 进鉴权缓存，变更才 evictAuthCacheByApi(L222)。
- **审计口径**：`J/framework/open/OpenOperator.java` currentName 存**昵称**而非用户 ID（与 tag 模块一致），无登录态返回空串（避免 DefaultDBFieldHandler 回填 ID 混存）。
- **Open*ApiImpl 类级 `@TenantIgnore`+`@DataPermission(false)`**（adc-open 无租户 starter）：OpenAppApiImpl/OpenAuthApiImpl/OpenCatalogApiImpl。

## 7. 异步与任务架构

- **mail/sms「MQ」= Spring Event 进程内异步**（非真 MQ）：`J/mq/producer/{mail,sms}/` publishEvent → `J/mq/consumer/{mail,sms}/` `@EventListener @Async` → doSendMail/doSendSms。RocketMQ/Kafka 配置存在但业务消息未使用；websocket sender-type=local（`R/application.yaml` L199-211）。详见 [06](06-data-flows.md)。
- **XXL-Job**（与 mining 的 @Scheduled 不同）：`J/job/` 4 个（tokenCleanJob/accessLogCleanJob/errorLogCleanJob 均保留 14 天、每批 100、`@TenantIgnore`；demoJob `@TenantJob`）。executor appname=adc-portal。

## 8. 关键架构约束（改代码前必守）

1. RPC 端点（`/rpc-api/**`）内网 permitAll，**不可暴露公网**；新增 RPC 实现须注意 `@TenantIgnore`/`@DataPermission(false)` 与 `@Primary`（与框架 CommonApi 共存时）。
2. token 双写 PG+Redis，删除/刷新必须双删，否则缓存兜底 TTL 内仍放行。
3. 多租户 SQL 自动拼 tenant_id，跨租户操作须 TenantUtils.execute 或 `@TenantIgnore`；TenantBaseDO 子类才带 tenant_id。
4. RBAC 严格模式：权限标识必须挂到菜单（permission_menu_ids），否则一律无权限；super_admin 兜底。
5. 开放平台授权变更必须同步 DEL 共享 Redis 键，否则 adc-open 在 TTL 内按旧集合放行。
6. open 域属主数据（app/api/group）只禁用不删；授权关系逻辑删+revive 复活，唯一索引不带 deleted。
7. PG 主键 id-type NONE + `@KeySequence` 显式序列；逻辑删 1/0；mapper-locations `classpath*:mapper/**/*.xml`（跨 jar 命中 revive XML）。
8. 敏感配置（Nacos AK/SK、encryptor 密码、api-encrypt AES 密钥）仓库内硬编码，文档一律占位符，见 [07](07-config-deploy.md)。