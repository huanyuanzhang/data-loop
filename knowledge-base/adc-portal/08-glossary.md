# 08 — 领域术语表（adc-portal）

> 路径约定见 [AGENT.md](AGENT.md)。每条术语附代码锚点，便于跳转验证。框架类标注「框架 jar」。

## 认证授权

| 术语 | 含义 | 锚点 |
|---|---|---|
| **CommonApi** | 框架 jar 中 `@FeignClient(name="adc-portal")` 的跨服务契约接口（OAuth2Token/Permission/Tenant/DictData/ApiErrorLog/ApiAccessLog/OperateLog 共 7 个），本服务 `J/api/` 提供实现。其他服务经 security/tenant starter 间接调用 | `adc-framework-common` jar `com.deepway.adc.framework.common.biz.*`；[04](04-api.md) §二 |
| **不透明令牌（opaque token）** | 自研 OAuth2 的 access/refresh token 为 UUID（`IdUtil.fastSimpleUUID`），非 JWT，须查 PG/Redis 校验 | OAuth2TokenServiceImpl L238-244 |
| **token 双写** | access token 同时写 PG system_oauth2_access_token + Redis oauth2_access_token:{token}（TTL=剩余秒数）；删除/刷新须双删 | OAuth2TokenServiceImpl.createOAuth2AccessToken L179；OAuth2AccessTokenRedisDAO.set L35 |
| **refreshToken 兜底** | getAccessToken 在 PG 查不到 access 时，用同一字符串查 refresh_token，解决积木报表/WebSocket 只传 token 场景 | OAuth2TokenServiceImpl.getAccessToken L117 |
| **@ss** | 框架 SecurityFrameworkServiceImpl 的 Bean 名，`@PreAuthorize("@ss.hasPermission('...')")` 入口；Guava LoadingCache 短缓存 → PermissionCommonApi | 框架 jar adc-spring-boot-starter-security；PermissionServiceImpl.hasAnyPermissions L63 |
| **hasScope** | OAuth2 scope 控制，`@ss.hasScope('user.read')`，用于 OAuth2UserController | OAuth2UserController L53/L73 |
| **TokenAuthenticationFilter** | 框架安全过滤器，构造注入 OAuth2TokenCommonApi，每请求 Feign 调 /rpc-api/system/oauth2/token/check 构建 LoginUser | 框架 jar；OAuth2TokenApiImpl L33（@TenantIgnore） |
| **login-user 头** | 框架 LoginUserRequestInterceptor Feign 透传登录用户上下文 | 框架 jar adc-spring-boot-starter-rpc |
| **Basic client 认证** | OAuth2OpenController 的 token/check-token 端点用 HTTP Basic（client_id:client_secret）校验客户端 | OAuth2OpenController.obtainBasicAuthorization L290 |
| **approveOrDeny** | OAuth2 授权决策：autoApprove=true 走 checkForPreApproval（历史/自动授权），false 走 updateAfterApproval（手动勾选）；返回重定向 URL 交前端（非 302） | OAuth2OpenController L206；OAuth2ApproveServiceImpl L45/L67 |
| **五种 grant** | password / authorization_code / implicit / client_credentials / refresh_token | OAuth2GrantTypeEnum；OAuth2GrantServiceImpl |

## 多租户

