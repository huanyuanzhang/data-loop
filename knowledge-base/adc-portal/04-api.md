# 04 — API 全清单（adc-portal）

> 路径约定见 [AGENT.md](AGENT.md)。管理端前缀 `/admin-api`（`adc.web.admin-api.controller`），下表路径已含前缀。
> 共 **39 Controller（35 admin + 4 open）/ 235 管理端点** + **23 RPC 实现 / 62 RPC 端点**。
> 权限标识为 `@PreAuthorize("@ss.hasPermission('...')")`；`@PermitAll`=匿名；`@TenantIgnore`=豁免租户。行号为勘探快照。

## 一、管理端点（/admin-api）

### 1. 认证 auth（`J/controller/admin/auth/AuthController.java`，/admin-api/system/auth）

| 方法 | 路径 | 权限/注解 | 行 |
|---|---|---|---|
| POST | /login | @PermitAll | 66 |
| POST | /logout | @PermitAll | 73 |
| POST | /refresh-token | @PermitAll | 85 |
| GET | /get-permission-info | 登录态 | 93 |
| POST | /register | @PermitAll | 120 |
| POST | /sms-login | @PermitAll | 129 |
| POST | /send-sms-code | @PermitAll | 138 |
| POST | /reset-password | @PermitAll | 146 |
| GET | /social-auth-redirect | @PermitAll | 156 |
| POST | /social-login | @PermitAll | 169 |

### 2. 验证码 captcha（`admin/captcha/CaptchaController.java`，/admin-api/system/captcha）

| 方法 | 路径 | 注解 | 行 |
|---|---|---|---|
| POST | /get | @PermitAll @TenantIgnore | 29 |
| POST | /check | @PermitAll @TenantIgnore | 39 |

### 3. OAuth2（`admin/oauth2/`）

**OAuth2OpenController**（/admin-api/system/oauth2）：POST /token（@PermitAll，L84）、DELETE /token（@PermitAll，L144）、POST /check-token（@PermitAll，L162）、GET /authorize（L182）、POST /authorize（L206）。
**OAuth2ClientController**（/admin-api/system/oauth2-client）：POST /create、PUT /update、DELETE /delete、DELETE /delete-list、GET /get、GET /page（权限 system:oauth2-client:create/update/delete/query）。
**OAuth2TokenController**（/admin-api/system/oauth2-token）：GET /page（system:oauth2-token:page）、DELETE /delete、DELETE /delete-list（system:oauth2-token:delete）。
**OAuth2UserController**（/admin-api/system/oauth2/user）：GET /get（`@ss.hasScope('user.read')`，L51）、PUT /update（`@ss.hasScope('user.write')`，L71）。

### 4. 用户 user（`admin/user/`）

**UserController**（/admin-api/system/user）：

| 方法 | 路径 | 权限 | 行 |
|---|---|---|---|
| POST | /create | system:user:create | 51 |
| PUT | /update | system:user:update | 59 |
| DELETE | /delete | system:user:delete | 67 |
| DELETE | /delete-list | system:user:delete | 76 |
| PUT | /update-password | system:user:update-password | 85 |
| PUT | /update-status | system:user:update | 93 |
| GET | /page | system:user:query | 101 |
| GET | /list | system:user:query | 117 |
| GET | /list-all-simple、/simple-list | 登录态 | 131 |
| GET | /get | system:user:query | 141 |
| GET | /export-excel | system:user:export | 155 |
| GET | /get-import-template | 登录态 | 170 |
| POST | /import | system:user:import | 184 |

**UserProfileController**（/admin-api/system/user/profile）：GET /get（L50）、PUT /update（L65）、PUT /update-password（L72）。（`adc.tenant.ignore-visit-urls` 放行）

### 5. 部门/岗位 dept（`admin/dept/`）

