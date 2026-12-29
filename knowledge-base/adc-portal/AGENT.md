# AGENT.md — adc-portal 知识库入口（AI Agent 必读）

> 本文件是其他 AI Agent 理解本项目的**唯一入口**。先读本文件，再按需跳转专题文档。
> 所有结论均基于真实代码勘探，引用路径可跳转验证。

## 1. 项目一句话定位

**adc-portal 是自动驾驶数据闭环中的「门户/系统」微服务**：基于芋道（ruoyi-vue-pro）脚手架的系统管理中枢，提供用户/部门/RBAC 权限/多租户/字典/OAuth2 认证授权/社交登录（含公司 IDaaS SSO）/短信/邮件/站内信/公告/参数配置/日志，并承载开放平台管控面（system_open_*）。它是其他业务服务（adc-data-mining、adc-data-management、adc-open 网关等）经框架 `CommonApi` Feign 调用的**认证/权限/租户/字典/日志提供方**。

- 服务名（Nacos）：`adc-portal`（`R/application.yaml` L3；框架 `RpcConstants.SYSTEM_NAME` 与 `INFRA_NAME` 均为 `adc-portal`，infra 模块已并入本服务）
- 包根：`com.deepway.adc.system`
- 技术栈：Java 17 / Spring Boot 3.5.9 / Spring Cloud Alibaba（Nacos 注册+配置）/ MyBatis-Plus（**PostgreSQL**）/ Redis（Spring Cache + token 缓存）/ OpenFeign / XXL-Job / JustAuth + 自研 IDaaS Request / aj-captcha
- HTTP 前缀：管理端 `/admin-api/system/**`、`/admin-api/infra/**`（合并遗留）、`/admin-api/open/**`（开放平台管控面）；RPC `/rpc-api/system/**` 与 `/rpc-api/infra/**`（Security 显式 permitAll，内网免鉴权）
- 端口：8081（`R/application.yaml` L38）

## 2. 路径约定（全知识库通用）

项目根：`/Users/deepway/self-test/data-loop/adc-portal`

| 缩写 | 展开 |
|---|---|
| `J` | `adc-portal-system-server/src/main/java/com/deepway/adc/system` |
| `R` | `adc-portal-system-server/src/main/resources` |
| `A` | `adc-portal-system-api/src/main/java/com/deepway/adc/system` |
| `T` | `adc-portal-system-server/src/test/java/com/deepway/adc/system` |

例：`J/service/oauth2/OAuth2TokenServiceImpl.java` = 完整绝对路径拼接。行号以勘探时快照为准，可能随代码演进漂移，定位以类名/方法名为准。
框架类（`com.deepway.adc.framework.*`）不在本仓库，来自公司 Nexus 的 `adc-framework-common` / `adc-spring-boot-starter-*` jar（BOM `adc-dependencies` 2026.06-SNAPSHOT）；本知识库对框架的结论经本地 `~/.m2` jar 反编译确证，标注「框架 jar」。

## 3. 文档导航（按需读取）

| 文档 | 内容 | 什么时候读 |
|---|---|---|
| [01-overview.md](01-overview.md) | 定位、模块/包结构、技术栈版本、启动方式 | 初次接触项目 |
| [02-architecture.md](02-architecture.md) | 分层架构、认证授权体系、多租户实现、缓存体系、开放平台管控面 | 改代码前理解架构约束 |
| [03-data-model.md](03-data-model.md) | 41 个 DO/表、字段语义、枚举、ER 关系、PG 序列约定 | 涉及 DB/实体/状态字段 |
| [04-api.md](04-api.md) | 39 Controller / 235 管理端点 + 23 RPC 实现 / 62 RPC 端点全清单 | 对接接口/改 Controller |
| [05-business-flows.md](05-business-flows.md) | 6 大核心业务流逐步调用链 + 时序图 + 事务边界 | 理解/修改业务逻辑 |
| [06-data-flows.md](06-data-flows.md) | Spring Event 异步链、XXL-Job、Feign 出入站、Redis/PG 读写分工 | 排查异步链路/数据去向 |
| [07-config-deploy.md](07-config-deploy.md) | 配置加载链、3 环境 profile、配置项清单、日志部署、排障 | 改配置/排障/部署 |
| [08-glossary.md](08-glossary.md) | 领域术语表（CommonApi/IDaaS/租户套餐/社交绑定/开放平台…） | 遇到不懂的黑话 |

## 4. 模块地图（速查）

