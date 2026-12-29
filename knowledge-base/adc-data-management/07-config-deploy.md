# 07 — 配置与部署（adc-data-management）

> 路径约定见 [AGENT.md](AGENT.md)。行号为勘探快照，定位以类名/方法名为准。
> **敏感值一律占位符**：`<NACOS_AK>/<NACOS_SK>`、`<BOS_AK>/<BOS_SK>`、`<OSS_AK>/<OSS_SK>`、`<S3_AK>/<S3_SK>`、`<PINGCODE_SECRET>`、`<VIZ_ADMIN_TOKEN>`、`<ENCRYPTOR_PASSWORD>`、`<DINGTALK_WEBHOOK>/<DINGTALK_SECRET>`、`<TAG_DIST_APPCODE>`、`<XXL_ACCESS_TOKEN>`。

## 1. 配置加载链（`R/application.yaml`）

```
application.yaml（公共）
  spring.profiles.active 默认 local
  spring.config.import:
    - optional:classpath:application-{profile}.yaml（本地）
    - nacos:adc-data-management-{profile}.yaml（远端，覆盖本地）
```

- Nacos：discovery + config；`allow-circular-references: true`、`bean-definition-overriding: true`。
- 公共项：port 8080；multipart 16MB/32MB；jackson 时间戳序列化；cache REDIS TTL 1h；feign okhttp；springdoc + knife4j；easy-trans 全局关。
- mybatis-plus：id-type NONE（@KeySequence 序列/自增智能）、逻辑删 1/0、encryptor 密码 `<ENCRYPTOR_PASSWORD>`（**仓库明文，隐患**）。
- rocketmq：producer group `{spring.application.name}_PRODUCER`。
- **遗留/未用**：xxl.job 配置（accessToken `<XXL_ACCESS_TOKEN>`，代码无 @XxlJob，全 @Scheduled）；kafka 配置段存在但无消费者/生产者使用。
- 日志：`dal.mysql` DEBUG（SQL 打印）；logback-spring.xml → `/app/logs/adc-data-management.log`。

## 2. 环境 profile（`R/` 下 application-local / application-dev / application-ali-adc-dev / application-ali-adc-test / application-ali-adc-online.yaml）

| profile | 用途 | Nacos |
|---|---|---|
| local | 本地开发（默认） | 可本地 yaml 直连 |
| dev | 开发环境 | mse-21ecb6b0-nacos-ans.mse.aliyuncs.com:8848（namespace 各异） |
| ali-adc-dev | 阿里云开发 | 同上 |
| ali-adc-test | 阿里云测试 | 同上 |
| ali-adc-online | 阿里云生产 | 同上 |

- Nacos AK/SK 以环境变量注入，但 **yaml 缺省值硬编码真实密钥**（`<NACOS_AK>/<NACOS_SK>`，安全隐患，与 mining 同款问题）。
- `application-dev.yaml` 含 MySQL 示例连接（ruoyi-vue-pro 遗留）、BOS AK/SK、PingCode secret 明文（占位表示）。**生产连接串应由 Nacos 下发**。

## 3. adc.data-lake.*（`J/framework/datalake/config/DataLakeProperties.java`）

| 键 | 默认 | 说明 |
|---|---|---|
| mq-topic | adc_dm_data_lake_event_test | 入湖主 topic |
| mq-consumer-group | CID-ADC-DM-GROUP | 消费组 |
| default-tenant-id / l2-tenant-id / l4-tenant-id | 1 / 2 / 1 | DataLakeTenantResolver 按 bucket+path 定租户 |
| tags.* | slice-data-create / slice-data-created / raw-data-create / raw-data-created / slice-data-unzip / mcap-convert-pipeline-create / viz-data-created / clip-segment-callback / clip-standardize-callback / clip-artifact-register / trigger_ebag_merge / trigger-upload-completed / clip-gt-artifact / dataset-sync | 14 tag（06 §1） |

## 4. adc.data.biz.*（`J/framework/biz/config/DataBizProperties.java`，@RefreshScope 热更新）

### 流水线 ID（pipeline-platform）

| 键 | 默认值 |
|---|---|
| mcap-pipeline-id | 926aac43-4c67-49ff-96b8-f72983610af6 |
| ebag-merge-pipeline-id | 9759dddf-183b-454f-855f-bfdac81dc170 |
| clip-segment-pipeline-id | b4d59c98-7eb6-4204-acd7-47d50e212db7 |
| raw-data-clip-segment-pipeline-id | 9d6826a1-b037-4733-be68-32420641474e |
| clip-standardize-pipeline-id | 4f2f5c9e-b7d1-4cd1-aa07-dc41cc798342 |
| clip-camera-lossy-pipeline-id | 27ffc27e-a1aa-42d1-8e95-b79f3ba73fd6 |
| dataset-sync-pipeline-id | 5725159c-b389-49f1-805a-aea0cd2c93e2 |

### 入湖/切分参数

