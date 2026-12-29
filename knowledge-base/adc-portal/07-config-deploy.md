# 07 — 配置与部署（adc-portal）

> 路径约定见 [AGENT.md](AGENT.md)。**敏感值一律占位符**（Nacos AK/SK、mybatis encryptor 密码、api-encrypt AES 密钥），仓库内硬编码真实密钥是安全隐患，本文不原文 reproduce。

## 1. 配置加载链

```mermaid
flowchart LR
    A[application.yaml 基础配置] --> B{spring.profiles.active}
    B -->|默认 ali-adc-dev| C[application-ali-adc-dev.yaml 本地]
    C --> D[Nacos adc-portal-ali-adc-dev.yaml 远程]
    D --> E[运行时生效配置 含JDBC/Redis/idaas.api-url/adc.portal.biz]
```

- `R/application.yaml` L12-15 `spring.config.import`：
  1. `optional:classpath:application-${spring.profiles.active}.yaml`（本地 profile yaml）
  2. `optional:nacos:${spring.application.name}-${spring.profiles.active}.yaml`（Nacos 远程，dataId=`adc-portal-{profile}.yaml`）
- **仓库 yaml 无 JDBC/Redis 连接串**，由 Nacos 下发。`idaas.api-url`、`adc.portal.biz.*`、`justauth.type.idaas.*`、`adc.captcha.enable` 等亦在 Nacos。
- 默认 profile `ali-adc-dev`（L6）；允许循环依赖 + Bean 覆盖（L9-10，脚手架遗留）。

## 2. 三环境 profile（Nacos）

> 文件：`R/application-ali-adc-{dev,test,online}.yaml`。三者均连同一 MSE Nacos 实例，仅 namespace 不同。

| profile | Nacos server-addr | namespace（discovery+config） | group | 备注 |
|---|---|---|---|---|
| ali-adc-dev | mse-21ecb6b0-nacos-ans.mse.aliyuncs.com:8848 | cd8d3aee-f0b1-4017-b854-8787a7a5ef98 | DEFAULT_GROUP | 默认 |
| ali-adc-test | 同上 | 96487482-0f5f-432f-9306-050c833a5e52 | DEFAULT_GROUP | 测试 |
| ali-adc-online | 同上 | 4d36d83d-335a-4bc3-984f-52dba0cafb1a | DEFAULT_GROUP | 线上；spring.boot.admin.client.instance.service-host-type=IP |

- discovery metadata.version=1.0.0。
- **Nacos 凭证**：`nacos.client.properties.access-key=${NACOS_ACCESS_KEY:<占位符>}`、`secret-key=${NACOS_SECRET_KEY:<占位符>}`。
  - ⚠️ **隐患**：三个 profile 的环境变量**缺省值硬编码了真实 AK/SK**（本文占位符）。生产应注入环境变量覆盖，并轮换已泄露密钥、从仓库移除缺省值。

## 3. 配置项清单（`R/application.yaml`）

### 3.1 基础

| 配置 | 值 | 行 | 说明 |
|---|---|---|---|
| spring.application.name | adc-portal | 3 | Nacos 服务名 |
| server.port | 8081 | 38 | HTTP 端口 |
| spring.profiles.active | ali-adc-dev | 6 | 默认环境 |
| spring.main.allow-circular-references | true | 9 | 允许循环依赖 |
| spring.main.allow-bean-definition-overriding | true | 10 | 允许 Bean 覆盖 |
| spring.servlet.multipart | max-file-size 16MB / max-request-size 32MB | 20-21 | 上传限制 |
| spring.jackson.serialization | write-dates-as-timestamps=true 等 | 25-29 | 时间戳序列化 |
| spring.cache.type / redis.time-to-live | REDIS / 1h | 33-35 | Spring Cache |
| spring.data.redis.repositories.enabled | false | 87 | 禁用 Redis Repository |
| easy-trans.is-enable-global | false | 91 | 数据翻译 |
| debug | false | 218 | — |

