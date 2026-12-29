# 03 — 数据模型（adc-portal）

> 路径约定见 [AGENT.md](AGENT.md)。DO 位于 `J/dal/dataobject/`，全部 `@TableName(autoResultMap=true)` + `@KeySequence`（PG 序列）。
> 共 **41 个 DO/表**：`system_*` 32 + `system_open_*` 6 + `infra_*` 3（infra 模块已并入本服务）。

## 1. 公共基类与 PG 约定

- **BaseDO**（框架 jar）：`creator`/`create_time`/`updater`/`update_time`/`deleted`（逻辑删 1/0），由 `DefaultDBFieldHandler` 自动填充。
- **TenantBaseDO**（框架 jar）extends BaseDO：额外 `tenant_id`，由 `TenantDatabaseInterceptor` 自动拼 SQL。继承者：AdminUserDO、DeptDO、RoleDO、RoleMenuDO、SocialClientDO、OAuth2AccessTokenDO、OAuth2RefreshTokenDO。
- **主键**：`mybatis-plus.global-config.db-config.id-type=NONE`（`R/application.yaml` L71），主键由应用层配合 `@KeySequence("xxx_seq")` 从 PG 显式序列取号，**不用 BIGSERIAL**。
- **逻辑删**：logic-delete-value=1 / logic-not-delete-value=0（L72-73）。`@TableLogic` 自动追加 `deleted=0`；open 域 revive 手写 SQL 绕过它（见 §8）。
- **字段填充**：`map-underscore-to-camel-case=true`；复杂类型用 TypeHandler（StringListTypeHandler/JacksonTypeHandler，autoResultMap=true）。
- **mapper-locations**：`classpath*:mapper/**/*.xml`（L66，跨 jar 命中 open 域 revive XML）。
- **无外键**：关联关系在应用层维护（`R/sql/open-management/system_open_tables.sql` L2）。

## 2. 用户/组织域

| DO（`J/dal/dataobject/`） | 表 | 基类 | 关键字段语义 |
|---|---|---|---|
| user/AdminUserDO | system_users | TenantBaseDO | username（登录账号）、password（BCrypt）、nickname、deptId、postIds（Set，JacksonTypeHandler）、email、mobile、sex、avatar、status（0 启用 1 禁用）、loginIp、loginDate。表名用复数避开 SQL Server 关键字 |
| dept/DeptDO | system_dept | TenantBaseDO | name、parentId（树形）、sort、leaderUserId、phone、email、status |
| dept/PostDO | system_post | BaseDO | name、code、sort、status、remark（岗位） |
| dept/UserPostDO | system_user_post | BaseDO | userId、postId（用户↔岗位关联） |

## 3. RBAC 权限域

| DO | 表 | 基类 | 关键字段语义 |
|---|---|---|---|
| permission/RoleDO | system_role | TenantBaseDO | name、code（super_admin/tenant_admin/crm_admin）、sort、status、type（SYSTEM/CUSTOM）、dataScope（1-5）、dataScopeDeptIds（Set） |
| permission/MenuDO | system_menu | BaseDO | name、permission（权限标识如 system:user:query）、type（DIR1/MENU2/BUTTON3）、sort、parentId、path、icon、component、componentName、status、visible、keepAlive、alwaysShow |
| permission/UserRoleDO | system_user_role | BaseDO | userId、roleId（用户↔角色） |
| permission/RoleMenuDO | system_role_menu | TenantBaseDO | roleId、menuId（角色↔菜单） |

## 4. 租户域

| DO | 表 | 基类 | 关键字段语义 |
|---|---|---|---|
| tenant/TenantDO | system_tenant | BaseDO | name、contactUserId（管理员）、contactName、contactMobile、status、websites（List，StringListTypeHandler）、packageId（**0=系统租户全量菜单**）、expireTime、accountCount |
| tenant/TenantPackageDO | system_tenant_package | BaseDO | name、status、menuIds（Set，租户可用菜单上限）、remark |

## 5. OAuth2 认证域（5 表）