```
adc-portal/
├── adc-portal-system-api/      # 对外 Feign 契约 jar（79 Java 文件，发布到公司 Nexus）
│   └── A/
│       ├── api/                # 19 个 Feign 接口：user/dept/dict/permission/oauth2(无,见框架)/
│       │                       #   social/sms/mail/notify/logger/config/websocket/open
│       └── enums/              # ApiConstants(NAME=adc-portal, PREFIX=/rpc-api/system)、
│                               #   ErrorCodeConstants(132 个,1_001/1_002 段)、SocialTypeEnum 等
├── adc-portal-system-server/   # 业务主体（446 Java 文件）
│   └── J/
│       ├── AdcPortalApplication.java    # 启动类（scanBasePackages 含 com.deepway.adc.server）
│       ├── controller/admin/   # 35 个管理端 Controller（auth/oauth2/permission/tenant/dict/
│       │                       #   user/dept/social(socail 拼写)/sms/mail/notify/notice/logger/config/ip/captcha）
│       ├── controller/open/    # 4 个开放平台管控面 Controller（app/api/service-group/authorization）
│       ├── api/                # 23 个 RPC 实现（@RestController 实现 Feign 接口，含框架 CommonApi）
│       ├── service/            # 17 个域 Service 接口+实现（auth/oauth2/permission/tenant/social/
│       │                       #   dict/user/dept/sms/mail/notify/notice/logger/config/open/member）
│       ├── repository/open/    # 开放平台 6 仓储 + query 对象（open 域 Service 不直接触 Mapper）
│       ├── dal/dataobject/     # 41 DO（system_* 32 + system_open_* 6 + infra_* 3，见 03 文档）
│       ├── dal/mysql/          # 35 Mapper（包名 mysql 是历史遗留，实际 PostgreSQL）
│       ├── dal/mapper/open/    # 6 开放平台 Mapper（含手写 revive XML）
│       ├── dal/redis/          # OAuth2AccessTokenRedisDAO + RedisKeyConstants（13 类 key）
│       ├── framework/          # security/datapermission/justauth(IDaaS)/captcha/sms/operatelog/
│       │                       #   open(OpenOperator/OpenApiProperties)/biz(PortalBizProperties)/web
│       ├── feign/              # IdaasFeignClient（出站，url=${idaas.api-url}）
│       ├── job/                # 4 个 XXL-Job（token/accessLog/errorLog 清理 + demo）
│       ├── mq/                 # mail/sms 各 1 生产者+1 消费者（Spring Event 进程内异步，非真 MQ）
│       ├── convert/            # MapStruct 转换器（auth/config/oauth2/tenant/user）
│       └── util/oauth2/        # OAuth2Utils（重定向 URL 拼接）
│   └── R/
│       ├── application.yaml + application-ali-adc-{dev,test,online}.yaml
│       ├── mapper/open/        # 3 个手写 XML（授权复活 revive）
│       ├── sql/open-management/ + sql/tagging/   # 建表/菜单/打标台 API 初始化 SQL
│       └── logback-spring.xml
│   └── T/                      # SystemBeanWiringTest + 3 个 infra 迁移验证测试
├── README.md                   # 仅一句「自动驾驶云门户」
└── pom.xml                     # 聚合 POM，revision=2026.05-SNAPSHOT，BOM adc-dependencies
```

## 5. 十条关键架构事实（改代码前必知）