**DeptController**（/admin-api/system/dept）：POST /create、PUT /update、DELETE /delete、DELETE /delete-list、GET /list、GET /list-all-simple、/simple-list、GET /get（权限 system:dept:create/update/delete/query）。
**PostController**（/admin-api/system/post）：POST /create、PUT /update、DELETE /delete、DELETE /delete-list、GET /get、GET /list-all-simple、simple-list、GET /page、GET /export-excel（权限 system:post:create/update/delete/query/export）。

### 6. 权限 permission（`admin/permission/`）

**MenuController**（/admin-api/system/menu）：POST /create、PUT /update、DELETE /delete、DELETE /delete-list、GET /list、GET /list-all-simple、simple-list、GET /get（system:menu:create/update/delete/query）。
**RoleController**（/admin-api/system/role）：POST /create、PUT /update、DELETE /delete、DELETE /delete-list、GET /get、GET /page、GET /list-all-simple、/simple-list、GET /export-excel（system:role:create/update/delete/query/export）。
**PermissionController**（/admin-api/system/permission）：

| 方法 | 路径 | 权限 | 行 |
|---|---|---|---|
| GET | /list-role-menus | system:permission:assign-role-menu | 40 |
| POST | /assign-role-menu | system:permission:assign-role-menu | 46 |
| POST | /assign-role-data-scope | system:permission:assign-role-data-scope | 58 |
| GET | /list-user-roles | system:permission:assign-user-role | 68 |
| POST | /assign-user-role | system:permission:assign-user-role | 75 |

### 7. 租户 tenant（`admin/tenant/`）

**TenantController**（/admin-api/system/tenant）：

| 方法 | 路径 | 权限/注解 | 行 |
|---|---|---|---|
| GET | /get-id-by-name | @PermitAll @TenantIgnore | 44 |
| GET | /simple-list | @PermitAll @TenantIgnore | 54 |
| GET | /get-by-website | @PermitAll @TenantIgnore | 64 |
| POST | /create | system:tenant:create | 78 |
| PUT | /update | system:tenant:update | 85 |
| DELETE | /delete | system:tenant:delete | 93 |
| DELETE | /delete-list | system:tenant:delete | 102 |
| GET | /get | system:tenant:query | 111 |
| GET | /page | system:tenant:query | 120 |
| GET | /export-excel | system:tenant:export | 128 |

**TenantPackageController**（/admin-api/system/tenant-package）：POST /create、PUT /update、DELETE /delete、DELETE /delete-list、GET /get、GET /page、GET /get-simple-list、simple-list（system:tenant-package:create/update/delete/query）。

### 8. 字典 dict（`admin/dict/`）

**DictTypeController**（/admin-api/system/dict-type）：POST /create、PUT /update、DELETE /delete、DELETE /delete-list、GET /page、GET /get、GET /list-all-simple、/simple-list、GET /export-excel（system:dict:create/update/delete/query；export-excel 用 query 权限 L101）。
**DictDataController**（/admin-api/system/dict-data）：POST /create、PUT /update、DELETE /delete、DELETE /delete-list、GET /list-all-simple、simple-list、GET /page、GET /get、GET /export-excel（system:dict:create/update/delete/query/export）。

### 9. 社交 socail（`admin/socail/`，包名拼写遗留）

**SocialUserController**（/admin-api/system/social-user）：POST /bind（L38）、DELETE /unbind（L47）、GET /get-bind-list（L54）、GET /get（system:social-user:query，L65）、GET /page（system:social-user:query，L74）。
**SocialClientController**（/admin-api/system/social-client）：POST /create、PUT /update、DELETE /delete、DELETE /delete-list、GET /get、GET /page、POST /send-subscribe-message（system:social-client:create/update/delete/query）。

### 10. 短信 sms（`admin/sms/`）

