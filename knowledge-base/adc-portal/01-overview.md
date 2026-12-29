# 01 — 项目概览（adc-portal）

> 路径约定见 [AGENT.md](AGENT.md)。

## 1. 定位

adc-portal（自动驾驶云门户，`README.md` 原文仅一句）是数据闭环的**系统/门户服务**，承担两类职责：

1. **系统管理中枢**（芋道 ruoyi-vue-pro 脚手架，根 `pom.xml` description「芋道项目基础脚手架」）：用户、部门、岗位、RBAC 权限（角色/菜单/数据权限）、多租户与租户套餐、字典、OAuth2 认证授权、社交登录（钉钉/微信/IDaaS 等）、短信、邮件、站内信、公告、参数配置、登录/操作/API 日志、验证码、IP 地区库。
2. **跨服务基础能力提供方**：其他微服务经框架 `CommonApi`（`@FeignClient(name="adc-portal")`）调用本服务完成 token 校验、权限判定、租户校验、字典读取、错误/访问/操作日志上报；adc-open 网关经 `Open*Api` 拉取开放平台应用凭证/API 路由/公开目录。

服务名 `adc-portal`（`R/application.yaml` L3 `spring.application.name`），与框架 `RpcConstants.SYSTEM_NAME`/`INFRA_NAME` 一致（框架 jar，infra 已并入）。

## 2. 技术栈与版本（根 `pom.xml`）

| 项 | 值 | 锚点 |
|---|---|---|
| Java | 17 | 根 pom L22 |
| Spring Boot | 3.5.9 | 根 pom L30 |
| 项目版本 revision | 2026.05-SNAPSHOT | 根 pom L20 |
| 公司 BOM | `com.deepway.adc:adc-dependencies` 2026.06-SNAPSHOT | 根 pom L33/L38-44 |
| Lombok / MapStruct | 1.18.42 / 1.6.3 | 根 pom L29/L31 |
| 注册/配置中心 | Nacos（spring-cloud-starter-alibaba-nacos-discovery/config） | server pom L91-100 |
| ORM | MyBatis-Plus（adc-spring-boot-starter-mybatis）+ mybatis-plus-join | server pom L64-67、R/application.yaml L64-80 |
| 数据库 | **PostgreSQL**（org.postgresql 驱动；DO 全部 @KeySequence 序列） | server pom L69-72 |
| 缓存 | Redis（adc-spring-boot-starter-redis；Spring Cache type=REDIS TTL 1h） | server pom L73-76、R/application.yaml L31-35 |
| 安全 | adc-spring-boot-starter-security（Spring Security 过滤链 + TokenAuthenticationFilter） | server pom L53-56 |
| 多租户/数据权限 | adc-spring-boot-starter-biz-tenant / biz-data-permission | server pom L36-42 |
| RPC | OpenFeign（adc-spring-boot-starter-rpc） | server pom L84-88 |
| 定时任务 | XXL-Job（adc-spring-boot-starter-job） | server pom L102-106、R/application.yaml L117-122 |
| MQ | adc-spring-boot-starter-mq（RocketMQ/Kafka 配置存在；业务实际用 Spring Event） | server pom L108-112 |
| 社交登录 | JustAuth + justauth-spring-boot-starter + wx-java-mp/miniapp | server pom L142-165 |
| 验证码 | anji-plus captcha-spring-boot-starter（blockPuzzle 滑块） | server pom L167-170、R/application.yaml L126-141 |
| 其他 | websocket starter、protection（幂等/限流）、excel、monitor、actuator、mail、hutool-extra、pinyin4j 2.5.1（IDaaS 注册昵称转拼音） | server pom |
| 接口文档 | springdoc + knife4j（/v3/api-docs、/swagger-ui） | R/application.yaml L49-61 |

## 3. 模块与包结构

两个 Maven 模块（根 pom L10-13）：

### 3.1 adc-portal-system-api（79 Java 文件，契约 jar）

发布到公司 Nexus（api pom distributionManagement：releases/snapshots）。依赖 `adc-framework-common`（CommonApi 接口与 DTO 在此 jar 内）+ openfeign(optional)。

| 包（`A/api/`） | 接口 | 说明 |
|---|---|---|
| user | AdminUserApi | 用户查询/校验（extends AutoTransable，easy-trans 翻译） |
| dept | DeptApi、PostApi | 部门/岗位 |
| dict | DictDataApi | extends 框架 DictDataCommonApi，追加 valid/get |
| permission | PermissionApi、RoleApi | PermissionApi extends 框架 PermissionCommonApi，追加 user-role-id-list-by-role-id |
| social | SocialUserApi、SocialClientApi | 社交绑定/授权 URL/微信小程序能力 |
| sms | SmsCodeApi、SmsSendApi | 验证码/短信发送 |
| mail | MailSendApi | 邮件发送 |
| notify | NotifyMessageSendApi | 站内信发送 |
| logger | LoginLogApi、OperateLogApi | OperateLogApi extends 框架 OperateLogCommonApi |
| config | ConfigApi | 参数配置（/rpc-api/infra/config 前缀） |
| websocket | WebSocketSenderApi | WS 消息推送（/rpc-api/infra/websocket 前缀） |
| open | OpenAppApi、OpenAuthApi、OpenCatalogApi | 开放平台：凭证/鉴权路由/公开目录 |