| 术语 | 含义 | 锚点 |
|---|---|---|
| **tenant-id 头** | 请求头携带租户编号，TenantContextWebFilter 解析入 TenantContextHolder | 框架 jar biz-tenant |
| **租户套餐** | system_tenant_package.menu_ids 定义租户可用菜单上限；tenant_admin 权限=套餐，其他角色=自身∩套餐 | TenantServiceImpl.updateTenantRoleMenu L194 |
| **系统租户** | packageId=0（TenantDO.PACKAGE_ID_SYSTEM）全量菜单，禁删禁改 | TenantServiceImpl.validateUpdateTenant L234 |
| **tenant_admin** | 租户管理员角色 code，创建租户时自动生成（RoleTypeEnum.SYSTEM），权限=套餐全量 | RoleCodeEnum；TenantServiceImpl.createRole L131 |
| **super_admin** | 超级管理员角色 code，hasAnyPermissions 兜底全通过 | RoleCodeEnum；PermissionServiceImpl L83 |
| **@TenantIgnore** | 豁免租户过滤（框架 TenantIgnoreAspect）：RPC check/validTenant、短信回调、验证码、清理 Job、Open*ApiImpl | 框架 jar；OAuth2TokenApiImpl L33、TenantApiImpl L23 |
| **TenantUtils.execute** | 临时切换租户上下文执行 runnable（建租户内建角色/用户） | 框架 jar；TenantServiceImpl.createTenant L112 |
| **TenantDatabaseInterceptor** | MyBatis 拦截器，SQL 自动拼 tenant_id（TenantBaseDO 子类） | 框架 jar biz-tenant |
| **TenantBaseDO** | 带 tenant_id 的基类（extends BaseDO）；继承者 AdminUserDO/DeptDO/RoleDO/RoleMenuDO/SocialClientDO/OAuth2AccessTokenDO/OAuth2RefreshTokenDO | 框架 jar；[03](03-data-model.md) §1 |
| **@DSTransactional** | 多数据源本地事务注解（保证事务+数据源切换），createTenant/assignRoleMenu 等用 | 框架 jar；TenantServiceImpl L98 |
| **ignore-caches** | 租户豁免的缓存 key（不拼 tenant_id）：user_role_ids/permission_menu_ids/oauth_client/notify_template/mail_account/mail_template/sms_template | application.yaml L177-184 |

## 权限

| 术语 | 含义 | 锚点 |
|---|---|---|
| **RBAC 三级缓存** | user_role_ids+role → permission_menu_ids → menu_role_ids，交集判定权限 | PermissionServiceImpl.hasAnyPermission L93；RedisKeyConstants |
| **严格模式** | 权限标识找不到对应菜单（permission_menu_ids 空）即判无权限 | PermissionServiceImpl L96 |
| **数据权限（DataScope）** | 角色 dataScope：ALL(1)/DEPT_CUSTOM(2)/DEPT_ONLY(3)/DEPT_AND_CHILD(4)/SELF(5)，决定可见部门/本人数据 | DataScopeEnum；PermissionServiceImpl.getDeptDataPermission L277 |
| **DeptDataPermissionRule** | 框架数据权限规则，据 DeptDataPermissionRespDTO 在 SQL 拼 dept_id/user_id 过滤 | 框架 jar；DataPermissionConfiguration |
| **@DataPermission(false)** | 关闭数据权限（防递归/登录查用户），login/getDeptDataPermission/createTenant 等用 | 框架 jar；AdminAuthServiceImpl L122 |
| **permission（权限标识）** | 菜单的 permission 字段，如 system:user:query，挂到 MenuDO（type=BUTTON） | MenuDO；[04](04-api.md) |
| **MenuType** | DIR(1) 目录 / MENU(2) 菜单 / BUTTON(3) 按钮 | MenuTypeEnum |

## 社交登录