**SmsChannelController**（/admin-api/system/sms-channel）：POST /create、PUT /update、DELETE /delete、DELETE /delete-list、GET /get、GET /page、GET /list-all-simple、/simple-list（system:sms-channel:create/update/delete/query）。
**SmsTemplateController**（/admin-api/system/sms-template）：POST /create、PUT /update、DELETE /delete、DELETE /delete-list、GET /get、GET /page、GET /list-all-simple、/simple-list、GET /export-excel、POST /send-sms（system:sms-template:create/update/delete/query/export/send-sms）。
**SmsLogController**（/admin-api/system/sms-log）：GET /page、GET /get、GET /export-excel（system:sms-log:query/export）。
**SmsCallbackController**（/admin-api/system/sms/callback）：POST /aliyun、/tencent、/huawei、/qiniu（均 @PermitAll @TenantIgnore，L26-58）。

### 11. 邮件 mail（`admin/mail/`）

**MailAccountController**（/admin-api/system/mail-account）：POST /create、PUT /update、DELETE /delete、DELETE /delete-list、GET /get、GET /page、GET /list-all-simple、simple-list（system:mail-account:create/update/delete/query）。
**MailTemplateController**（/admin-api/system/mail-template）：POST /create、PUT /update、DELETE /delete、DELETE /delete-list、GET /get、GET /page、GET /list-all-simple、/simple-list、POST /send-mail（system:mail-template:create/update/delete/query/send-mail）。
**MailLogController**（/admin-api/system/mail-log）：GET /page、GET /get（system:mail-log:query）。

### 12. 站内信 notify（`admin/notify/`）

**NotifyTemplateController**（/admin-api/system/notify-template）：POST /create、PUT /update、DELETE /delete、DELETE /delete-list、GET /get、GET /page、GET /list-all-simple、/simple-list、POST /send-notify（system:notify-template:create/update/delete/query/send-notify）。
**NotifyMessageController**（/admin-api/system/notify-message）：GET /get、GET /page（system:notify-message:query）、GET /my-page（L57）、PUT /update-read（L65）、PUT /update-all-read（L73）、GET /get-unread-list（L80）、GET /get-unread-count（L90）（后 5 个登录态）。

### 13. 公告 notice（`admin/notice/NoticeController.java`，/admin-api/system/notice）

POST /create、PUT /update、DELETE /delete、DELETE /delete-list、GET /page、GET /get、POST /push（system:notice:create/update/delete/query；push 用 update 权限 L93）。

### 14. 参数配置 config（`admin/config/ConfigController.java`，/admin-api/infra/config）

POST /create、PUT /update、DELETE /delete、DELETE /delete-list、GET /get、GET /page、GET /export-excel（infra:config:create/update/delete/query/export）、GET /get-value-by-key（L82，登录态）。

### 15. 日志 logger（`admin/logger/`）

**LoginLogController**（/admin-api/system/login-log）：GET /get、GET /page、GET /export-excel（system:login-log:query/export）。
**OperateLogController**（/admin-api/system/operate-log）：GET /get、GET /page、GET /export-excel（system:operate-log:query/export）。
**ApiAccessLogController**（/admin-api/infra/api-access-log）：GET /get、GET /page、GET /export-excel（infra:api-access-log:query/export）。
**ApiErrorLogController**（/admin-api/infra/api-error-log）：PUT /update-status（infra:api-error-log:update-status）、GET /get、GET /page、GET /export-excel（infra:api-error-log:query/export）。

### 16. IP 地区 ip（`admin/ip/AreaController.java`，/admin-api/system/area）

GET /tree（L29）、GET /get-by-ip（L37）（登录态）。

### 17. 开放平台管控面 open（`J/controller/open/`，/admin-api/open）

**AppController**（/open/app）：POST /create（open:app:create）、PUT /update（open:app:update）、GET /get（open:app:query）、POST /page（open:app:query）、PUT /reset-secret（open:app:reset-secret）、PUT /update-status（open:app:update-status）。
**ApiController**（/open/api）：POST /create（open:api:create）、PUT /update（open:api:update）、GET /get（open:api:query）、POST /page（open:api:query）、PUT /publish（open:api:publish）、PUT /unpublish（open:api:unpublish）。
**ServiceGroupController**（/open/service-group）：POST /create、PUT /update、PUT /update-status、GET /get、POST /page、POST /add-api、DELETE /remove-api、GET /api-list（open:service-group:create/update/update-status/query/add-api/remove-api）。
**AuthorizationController**（/open/authorization）：

