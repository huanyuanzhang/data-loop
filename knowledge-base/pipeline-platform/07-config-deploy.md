# 07 — 配置与部署（pipeline-platform）

> 路径约定见 [AGENT.md](AGENT.md)。**敏感值一律占位符**（`<...>`）；仓库 profile 中硬编码的 Nacos AK/SK 缺省值属安全隐患，本文不复制真实值。

## 1. 配置加载链

```mermaid
flowchart LR
    A["R/application.yml<br/>基础默认（全环境变量占位）"] --> B["application-{profile}.yaml<br/>（spring.config.import optional）"]
    B --> C["Nacos Data ID<br/>adc-pipeline-platform-{profile}.yaml<br/>（optional:nacos:）"]
    C --> D["环境变量 / 启动参数<br/>（Spring 原优先级合并）"]
    D --> E["RequiredEnvironmentConfiguration<br/>启动早期校验最终值"]
```

- 基础 `R/application.yml`：spring.application.name=pipeline-platform；调度池 `PIPELINE_SCHEDULER_POOL_SIZE:4`；Nacos config/discovery 默认**关闭**（`NACOS_DISCOVERY_ENABLED:false`）；PG 连接 `POSTGRES_URL/USERNAME/PASSWORD` 缺省空；server.port=8080；actuator 暴露 health,info；mybatis-plus mapper-locations=classpath*:/mapper/**/*.xml。
- profile yaml（`R/application-ali-adc-{dev,test,online}.yaml`、`application-ali-wlcb-adc-online.yaml`）：开启 Nacos config+discovery，import `optional:nacos:adc-pipeline-platform-${spring.profiles.active}.yaml`；server-addr/namespace/AK/SK 可环境变量覆盖。
- **不再默认进入测试环境**：必须显式 `SPRING_PROFILES_ACTIVE`（docs/environment-configuration.md）；local/default 为自定义本机 profile，不自动加载 Nacos。
- 校验器 `BOOT/config/RequiredEnvironmentConfiguration.java` + `PostgresRequiredInitializer.java`：执行于仓储/调度/业务客户端使用之前；不查库、不探测 Nacos/BOS/Ray；**错误只打印配置键不打印值**。

### 必需配置（缺省即启动失败）

| 配置 | 要求 |
|---|---|
| spring.profiles.active | 至少一个显式 profile |
| spring.datasource.url/username/password | 非空，PostgreSQL JDBC 格式 |
| pipeline.config.encryption-key-base64 | Base64 解码后 32 字节（主密钥，无固定开发密钥/自动生成） |
| pipeline.storage.bos.endpoint/access-key-id/secret-access-key/bucket | 非空，endpoint HTTP(S) 无内嵌凭证/query/fragment |
| pipeline.instance-log.bos-uri-prefix | 完整 bos URI，桶与 BOS 配置一致，非空路径 |
| Nacos 地址/namespace（启用时） | 最终非空；Group 默认 DEFAULT_GROUP |

可选：platform-id（ITEM_DAG 同部署生命周期稳定）、公钥环、cleanup-admin-token、VictoriaMetrics 地址、Agent 模型地址/名称（缺省跳过模型请求不阻止启动）。

## 2. 关键配置项（R/application.yml）