1. **自研 OAuth2 授权服务器，不是 Spring Authorization Server**：token 为 UUID 不透明令牌（`IdUtil.fastSimpleUUID`），PG `system_oauth2_access_token`/`system_oauth2_refresh_token` + Redis `oauth2_access_token:%s` 双写；校验链 Redis→PG→refreshToken 兜底（`J/service/oauth2/OAuth2TokenServiceImpl.java` getAccessToken）。
2. **跨服务认证靠框架 CommonApi Feign**：其他服务的 `TokenAuthenticationFilter`（adc-spring-boot-starter-security jar）构造注入 `OAuth2TokenCommonApi`，每请求 Feign 调 `GET /rpc-api/system/oauth2/token/check`；本服务 `J/api/oauth2/OAuth2TokenApiImpl.java` 实现，checkAccessToken 标 `@TenantIgnore`（上传文件等场景前端不带 tenant-id）。
3. **`system_social_user` / `system_social_user_bind` 归属本服务**（`J/dal/dataobject/social/SocialUserDO.java`、`SocialUserBindDO.java`）。adc-data-mining 钉钉通知链路**直连 PG 读这两张表**取 openid（creatorUserId→bind→social_user.openid），并镜像了 `SocialTypeEnum.DINGTALK=20`；改 type 值/openid 语义必须同步 mining。
4. **多租户是框架 starter 全链路方案**：`TenantContextWebFilter`（tenant-id 头）→ `TenantSecurityWebFilter`（经 `TenantCommonApi.validTenant` 校验）→ `TenantDatabaseInterceptor`（SQL 自动拼 tenant_id）→ `TenantRequestInterceptor`（Feign 透传）；`TenantBaseDO` 带 tenant_id，`@TenantIgnore` 豁免；租户套餐 `system_tenant_package.menu_ids` 约束租户管理员权限，系统租户 packageId=0 全量菜单（`J/service/tenant/TenantServiceImpl.java`）。
5. **RBAC 三级缓存**：user_role_ids / menu_role_ids / permission_menu_ids / role 均 Spring Cache(Redis, TTL 1h)；`@ss.hasPermission` 由框架 `SecurityFrameworkServiceImpl`（Guava LoadingCache 短缓存）→ `PermissionCommonApi.hasAnyPermissions` → 本服务 `PermissionServiceImpl`；super_admin 角色兜底全通过；授权变更用 `@CacheEvict(allEntries)` 清缓存。
6. **IDaaS SSO 是非标准 OAuth2**：前端传的 code 实为 IDaaS token（dw-open-token），`AuthDeepwayIdaasRequest`（type=50）直接拿它经 `IdaasFeignClient.getUser`（/idaasweb/user/getOne）换用户信息；未绑定用户自动注册（昵称转拼音账号、密码=账号、按租户配默认角色 `adc.portal.biz.*`）。
7. **infra 模块已并入**：`infra_config`/`infra_api_access_log`/`infra_api_error_log` 三表、`/rpc-api/infra/**` 前缀、WebSocket `/infra/ws` 都在本服务；`RpcConstants.INFRA_NAME=adc-portal`（框架 jar）。`T/migration/` 三个测试专门验证合并后的本地 Bean  wiring 与路由前缀。
8. **开放平台管控面与 adc-open 网关共享 Redis**：管控面变更经 `J/service/open/support/OpenAuthCacheEvictor.java` 直接 DEL 网关缓存 key（`open:auth:{appId}`/`open:app:{appKey}`/`open:tenant:{appId}:{tenantId}`）；网关经 `OpenAppApi/OpenAuthApi/OpenCatalogApi` RPC 拉凭证/路由/目录。授权撤销=逻辑删，重授权=手写 SQL `revive` 复活原行（`R/mapper/open/`）。
9. **mail/sms 的「MQ」是 Spring Event 进程内异步**（`applicationContext.publishEvent` + `@EventListener @Async`），不跨进程；RocketMQ/Kafka 配置存在但业务消息未使用，websocket sender-type=local。定时任务用 **XXL-Job**（与 mining 的 @Scheduled 不同）。
10. **敏感配置隐患**：3 个 profile 的 NACOS AK/SK 环境变量缺省值含硬编码真实密钥；`R/application.yaml` 内 mybatis-plus encryptor 密码与 `adc.api-encrypt` AES 密钥亦硬编码（本文档一律占位符，见 07 文档）。数据库连接串由 Nacos 下发，仓库 yaml 无 JDBC/Redis 连接信息。

## 6. 核心领域概念速览（详见 08-glossary.md）

- **CommonApi**：框架 jar 中 `@FeignClient(name="adc-portal")` 的跨服务契约接口（OAuth2Token/Permission/Tenant/DictData/ApiErrorLog/ApiAccessLog/OperateLog），本服务 `J/api/` 提供实现。
- **租户套餐**：`system_tenant_package.menu_ids` 定义租户可用菜单上限；tenant_admin 角色权限=套餐，其他角色权限=自身∩套餐。
- **社交绑定**：`system_social_user`（三方身份，openid 唯一）↔ `system_social_user_bind`（userId+userType+socialType 唯一）；绑定时双向解绑旧关系。
- **IDaaS**：公司统一身份中心（ihome），SocialTypeEnum.IDAAS=50，code 即 token，自动注册+默认角色。
- **开放平台**：app（appKey/appSecret HMAC 凭证）→ service_group（API 分组授权单元）→ api（路由定义，published_status 草稿/发布/下架）；租户授权独立于服务组授权。
- **userType**：框架 UserTypeEnum，ADMIN=2 管理后台（本服务主用），MEMBER=1 会员（MemberServiceImpl 反射预留，未落地）。

## 7. 与其他项目的关系（详见 ../CROSS-PROJECT-MAP.md）

- **被调方（核心角色）**：adc-data-mining / adc-data-management 等业务服务经框架 security/tenant starter 间接 Feign 调本服务 CommonApi（token 校验、权限、租户、字典、错误日志）；adc-open 网关经 `adc-portal-system-api` 的 Open*Api 拉开放平台元数据。
- **共享存储**：mining 直连 PG 读 `system_social_user*`（钉钉 openid）；与 adc-open 共享 Redis（开放平台鉴权缓存）。
- **出站**：IDaaS 用户中心（`IdaasFeignClient`，url 配置 `idaas.api-url`）；短信渠道（阿里云/腾讯云/华为/七牛 HTTP SDK）；邮件 SMTP；社交平台（JustAuth）。
- **前端**：adc-portal-admin 消费 `/admin-api/system/**` 与 `/admin-api/open/**`；adc-open-frontend 经 adc-open 网关消费开放 API。