| 方法 | 路径 | 权限 | 行 |
|---|---|---|---|
| POST | /app-service-group/grant | open:authorization:grant-service-group | 43 |
| DELETE | /app-service-group/revoke | open:authorization:revoke-service-group | 51 |
| GET | /app-service-group/list | open:authorization:query-service-group | 64 |
| POST | /app-tenant/grant | open:authorization:grant-tenant | 72 |
| DELETE | /app-tenant/revoke | open:authorization:revoke-tenant | 80 |
| GET | /app-tenant/list | open:authorization:query-tenant | 93 |

## 二、RPC 端点（/rpc-api，Security permitAll 内网免鉴权）

> 实现类均在 `J/api/`，`@RestController implements Feign 接口`。前缀 `ApiConstants.PREFIX=/rpc-api/system`、`RpcConstants.INFRA_PREFIX=/rpc-api/infra`（框架 jar）。
> **CommonApi 归属**：7 个框架 CommonApi 接口定义在 `adc-framework-common` jar（`com.deepway.adc.framework.common.biz.*`），本服务提供实现。其中 PermissionCommonApi/DictDataCommonApi/OperateLogCommonApi 由本地接口 extends 并 `@Primary` 覆盖；OAuth2TokenCommonApi/TenantCommonApi/ApiErrorLogCommonApi/ApiAccessLogCommonApi 直接实现。

### 1. 框架 CommonApi（跨服务认证/权限/租户/字典/日志契约）

| CommonApi（框架 jar） | 实现类（`J/api/`） | 方法 | 端点 |
|---|---|---|---|
| OAuth2TokenCommonApi | oauth2/OAuth2TokenApiImpl（check @TenantIgnore L33） | POST | /rpc-api/system/oauth2/token/create |
| | | GET | /rpc-api/system/oauth2/token/check |
| | | DELETE | /rpc-api/system/oauth2/token/remove |
| | | PUT | /rpc-api/system/oauth2/token/refresh |
| PermissionCommonApi | permission/PermissionApiImpl（@Primary，经 PermissionApi） | GET | /rpc-api/system/permission/has-any-permissions |
| | | GET | /rpc-api/system/permission/has-any-roles |
| | | GET | /rpc-api/system/permission/get-dept-data-permission |
| TenantCommonApi | tenant/TenantApiImpl（@TenantIgnore 防递归） | GET | /rpc-api/system/tenant/id-list |
| | | GET | /rpc-api/system/tenant/valid |
| DictDataCommonApi | dict/DictDataApiImpl（@Primary，经 DictDataApi） | GET | /rpc-api/system/dict-data/list |
| ApiErrorLogCommonApi | logger/ApiErrorLogApiImpl | POST | /rpc-api/infra/api-error-log/create |
| ApiAccessLogCommonApi | logger/ApiAccessLogApiImpl | POST | /rpc-api/infra/api-access-log/create |
| OperateLogCommonApi | logger/OperateLogApiImpl（@Primary，经 OperateLogApi） | POST | /rpc-api/system/operate-log/create |

> 框架 TokenAuthenticationFilter 构造注入 OAuth2TokenCommonApi，URL_CHECK=`http://adc-portal/rpc-api/system/oauth2/token/check`；SecurityFrameworkServiceImpl(@ss) Guava LoadingCache→PermissionCommonApi；LoginUserRequestInterceptor Feign 头透传 login-user。

### 2. 本地 Feign 接口（`A/api/`，19 个）