`A/enums/`：ApiConstants（NAME=adc-portal、PREFIX=/rpc-api/system、VERSION=1.0.0）、ErrorCodeConstants（132 个错误码）、SocialTypeEnum、DictTypeConstants、LogRecordConstants、各域枚举（oauth2/permission/open/sms/mail/notify/logger/config/notice/common）。

注意：**OAuth2TokenCommonApi、TenantCommonApi、ApiErrorLogCommonApi、ApiAccessLogCommonApi 的接口定义不在本仓库**，在框架 `adc-framework-common` jar（`com.deepway.adc.framework.common.biz.*`），本服务只有实现类。

### 3.2 adc-portal-system-server（446 Java 文件，业务主体）

包根 `com.deepway.adc.system`（`J/`），分层：

```
controller/admin/{auth,captcha,config,dept,dict,ip,logger,mail,notice,notify,
                  oauth2,permission,sms,socail,tenant,user}   # 35 Controller + VO
controller/open/{ApiController,AppController,AuthorizationController,ServiceGroupController}
api/            # 23 个 RPC 实现（@RestController implements Feign 接口）
service/        # 17 域：auth/oauth2/permission/tenant/social/dict/user/dept/
                #   sms/mail/notify/notice/logger/config/open/member
service/tenant/handler/   # TenantInfoHandler、TenantMenuHandler（函数式回调）
service/open/support/     # OpenAuthCacheEvictor、OpenCodeGenerator
repository/open/          # 6 仓储 + query/（open 域专用，Service 不直接触 Mapper）
dal/dataobject/           # 41 DO
dal/mysql/                # 35 Mapper（历史包名，实际 PG）
dal/mapper/open/          # 6 Mapper
dal/redis/                # OAuth2AccessTokenRedisDAO、RedisKeyConstants
framework/                # security、datapermission、justauth、captcha、sms、
                          #   operatelog、open、biz、web
feign/                    # IdaasFeignClient + dto/IdaasUserRespDTO
job/                      # token/logger/demo 4 个 XXL-Job
mq/                       # producer/consumer/message（mail、sms，Spring Event）
convert/                  # MapStruct：auth/config/oauth2/tenant/user
util/oauth2/              # OAuth2Utils
```

启动类 `J/AdcPortalApplication.java`：`scanBasePackages={"com.deepway.adc.server","com.deepway.adc.system"}`、`@EnableFeignClients(basePackages={"com.deepway.adc.server.feign","com.deepway.adc.system.feign"})`（`com.deepway.adc.server` 为框架/合并遗留包扫描）。

测试（`T/`）：`SystemBeanWiringTest`（注册/导入走本地 ConfigApi Bean 而非 Feign 自调用）、`migration/InfraLogMigrationTest`、`migration/ConfigAndWebSocketMigrationTest`、`migration/InfraRouteMigrationTest`（验证 infra 合并后路由前缀与 Bean wiring）。

## 4. 启动方式

- 主类：`com.deepway.adc.system.AdcPortalApplication`（server pom spring-boot-maven-plugin mainClass，L205）。
- 打包：`mvn package` 产出 `adc-portal-system-server.jar`（finalName=artifactId，repackage）。
- 运行：`java -jar adc-portal-system-server.jar --spring.profiles.active=ali-adc-test`（默认 profile `ali-adc-dev`，R/application.yaml L6）。
- 依赖外部：Nacos（注册+配置下发，含 JDBC/Redis 连接串）、PostgreSQL、Redis、XXL-Job Admin（executor appname=adc-portal）、IDaaS（社交登录）。
- 本地端口 8081；接口文档 `/swagger-ui`、`/v3/api-docs`。
- 允许循环依赖与 Bean 覆盖（R/application.yaml L9-10，脚手架遗留约定）。

## 5. 与脚手架的差异（公司定制点）

| 定制 | 锚点 |
|---|---|
| IDaaS SSO 社交登录 + 自动注册（拼音账号、租户默认角色） | `J/framework/justauth/`、`J/service/auth/AdminAuthServiceImpl.java` registerSocialUser、`J/framework/biz/config/PortalBizProperties.java` |
| 开放平台管控面（自 adc-open 迁入） | `J/controller/open/`、`J/service/open/`、`R/sql/open-management/` |
| infra 模块合并（config/日志/websocket） | `J/api/logger/`、`J/api/config/`、`J/api/websocket/`、`T/migration/` |
| PostgreSQL 化（@KeySequence + id-type NONE + 显式序列） | 全部 DO、R/application.yaml L71、R/sql/open-management/system_open_tables.sql L7 |
| 打标台菜单/API 初始化 SQL | `R/sql/tagging/system_tagging_menu.sql`、`R/sql/open-management/open_tagging_station_api.sql` |
| 日志 traceId 对接 ARMS/SkyWalking + requestId | `R/logback-spring.xml` L5-8 |