### pipeline.execution.*（执行）
| 键 | 缺省 | 说明 |
|---|---|---|
| sdk-version | 0.5.1 | 批准执行 SDK 版本（ExecutionSdkPolicy；源码 sdk 已 0.5.2，升级需排空+统一后端） |
| ray-connect-timeout-seconds / ray-submit-request-timeout-seconds | 10 / 300 | Ray TCP/提交 HTTP 预算（热更新只影响后续调用） |
| submission-timeout-seconds | 360 | RUNNING 无 Ray ID 兜底（重启生效，必须>300） |
| max-tasks-per-cycle / max-shards-per-cycle | 100 / 100 | 轮询批次（≤1000） |
| instance-discovery-batch-size / shard-discovery-batch-size / ready-dispatch-batch-size | 100 | 每资源组发现/派发批次（重启生效） |
| ready-dispatch-interval-ms | 5000 | 组周期 |
| priority-aging-interval-minutes | 1440 | 优先级老化（启动读取，改后重启全部副本） |
| status-poll-interval-ms | 10000 | 状态轮询/维护周期 |
| status-query-concurrency / status-query-per-cluster-concurrency | 8 / 2 | 状态查询并发 |
| result-collection-concurrency / result-collection-claim-timeout-seconds | 4 / 300 | 收口并发/claim 租约 |
| result-max-bytes / result-log-fallback-max-bytes | 20MB / 10MB | result.json/日志回退上限 |
| result-upload-url-expiration-seconds | 604800 | result 预签名上传 URL 7 天 |
| payload.message-max-bytes | 1MB | 通知消息体上限 |
| entrypoint-resources.num-cpus / memory-bytes | 0.25 / 512MB | 入口 Driver 资源（Head CPU=0 兼容） |
| ray-reconcile.enabled/fixed-delay-ms/lookback-hours/batch-size | true/60000/72/20 | Ray 成功对账 |

### pipeline.item-dag.*（ITEM_DAG）
platform-id（必需稳定）、recovery-wait-seconds=1800、cleanup-admin-token、lease-seconds=90、scan-delay-ms=2000、controller-scan-delay-ms=10000、notification-delay-ms=3000。

### ray.cluster.*（监控）
monitor-job-count-enabled=false（State API Job 统计默认关，压测门槛未过）、monitor-task-count-enabled=true、monitor-sync-interval-ms=60000、node-metrics.enabled=true + victoria-metrics-url、monitor-notification.enabled=true + group-code=RAY_CLUSTER_MONITOR + evaluate-interval-ms=30000。

### 其他
pipeline.instance-log.*（日志归档 bos-uri-prefix/并发2/每集群1/10MB）、pipeline.component-package.*（local-root=./storage/component-packages、下载 URL 1 年）、pipeline.agent.*（enabled=true、model.provider=openai-compatible、base-url/api-key/model-name/timeout=60、编排/日志诊断系统提示词）、pipeline.storage.bos.*（base-prefix=pipeline-platform/、预签名 3600s）、pipeline.trigger.*（scheduler.enabled、dispatch 3s、cleanup 1h）。

## 3. 环境 profile（4 个）

| profile | 用途 | Nacos Data ID | 备注 |
|---|---|---|---|
| ali-adc-dev | 开发 | adc-pipeline-platform-ali-adc-dev.yaml | 原 Nacos 地址/namespace/AK-SK 兜底 |
| ali-adc-test | 测试 | adc-pipeline-platform-ali-adc-test.yaml | restart-backend.sh 缺省 |
| ali-adc-online | 正式 | adc-pipeline-platform-ali-adc-online.yaml | |
| ali-wlcb-adc-online | 合规 | adc-pipeline-platform-ali-wlcb-adc-online.yaml | 合规 Nacos 地址/独立 namespace；`SPRING_PROFILES_ACTIVE=ali-wlcb-adc-online` 即可 |

- Nacos 定位：server-addr=`<MSE-Nacos-host:8848>`、namespace=`<namespace-id>`、AK=`<NACOS_ACCESS_KEY>`、SK=`<NACOS_SECRET_KEY>`（环境变量覆盖）。
- ⚠️ **安全隐患**：4 个 profile yaml 的 `nacos.client.properties.access-key/secret-key` 缺省值含**硬编码真实密钥**（与 mining 同类问题）；应外置 Secret 注入并轮换。知识库不记录真实值。
- 同库所有调度副本必须一致：版本、主密钥、platform-id、关键执行配置（冷更新，不支持新旧期望版本混跑）。

## 4. Docker 镜像族（Ray worker / ray-ros2）