| 术语 | 含义 | 锚点 |
|---|---|---|
| **IDaaS** | 公司统一身份中心（ihome），SocialTypeEnum.IDAAS=50，source="idaas"；非标准 OAuth2，code 实为 dw-open-token | SocialTypeEnum L68；AuthDeepwayIdaasRequest |
| **dw-open-token** | IDaaS 登录 token（可从 cookie 读），前端作为 code 传入，AuthDeepwayIdaasRequest.getAccessToken 直接用作 accessToken | AuthDeepwayIdaasRequest L40-43 |
| **社交绑定** | system_social_user（三方身份，openid 唯一）↔ system_social_user_bind（userId+userType+socialType 唯一）；绑定时双向解绑旧关系 | SocialUserServiceImpl.bindSocialUser L80 |
| **openid** | 三方平台用户唯一标识（SocialUserDO.openid）；mining 直读此字段发钉钉通知 | SocialUserDO；[06](06-data-flows.md) §7 |
| **code 复用** | authSocialUser 优先 DB selectByTypeAndCodeAnState 复用（code 可用两次：社交登录未绑定时需绑定登录） | SocialUserServiceImpl.authSocialUser L171-174 |
| **自动注册** | IDaaS 未绑定用户按 username（邮箱前缀）匹配存量账号，否则 registerSocialUser（昵称转拼音账号、密码=账号、默认角色） | AdminAuthServiceImpl.socialLogin L200/registerSocialUser L231 |
| **拼音账号** | generateSocialUsername 用 pinyin4j 将昵称转小写拼音，冲突按 1/2/3 递增，不足 4 位用 openid 数字补足 | AdminAuthServiceImpl L263/toPinyin L289 |
| **默认角色配置** | adc.portal.biz.idaas-default-role-ids / tenant-role-ids-map（@RefreshScope），按租户配 IDaaS 注册默认角色 | PortalBizProperties |
| **IdaasFeignClient** | 唯一业务出站 Feign，url=${idaas.api-url}，GET /idaasweb/user/getOne（头 Appcode/Authorization/Poolcode），code=="00000" 成功 | IdaasFeignClient L13 |
| **AuthRequestFactory** | JustAuth 请求工厂，getDefaultRequest 对 idaas 特判 ignoreCheckState/RedirectUri | AuthRequestFactory L165-171 |
| **@Idempotent** | 框架幂等注解（protection starter）：bindSocialUser 60s（tenantId_userType_userId_socialType）、saveOrUpdateSocialUser 15s（tenantId_socialType_uuid） | SocialUserServiceImpl L71/L185 |
| **userType** | 框架 UserTypeEnum：MEMBER(1) 会员（MemberServiceImpl 反射预留未落地）、ADMIN(2) 管理后台（本服务主用） | 框架 jar；AdminAuthServiceImpl.getUserType L389 |

## 开放平台

| 术语 | 含义 | 锚点 |
|---|---|---|
| **开放平台管控面** | 本服务承载的 open 域（app/api/service_group/授权），自 adc-open 迁入；网关 adc-open 经 RPC 拉元数据 | J/controller/open/、J/service/open/；[02](02-architecture.md) §6 |
| **appKey/appSecret** | 应用凭证：appKey 标识（UUID）、appSecret HMAC 密钥（UUID，脱敏返回后 4 位，完整值仅创建/重置返回一次） | AppDO；AppServiceImpl.maskSecret L158 |
| **appCode/apiCode** | 业务唯一标识，创建后不可变（OpenCodeGenerator 生成，碰撞重试 5 次+唯一约束兜底） | AppServiceImpl.createApp L53；ApiServiceImpl.createApi L58 |
| **服务组（service_group）** | API 分组授权单元；app↔group 授权决定应用可调哪些 API；组启停/成员变化影响所有授权该组的应用 | ServiceGroupDO；ServiceGroupServiceImpl |
| **published_status** | API 生命周期：DRAFT(1) 草稿 / PUBLISHED(2) 已发布 / UNPUBLISHED(3) 下架（可重发布）；仅已发布进鉴权缓存 | PublishedStatusEnum；ApiServiceImpl.publishApi L126 |
| **tenantCheck** | API 是否需租户：REQUIRED(1) 校验授权并透传 tenant-id / NOT_REQUIRED(2) 全局公开 | TenantCheckEnum |
| **externalVisible** | 外网展示：VISIBLE(1) 出现在公开目录 / HIDDEN(2) 不展示但网关仍可转发 | ExternalVisibleEnum |
| **invokeType** | 转发类型：HTTP（直连 serviceUrl）/ FEIGN（按 serviceName Nacos 服务发现） | InvokeTypeEnum；ApiServiceImpl.validateInvokeTarget L178 |
| **revive（复活）** | 授权撤销=逻辑删（deleted=1），重授权=手写 SQL revive 复活原行（绕过 @TableLogic 与 DefaultDBFieldHandler，updater 显式传）；唯一索引不带 deleted | R/mapper/open/AppServiceGroupMapper.xml；AppServiceGroupRepository.grant L32 |
| **共享 Redis 键** | open:auth:{appId}/open:app:{appKey}/open:tenant:{appId}:{tenantId}，adc-open 写读值、portal 只 DEL（OpenAuthCacheEvictor）；契约在 OpenCacheKeyConstants | OpenCacheKeyConstants；OpenAuthCacheEvictor |
| **三步聚合** | listApiRoute：有效授权→启用组→已发布 API，portal 一侧聚合，adc-open 重建缓存只需 1 次 RPC | OpenQueryServiceImpl.listApiRoute L61 |
| **OpenOperator** | 开放平台审计操作人，currentName 存昵称而非用户 ID（与 tag 模块一致），无登录态返回空串 | OpenOperator L17 |
| **default-timeout-ms** | API 未配超时落库默认转发超时 5000ms（adc.open.api.default-timeout-ms，@RefreshScope） | OpenApiProperties；ApiServiceImpl.createApi L68 |
| **属主数据只禁用不删** | app/api/service_group 不允许删除，下线即置 enabledStatus=DISABLED(2)；授权关系才逻辑删 | system_open_tables.sql L3-4 |