### 3.2 安全/加密（敏感占位符）

| 配置 | 值 | 行 | 说明 |
|---|---|---|---|
| adc.api-encrypt.enable | true | 161 | 接口加密开关 |
| adc.api-encrypt.algorithm | AES | 162 | 算法 |
| adc.api-encrypt.request-key | `<AES_REQUEST_KEY>` | 163 | ⚠️ 仓库硬编码真实密钥，占位符 |
| adc.api-encrypt.response-key | `<AES_RESPONSE_KEY>` | 164 | ⚠️ 同上 |
| mybatis-plus.encryptor.password | `<ENCRYPTOR_PASSWORD>` | 77 | ⚠️ 字段加密密码硬编码，占位符 |
| adc.xss.enable | false | 156 | XSS 过滤关闭 |
| logging.level.org.springframework.security | DEBUG | 42 | 安全详细日志（生产宜调高） |
| logging.level.com.deepway.adc.framework.security | DEBUG | 43 | 同上 |

### 3.3 MyBatis-Plus / PG

| 配置 | 值 | 行 |
|---|---|---|
| mybatis-plus.mapper-locations | classpath*:mapper/**/*.xml | 66（跨 jar 命中 open revive XML） |
| mybatis-plus.configuration.map-underscore-to-camel-case | true | 68 |
| mybatis-plus.global-config.db-config.id-type | NONE | 71（配合 @KeySequence PG 序列） |
| logic-delete-value / logic-not-delete-value | 1 / 0 | 72-73 |
| type-aliases-package | com.deepway.adc.system.dal.dataobject | 75 |
| mybatis-plus-join.banner | false | 80 |

### 3.4 多租户