| DO | 表 | 基类 | 关键字段语义 |
|---|---|---|---|
| oauth2/OAuth2ClientDO | system_oauth2_client | BaseDO（`@TenantIgnore`） | clientId、secret、name、status、accessTokenValiditySeconds、refreshTokenValiditySeconds、redirectUris（List）、authorizedGrantTypes（List）、scopes（List）、autoApproveScopes（List）、authorities、resourceIds、additionalInformation |
| oauth2/OAuth2AccessTokenDO | system_oauth2_access_token | TenantBaseDO | accessToken（UUID）、refreshToken、userId、userType、userInfo（Map{nickname,deptId}）、clientId、scopes（List）、expiresTime |
| oauth2/OAuth2RefreshTokenDO | system_oauth2_refresh_token | TenantBaseDO | refreshToken（UUID）、userId、userType、clientId、scopes、expiresTime。**注意：`@KeySequence` 误用 `system_oauth2_access_token_seq`**（与 access 共用序列，勘探快照 L21） |
| oauth2/OAuth2CodeDO | system_oauth2_code | BaseDO | code（授权码）、userId、userType、clientId、scopes、redirectUri、state、expiresTime |
| oauth2/OAuth2ApproveDO | system_oauth2_approve | BaseDO | userId、userType、clientId、scope、approved（Boolean）、expiresTime（用户授权记录） |

## 6. 社交登录域

| DO | 表 | 基类 | 关键字段语义 |
|---|---|---|---|
| social/SocialUserDO | system_social_user | BaseDO | type（SocialTypeEnum）、openid（三方唯一身份）、token、rawTokenInfo、nickname、avatar、rawUserInfo（JSON）、code、state、userName。**mining 直连 PG 读此表取钉钉 openid** |
| social/SocialUserBindDO | system_social_user_bind | BaseDO | userId、userType、socialUserId、socialType（userId+userType+socialType 唯一）。**mining 直连 PG 读此表做 creatorUserId→openid 映射** |
| social/SocialClientDO | system_social_client | TenantBaseDO | name、socialType、userType、status、clientId、clientSecret、agentId、publicKey（三方应用配置） |

## 7. 字典/配置/公告/站内信域

| DO | 表 | 基类 | 关键字段语义 |
|---|---|---|---|
| dict/DictTypeDO | system_dict_type | BaseDO | name、type（字典类型唯一）、status、deletedTime |
| dict/DictDataDO | system_dict_data | BaseDO | sort、label、value、dictType、status、colorType、cssClass |
| config/ConfigDO | infra_config | BaseDO | category、name、configKey（唯一）、value、type、visible（参数配置，infra 合并） |
| notice/NoticeDO | system_notice | BaseDO | title、type、content、status（公告） |
| notify/NotifyTemplateDO | system_notify_template | BaseDO | name、code、type、nickname、content、params（List）、status（站内信模板） |
| notify/NotifyMessageDO | system_notify_message | BaseDO | userId、userType、templateId、templateCode、templateType、templateNickname、templateContent、templateParams（Map）、readStatus、readTime（站内信） |

## 8. 短信/邮件域

| DO | 表 | 基类 | 关键字段语义 |
|---|---|---|---|
| sms/SmsChannelDO | system_sms_channel | BaseDO | signature（签名）、code（渠道标识）、status、apiKey、apiSecret、callbackUrl |
| sms/SmsTemplateDO | system_sms_template | BaseDO | type、status、code、name、content、params（List）、apiTemplateId、channelId、channelCode |
| sms/SmsCodeDO | system_sms_code | BaseDO | mobile、code、scene（SmsSceneEnum）、createIp、todayIndex、used、usedTime、usedIp（验证码） |
| sms/SmsLogDO | system_sms_log | BaseDO | channelId、channelCode、templateId、templateCode、templateType、templateContent、templateParams、apiTemplateId、mobile、userId、userType、sendStatus、sendTime、apiSendCode/Msg/RequestId/SerialNo、receiveStatus、receiveTime、apiReceiveCode/Msg |
| mail/MailAccountDO | system_mail_account | BaseDO | mail、username、password、host、port、sslEnable、starttlsEnable（SMTP 账号） |
| mail/MailTemplateDO | system_mail_template | BaseDO | name、code、accountId、nickname、title、content、params（List）、status |
| mail/MailLogDO | system_mail_log | BaseDO | userId、userType、toMails/ccMails/bccMails（List）、accountId、fromMail、templateId/Code/Nickname/Title/Content、templateParams（Map）、sendStatus、sendTime、sendMessageId、sendException |