镜像仓库 `harbor.deepway-inc.com/ray/ray-ros2`；基础链 1.0.7→1.0.8→1.0.9→1.0.10→1.0.11→1.0.11-autolabel-cpu。

| 目录/文件 | 产物 | 内容 | Ray/SDK |
|---|---|---|---|
| `Dockerfile.cpu.x86_64` | ray-ros2 CPU 基础 | Ubuntu 22.04 + ROS humble + ffmpeg/编译链 + PyTorch CPU + ray[default] | ARG ray==2.55.1（历史基础构建默认） |
| `Dockerfile.gpu` | ray-ros2 GPU 基础 | nvidia/cuda:12.4.1-cudnn-devel-ubuntu22.04 + ROS humble | ARG ray==2.55.1 |
| `Dockerfile.sdk-update` | 1.0.8（历史） | 基于 1.0.7 digest，force-reinstall pipeline-sdk 0.2.4 + clipkit 0.1.2 | sdk 0.2.4 |
| `docker-ray-1.0.10/Dockerfile` | **1.0.10** | 基于 1.0.9 固定 digest：升级 ray[default]==2.60.0 + 安装 pipeline_sdk-0.5.1 wheel；构建期强校验版本 | **Ray 2.60.0 / sdk 0.5.1** |
| `docker-ray-1.0.11/Dockerfile` | **1.0.11** | 基于 1.0.10：apt PCL 1.12/TBB/glog/gflags/LAPACK + **源码编译 Ceres 1.14.0**（离线定位建图 SDK libmap_optimizer_sdk.so 原生依赖，ABI 需 1.x）；不动 pip | Ray 2.60.0 / sdk 0.5.1 |
| `docker-ray-1.0.11-autolabel-cpu/` | **1.0.11-autolabel-cpu** | 基于 1.0.11 固定 digest：apt OpenCV C++/Protobuf+protoc/Boost(date_time,thread,filesystem)；**不执行 pip、不升级 Ray、不含算法源码**；verify_image.py 构建期校验 + validate_p2.sh 验证 P2 autolabel_tracking post_process_0.0.6 编译 | Ray 2.60.0 / sdk 0.5.1（222 个 Python 包与基础一致） |
| `docker-clipkit/Dockerfile` | clipkit 镜像 | clipkit 相关（pip.conf 内源） | — |

- 用途：1.0.10/1.0.11 为通用 Ray worker 镜像（ROS2 数据处理/定位建图组件）；**autolabel-cpu 为 P2 自动打标 CPU 派生镜像**（clip-tagger 类组件原生依赖），不覆盖 1.0.11、不占用 1.0.12。
- 构建均 `--platform linux/amd64`；WORKDIR=/workspace、ENTRYPOINT=/ros_entrypoint.sh 继承；PIP_INDEX_URL 指内部 Nexus。更换 Pod 镜像可能重建 Pod，不能直接覆盖运行中集群（autolabel-cpu/README.md）。

## 5. Ray / SDK / 控制程序版本矩阵

| 制品 | 版本 | 锚点 |
|---|---|---|
| Ray（集群镜像实际） | 2.60.0 | docker-ray-1.0.10/Dockerfile 强校验 |
| Ray（根 Dockerfile 历史 ARG） | 2.55.1 | Dockerfile.cpu.x86_64 / Dockerfile.gpu |
| pipeline-sdk（源码） | 0.5.2 | sdk/python/pyproject.toml |
| pipeline-sdk（平台批准执行） | 0.5.1（缺省） | R/application.yml pipeline.execution.sdk-version、APP/payload/ExecutionSdkPolicy.java |
| pipeline-sdk（镜像预置） | 0.5.1 | docker-ray-1.0.10 |
| pipeline-ray-executor（控制程序） | 0.5.2（依赖 pipeline-sdk==0.5.2） | executor/python/pyproject.toml |
| SDK/控制程序协议 | 未发布协议 1；docs 历史候选 0.4.1/0.5.0 已演进 | executor/README.md、docs/item-dag-managed-controller.md |