| 配置 | 值 | 行 |
|---|---|---|
| adc.tenant.enable | true | 170 |
| adc.tenant.ignore-visit-urls | /admin-api/system/user/profile/**、/admin-api/system/auth/** | 173-175 |
| adc.tenant.ignore-caches | user_role_ids、permission_menu_ids、oauth_client、notify_template、mail_account、mail_template、sms_template | 177-184 |
| adc.tenant.ignore-tables | （空） | 176 |

### 3.5 Web / 接口文档

| 配置 | 值 | 行 |
|---|---|---|
| adc.web.admin-api.controller | `**.controller.{type:admin\|open}.**` | 154（admin+open 包统一加 /admin-api） |
| adc.web.admin-ui.url | http://dashboard.yudao.iocoder.cn | 151（脚手架遗留） |
| springdoc.api-docs.path / swagger-ui.path | /v3/api-docs / /swagger-ui | 52/55 |
| knife4j.enable / language | true / zh_cn | 59-61 |
| adc.swagger.title/description/version | 管理后台/.../1.0.0 | 166-168 |

### 3.6 验证码 / 短信 /  websocket / 开放平台

| 配置 | 值 | 行 |
|---|---|---|
| aj.captcha.type | blockPuzzle（滑块） | 133 |
| aj.captcha.water-mark | 深向科技 | 134 |
| aj.captcha.cache-type / cache-number | redis / 1000 | 130-131 |
| aj.captcha.req-get-minute-limit / req-check-minute-limit | 30 / 60 | 139-140 |
| adc.captcha.enable | true（默认，`@Value` AdminAuthServiceImpl L96；实际值 Nacos 可覆盖） | — |
| adc.sms-code.expire-times / send-frequency | 10m / 1m | 193-194 |
| adc.sms-code.send-maximum-quantity-per-day | 10 | 195 |
| adc.sms-code.begin-code / end-code | 9999 / 9999（固定测试码） | 196-197 |
| adc.websocket.enable / path / sender-type | true / /infra/ws / local | 200-202 |
| adc.open.api.default-timeout-ms | 5000 | 216（API 未配超时的默认转发超时） |

### 3.7 定时任务 / MQ

| 配置 | 值 | 行 |
|---|---|---|
| xxl.job.executor.appname | ${spring.application.name}=adc-portal | 120 |
| xxl.job.executor.logpath | ${user.home}/logs/xxl-job/adc-portal | 121 |
| xxl.job.accessToken | default_token | 122（⚠️ 默认令牌，生产应改） |
| rocketmq.producer.group | adc-portal_PRODUCER | 99（配置存在，业务未用） |
| spring.kafka.* | acks=1/retries=3/JsonSerializer 等 | 102-113（配置存在，业务未用） |

### 3.8 Nacos 下发的业务配置（仓库 yaml 不含）

| 配置 | 用途 | 锚点 |
|---|---|---|
| spring.datasource.* / spring.data.redis.* | PG/Redis 连接串 | Nacos adc-portal-{profile}.yaml |
| idaas.api-url | IdaasFeignClient url | `J/feign/IdaasFeignClient.java` L13 |
| justauth.type.idaas.*（client-id/client-secret/redirect-uri/login-base-url） | IDaaS 社交配置 | `J/framework/justauth/config/AuthDeepwayIdaasConfig.java` |
| adc.portal.biz.idaas-default-role-ids / tenant-role-ids-map | IDaaS 自动注册默认角色（@RefreshScope） | `J/framework/biz/config/PortalBizProperties.java` |
| xxl.job.admin.addresses | XXL-Job 调度中心 | Nacos |

## 4. 日志与部署

### 4.1 logback（`R/logback-spring.xml`）

- **APP_NAME**：`springProperty source=spring.application.name defaultValue=adc-open-server`（L4，⚠️ 缺省值是 infra/adc-open 合并遗留，正常应为 adc-portal）。
- **日志格式**（L7-8）：`%d [%thread] [%X{Skywalking-TraceID}] [%X{requestId}] %-5level %logger:%L - %msg%n`。
  - `Skywalking-TraceID`：ARMS 探针运行时写入 MDC（SkyWalking 协议），串跨服务全链路。
  - `requestId`：SignatureFilter 写入 MDC，串开放平台单次调用，以裸名 request-id 注入后端。
- **Appender**：
  - STDOUT（控制台，所有环境）。
  - FILE（仅 `ali-adc-test | ali-adc-online`，L17-34）：`/app/logs/${APP_NAME}.log`，SizeAndTimeBasedRollingPolicy（maxFileSize 10MB、maxHistory 30 天），ASYNC_FILE 异步（queueSize 512、discardingThreshold 0 不丢日志）。
  - **阿里云 Logtail 采集该文件写入 SLS**（L16 注释）；本地环境不启用 FILE。
- root level INFO（test/online 挂 STDOUT+ASYNC_FILE；其余仅 STDOUT）。

### 4.2 打包与启动

- 主类：`com.deepway.adc.system.AdcPortalApplication`（server pom spring-boot-maven-plugin mainClass）。
- 打包：`mvn package` → `adc-portal-system-server.jar`（finalName=artifactId，repackage）。
- 运行：`java -jar adc-portal-system-server.jar --spring.profiles.active=ali-adc-test`。
- 外部依赖：Nacos（注册+配置）、PostgreSQL、Redis、XXL-Job Admin、IDaaS 用户中心。
- 健康检查：`/actuator`（permitAll）；接口文档 `/swagger-ui`。
- 容器日志目录 `/app/logs`（test/online），需挂载供 Logtail 采集。

## 5. 排障指南

| 症状 | 排查路径 | 关键锚点 |
|---|---|---|
| **token 失效/401** | ① Redis `oauth2_access_token:{token}` 是否存在/TTL；② PG system_oauth2_access_token 是否过期/被删；③ refresh_token 兜底是否命中；④ 跨服务 Feign check 是否通（/rpc-api/system/oauth2/token/check）；⑤ tenant-id 头是否缺失（checkAccessToken @TenantIgnore 应豁免） | OAuth2TokenServiceImpl.getAccessToken L104；OAuth2AccessTokenRedisDAO；OAuth2TokenApiImpl L33 |
| **租户校验失败** | ① tenant-id 头是否传；② TenantCommonApi.validTenant（存在/status/expireTime）；③ 是否系统租户 packageId=0；④ ignore-visit-urls 是否覆盖该路径；⑤ TenantDatabaseInterceptor SQL 是否拼错 tenant_id | TenantServiceImpl.validTenant L84；SecurityConfiguration L42-44；application.yaml L173-175 |
| **权限不足/缓存不一致** | ① 权限标识是否挂到菜单（permission_menu_ids 严格模式无菜单=无权限）；② user_role_ids/menu_role_ids 缓存是否过期（TTL 1h）；③ 授权变更后 @CacheEvict 是否触发；④ super_admin 兜底；⑤ @ss Guava 短缓存延迟 | PermissionServiceImpl.hasAnyPermissions L63/hasAnyPermission L93；assignRoleMenu L141 |
| **IDaaS 登录失败** | ① code 实为 dw-open-token（非标准 OAuth2 code）；② idaas.api-url 是否可达；③ Appcode/Poolcode（justauth.type.idaas.client-id/client-secret）是否正确；④ IDaaS 响应 code 是否 "00000"；⑤ 自动注册账号是否冲突（拼音递增）；⑥ 默认角色 adc.portal.biz.* 是否配置 | AuthDeepwayIdaasRequest.getUserInfo L56；IdaasFeignClient；AdminAuthServiceImpl.registerSocialUser L231 |
| **开放平台授权不生效** | ① portal 是否 DEL 共享 Redis 键（open:auth/app/tenant）；② adc-open 与 portal 是否同一 Redis 实例+database；③ API 是否已发布（published_status=2）；④ 服务组是否启用；⑤ 授权是否过期（expireAt） | OpenAuthCacheEvictor；OpenQueryServiceImpl.listApiRoute L61；ApiServiceImpl.publishApi L126 |
| **字典缓存脏读** | ① dict_data/dict_data_list 是否 @CacheEvict（update/delete allEntries）；② unless 条件（null/空不缓存）；③ RPC list 走 getDictDataListByDictType 缓存 | DictDataServiceImpl L176/L187 |
| **邮件/短信未发送** | ① Spring Event @Async 是否生效（@EnableAsync）；② doSendMail/doSendSms 异常日志；③ system_mail_log/system_sms_log sendStatus；④ 渠道配置（apiKey/apiSecret）；⑤ 回调 receiveStatus | MailSendConsumer/SmsSendConsumer；SmsCallbackController |
| **定时清理未执行** | ① XXL-Job Admin 是否注册 executor（appname=adc-portal）；② accessToken 是否匹配（default_token）；③ cron 是否配置；④ @TenantIgnore 是否生效 | TokenCleanJob L33；application.yaml L117-122 |

## 6. 配置安全隐患汇总（需整改）

1. **Nacos AK/SK 缺省值硬编码真实密钥**（3 profile）→ 注入环境变量、轮换密钥、移除缺省值。
2. **mybatis-plus.encryptor.password 硬编码**（L77）→ 移入 Nacos/密钥管理。
3. **adc.api-encrypt AES request-key/response-key 硬编码**（L163-164）→ 同上。
4. **xxl.job.accessToken=default_token**（L122）→ 生产改强令牌。
5. **logging security DEBUG**（L42-43）→ 生产调 INFO/WARN，避免敏感请求细节落日志。
6. **logback APP_NAME defaultValue=adc-open-server**（L4）→ 合并遗留，宜改 adc-portal。
7. **adc.sms-code.begin/end-code=9999**（L196-197）→ 固定测试码，生产应随机。