## 9. 日志域

| DO | 表 | 基类 | 关键字段语义 |
|---|---|---|---|
| logger/LoginLogDO | system_login_log | BaseDO | logType（LoginLogTypeEnum）、traceId、userId、userType、username、result（LoginResultEnum）、userIp、userAgent |
| logger/OperateLogDO | system_operate_log | BaseDO | traceId、userId、userType、type、subType、bizId、action、extra、requestMethod、requestUrl、userIp、userAgent（操作日志） |
| logger/ApiAccessLogDO | infra_api_access_log | BaseDO | traceId、userId、userType、applicationName、requestMethod/Url/Params、responseBody、userIp、userAgent、operateModule/Name/Type、beginTime、endTime、duration、resultCode、resultMsg（API 访问日志，infra 合并） |
| logger/ApiErrorLogDO | infra_api_error_log | BaseDO | userId、traceId、userType、applicationName、requestMethod/Url/Params、userIp、userAgent、exceptionTime/Name/Message/RootCauseMessage/StackTrace/ClassName/FileName/MethodName/LineNumber、processStatus、processTime、processUserId（API 错误日志，infra 合并） |

## 10. 开放平台域（system_open_* 6 表）

| DO（`J/dal/dataobject/open/`） | 表 | 关键字段语义 |
|---|---|---|
| AppDO | system_open_app | appCode（业务唯一，创建后不可变）、appName、appKey（凭证标识 UUID）、appSecret（HMAC 密钥 UUID，脱敏返回）、enabledStatus（1 启用 2 禁用）、description。**属主数据只禁用不删** |
| ApiDO | system_open_api | apiCode（唯一）、name、path+method（路由唯一依据）、invokeType（HTTP/FEIGN）、serviceName（FEIGN 用）、serviceUrl（HTTP 用）、timeoutMs（默认 5000）、publishedStatus（1 草稿 2 发布 3 下架）、tenantCheck（1 需 2 免）、externalVisible（1 展示 2 隐藏仍可转发）、requestSchema/responseSchema（发布前必填）、description |
| ServiceGroupDO | system_open_service_group | name、description、enabledStatus（API 分组授权单元） |
| ApiServiceGroupDO | system_open_api_service_group | apiId、groupId（api↔group 成员） |
| AppServiceGroupDO | system_open_app_service_group | appId、groupId、expireAt（app↔group 授权，**撤销逻辑删+revive 复活**） |
| AppTenantDO | system_open_app_tenant | appId、tenantId、expireAt（app↔tenant 授权，独立于服务组授权，同 revive 机制） |

建表脚本 `R/sql/open-management/system_open_tables.sql`：PG 显式序列（`CREATE SEQUENCE ... OWNED BY`）、无外键、CHECK 约束（enabled_status IN(1,2)、deleted IN(0,1)）、唯一索引只建业务列不带 deleted（uk_app_code/uk_app_key/uk_app_group）。菜单初始化 `system_open_menu.sql`、打标台 API `open_tagging_station_api.sql`、外网展示字段增量 `system_open_api_add_external_visible.sql`。

## 11. 核心枚举（`A/enums/`）