| 接口 | 实现类 | 端点（前缀省略 /rpc-api） |
|---|---|---|
| user/AdminUserApi（@AutoTrans nickname） | user/AdminUserApiImpl（getUser @DataPermission(false)） | GET /system/user/get、/list-by-subordinate、/list、/list-by-dept-id、/list-by-post-id、/valid |
| dept/DeptApi | dept/DeptApiImpl | GET /system/dept/get、/list、/valid、/list-child |
| dept/PostApi | dept/PostApiImpl | GET /system/post/valid、/list |
| permission/RoleApi | permission/RoleApiImpl | GET /system/role/valid、/get、/list |
| permission/PermissionApi（extends PermissionCommonApi） | permission/PermissionApiImpl（@Primary） | GET /system/permission/user-role-id-list-by-role-id（+3 CommonApi 端点见上） |
| dict/DictDataApi（extends DictDataCommonApi） | dict/DictDataApiImpl（@Primary） | GET /system/dict-data/valid、/get（+list CommonApi） |
| social/SocialUserApi | social/SocialUserApiImpl | POST /system/social-user/bind、DELETE /unbind、GET /get-by-user-id、/get-by-code |
| social/SocialClientApi | social/SocialClientApiImpl | GET /system/social-client/get-authorize-url、/create-wx-mp-jsapi-signature、/create-wx-ma-phone-number-info、/get-wxa-qrcode、/get-wxa-subscribe-template-list、POST /send-wxa-subscribe-message、/upload-wxa-order-shipping-info、/notify-wxa-order-confirm-receive |
| sms/SmsCodeApi | sms/SmsCodeApiImpl | POST /system/oauth2/sms/code/send、PUT /use、GET /validate |
| sms/SmsSendApi | sms/SmsSendApiImpl | POST /system/sms/send/send-single-admin、/send-single-member |
| mail/MailSendApi | mail/MailSendApiImpl | POST /system/mail/send/send-single-admin、/send-single-member |
| notify/NotifyMessageSendApi | notify/NotifyMessageSendApiImpl | POST /system/notify/send/send-single-admin、/send-single-member |
| logger/LoginLogApi | logger/LoginLogApiImpl | POST /system/login-log/create |
| logger/OperateLogApi（extends OperateLogCommonApi） | logger/OperateLogApiImpl（@Primary） | GET /system/operate-log/page（+create CommonApi） |
| config/ConfigApi | config/ConfigApiImpl | GET /infra/config/get-value-by-key |
| websocket/WebSocketSenderApi | websocket/WebSocketSenderApiImpl | POST /infra/websocket/send |
| open/OpenAppApi | open/OpenAppApiImpl（@TenantIgnore @DataPermission(false)） | GET /system/open/app/get-by-app-key |
| open/OpenAuthApi | open/OpenAuthApiImpl（同上） | GET /system/open/auth/list-api-route、/is-tenant-authorized |
| open/OpenCatalogApi | open/OpenCatalogApiImpl（同上） | GET /system/open/catalog/page-api、/list-group、/get-by-api-code |

### 3. RPC 端点计数核对

CommonApi 13（OAuth2Token 4 + Permission 3 + Tenant 2 + DictData 1 + ApiErrorLog 1 + ApiAccessLog 1 + OperateLog 1）+ 本地接口追加 49 = **62**。23 实现类 = 19 本地接口实现 + 4 直接 CommonApi 实现（OAuth2Token/Tenant/ApiErrorLog/ApiAccessLog）。

## 三、对接须知

- 管理端点须带 `Authorization: Bearer {token}` + `tenant-id` 头（匿名端点除外）；`/admin-api/system/auth/**`、`/captcha/**`、`/oauth2/**`、租户 3 端点 permitAll。
- RPC 端点内网 permitAll，**不可暴露公网**；跨服务调用经框架 Feign（name=adc-portal），自动透传 tenant-id/login-user。
- 开放平台管控面（/admin-api/open/**）走 RBAC（open:* 权限）；网关 adc-open 走 RPC（/rpc-api/system/open/**，@TenantIgnore）。
- 接口文档：`/swagger-ui`、`/v3/api-docs`（springdoc+knife4j）。