## 基础设施

| 术语 | 含义 | 锚点 |
|---|---|---|
| **字典（dict）** | system_dict_type（类型）+ system_dict_data（数据）；两级缓存 dict_data:{type}:{value} / dict_data_list:{type}；RPC list 供其他服务翻译 | DictDataServiceImpl L176/L187；DictDataApiImpl |
| **Spring Event「MQ」** | mail/sms 的异步是 ApplicationContext.publishEvent + @EventListener @Async 进程内异步，非跨进程 MQ | MailProducer L47；MailSendConsumer L26 |
| **XXL-Job** | 分布式定时任务（executor appname=adc-portal），4 个 Job（token/accessLog/errorLog 清理 14 天/100 批 + demo）；与 mining @Scheduled 不同 | TokenCleanJob L33；application.yaml L117-122 |
| **@TenantJob** | 框架按租户分片执行的 Job 注解（demoJob 用） | DemoJob L11 |
| **BaseDO** | 框架公共基类：creator/create_time/updater/update_time/deleted，DefaultDBFieldHandler 自动填充 | 框架 jar；[03](03-data-model.md) §1 |
| **DefaultDBFieldHandler** | MyBatis-Plus 元对象处理器，自动填充审计字段；open revive 手写 SQL 绕过它，updater 须显式传 | 框架 jar；AppServiceGroupMapper.xml 注释 |
| **@KeySequence / id-type NONE** | PG 主键由应用层配合显式序列取号（非 BIGSERIAL）；每个 DO 标 @KeySequence("xxx_seq") | application.yaml L71；system_open_tables.sql L7 |
| **逻辑删** | deleted=1 删除 / 0 正常，@TableLogic 自动追加 deleted=0；令牌/日志清理为物理删 | application.yaml L72-73 |
| **infra 合并** | infra_config/infra_api_access_log/infra_api_error_log 三表 + /rpc-api/infra/** + WebSocket /infra/ws 并入本服务；RpcConstants.INFRA_NAME=adc-portal | T/migration/ 三测试；[01](01-overview.md) §5 |
| **SLS / Logtail** | 阿里云日志服务；test/online logback FILE /app/logs/adc-portal.log（10MB×30 天异步）由 Logtail 采集入 SLS | logback-spring.xml L16-34 |
| **Skywalking-TraceID** | ARMS 探针写入 MDC 的链路 ID（SkyWalking 协议），串跨服务全链路 | logback-spring.xml L5/L7 |
| **requestId** | SignatureFilter 写入 MDC，串开放平台单次调用，裸名 request-id 注入后端 | logback-spring.xml L6 |
| **mining 直读** | adc-data-mining 直连 PG 读 system_social_user/system_social_user_bind 取钉钉 openid（DINGTALK=20 镜像） | [06](06-data-flows.md) §7 |
| **@Primary（RPC）** | PermissionApiImpl/DictDataApiImpl/OperateLogApiImpl 标 @Primary，覆盖框架 CommonApi 默认 Bean（本地接口 extends CommonApi） | J/api/permission/PermissionApiImpl.java L18 等 |