| 键 | 默认 | 说明 |
|---|---|---|
| raw-data-clip-min-tail-duration-sec | 32 | 尾段最短时长 |
| raw-data-pair-fallback-scan-days | 20 | DB 兜底扫描窗口 |
| raw-data-pair-cover-tolerance-sec / ratio-percent / grace-days | 3 / 5 / 7 | master/slave 配对容差/覆盖比例/宽限 |
| ebag-clip-delay-minutes | 30 | ebag 延迟切分 |
| ebag-clip-start-time | "2026-08-18 00:00:00" | ebag 切分起始时间 |
| alg-package-warn-size-gb | 5 | alg 包告警阈值 |
| mcap-pipeline-output-bucket / clip-output-bucket | adc-data-process-test | 流水线输出桶 |
| module-viz-types / viz-topic-profile-config | Map | 模块→viz 类型/topic profile |

### 恢复/刷数开关

| 键 | 默认 |
|---|---|
| clip-standardize-recovery-enabled / min-age-minutes / batch-size | true / 30 / 100 |
| clip-pipeline-recovery-enabled | false |
| clip-backfill-enabled / interval-sec | false / 120 |
| dataset-sync-recovery-enabled / stale-minutes / batch-size | false / 720 / 50 |

### 数据集/挖掘/预热/同步

| 键 | 默认 | 说明 |
|---|---|---|
| dataset-asset-bucket | adc-data-asset-test | 资产桶 |
| dataset-asset-part-size-mb / parallelism | 64 / 4 | 分片阈值/并行度 |
| mining-service-name | "mining-platform" | Feign 服务名（实际客户端 name=adc-data-mining） |
| mining-page-size | 1（**todo 发版前调大**） | 挖掘分页 |
| mining-heartbeat-seconds / scan-batch | 600 / 50 | 导入心跳/恢复批量 |
| sim-preheat-base-url | —（空则预热 Job 跳过） | logsim-platform |
| dataset-sync-targets | Map{scheme, bucket-mapping} | 跨云目标配置 |
| dataset-tag-dist-base-url / app-code / path-suffix | 阿里云 API 网关 / `<TAG_DIST_APPCODE>` | 标签分布透传 |
| gt-revoke-task-type-whitelist | — | GT 撤销白名单 |
| foxglove-url-prefix | — | Foxglove 链接前缀 |
| ding-talk.webhook / secret / enabled | `<DINGTALK_WEBHOOK>` / `<DINGTALK_SECRET>` / false | 告警 |

## 5. 其他 adc.* 配置

| 前缀 | 类 | 要点 |
|---|---|---|
| adc.bos | `J/framework/bos/config/BosProperties.java` | download-expiration-minutes 默认 60；AK/SK `<BOS_AK>/<BOS_SK>` |
| adc.object-storage | `J/framework/storage/config/ObjectStorageProperties.java`（@RefreshScope） | clients Map<scheme, {endpoint,region,pathStyleAccess,accessKey,secretKey}>，凭证占位 |
| adc.datajob | `J/service/datajob/config/DataJobProperties.java` | ws-auth-tokens（占位）/req-job-recovery-stuck-seconds 1200/job-delivery-retry-stuck-seconds 30/job-delivery-timeout-days 5/job-status-follow-config-map/mq-topic-job-status-follow 默认 job-status-follow |
| adc.viz | `R/application.yaml` | admin-api-base 默认 https://adc-gw-test.deepway-inc.com；admin-api-token `<VIZ_ADMIN_TOKEN>`（**仓库明文硬编码，隐患**）；tenant-id 1 |
| adc.tenant | `R/application.yaml` L161-179 | enable=true；ignore-urls 6 条、ignore-tables 6 张（02 §7） |
| adc.pingcode | `J/framework/pingcode/config/PingCodeProperties.java` | base-url/secret `<PINGCODE_SECRET>`/sync-enabled |

## 6. 部署与排障

- **运行形态**：Spring Boot jar，port 8080；注册 Nacos；日志 `/app/logs/adc-data-management.log`（容器挂载路径）。
- **启动依赖**：PG（dm_* 序列需预建）、Redis、RocketMQ（topic/消费组）、Nacos、BOS 凭证；流水线 ID 需与 pipeline-platform 环境对齐。
- **多节点**：@Scheduled 靠 Redisson 切面锁单节点执行；DataJobRecoveryJob.retryUndeliveredJobs @RunOnEveryNode 每节点执行（WS 会话亲和）；帧刷数/导入/同步靠业务锁+CAS 保证跨节点正确性。
- **热更新**：DataBizProperties/ObjectStorageProperties @RefreshScope，Nacos 改配置即生效（流水线 ID/开关/桶/目标映射）。
- **常见排障入口**：
  - clip 卡 STANDARDIZING → ClipStandardizeRecoveryJob 日志 + `dm:lock:clip:standardize:trigger:*`；
  - 导入卡 RUNNING → heartbeat_time + DatasetImportRecoveryJob（60s）；
  - 同步卡 COPYING → refreshCounts/pendingCount + `_SYNC_SUCCESS` 标记 isValid 校验；
  - 预热 FAILED → POST /version/trigger-preheat 重触发；
  - viz 403/签名过期 → adc.bos.download-expiration-minutes 与 BOS 时钟。
- **已知安全隐患清单**（治理建议：全部迁 Nacos 加密配置/环境变量，删除 yaml 缺省值）：Nacos AK/SK 缺省值、dev BOS AK/SK、PingCode secret、viz admin-api-token、mybatis encryptor 密码、xxl accessToken、钉钉 webhook/secret。