版本治理：公共 SDK 版本更新前**排空 DAG 并统一后端**；已发布 Nexus 制品不可覆盖，新内容必须新版本；旧 SDK/自定义命令/历史实例保持原链路（docs/item-dag-managed-controller.md、always-on-execution-cleanup.md）。

## 6. 部署形态

### 后端
- 单进程 Spring Boot jar（boot 模块 spring-boot-maven-plugin），端口 8080；**干净构建 `mvn clean package`**（避免增量残留已删迁移/类）。
- K8s 部署（多副本）：同库副本一致配置；共享状态靠 DB CAS/租约（02/06）；Nacos 注册发现（Feign 调用方按服务名 pipeline-platform 发现）。
- 本地：`scripts/restart-backend.sh`（缺省 ali-adc-test，BOS_ENDPOINT/BUCKET/BASE_PREFIX 可覆盖，日志 .runtime/logs）；`scripts/restart-services.sh`/`restart-frontend.sh`。

### Ray 集群（KubeRay）
- ray-ros2 镜像族 Head/Worker；资源组=ray_cluster 行（jobSubmitUrl/dashboardUrl/headNodeHost）。
- ITEM_DAG：每资源组一个 Head 常驻控制 Job（平台自动托管，executor wheel 经 Ray Jobs 启动）；Head Service/Ingress 模板 `executor/deploy/head-service-ingress.example.yaml`；全局参数 `executor/deploy/nacos.example.yaml`；同 Head 第二资源组须另设端口/入口。
- 冒烟：`scripts/ray_submit_smoke_test.py`（RAY_CLUSTER_KEYWORD）；压测 ray_job_counter_local_perf.py / ray_task_counter_local_perf.py。

### 数据库安装/升级
- **首次安装唯一入口 `scripts/item-dag-first-install.sh`**：错误即停；前三脚本（V20261102__configuration_component_contract、V20261102_1__item_dag_first_install、V20261102_2__resource_group_controller）同一 psql 单事务；第四个（V20261102_3__item_dag_result_index，CONCURRENTLY）事务外。
- 不支持旧草稿 schema 自动升级；不删除/重建已有 LEGACY 数据；管理写入口先冻结、统一后端后恢复。
- 告警模块：`SQL/schema/alert_module_upgrade_migration.sql` + `alert_seed_data.sql`（8 事件类型+4 模板，docs/service-runbook.md）。
- 增量迁移：`SQL/migration/V2026*`（14 个，按 change-record 对应轮次应用）；门户查询索引 `SQL/operations/item-dag-portal-query-indexes.sql`（人工执行）。

### 前端
- 业务前端独立 `pipline-frontend` 仓库构建部署；本仓库 frontend/ 冻结；`scripts/frontend_workspace.py resolve` 选 worktree（PIPELINE_FRONTEND_DIR）。

### 仿真回灌（replay）
- `deploy/replay/`：identity.yaml（K8s 工作负载身份）、pipeline.patch.yaml、pki/（专用 CA/服务证书，每日检查剩余 30 天轮换，docs/change-record.md 2026-12-21）；内部接口 /internal/v1/replay/**（TokenReview 认证，docs/replay-rollout.md、logsim-service-access.md）。

## 7. 端口与日志

| 项 | 值 |
|---|---|
| 后端 | 8080 |
| 前端 Vite（独立仓库） | 5174（0.0.0.0） |
| 健康 | /actuator/health(/liveness/readiness) |
| 日志 | `R/logback-spring.xml`；本地 .runtime/logs；原始报告/证据仅存本地忽略目录（.runtime/，AGENTS.md） |
| Ray Jobs API | ray_cluster.job_submit_url（/api/jobs/ 尾斜杠） |
| ITEM_DAG 控制 | 资源组页面配置监听端口（Head 内部 HTTP，无 Token/TLS，内网/Ingress 保证） |