| 枚举 | 取值 | 锚点 |
|---|---|---|
| SocialTypeEnum | GITEE(10)、DINGTALK(20)、WECHAT_ENTERPRISE(30)、WECHAT_MP(31)、WECHAT_OPEN(32)、WECHAT_MINI_PROGRAM(34)、ALIPAY_MINI_PROGRAM(40)、**IDAAS(50,source="idaas")** | enums/social/SocialTypeEnum.java |
| DataScopeEnum | ALL(1)、DEPT_CUSTOM(2)、DEPT_ONLY(3)、DEPT_AND_CHILD(4)、SELF(5) | enums/permission/DataScopeEnum.java |
| RoleCodeEnum | super_admin、tenant_admin、crm_admin | enums/permission/RoleCodeEnum.java |
| MenuTypeEnum | DIR(1)、MENU(2)、BUTTON(3) | enums/permission/MenuTypeEnum.java |
| OAuth2GrantTypeEnum | password、authorization_code、implicit、client_credentials、refresh_token | enums/oauth2/OAuth2GrantTypeEnum.java |
| UserTypeEnum（框架 jar） | MEMBER(1)、ADMIN(2)（本服务主用 ADMIN） | com.deepway.adc.framework.common.enums |
| PublishedStatusEnum | DRAFT(1)、PUBLISHED(2)、UNPUBLISHED(3) | enums/open/PublishedStatusEnum.java |
| EnabledStatusEnum | ENABLED(1)、DISABLED(2) | enums/open/EnabledStatusEnum.java |
| TenantCheckEnum | REQUIRED(1)、NOT_REQUIRED(2) | enums/open/TenantCheckEnum.java |
| ExternalVisibleEnum | VISIBLE(1)、HIDDEN(2，隐藏但网关仍可转发) | enums/open/ExternalVisibleEnum.java |
| InvokeTypeEnum | HTTP（直连 serviceUrl）、FEIGN（按 serviceName 服务发现） | enums/open/InvokeTypeEnum.java |
| CommonStatusEnum（框架 jar） | ENABLE(0)、DISABLE(1) | 用户/角色/菜单/租户 status |

错误码 `A/enums/ErrorCodeConstants.java`（132 个）：`1_001_000_xxx` config、`1_001_002_xxx` errorLog、`1_002_000_xxx` auth 起，至 `1_002_033_000` open 段。

## 12. ER 关系图

### 12.1 用户-角色-菜单-租户

```mermaid
erDiagram
    system_tenant ||--o{ system_users : "tenant_id"
    system_tenant }o--|| system_tenant_package : "packageId"
    system_tenant_package ||--o{ system_menu : "menuIds 上限"
    system_users ||--o{ system_user_role : userId
    system_role ||--o{ system_user_role : roleId
    system_role ||--o{ system_role_menu : roleId
    system_menu ||--o{ system_role_menu : menuId
    system_users }o--o| system_dept : deptId
    system_users ||--o{ system_user_post : userId
    system_post ||--o{ system_user_post : postId
    system_dept ||--o{ system_dept : parentId
    system_menu ||--o{ system_menu : parentId
```

### 12.2 OAuth2 五表 + 社交绑定

```mermaid
erDiagram
    system_oauth2_client ||--o{ system_oauth2_access_token : clientId
    system_oauth2_client ||--o{ system_oauth2_refresh_token : clientId
    system_oauth2_client ||--o{ system_oauth2_code : clientId
    system_oauth2_client ||--o{ system_oauth2_approve : clientId
    system_oauth2_refresh_token ||--o{ system_oauth2_access_token : refreshToken
    system_users ||--o{ system_oauth2_access_token : userId
    system_users ||--o{ system_social_user_bind : "userId+userType"
    system_social_user ||--o{ system_social_user_bind : socialUserId
    system_social_client ||--o{ system_social_user : "socialType 配置"
```

### 12.3 开放平台六表

```mermaid
erDiagram
    system_open_app ||--o{ system_open_app_service_group : appId
    system_open_service_group ||--o{ system_open_app_service_group : groupId
    system_open_app ||--o{ system_open_app_tenant : appId
    system_open_service_group ||--o{ system_open_api_service_group : groupId
    system_open_api ||--o{ system_open_api_service_group : apiId
    system_open_app_tenant }o--|| system_tenant : tenantId
```

## 13. 跨项目数据契约

- **system_social_user / system_social_user_bind 归属本服务**，adc-data-mining 钉钉通知链路**直连 PG 读这两表**（creatorUserId→bind→social_user.openid），并镜像 `SocialTypeEnum.DINGTALK=20`。改 type 值/openid 语义须同步 mining。
- **system_open_* 与 adc-open 共享 Redis**（非共享表）：网关经 Open*Api RPC 拉元数据，缓存键 `open:auth/app/tenant` 由网关写读、portal 删除（见 [02](02-architecture.md) §6）。
- **infra_config / infra_api_access_log / infra_api_error_log** 已并入本服务，其他服务经 `/rpc-api/infra/**` CommonApi 上报/读取。