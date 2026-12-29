# Trigger云端详细设计

## 概述

:::
本文档定义云端 Trigger 系统的端到端设计，用于支撑自动驾驶**trigger数据闭环**中“**规则配置下发**、**异常trigger事件上报**、**云端上传决策**、**文件回传入湖**、**问题追踪分析**”的完整业务链路。
:::

文档沉淀系统架构、核心链路、数据模型、MQTT 协议、接口与前端原型等关键设计基线，并覆盖可靠性、安全合规、监控告警和实施计划，作为方案评审、研发实现、联调验收和后续演进的统一依据。

## 文档版本修改记录

| **版本** | **日期** | **修改内容** | **修改人** |
| --- | --- | --- | --- |
| v1.0 | 2026-07-03 | Trigger云端  详细设计初稿，包含架构、链路、表结构、MQTT 协议、JSON 定义和前端原型 | $\color{#0089FF}{@刘超}$ |
| v1.1 | 2026-07-05 | 参考附件重构文档，收敛 PostgreSQL 表结构，规范 MQTT `header/body` 消息格式 | $\color{#0089FF}{@刘超}$ |
| v1.2 | 2026-07-05 | 统一 MQTT Topic 前缀为 `adc/{product_key}/{device_name}/`，补充 `product_key=L4`、`device_name=车辆 VIN` 说明 | $\color{#0089FF}{@刘超}$ |
| v1.3 | 2026-07-05 | 增加 Trigger 二期 7A、7B 开发计划和二期里程碑建议 | $\color{#0089FF}{@刘超}$ |
| v1.4 | 2026-07-06 | 整体架构，核心模型， | $\color{#0089FF}{@刘超}$ |
| v2.0 | 2026-07-07 | 概述，业务目标优化 | $\color{#0089FF}{@刘超}$ |
| v3.0 | 2026-12-10 | 修改合规topic | $\color{#0089FF}{@郑海洋}$ |

**参考输入**：

*   [《FR\_智能编队数据回传功能需求V1.0》](https://alidocs.dingtalk.com/i/nodes/kDnRL6jAJMOP2jGBUXLyd9EwWyMoPYe1?utm_medium=im_header_sticker&utm_source=im&iframeQuery=positionInfo%3D%7B%22mentionID%22%3A%22anmwumwl80s%22%2C%22anchorId%22%3A%22X03anmwumwl80s%22%7D)
    
*   [《数据闭环平台架构设计》](https://alidocs.dingtalk.com/i/nodes/YMyQA2dXW7DZp2eBs5qoQ34PVzlwrZgb)
    
*   [《trigger数据上云规范》](https://alidocs.dingtalk.com/i/nodes/XPwkYGxZV3K3jPZBu3KQ25QeVAgozOKL)
    

## 1. 设计目标与范围

### 1.1 业务目标

云端 Trigger系统的**核心目标**，是将车端发现的高价值异常事件转化为可追踪、可上传、可入湖、可分析的数据资产，支撑自动驾驶研发中的问题定位、样本挖掘、质量追踪和算法迭代。系统需要在有限带宽和合规约束下，完成从 Trigger 规则配置到事件闭环管理的端到端协同。

围绕该目标，系统重点建设以下业务能力：

1.  **Trigger 配置闭环**：支持规则定义、配置组合、版本生成、灰度发布、车辆 ACK、版本对账和异常回滚。
    
2.  **事件处置闭环**：接收车端 Trigger 事件，完成幂等入库、优先级识别、PingCode 工单创建和上传策略决策。
    
3.  **数据回传闭环**：按事件价值、文件类型、网络条件和合规策略生成上传任务，并通过 STS 最小权限授权车端上传。
    
4.  **数据管理闭环**：跟踪文件级上传状态，完成对象存储校验、入湖索引、状态回写，并提供面向事件、文件、工单和湖表路径的统一查询能力。
    

合规Topic：mqtt topic如5.2 Topic 清单；kafka改为

adc-data-collection-config-comp-topic-online01 adc-data-collection-event-comp-topic-online01 adc-data-collection-upload-comp-topic-online01 adcu-worker-trigger-config-comp-topic-online01 adcu-worker-trigger-event-comp-topic-online01 adcu-worker-trigger-upload-comp-topic-online01 adcu-worker-trigger-heartbeat-comp-topic-online01

### 1.2 非功能目标

| 目标 | 要求 |
| --- | --- |
| 配置版本可靠 | 版本可追踪、可校验、可灰度、可回滚，车端 ACK 后才视为生效 |
| MQTT 消息可靠 | 关键消息 QoS 1，所有业务消息带全局 `message_id`，接收端按业务 ID 幂等 |
| 上传可靠 | 文件级状态跟踪，支持断点续传、Token 刷新、单文件重试和全量完成确认 |
| 数据可追溯 | `event_id` 贯穿事件、上传任务、对象存储、入湖和 PingCode |
| 表结构简洁 | 以核心业务实体建模，避免过度拆分；复杂扩展放入 JSONB |
| 合规安全 | STS 最小权限、Token 短有效期，敏感数据由规则控制是否授权上传 |

---

## 2. 总体架构设计

### 2.1 整体架构

![image](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/a/R93yw34wjH12zZrJ/e8b1c4f7bd36438cbb846eda1e4431c30706.png)

该架构围绕“**云端配置**、**车端触发**、**事件上报**、**数据上传**、**入湖管理**”构建 Trigger 闭环

*   云端 Trigger 管理服务负责规则、配置、版本和发布管理，通过 MQTT 下行链路将配置下发到车端；
    
*   车端 MQTT Client 接收配置后加载至 Trigger 模块，由 Trigger 引擎按配置规则监听本地数据并生成 Trigger 事件。
    
*   事件触发后，车端通过 MQTT 上行链路将事件消息回传至云端，云端上行消息处理服务接收后交由 Trigger 规则引擎进行上传决策、频控和合规判断。规则引擎根据事件价值决定是否创建 PingCode 工单，并在允许上传时调用 Trigger 上传任务服务生成上传任务与 STS Token，再下发给车端。
    
*   车端数据上传模块收到授权后，调用 BOS SDK 将关联的 `ebag/db3/log` 等数据文件上传至 BOS。上传完成后，云端触发 Trigger 数据入湖流程，并由 Trigger 数据管理服务统一提供事件、文件、任务和入湖结果的查询与管理能力。整体上，该架构实现了从 Trigger 配置发布到异常数据回传、工单流转和数据入湖的端到端闭环。
    

### 2.2 核心服务职责

| 服务 | 职责 |
| --- | --- |
| Trigger 管理服务 TMS | 管理 Trigger 定义、配置组合、配置版本、灰度发布、回滚、车辆配置 ACK 和版本一致性 |
| Trigger规则引擎 | 处理 Trigger 事件，执行上传决策、频控、去重、合规过滤，生成上传任务 |
| Trigger上传任务服务 | 创建上传任务，按上传任务生成临时凭证，限制 bucket、prefix、操作权限和有效期,根据文件上传进度 |
| MQTT Broker | 管理车云MQTT长连接连接、设备认证、消息投递、Topic 路由，**复用车联网mqtt** |
| Trigger数据管理服务 | 监听BOS trigger数据上传完成状态，建立trigger数据文件元数据 |

### 2.3 技术选型

| 分类 | 建议 |
| --- | --- |
| MQTT Broker | 复用车联网MQTT |
| 后端服务 | SpringCloud微服务部署 |
| 数据库 | PostgreSQL 15+，使用 JSONB 承载可扩展配置 |
| 缓存 | Redis Cluster，用于配置缓存、车辆在线状态、消息去重窗口 |
| 对象存储 | 百度云BOS，使用 Multipart Upload |
| 消息队列 | RocketMQ/Kafka，可用于 Broker 后端桥接和服务间解耦 |

---

## 3. 核心链路设计

### 3.1 Trigger 配置发布链路

```mermaid
sequenceDiagram
    autonumber
    participant UI as 管理前端
    participant TMS as Trigger管理服务
    participant DB as PostgreSQL
    participant Broker as MQTT Broker
    participant Vehicle as 车端Trigger引擎

    UI->>TMS: 创建/修改 Trigger 定义
    TMS->>DB: 保存 trigger_def
    UI->>TMS: 创建 Trigger 配置
    TMS->>DB: 保存 trigger_config
    UI->>TMS: 发布配置版本
    TMS->>TMS: 组装完整 config_json 并计算 checksum
    TMS->>DB: 写入 trigger_config_version
    TMS->>DB: 写入 trigger_config_delivery
    TMS->>Broker: PUB config/push, QoS 1
    Broker->>Vehicle: 推送配置
    Vehicle->>Vehicle: 校验 checksum / 解析 / 热加载
    Vehicle->>Broker: PUB config/ack, QoS 1
    Broker->>TMS: 转发 ACK
    TMS->>DB: 更新 delivery 状态和车辆生效版本

```

#### 3.1.1 版本原则

*   `trigger_def` 是trigger规则库，描述单个 Trigger 的触发条件、采集要求、优先级和负责人。
    
*   `trigger_config` 是配置组合，一个配置包含多个 Trigger。
    
*   `trigger_config_version` 是不可变版本快照，`config_json` 必须内嵌所有 Trigger 定义，保证车端自包含加载。
    
*   `version` 对同一个 `config_id` 单调递增。
    
*   回滚不是直接改旧版本状态，而是复制目标旧版本内容创建一个更高版本。
    
*   车端只有在 `checksum` 校验通过、解析通过、热加载通过后才上报 `success`。
    

#### 3.1.2 配置可靠性

| **场景** | **处理** |
| --- | --- |
| 配置消息重复 | 车端按 `message_id` 去重；按 `config_id + version` 判断是否已处理 |
| checksum 错误 | 车端拒绝加载，ACK `checksum_error`，云端标记失败并告警 |
| 解析错误 | 车端保留旧配置，ACK `parse_error` |
| 热加载失败 | 车端回滚上一可用版本，ACK `activate_error` |
| ACK 超时 | 云端 30 秒未收到 ACK 自动重试，最多 3 次 |
| 版本不一致 | 心跳携带当前版本，云端发现不一致后重新下发 |
| 灰度失败 | 单批失败率超过阈值自动暂停发布 |

### 3.2 Trigger 事件上报链路

```mermaid
sequenceDiagram
    autonumber
    participant Vehicle as 车端Trigger引擎
    participant Broker as MQTT Broker
    participant TMS as Trigger管理服务
    participant PC as PingCode
    participant DB as PostgreSQL
    participant RE as 规则引擎

    Vehicle->>Vehicle: Trigger 命中，生成 event_id 和 file_list
    Vehicle->>Broker: PUB event/report, QoS 1
    Broker->>TMS: 转发事件
    TMS->>DB: 幂等写入 trigger_event
    TMS->>PC: 创建 PingCode Bug/记录
    PC-->>TMS: 返回 issue_id
    TMS->>DB: 回写 pingcode_issue_id
    TMS->>Broker: PUB event/ack, QoS 0/1
    TMS->>RE: 投递上传决策任务

```

适配大文件压缩上传

```mermaid
sequenceDiagram
    autonumber
    participant Vehicle as 车端Trigger引擎
    participant Broker as MQTT Broker
    participant TMS as Trigger管理服务
    participant PC as PingCode
    participant DB as PostgreSQL
    participant RE as 规则引擎

    Vehicle->>Vehicle: Trigger 命中，生成 event_id 和初始 file_list
    Vehicle->>Broker: PUB event/report, QoS 1
    Broker->>TMS: 转发事件
    TMS->>DB: 幂等写入 trigger_event 和 trigger_event_file
    TMS->>PC: 创建 PingCode Bug/记录
    PC-->>TMS: 返回 issue_id
    TMS->>DB: 回写 pingcode_issue_id
    TMS->>Broker: PUB event/ack, QoS 0/1
    Vehicle->>Vehicle: 异步压缩/整理事件文件
    Vehicle->>Broker: PUB event/update, QoS 1
    Broker->>TMS: 转发事件文件状态更新
    TMS->>DB: 按 event_id + file_path 幂等更新文件状态
    TMS->>RE: 所有文件达到终态后投递上传决策任务


```

#### 3.2.1 事件幂等

*   `event_id` 由车端生成，全局唯一。
    
*   云端 `trigger_event.event_id` 唯一约束。
    
*   重复事件不重复创建 PingCode，不重复创建上传任务，只返回已接收状态。
    
*   事件文件按 `event_id + file_path` 幂等更新；同一文件多次上报时，云端以后一次收到的状态为准。
    

#### 3.2.2 事件文件状态更新

车端首次上报事件前允许设置一个短暂的本地聚合窗口，优先等待小文件完成压缩或整理后再上报，避免每个文件都通过 `event/update` 单独交互。首次 `event/report` 可以同时包含 `ready` 和 `preparing` 文件：已完成的小文件直接上报 `ready`，预计耗时较长的大文件上报 `preparing`。车端后续只需要通过 `trigger.event.update` 更新仍未终态的文件。云端只更新文件快照和状态，不重复创建事件和 PingCode。

| **文件状态** | **是否终态** | **是否上传** | **说明** |
| --- | --- | --- | --- |
| `preparing` | 否 | 否 | 文件正在压缩或整理，云端继续等待 |
| `ready` | 是 | 是 | 文件已准备完成，可下发上传授权；包含已压缩和无需压缩两种情况 |
| `missing` | 是 | 否 | 文件已丢失或已被车端删除，云端不再等待 |
| `failed` | 是 | 否 | 文件准备失败或被车端策略跳过，云端记录原因但不授权上传 |

云端判断事件下所有文件均进入终态后，才触发上传决策。上传授权只包含 `ready` 文件；`missing`、`failed` 文件进入事件详情和统计，但不会生成上传文件任务。

#### 3.2.3 首次上报聚合策略

首报聚合的目标是减少车云交互次数

| **策略** | **要求** |
| --- | --- |
| 短等待窗口 | 车端可在事件触发后等待一个较短窗口，用于完成小文件压缩或整理，窗口建议由车端配置控制或云端配置下发 |
| 混合状态首报 | 等待窗口结束时立即上报事件，`files` 中允许同时存在 `ready` 和 `preparing` |
| 只更新慢文件 | 首报已为 `ready/missing/failed` 的文件无需再次更新；后续 `event/update` 仅上报仍在 `preparing` 的文件 |
| 批量更新 | 多个慢文件在相近时间完成时，车端应合并到同一条 `event/update` 中上报 |
| 不阻塞事件 | 如果仍有大文件未完成，车端不应无限等待首报，应先上报事件和当前文件状态 |

#### 3.2.4 车端文件状态确认项

为避免云端长期停留在 `waiting_files`，车端需要保证每个事件文件最终都有明确状态。

| **确认项** | **要求** |
| --- | --- |
| 文件全集确认 | `event/report` 上报的 `files` 应作为本事件文件全集；后续 `event/update` 只更新首报后仍未终态的文件 |
| 终态必达 | 每个文件最终必须进入 `ready`、`missing`、`failed` 三种终态之一 |
| 可上传文件 | 文件可上传时上报 `status=ready`，并补齐授权所需的 `file_path`、`file_size`、`file_type` |
| 不可上传文件 | 文件丢失、已删除或准备失败时，上报 `status=missing/failed`，建议填写 `error_message` |
| 重试保证 | 车端未收到云端业务 ACK 时，应重试 `event/update`，直到云端确认接收或本地任务过期 |
| 超时兜底 | 车端本地准备超时后，不应一直保持 `preparing`，应按实际原因上报 `missing` 或 `failed` |

#### 3.2.5 PingCode 创建规则

| **事件类型** | **建议策略** |
| --- | --- |
| critical/high | 自动创建 Bug |
| medium | 可配置为创建记录或按比例创建 Bug |
| low | 默认仅入库，可按抽样策略创建记录 |
| 用户主动按键 | 创建记录，并关联语音/备注文件 |
| 重复事件 | 复用已有工单或追加评论 |

### 3.3 上传决策与 STS 授权链路

```mermaid
sequenceDiagram
    autonumber
    participant RE as 规则引擎
    participant DB as PostgreSQL
    participant STS as STS授权服务
    participant OSS as 对象存储
    participant Broker as MQTT Broker
    participant Vehicle as 车端上传代理

    RE->>DB: 查询事件和 file_list
    RE->>RE: 执行上传策略/合规策略/带宽策略
    RE->>DB: 创建 trigger_upload_task 和 trigger_upload_file
    RE->>STS: 申请临时凭证
    STS->>OSS: 生成限定 prefix 的 STS Policy
    OSS-->>STS: 返回 STS Token
    STS-->>RE: 返回 token 和过期时间
    RE->>Broker: PUB upload/auth, QoS 1
    Broker->>Vehicle: 下发上传授权
    Vehicle->>Broker: PUB upload/auth_ack, QoS 1

```

#### 3.3.1 上传决策规则

| **规则** | **说明** |
| --- | --- |
| 优先级 | critical/high 优先上传；medium/low 可延迟或抽样 |
| 文件类型 | 按 Trigger 配置中的 `sensor_modules`、`topics`、`file_type` 选择文件 |
| 合规 | 禁止上传原始图像、点云、精确 GPS 等敏感数据时，不下发对应文件授权 |
| 带宽 | 按车辆网络状态、任务优先级限制并发数和限速 |
| 重复 | 相同 `event_id` 或相同文件 checksum 已上传时可跳过 |

#### 3.3.2 STS 授权原则

*   Token 有效期默认 2 小时。
    
*   权限仅允许 `PutObject`、`AbortMultipartUpload`、`ListParts`、`CompleteMultipartUpload`。
    
*   授权目录固定为 `back_data/trigger-data/{product_key}/{date}/{device_name}/{event_id}/`
    
    *   _示例：_`_back_data/trigger_data/l4/20260602/E2520_0038/eventId/_`
        
*   Token 过期前 30 分钟可主动刷新；车端收到 403 也可请求刷新。
    

### 3.4 文件上传与完成确认链路

```mermaid
sequenceDiagram
    autonumber
    participant Vehicle as 车端上传代理
    participant OSS as 对象存储
    participant Broker as MQTT Broker
    participant RE as 规则引擎
    participant DB as PostgreSQL
    participant DAS as 数据入湖服务

    Vehicle->>OSS: Multipart Upload file1
    OSS-->>Vehicle: 200 OK / ETag
    Vehicle->>Broker: PUB upload/status/single, QoS 1
    Broker->>RE: 转发单文件完成
    RE->>DB: 更新 trigger_upload_file=completed
    Vehicle->>OSS: 上传剩余文件
    Vehicle->>Broker: PUB upload/status/all, QoS 1
    Broker->>RE: 转发全量完成
    RE->>DB: 更新 trigger_upload_task=completed
    RE->>DAS: 触发入湖

```

#### 3.4.1 上传可靠性

| **场景** | **处理** |
| --- | --- |
| 单文件完成通知重复 | 按 `task_id + file_path` 幂等 |
| 全量完成通知丢失 | 云端定时巡检任务，所有文件 completed 后自动触发入湖 |
| 文件上传失败 | 车端重试 3 次，仍失败上报 failed；云端按策略重传或标记部分失败 |
| Token 过期 | 车端请求 `token/refresh_request`，云端重新下发 Token |
| 网络断开 | 车端本地保存上传任务状态，重连后断点续传 |

### 3.5 数据入湖与管理链路

```mermaid
sequenceDiagram
    autonumber
    participant DAS as 数据入湖服务
    participant OSS as 对象存储
    participant DB as PostgreSQL
    participant Lake as 数据湖
    participant DMS as 数据管理服务

    DAS->>DB: 查询 completed 上传任务
    loop 每个文件
        DAS->>DB: 写入 trigger_data_file
    end
    DB->>Lake: 同步湖表
    DAS->>DB: 更新 trigger_event=completed/partially_completed
    DMS->>DB: 查询事件、文件

```
---

## 4. 数据库表结构设计 PostgreSQL

### 4.1 核心模型

![image](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/a/R93yw34wjH12zZrJ/7c346d05f5ab405bb63563d48179ba4b0706.png)

本设计核心 8 张业务表，复杂可变字段放入 JSONB

| **表名** | **说明** |
| --- | --- |
| `trigger_def` | Trigger 规则定义表 |
| `trigger_config` | Trigger 配置表 |
| `trigger_config_version` | Trigger 配置版本表 |
| `trigger_config_delivery` | trigger配置下发投递表 |
| `trigger_event` | Trigger 事件表 |
| `trigger_upload_task` | trigger上传任务表 |
| `trigger_upload_file` | trigger上传文件状态表 |
| `trigger_data_file` | trigger数据文件表 |

### 4.2 公共字段

| **字段** | **类型** | **必选？** | **备注** |
| --- | --- | --- | --- |
| **tenant\_id** | bigint | Y | 租户id |
| **creator** | varchar(64) | N | 创建者 |
| **create\_time** | TIMESTAMPTZ | Y | 创建时间 |
| **updater** | varchar(64) | N | 更新者 |
| **update\_time** | TIMESTAMPTZ | Y | 更新时间 |
| **deleted** | bit(1) | Y | 逻辑删除  0:不删除  1: 删除 |

### 4.3 DDL

```sql
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Trigger 规则定义表
CREATE TABLE trigger_def (
    id                      BIGSERIAL PRIMARY KEY,
    trigger_id              VARCHAR(64) NOT NULL UNIQUE,
    name                    VARCHAR(128) NOT NULL,
    description             TEXT,
    trigger_type            VARCHAR(32) NOT NULL DEFAULT 'event',
    condition_json          JSONB NOT NULL,
    data_collect_json       JSONB NOT NULL,
    priority                VARCHAR(16) NOT NULL DEFAULT 'medium',
    owner_team              VARCHAR(64),
    status                  VARCHAR(16) NOT NULL DEFAULT 'active',
    -- 公共字段
    tenant_id           BIGINT NOT NULL,
    creator             VARCHAR(64),
    create_time         TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updater             VARCHAR(64),
    update_time         TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             BOOLEAN NOT NULL DEFAULT FALSE
);

COMMENT ON TABLE trigger_def IS 'Trigger规则定义表';
COMMENT ON COLUMN trigger_def.condition_json IS '触发条件，如信号、阈值、持续时间、逻辑关系';
COMMENT ON COLUMN trigger_def.data_collect_json IS '采集要求，如前后录制时长、topic、传感器模块、文件格式';

CREATE INDEX idx_trigger_def_status ON trigger_def(status);
CREATE INDEX idx_trigger_def_priority ON trigger_def(priority);


-- 2. Trigger 配置主表
CREATE TABLE trigger_config (
    id                      BIGSERIAL PRIMARY KEY,
    config_id               VARCHAR(64) NOT NULL UNIQUE,
    config_name             VARCHAR(128) NOT NULL,
    description             TEXT,
    current_version         INT,
    status                  VARCHAR(32) NOT NULL DEFAULT 'draft',
    vehicle_model           VARCHAR(32) NOT NULL,
    -- 公共字段
    tenant_id           BIGINT NOT NULL,
    creator             VARCHAR(64),
    create_time         TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updater             VARCHAR(64),
    update_time         TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             BOOLEAN NOT NULL DEFAULT FALSE
);

COMMENT ON TABLE trigger_config IS 'Trigger配置主表，一个配置组合多个Trigger规则';
CREATE INDEX idx_trigger_config_status ON trigger_config(status);


-- 3. Trigger 配置版本表
CREATE TABLE trigger_config_version (
    id                      BIGSERIAL PRIMARY KEY,
    config_id               VARCHAR(64) NOT NULL REFERENCES trigger_config(config_id),
    version                 INT NOT NULL,
    checksum                VARCHAR(128) NOT NULL,
    config_json             JSONB NOT NULL,
    gray_release_rules      JSONB,
    status                  VARCHAR(32) NOT NULL DEFAULT 'draft',
    comment                 TEXT,
    vehicle_model           VARCHAR(32) NOT NULL,
    -- 公共字段
    tenant_id           BIGINT NOT NULL,
    creator             VARCHAR(64),
    create_time         TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updater             VARCHAR(64),
    update_time         TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             BOOLEAN NOT NULL DEFAULT FALSE
    UNIQUE (config_id, version)
);

COMMENT ON TABLE trigger_config_version IS 'Trigger配置版本，config_json必须包含完整Trigger定义';
COMMENT ON COLUMN trigger_config_version.checksum IS 'config_json的SHA256摘要';
CREATE INDEX idx_tcv_config_status ON trigger_config_version(config_id, status);


-- 4. 配置下发和车辆ACK表
CREATE TABLE trigger_config_delivery (
    id                      BIGSERIAL PRIMARY KEY,
    delivery_id             VARCHAR(64) NOT NULL UNIQUE,
    config_id               VARCHAR(64) NOT NULL,
    version                 INT NOT NULL,
    vehicle_id              VARCHAR(32) NOT NULL,
    message_id              VARCHAR(64),
    delivery_status         VARCHAR(32) NOT NULL DEFAULT 'pending',
    ack_status              VARCHAR(32),
    active_version          INT,
    retry_count             INT NOT NULL DEFAULT 0,
    error_reason            TEXT,
    sent_at                 TIMESTAMPTZ,
    ack_at                  TIMESTAMPTZ,
    create_time         TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    update_time         TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             BOOLEAN NOT NULL DEFAULT FALSE
    UNIQUE (config_id, version, vehicle_id)
);

COMMENT ON TABLE trigger_config_delivery IS '配置版本下发记录，追踪每辆车ACK和生效版本';
CREATE INDEX idx_tcd_vehicle ON trigger_config_delivery(vehicle_id, created_at DESC);
CREATE INDEX idx_tcd_status ON trigger_config_delivery(delivery_status);


-- 5. Trigger 事件表
CREATE TABLE trigger_event (
    id                      BIGSERIAL PRIMARY KEY,
    event_id                VARCHAR(64) NOT NULL UNIQUE,
    vehicle_id              VARCHAR(32) NOT NULL,
    trigger_id              VARCHAR(64) NOT NULL,
    config_id               VARCHAR(64),
    config_version          INT,
    trigger_time            TIMESTAMPTZ NOT NULL,
    priority                VARCHAR(16) NOT NULL DEFAULT 'medium',
    scene_desc              VARCHAR(256),
    vehicle_state_json      JSONB,
    file_list_json          JSONB NOT NULL,
    event_status            VARCHAR(32) NOT NULL DEFAULT 'pending',
    pingcode_id             VARCHAR(64),
    pingcode_no             VARCHAR(32),
    create_time         TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    update_time         TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             BOOLEAN NOT NULL DEFAULT FALSE
);

COMMENT ON TABLE trigger_event IS '车端上报的Trigger事件';
COMMENT ON COLUMN trigger_event.file_list_json IS '车端待上传文件列表快照';
CREATE INDEX idx_te_vehicle_time ON trigger_event(vehicle_id, trigger_time DESC);
CREATE INDEX idx_te_trigger_time ON trigger_event(trigger_id, trigger_time DESC);
CREATE INDEX idx_te_status ON trigger_event(event_status);


-- 6. 上传任务表
CREATE TABLE trigger_upload_task (
    id                      BIGSERIAL PRIMARY KEY,
    task_id                 VARCHAR(64) NOT NULL UNIQUE,
    event_id                VARCHAR(64) NOT NULL REFERENCES trigger_event(event_id),
    vehicle_id              VARCHAR(32) NOT NULL,
    upload_priority         VARCHAR(16) NOT NULL DEFAULT 'normal',
    upload_strategy_json    JSONB,
    sts_meta_json           JSONB,
    task_status             VARCHAR(32) NOT NULL DEFAULT 'pending',
    total_files             INT NOT NULL DEFAULT 0,
    completed_files         INT NOT NULL DEFAULT 0,
    failed_files            INT NOT NULL DEFAULT 0,
    -- 公共字段
    tenant_id           BIGINT NOT NULL,
    creator             VARCHAR(64),
    create_time         TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updater             VARCHAR(64),
    update_time         TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted             BOOLEAN NOT NULL DEFAULT FALSE
    completed_at            TIMESTAMPTZ
);

COMMENT ON TABLE trigger_upload_task IS '云端下发给车端的上传任务';
COMMENT ON COLUMN trigger_upload_task.sts_meta_json IS 'STS元数据，不保存secret明文';
CREATE INDEX idx_tut_event ON trigger_upload_task(event_id);
CREATE INDEX idx_tut_vehicle_status ON trigger_upload_task(vehicle_id, task_status);


-- 7. 上传文件状态表
CREATE TABLE trigger_upload_file (
    id                      BIGSERIAL PRIMARY KEY,
    task_id                 VARCHAR(64) NOT NULL REFERENCES trigger_upload_task(task_id),
    file_path               VARCHAR(512) NOT NULL,
    file_name               VARCHAR(256),
    file_size               BIGINT,
    file_type               VARCHAR(32),
    sensor_modules_json     JSONB,
    checksum                VARCHAR(128),
    oss_bucket              VARCHAR(128),
    oss_key                 VARCHAR(512),
    upload_status           VARCHAR(32) NOT NULL DEFAULT 'pending',
    etag                    VARCHAR(128),
    error_message           TEXT,
    completed_time          TIMESTAMPTZ,
    UNIQUE (task_id, file_path)
);

COMMENT ON TABLE trigger_upload_file IS '单个文件上传状态';
CREATE INDEX idx_tuf_task ON trigger_upload_file(task_id);
CREATE INDEX idx_tuf_status ON trigger_upload_file(upload_status);


-- 8. trigger数据文件表
CREATE TABLE trigger_data_file (
    id                      BIGSERIAL PRIMARY KEY,
    event_id                VARCHAR(64) NOT NULL REFERENCES trigger_event(event_id),
    task_id                 VARCHAR(64) REFERENCES trigger_upload_task(task_id),
    vehicle_id              VARCHAR(32) NOT NULL,
    file_path               VARCHAR(512),
    file_type               VARCHAR(32),
    oss_path                 VARCHAR(512),
    file_size               BIGINT,
    metadata_json           JSONB,
    status             VARCHAR(32) NOT NULL DEFAULT 'pending',
    error_message           TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (event_id, oss_key)
);

COMMENT ON TABLE trigger_data_file IS 'Trigger数据文件元数据';
CREATE INDEX idx_tdf_event ON trigger_data_file(event_id);
CREATE INDEX idx_tdf_vehicle ON trigger_data_file(vehicle_id, created_at DESC);
CREATE INDEX idx_tdf_status ON trigger_data_file(status);

```

### 4.3 状态枚举建议

| 字段 | 枚举 |
| --- | --- |
| `priority` | `critical` / `high` / `medium` / `low` |
| `trigger_config.status` | `draft` / `active` / `archived` |
| `trigger_config_version.status` | `draft` / `released` / `rolling_back` / `archived` |
| `trigger_config_delivery.delivery_status` | `pending` / `sent` / `success` / `failed` / `timeout` |
| `trigger_config_delivery.ack_status` | `success` / `checksum_error` / `parse_error` / `activate_error` |
| `trigger_event.event_status` | `pending` / `accepted` / `uploading` / `uploaded` / `completed` / `failed` / `partially_completed` |
| `trigger_upload_task.task_status` | `pending` / `authorized` / `uploading` / `completed` / `failed` / `expired` |
| `trigger_upload_file.upload_status` | `pending` / `uploading` / `completed` / `failed` / `skipped` |
| `trigger_data_file.status` | `pending` / `processing` / `completed` / `failed` |

---

## 5. MQTT 消息协议定义

### 5.1 Topic 命名规范

采用层级化 Topic，便于 Broker 做权限控制、通配订阅和规则路由。

**基础格式**：

```text
adc/{product_key}/{device_name}/trigger/{message_type}

```

| **字段** | **说明** | **示例** |
| --- | --- | --- |
| `adc` | 自动驾驶云端接入固定前缀 | `adc` |
| `product_key` | 车型或项目代号 | `L4` |
| `device_name` | 车辆 VIN 码 | `LSVAU2180N2123456` |
| `trigger` | 固定服务名 | `trigger` |
| `message_type` | 消息类型，支持多级路径 | `config/push` |

完整示例：

```text
adc/L4/LSVAU2180N2123456/trigger/event/report
```

云端可订阅：

```text
adc/+/+/trigger/event/report
adc/+/+/trigger/config/ack
adc/+/+/trigger/upload/status/+

```

### 5.2 Topic 清单（共13个）增加合规 $\color{#0089FF}{@周园元}$ 

| **方向** | **车联网topic** | **Topic** | **QoS** | **说明** |
| --- | --- | --- | --- | --- |
| 云 -> 车 | `trigger`配置类<br>UC/ADCU/${clientId}/TRIGGER/CONFIG<br>合规：<br>UC/ADCU/${clientId}/TRIGGER/CONFIG/COMP | `adc/{product_key}/{device_name}/trigger/config/push` | 1 | 配置下发 |
| 车 -> 云 |  | `adc/{product_key}/{device_name}/trigger/config/ack` | 1 | 配置加载 ACK |
| 云 -> 车 |  | `adc/{product_key}/{device_name}/trigger/config/version_check` | 0 | 配置版本校验请求 |
| 车 -> 云 |  | `adc/{product_key}/{device_name}/trigger/config/version_report` | 1 | 配置版本校验响应 |
| 车 -> 云 | trigger事件类<br>UC/ADCU/${clientId}/TRIGGER/EVENT<br>合规：<br>UC/ADCU/${clientId}/TRIGGER/EVENT/COMP | `adc/{product_key}/{device_name}/trigger/event/report` | 1 | Trigger 事件上报 |
| 云 -> 车 |  | `adc/{product_key}/{device_name}/trigger/event/ack` | 0/1 | 事件接收 ACK |
| 云 -> 车 | 文件上传相关<br>UC/ADCU/${clientId}/TRIGGER/UPLOAD<br>合规：<br>UC/ADCU/${clientId}/TRIGGER/UPLOAD/COMP | `adc/{product_key}/{device_name}/trigger/upload/auth` | 1 | 上传授权和 STS Token 下发 |
| 车 -> 云 |  | `adc/{product_key}/{device_name}/trigger/upload/auth_ack` | 1 | 上传授权 ACK |
| 车 -> 云 |  | `adc/{product_key}/{device_name}/trigger/upload/status/single` | 1 | 单文件上传完成 |
| 车 -> 云 |  | `adc/{product_key}/{device_name}/trigger/upload/status/all` | 1 | 全量上传完成 |
| 车 -> 云 |  | `adc/{product_key}/{device_name}/trigger/token/refresh_request` | 1 | Token 刷新请求 |
| 云 -> 车 |  | `adc/{product_key}/{device_name}/trigger/token/refresh` | 1 | Token 刷新下发 |
| 车 -> 云 | 业务心跳类<br>UC/ADCU/${clientId}/TRIGGER/HEARTBEAT<br>合规：<br>UC/ADCU/${clientId}/TRIGGER/HEARTBEAT/COMP | `adc/{product_key}/{device_name}/trigger/heartbeat` | 0 | 心跳和状态摘要 |

### 5.3 通用消息结构

所有 MQTT Payload 统一使用 `header + body`。`header` 用于路由、幂等、可靠性和协议兼容；`body` 为业务内容。

插入链接

```json
{
  "header": {
    "message_id": "uuid",
    "timestamp": 1783224000000,
    "version": "1.0",
    "type": "trigger.event.report",
    "qos": 1,
    "ttl": 86400,
    "trace_id": "uuid"
  },
  "body": {}
}

```

| **字段** | **必填** | **说明** |
| --- | --- | --- |
| `message_id` | 是 | 消息全局唯一 ID，用于消息级去重 |
| `timestamp` | 是 | 发送端 Unix 毫秒时间戳 |
| `version` | 是 | MQTT 业务协议版本，当前为 `1.0` |
| `type` | 是 | 消息类型，如 `trigger.config.push` |
| `qos` | 是 | 期望 QoS，关键消息为 1 |
| `ttl` | 是 | 业务有效期，单位秒 |
| `trace_id` | 否 | 链路追踪 ID，事件链路建议等于 `event_id` |

### 5.4 消息可靠性规范

| 规范 | 说明 |
| --- | --- |
| QoS | 配置、事件、上传授权、上传状态使用 QoS 1；心跳使用 QoS 0 |
| 幂等 | 消息按 `message_id` 去重，业务按 `event_id`、`task_id`、`file_path` 去重 |
| ACK | MQTT PUBACK 只代表 Broker 接收；业务 ACK 代表业务处理结果 |
| 重试 | 发送方未收到业务 ACK 时按退避重试，默认最多 3 次 |
| 离线 | Broker 开启持久会话，关键下行消息保留 7 天或最多 1000 条 |
| 过期 | 接收方发现 `timestamp + ttl` 已过期，只记录日志，不推进业务 |
| 顺序 | 不依赖全局顺序，业务以状态机和幂等键推进 |

---

## 6. MQTT 消息详细定义

### 6.1 配置下发 `trigger.config.push`

**Topic**：`adc/{product_key}/{device_name}/trigger/config/push`**方向**：云 -> 车   **QoS**：1

```json
{
  "header": {
    "message_id": "msg-cfg-0001",
    "timestamp": 1783224000000,
    "version": "2.0",
    "type": "trigger.config.push",
    "qos": 1,
    "ttl": 604800,
    "trace_id": "delivery-cfg-prod-6-LSVAU2180N2123456"
  },
  "body": {
    "delivery_id": "delivery-cfg-prod-6-LSVAU2180N2123456",
    "config_id": "cfg_prod",
    "version": 6,
    "checksum": "sha256:abcdef123456",
    "gray_tag": "fleet_A",
    "full_config": {},
    "download_url": "",
    "effective_time": 1783224000000,
    "rollback_version": 5
  }
}

```

**broker下发到车：原body内容不变，增加message\_id，转换成二进制存入**byteData，broker下发到车

**Topic: UC/ADCU/${clientId}/TRIGGER/CONFIG** 

**QoS:1**

```json
{
  "protocol_version": "2.0",
  "vin": "LSVAU2180N2123456",
  "event_id": 100001,
  "service_id": 4,
  "service_function": 0,
  "timestamp_ms": 1783224000000,
  "data_type": 0,
  "byteData": "{\"message_id\":\"msg-delivery-cfg-0001\",\"delivery_id\":\"delivery-cfg-prod-6-LSVAU2180N2123456\",\"config_id\":\"cfg_prod\",\"version\":6,\"checksum\":\"sha256:abcdef123456\",\"gray_tag\":\"fleet_A\",\"full_config\":{},\"download_url\":\"\",\"effective_time\":1783224000000,\"rollback_version\":5}"
}
```

**云下发到broker**

**Topic: adc-data-collection-config-topic-test；adc-data-collection-config-topic-prod**

**合规：**adc-data-collection-config-comp-topic-online01 $\color{#0089FF}{@郑海洋}$ 

```json
{
  "vin": "LSVAU2180N2123456",
  "eventId": 100001,
  "timestamp": 1783224000000,
  "source": "IOV_PLATFORM",
  "tid": "evt-20260705-103008-LSVAU2180N2123456",
  "serviceId": 4,
  "subFunc": 0,
  "body": {
    "message_id":"xxxxx",
    "delivery_id": "delivery-cfg-prod-6-LSVAU2180N2123456",
    "config_id": "cfg_prod",
    "version": 6,
    "checksum": "sha256:abcdef123456",
    "gray_tag": "fleet_A",
    "full_config": {},
    "download_url": "",
    "effective_time": 1783224000000,
    "rollback_version": 5
  }
}
```

字段说明：

| 字段 | 说明 |
| --- | --- |
| `delivery_id` | 本次对单车下发的唯一 ID |
| `config_id` | 配置 ID |
| `version` | 配置版本号 |
| `checksum` | `full_config` 的 SHA256 |
| `full_config` | 完整配置 JSON，小配置直接内嵌 |
| `download_url` | 大配置可使用 HTTPS 下载地址，二选一 |
| `effective_time` | 生效时间，车端可延迟到该时间加载 |
| `rollback_version` | 车端加载失败时可回滚版本 |

### 6.2 配置 ACK `trigger.config.ack`

**Topic**：`adc/{product_key}/{device_name}/trigger/config/ack`**方向**：车 -> 云   **QoS**：1

```json
{
  "header": {
    "message_id": "msg-cfg-ack-0001",
    "timestamp": 1783224005000,
    "version": "2.0",
    "type": "trigger.config.ack",
    "qos": 1,
    "ttl": 604800,
    "trace_id": "delivery-cfg-prod-6-LSVAU2180N2123456"
  },
  "body": {
    "delivery_id": "delivery-cfg-prod-6-LSVAU2180N2123456",
    "config_id": "cfg_prod",
    "version": 6,
    "status": "success",
    "active_version": 6,
    "error_reason": "",
    "engine_version": "trigger-engine-1.4.0"
  }
}

```

`status` 枚举：`success`、`checksum_error`、`parse_error`、`activate_error`、`unsupported_version`。

**新格式：原body内容不变，增加message\_id，转换成二进制存入**byteData

**Topic: UC/ADCU/${clientId}/TRIGGER/CONFIG** 

**QoS:1**

```json
{
  "protocol_version": "2.0",
  "vin": "LSVAU2180N2123456",
  "event_id": 1,
  "service_id": 54,
  "service_function": 1,
  "timestamp_ms": 1783224005000,
  "data_type": 0,
  "byteData": "{\"delivery_id\":\"delivery-cfg-prod-6-LSVAU2180N2123456\",\"config_id\":\"cfg_prod\",\"version\":6,\"status\":\"success\",\"active_version\":6,\"error_reason\":\"\",\"engine_version\":\"trigger-engine-1.4.0\"}"
}
```

**adcu-worker ->** **数据平台，kafka，JSON字符串**

**Topic****：adc-data-collection-config-topic-test02；adc-data-collection-config-topic-online01**

**合规： adc-data-collection-config-comp-topic-online01** $\color{#0089FF}{@郑海洋}$ 

```json
{
    // 消息唯一ID
	"id": 583042872117680,
    // VIN
	"vin": "HLC3J2VF0TA604550",
    // 服务ID
	"serviceID": 55,
    // mqtt pyload 数据
	"jsonData": {
        // 协议版本
		"protocolVersion": "2.0",
        // VIN
		"vin": "HLC3J2VF0TA604550",
        // 事件ID
		"eventId": 0,
        // 服务ID
		"serviceId": 55,
        // 服务子类型
		"serviceFunction": 1,
        // 数据采集时间
		"timestampMs": 1783493424550
		"dataType": 0,
        // 数据
		"serviceData": {
			"jsonData": ""message_id":"xxxx",
    "delivery_id": "delivery-cfg-prod-6-LSVAU2180N2123456",
    "config_id": "cfg_prod",
    "version": 6,
    "status": "success",
    "active_version": 6,
    "error_reason": "",
    "engine_version": "trigger-engine-1.4.0""
		}
	},
    // 数据上报时间
	"reportedTime": "2026-07-08 15:23:56",
    // 接收时间
	"receiveTime": "2026-07-08 15:23:56",
	"traceId": "链路上下文ID"
}
```

### 6.3 配置版本校验

**请求 Topic**：`adc/{product_key}/{device_name}/trigger/config/version_check`

**响应 Topic**：`adc/{product_key}/{device_name}/trigger/config/version_report`

请求 Body：

```json
{
  "config_id": "cfg_prod"
}

```

**新格式：原body内容不变，增加message\_id，转换成二进制存入**byteData

**Topic: UC/ADCU/${clientId}/TRIGGER/CONFIG** 

**QoS:0**

```json
{
  "protocol_version": "2.0",
  "vin": "LSVAU2180N2123456",
  "event_id": 100001,
  "service_id": 4,
  "service_function": 2,
  "timestamp_ms": 1783224000000,
  "data_type": 0,
  "byteData": "{\"config_id\":\"cfg_prod\"}"
}
```

**数据平台 ->** **adcu-worker**  **,kafka,JSON字符串**

**Topic: adc-data-collection-config-topic-test02；adc-data-collection-config-topic-****online01**

**合规：adc-data-collection-config-comp-topic-****online01**

```json
{
  "vin": "LSVAU2180N2123456",
  "eventId": 100001,
  "timestamp": 1783224000000,
  "source": "IOV_PLATFORM",
  "tid": "evt-20260705-103008-LSVAU2180N2123456",
  "serviceId": 4,
  "subFunc": 2,
  "body":"{
    "message_id":"xxxxx",
  "config_id": "cfg_prod""
}
}
```

响应 Body：车->云

```json
{
  "config_id": "cfg_prod",
  "active_version": 6,
  "active_checksum": "sha256:abcdef123456",
  "last_activate_time": 1783224005000,
  "engine_version": "trigger-engine-1.4.0"
}

```

**新格式：**

```json
{
  "protocol_version": "2.0",
  "vin": "LSVAU2180N2123456",
  "event_id": 1,
  "service_id": 54,
  "service_function": 3,
  "timestamp_ms": 1783224005000,
  "data_type": 0,
  "byteData": "{\"config_id\":\"cfg_prod\",\"active_version\":6,\"active_checksum\":\"sha256:abcdef123456\",\"last_activate_time\":1783224005000,\"engine_version\":\"trigger-engine-1.4.0\"}"
}
```

**adcu-worker ->** **数据平台，kafka,JSON字符串**

**Topic****：adc-data-collection-config-topic-test02；adc-data-collection-config-topic-online01**

**合规：adc-data-collection-config-comp-topic-online01**

```json
{
    // 消息唯一ID
	"id": 583042872117680,
    // VIN
	"vin": "HLC3J2VF0TA604550",
    // 服务ID
	"serviceID": 54,
    // mqtt pyload 数据
	"jsonData": {
        // 协议版本
		"protocolVersion": "2.0",
        // VIN
		"vin": "HLC3J2VF0TA604550",
        // 事件ID
		"eventId": 0,
        // 服务ID
		"serviceId": 54,
        // 服务子类型
		"serviceFunction": 3,
        // 数据采集时间
		"timestampMs": 1783493424550
		"dataType": 0,
        // 数据
		"serviceData": {
			"jsonData": "{
  "config_id": "cfg_prod",
  "active_version": 6,
  "active_checksum": "sha256:abcdef123456",
  "last_activate_time": 1783224005000,
  "engine_version": "trigger-engine-1.4.0"
}"
		}
	},
    // 数据上报时间
	"reportedTime": "2026-07-08 15:23:56",
    // 接收时间
	"receiveTime": "2026-07-08 15:23:56",
	"traceId": "链路上下文ID"
}
```

### 6.4 Trigger 事件上报 `trigger.event.report`

**Topic**：`adc/{product_key}/{device_name}/trigger/event/report`**方向**：车 -> 云   **QoS**：1

增加trigger\_name（已完成）

增加前引用ref\_event\_ids $\color{#0089FF}{@周园元}$ （已完成）

增加vehicle\_id $\color{#0089FF}{@周园元}$ （已完成）

增加upload\_policy返回

```json
{
  "header": {
    "message_id": "msg-event-0001",
    "timestamp": 1783224010000,
    "version": "2.0",
    "type": "trigger.event.report",
    "qos": 1,
    "ttl": 604800,
    "trace_id": "evt-20260705-103008-LSVAU2180N2123456"
  },
  "body": {
	"event_id": "evt-20260705-103008-LSVAU2180N2123456",
	"ref_event_ids": ["xxxx-1", "xxxx-2"],
	"vehicle_id": "E2521_2287",
	"trigger_id": "hard_brake_001",
	"trigger_name": "刹车接管触发",
	"trigger_time": 1783224008123,
	"config_id": "cfg_prod",
	"config_version": 6,
	"priority": "high",
	"scene_desc": "Emergency braking, decel -8.2m/s2",
	"upload_policy": {
		"upload_mode": "auto",
		"allow_cellular": true,
		"rate_limit_kbps": 2048,
		"forbidden_sensor_modules": [
			"raw_gps",
			"raw_point_cloud"
		]
	},
	"vehicle_state": {
		"speed_kmh": 87.5,
		"acceleration_x": -8.2,
		"yaw_rate": 0.02,
		"gear": "D",
		"odometer_km": 25461.3
	},
	"files": [{
		"file_path": "/opt/data/20260705_103000_103100.bag",
		"file_size": 820000000,
		"file_type": "rosbag",
		"sensor_modules": ["chassis", "planning", "camera_front"],
		"start_time": 1783223978000,
		"end_time": 1783224038000,
		"topics": ["/vehicle/chassis", "/planning/control"],
		"checksum": "md5:abc123"
	}]
}
}

```

**新格式：原body内容不变，增加message\_id，转换成二进制存入**byteData

**Topic:** UC/ADCU/${clientId}/TRIGGER/EVENT

**QoS:1**

```json
{
  "protocol_version": "2.0",
  "vin": "LSVAU2180N2123456",
  "event_id": 1,
  "service_id": 55,
  "service_function": 0,
  "timestamp_ms": 1783224010000,
  "data_type": 0,
  "byteData": "{\"event_id\":\"evt-20260705-103008-LSVAU2180N2123456\",\"trigger_id\":\"hard_brake_001\",\"trigger_time\":1783224008123,\"config_id\":\"cfg_prod\",\"config_version\":6,\"priority\":\"high\",\"scene_desc\":\"Emergency braking, decel -8.2m/s2\",\"vehicle_state\":{\"speed_kmh\":87.5,\"acceleration_x\":-8.2,\"yaw_rate\":0.02,\"gear\":\"D\",\"odometer_km\":25461.3},\"files\":[{\"file_path\":\"/opt/data/20260705_103000_103100.bag\",\"file_size\":820000000,\"file_type\":\"rosbag\",\"sensor_modules\":[\"chassis\",\"planning\",\"camera_front\"],\"start_time\":1783223978000,\"end_time\":1783224038000,\"topics\":[\"/vehicle/chassis\",\"/planning/control\"],\"checksum\":\"md5:abc123\"}]}"
}
```

**adcu-worker ->** **数据平台，kafka,JSON字符串**

**Topic****：adc-data-collection-event-topic-test02；adc-data-collection-event-topic-online01**

**合规：adc-data-collection-event-comp-topic-online01**

```json
{
  // 消息唯一ID
  "id": 583042872117680,
  // VIN
  "vin": "HLC3J2VF0TA604550",
  // 服务ID
  "serviceID": 55,
  // mqtt pyload 数据
  "jsonData": {
    // 协议版本
    "protocolVersion": "2.0",
    // VIN
    "vin": "HLC3J2VF0TA604550",
    // 事件ID
    "eventId": 0,
    // 服务ID
    "serviceId": 55,
    // 服务子类型
    "serviceFunction": 1,
    // 数据采集时间
    "timestampMs": 1783493424550
    "dataType": 0,
    // 数据
    "serviceData": {
      "jsonData": "{
        "event_id": "evt-20260705-103008-LSVAU2180N2123456",
        "trigger_id": "hard_brake_001",
        "trigger_time": 1783224008123,
        "config_id": "cfg_prod",
        "config_version": 6,
        "priority": "high",
        "scene_desc": "Emergency braking, decel -8.2m/s2",
        "vehicle_state": {
          "speed_kmh": 87.5,
          "acceleration_x": -8.2,
          "yaw_rate": 0.02,
          "gear": "D",
          "odometer_km": 25461.3
        },
        "files": [
          {
            "file_path": "/opt/data/20260705_103000_103100.bag",
            "file_size": 820000000,
            "file_type": "rosbag",
            "sensor_modules": ["chassis", "planning", "camera_front"],
            "start_time": 1783223978000,
            "end_time": 1783224038000,
            "topics": ["/vehicle/chassis", "/planning/control"],
            "checksum": "md5:abc123"
          }
        ]
      }"
    }
  },
  // 数据上报时间
  "reportedTime": "2026-07-08 15:23:56",
  // 接收时间
  "receiveTime": "2026-07-08 15:23:56",
  "traceId": "链路上下文ID"
}
```

#### 6.4.1 事件文件更新 `trigger.event.update`

**Topic**：`adc/{product_key}/{device_name}/trigger/event/update`**方向**：车 -> 云   **QoS**：1

该协议用于在原有 `event/report` 事件上更新未终态文件的信息和状态。典型场景是首报中大部分小文件已经 `ready`，少量大文件仍为 `preparing`；这些大文件准备完成、缺失或失败时，通过本协议回写云端。`files` 支持批量上报，车端应尽量合并相近时间完成的文件，减少交互次数。云端按 `event_id + file_path` 幂等更新，不重复创建事件、PingCode 或上传任务。

```json
{
  "header": {
    "message_id": "msg-event-update-0001",
    "timestamp": 1783224100000,
    "version": "2.0",
    "type": "trigger.event.update",
    "qos": 1,
    "ttl": 604800,
    "trace_id": "evt-20260705-103008-LSVAU2180N2123456"
  },
  "body": {
    "event_id": "evt-20260705-103008-LSVAU2180N2123456",
    "vehicle_id": "E2521_2287",
    "files": [
      {
        "file_path": "/opt/data/20260705_103000_103100.bag.zst",
        "source_file_path": "/opt/data/20260705_103000_103100.bag",
        "file_size": 268000000,
        "file_type": "rosbag",
        "status": "ready",
        "error_message": ""
      }
    ]
  }
}


```

`status` 枚举：`preparing`、`ready`、`missing`、`failed`。其中 `ready` 表示可授权上传；`missing` 和 `failed` 表示文件已进入终态但不上传。云端仅当事件下所有文件都处于终态集合 `ready/missing/failed` 后，才进入上传决策与 STS 授权链路。

**新格式：原body内容不变，增加message\_id，转换成二进制存入**byteData

**Topic:** UC/ADCU/${clientId}/TRIGGER/EVENT

**QoS:1**

```json
{
  "protocol_version": "2.0",
  "vin": "LSVAU2180N2123456",
  "event_id": 1,
  "service_id": 55,
  "service_function": 2,
  "timestamp_ms": 1783224100000,
  "data_type": 0,
  "byteData": "{\"event_id\":\"evt-20260705-103008-LSVAU2180N2123456\",\"vehicle_id\":\"E2521_2287\",\"files\":[{\"file_path\":\"/opt/data/20260705_103000_103100.bag.zst\",\"source_file_path\":\"/opt/data/20260705_103000_103100.bag\",\"file_size\":268000000,\"file_type\":\"rosbag\",\"status\":\"ready\",\"error_message\":\"\"}]}"
}

```

**adcu-worker ->** **数据平台，kafka,JSON字符串**

**Topic**\*\*：adc-data-collection-event-topic-test02；adc-data-collection-event-topic-online01\*\*

```json
{
  "id": 583042872117681,
  "vin": "HLC3J2VF0TA604550",
  "serviceID": 55,
  "jsonData": {
    "protocolVersion": "2.0",
    "vin": "HLC3J2VF0TA604550",
    "eventId": 0,
    "serviceId": 55,
    "serviceFunction": 2,
    "timestampMs": 1783224100000,
    "dataType": 0,
    "serviceData": {
      "jsonData": "{\"event_id\":\"evt-20260705-103008-LSVAU2180N2123456\",\"vehicle_id\":\"E2521_2287\",\"files\":[{\"file_path\":\"/opt/data/20260705_103000_103100.bag.zst\",\"source_file_path\":\"/opt/data/20260705_103000_103100.bag\",\"file_size\":268000000,\"file_type\":\"rosbag\",\"status\":\"ready\"}]}"
    }
  },
  "reportedTime": "2026-07-08 15:25:00",
  "receiveTime": "2026-07-08 15:25:00",
  "traceId": "evt-20260705-103008-LSVAU2180N2123456"
}

```

### 6.5 事件接收 ACK `trigger.event.ack`

**Topic**：`adc/{product_key}/{device_name}/trigger/event/ack`**方向**：云 -> 车   **QoS**：0 或 1

```json
{
  "header": {
    "message_id": "msg-event-ack-0001",
    "timestamp": 1783224011000,
    "version": "2.0",
    "type": "trigger.event.ack",
    "qos": 1,
    "ttl": 86400,
    "trace_id": "evt-20260705-103008-LSVAU2180N2123456"
  },
  "body": {
    "event_id": "evt-20260705-103008-LSVAU2180N2123456",
    "status": "accepted",
    "upload_task_id": "",
    "pingcode_issue_id": "PC-12345",
    "error_reason": ""
  }
}

```

`status` 枚举：`accepted`、`duplicated`、`rejected_schema`、`rejected_expired`、`rejected_auth`。

**新格式：原body内容不变，增加message\_id，转换成二进制存入**byteData

**Topic:** UC/ADCU/${clientId}/TRIGGER/EVENT 

**QoS:1**

```json
{
  "protocol_version": "2.0",
  "vin": "LSVAU2180N2123456",
  "event_id": 100001,
  "service_id": 5,
  "service_function": 1,
  "timestamp_ms": 1783224011000,
  "data_type": 0,
  "byteData": "{\"event_id\":\"evt-20260705-103008-LSVAU2180N2123456\",\"status\":\"accepted\",\"upload_task_id\":\"\",\"pingcode_issue_id\":\"PC-12345\",\"error_reason\":\"\"}"
}
```

**数据平台 ->** **adcu-worker**

**Topic: adc-data-collection-event-topic-test；adc-data-collection-event-topic-prod**

```json
{
  // 目标车辆
  "vin": "LSVAU2180N2123456",
  // 事件ID
  "eventId": 100001,
  // 业务ID
  "serviceId": 5,
  // 业务子功能
  "subFunc":1,
  // 消息发送时间
  "timestamp": 1783224000000,
  // 数据来源
  "source": "IOV_PLATFORM",
  // 上下文ID
  "tid": "evt-20260705-103008-LSVAU2180N2123456",
  // 业务消息体
  "body": "{
    "event_id": "evt-20260705-103008-LSVAU2180N2123456",
    "status": "accepted",
    "upload_task_id": "",
    "pingcode_issue_id": "PC-12345",
    "error_reason": ""
  }"
}
```

### 6.6 上传授权 `trigger.upload.auth`

**Topic**：`adc/{product_key}/{device_name}/trigger/upload/auth`**方向**：云 -> 车   **QoS**：1

```json
{
  "header": {
    "message_id": "msg-upload-auth-0001",
    "timestamp": 1783224015000,
    "version": "2.0",
    "type": "trigger.upload.auth",
    "qos": 1,
    "ttl": 7200,
    "trace_id": "evt-20260705-103008-LSVAU2180N2123456"
  },
  "body": {
    "task_id": "task-20260705-0001",
    "event_id": "evt-20260705-103008-LSVAU2180N2123456",
    "sts_credentials": {
      "access_key_id": "STS.xxxxxx",
      "secret_access_key": "******",
      "session_token": "******",
      "expiration": 1783231215000
    },
    "bucket": "trigger-data",
    "region": "cn-north-1",
    "endpoint": "https://oss-cn-north-1.example.com",
    "upload_prefix": "trigger-data/L4/LSVAU2180N2123456/events/evt-20260705-103008-LSVAU2180N2123456/",
    "files": [
      {
        "file_path": "/opt/data/20260705_103000_103100.bag",
        "oss_object": "20260705_103000_103100.bag",
        "priority": 1,
        "max_retries": 3
      }
    ],
    "upload_strategy": {
      "max_concurrent": 1,
      "rate_limit_kbps": 2048,
      "part_size_mb": 8,
      "allow_cellular": true
    }
  }
}

```

**新格式：原body内容不变，增加message\_id，转换成二进制存入**byteData

**Topic:** UC/ADCU/${clientId}/TRIGGER/UPLOAD 

**QoS:1**

```json
{
  "protocol_version": "2.0",
  "vin": "LSVAU2180N2123456",
  "event_id": 100001,
  "service_id": 6,
  "service_function": 0,
  "timestamp_ms": 1783224015000,
  "data_type": 0,
  "byteData": "{\"task_id\":\"task-20260705-0001\",\"event_id\":\"evt-20260705-103008-LSVAU2180N2123456\",\"sts_credentials\":{\"access_key_id\":\"STS.xxxxxx\",\"secret_access_key\":\"******\",\"session_token\":\"******\",\"expiration\":1783231215000},\"bucket\":\"trigger-data\",\"region\":\"cn-north-1\",\"endpoint\":\"https://oss-cn-north-1.example.com\",\"upload_prefix\":\"trigger-data/L4/LSVAU2180N2123456/events/evt-20260705-103008-LSVAU2180N2123456/\",\"files\":[{\"file_path\":\"/opt/data/20260705_103000_103100.bag\",\"oss_object\":\"20260705_103000_103100.bag\",\"priority\":1,\"max_retries\":3}],\"upload_strategy\":{\"max_concurrent\":1,\"rate_limit_kbps\":2048,\"part_size_mb\":8,\"allow_cellular\":true}}"
}
```

**数据平台 ->** **adcu-worker**

**Topic: adc-data-collection-upload-topic-test；adc-data-collection-upload-topic-prod**

```json
{
  // 目标车辆
  "vin": "LSVAU2180N2123456",
  // 事件ID
  "eventId": 100001,
  // 业务ID
  "serviceId": 4,
  // 业务子功能
  "subFunc": 0,
  // 消息发送时间
  "timestamp": 1783224000000,
  // 数据来源
  "source": "IOV_PLATFORM",
  // 上下文ID
  "tid": "evt-20260705-103008-LSVAU2180N2123456",
  // 业务消息体
  "body": "{
    "task_id": "task-20260705-0001",
    "event_id": "evt-20260705-103008-LSVAU2180N2123456",
    "sts_credentials": {
      "access_key_id": "STS.xxxxxx",
      "secret_access_key": "******",
      "session_token": "******",
      "expiration": 1783231215000
    },
    "bucket": "trigger-data",
    "region": "cn-north-1",
    "endpoint": "https://oss-cn-north-1.example.com",
    "upload_prefix": "trigger-data/L4/LSVAU2180N2123456/events/evt-20260705-103008-LSVAU2180N2123456/",
    "files": [
      {
        "file_path": "/opt/data/20260705_103000_103100.bag",
        "oss_object": "20260705_103000_103100.bag",
        "priority": 1,
        "max_retries": 3
      }
    ],
    "upload_strategy": {
      "max_concurrent": 1,
      "rate_limit_kbps": 2048,
      "part_size_mb": 8,
      "allow_cellular": true
    }
  }"
}
```

### 6.7 上传授权 ACK `trigger.upload.auth_ack`

**Topic**：`adc/{product_key}/{device_name}/trigger/upload/auth_ack`**方向**：车 -> 云   **QoS**：1

```json
{
  "header": {
    "message_id": "msg-upload-auth-ack-0001",
    "timestamp": 1783224018000,
    "version": "2.0",
    "type": "trigger.upload.auth_ack",
    "qos": 1,
    "ttl": 7200,
    "trace_id": "evt-20260705-103008-LSVAU2180N2123456"
  },
  "body": {
    "task_id": "task-20260705-0001",
    "event_id": "evt-20260705-103008-LSVAU2180N2123456",
    "status": "accepted",
    "error_reason": ""
  }
}

```

**新格式：原body内容不变，增加message\_id，转换成二进制存入**byteData

**Topic:** UC/ADCU/${clientId}/TRIGGER/UPLOAD 

**QoS:1**

```json
{
  "protocol_version": "2.0",
  "vin": "LSVAU2180N2123456",
  "event_id": 1,
  "service_id": 56,
  "service_function": 1,
  "timestamp_ms": 1783224018000,
  "data_type": 0,
  "byteData": "{\"task_id\":\"task-20260705-0001\",\"event_id\":\"evt-20260705-103008-LSVAU2180N2123456\",\"status\":\"accepted\",\"error_reason\":\"\"}"
}
```

**adcu-worker ->** **数据平台 ,kafka,JOSN字符串**

**Topic：****adc-data-collection-upload-topic-test02；adc-data-collection-upload-topic-online01**

```json
{
  // 消息唯一ID
  "id": 583042872117680,
  // VIN
  "vin": "HLC3J2VF0TA604550",
  // 服务ID
  "serviceID": 56,
  // mqtt pyload 数据
  "jsonData": {
    // 协议版本
    "protocolVersion": "2.0",
    // VIN
    "vin": "HLC3J2VF0TA604550",
    // 事件ID
    "eventId": 0,
    // 服务ID
    "serviceId": 56,
    // 服务子类型
    "serviceFunction": 1,
    // 数据采集时间
    "timestampMs": 1783493424550
    "dataType": 0,
    // 数据
    "serviceData": {
      "jsonData": "{
        "task_id": "task-20260705-0001",
        "event_id": "evt-20260705-103008-LSVAU2180N2123456",
        "status": "accepted",
        "error_reason": ""
      }"
    }
  },
  // 数据上报时间
  "reportedTime": "2026-07-08 15:23:56",
  // 接收时间
  "receiveTime": "2026-07-08 15:23:56",
  "traceId": "链路上下文ID"
}
```

### 6.8 单文件上传完成 `trigger.upload.status.single`

**Topic**：`adc/{product_key}/{device_name}/trigger/upload/status/single`**方向**：车 -> 云   **QoS**：1

```json
{
  "header": {
    "message_id": "msg-upload-single-0001",
    "timestamp": 1783224200000,
    "version": "2.0",
    "type": "trigger.upload.status.single",
    "qos": 1,
    "ttl": 604800,
    "trace_id": "evt-20260705-103008-LSVAU2180N2123456"
  },
  "body": {
    "task_id": "task-20260705-0001",
    "event_id": "evt-20260705-103008-LSVAU2180N2123456",
    "file_path": "/opt/data/20260705_103000_103100.bag",
    "oss_key": "trigger-data/L4/LSVAU2180N2123456/events/evt-20260705-103008-LSVAU2180N2123456/20260705_103000_103100.bag",
    "oss_bucket": "adc-data-back-test"
    "etag": "d41d8cd98f00b204e9800998ecf8427e",
    "file_size": 820000000,
    "checksum": "md5:abc123",
    "status": "success",
    "completed_time": 1783224200000,
    "error_message": ""
  }
}

```

**新格式：原body内容不变，增加message\_id，转换成二进制存入**byteData

**Topic:** UC/ADCU/${clientId}/TRIGGER/UPLOAD 

**QoS:1**

```json
{
  "protocol_version": "2.0",
  "vin": "LSVAU2180N2123456",
  "event_id": 1,
  "service_id": 56,
  "service_function": 2,
  "timestamp_ms": 1783224200000,
  "data_type": 0,
  "byteData": "{\"task_id\":\"task-20260705-0001\",\"event_id\":\"evt-20260705-103008-LSVAU2180N2123456\",\"file_path\":\"/opt/data/20260705_103000_103100.bag\",\"oss_key\":\"trigger-data/L4/LSVAU2180N2123456/events/evt-20260705-103008-LSVAU2180N2123456/20260705_103000_103100.bag\",\"etag\":\"d41d8cd98f00b204e9800998ecf8427e\",\"file_size\":820000000,\"checksum\":\"md5:abc123\",\"status\":\"success\",\"completed_time\":1783224200000,\"error_message\":\"\"}"
}
```

**adcu-worker ->** **数据平台，kafka,JSON字符串**

**Topic:****adc-data-collection-upload-topic-test02；adc-data-collection-upload-topic-online01**

```json
{
  // 消息唯一ID
  "id": 583042872117680,
  // VIN
  "vin": "HLC3J2VF0TA604550",
  // 服务ID
  "serviceID": 56,
  // mqtt pyload 数据
  "jsonData": {
    // 协议版本
    "protocolVersion": "2.0",
    // VIN
    "vin": "HLC3J2VF0TA604550",
    // 事件ID
    "eventId": 0,
    // 服务ID
    "serviceId": 56,
    // 服务子类型
    "serviceFunction": 2,
    // 数据采集时间
    "timestampMs": 1783493424550
    "dataType": 0,
    // 数据
    "serviceData": {
      "jsonData": "{
        "task_id": "task-20260705-0001",
        "event_id": "evt-20260705-103008-LSVAU2180N2123456",
        "file_path": "/opt/data/20260705_103000_103100.bag",
        "oss_key": "trigger-data/L4/LSVAU2180N2123456/events/evt-20260705-103008-LSVAU2180N2123456/20260705_103000_103100.bag",
        "etag": "d41d8cd98f00b204e9800998ecf8427e",
        "file_size": 820000000,
        "checksum": "md5:abc123",
        "status": "success",
        "completed_time": 1783224200000,
        "error_message": ""
      }"
    }
  },
  // 数据上报时间
  "reportedTime": "2026-07-08 15:23:56",
  // 接收时间
  "receiveTime": "2026-07-08 15:23:56",
  "traceId": "链路上下文ID"
}
```

### 6.9 全量上传完成 `trigger.upload.status.all`

**Topic**：`adc/{product_key}/{device_name}/trigger/upload/status/all`**方向**：车 -> 云   **QoS**：1

```json
{
  "header": {
    "message_id": "msg-upload-all-0001",
    "timestamp": 1783224210000,
    "version": "2.0",
    "type": "trigger.upload.status.all",
    "qos": 1,
    "ttl": 604800,
    "trace_id": "evt-20260705-103008-LSVAU2180N2123456"
  },
  "body": {
    "task_id": "task-20260705-0001",
    "event_id": "evt-20260705-103008-LSVAU2180N2123456",
    "status": "completed",
    "all_uploaded": true,
    "success_files": [
      "/opt/data/20260705_103000_103100.bag"
    ],

    "failed_files": [ ]

  }
}

```

**新格式：原body内容不变，增加message\_id，转换成二进制存入**byteData

**Topic:** UC/ADCU/${clientId}/TRIGGER/UPLOAD 

**QoS:1**

```json
{
  "protocol_version": "2.0",
  "vin": "LSVAU2180N2123456",
  "event_id": 1,
  "service_id": 56,
  "service_function": 3,
  "timestamp_ms": 1783224210000,
  "data_type": 0,
  "byteData": "{\"task_id\":\"task-20260705-0001\",\"event_id\":\"evt-20260705-103008-LSVAU2180N2123456\",\"status\":\"completed\",\"all_uploaded\":true,\"success_files\":[\"/opt/data/20260705_103000_103100.bag\"],\"failed_files\":[]}"
}
```

**adcu-worker ->** **数据平台，kafka，JSON字符串**

**Topic:****adc-data-collection-upload-topic-test02；adc-data-collection-upload-topic-online01**

```json
{
  // 消息唯一ID
  "id": 583042872117680,
  // VIN
  "vin": "HLC3J2VF0TA604550",
  // 服务ID
  "serviceID": 56,
  // mqtt pyload 数据
  "jsonData": {
    // 协议版本
    "protocolVersion": "2.0",
    // VIN
    "vin": "HLC3J2VF0TA604550",
    // 事件ID
    "eventId": 0,
    // 服务ID
    "serviceId": 56,
    // 服务子类型
    "serviceFunction": 3,
    // 数据采集时间
    "timestampMs": 1783493424550
    "dataType": 0,
    // 数据
    "serviceData": {
      "jsonData": "{
        "task_id": "task-20260705-0001",
        "event_id": "evt-20260705-103008-LSVAU2180N2123456",
        "status": "completed",
        "all_uploaded": true,
        "success_files": [
          "/opt/data/20260705_103000_103100.bag"
        ],

        "failed_files": [ ]

      }"
    }
  },
  // 数据上报时间
  "reportedTime": "2026-07-08 15:23:56",
  // 接收时间
  "receiveTime": "2026-07-08 15:23:56",
  "traceId": "链路上下文ID"
}
```

### 6.10 Token 刷新

车端请求：

**Topic**：`adc/{product_key}/{device_name}/trigger/token/refresh_request`

```json
{
  "header": {
    "message_id": "msg-token-refresh-req-0001",
    "timestamp": 1783227600000,
    "version": "2.0",
    "type": "trigger.token.refresh_request",
    "qos": 1,
    "ttl": 3600,
    "trace_id": "evt-20260705-103008-LSVAU2180N2123456"
  },
  "body": {
    "task_id": "task-20260705-0001",
    "event_id": "evt-20260705-103008-LSVAU2180N2123456",
    "reason": "token_expiring"
  }
}

```

**新格式：原body内容不变，增加message\_id，转换成二进制存入**byteData

**Topic:** UC/ADCU/${clientId}/TRIGGER/UPLOAD 

**QoS:1**

```json
{
  "protocol_version": "2.0",
  "vin": "LSVAU2180N2123456",
  "event_id": 1,
  "service_id": 56,
  "service_function": 4,
  "timestamp_ms": 1783227600000,
  "data_type": 0,
  "byteData": "{\"task_id\":\"task-20260705-0001\",\"event_id\":\"evt-20260705-103008-LSVAU2180N2123456\",\"reason\":\"token_expiring\"}"
}
```

**adcu-worker ->** **数据平台,kafka**

**Topic:****adc-data-collection-upload-topic-test02；adc-data-collection-upload-topic-online01**

```json
{
  // 消息唯一ID
  "id": 583042872117680,
  // VIN
  "vin": "HLC3J2VF0TA604550",
  // 服务ID
  "serviceID": 56,
  // mqtt pyload 数据
  "jsonData": {
    // 协议版本
    "protocolVersion": "2.0",
    // VIN
    "vin": "HLC3J2VF0TA604550",
    // 事件ID
    "eventId": 0,
    // 服务ID
    "serviceId": 56,
    // 服务子类型
    "serviceFunction": 4,
    // 数据采集时间
    "timestampMs": 1783493424550
    "dataType": 0,
    // 数据
    "serviceData": {
      "jsonData": "{
        "task_id": "task-20260705-0001",
        "event_id": "evt-20260705-103008-LSVAU2180N2123456",
        "reason": "token_expiring"
      }"
    }
  },
  // 数据上报时间
  "reportedTime": "2026-07-08 15:23:56",
  // 接收时间
  "receiveTime": "2026-07-08 15:23:56",
  "traceId": "链路上下文ID"
}
```

云端下发：

**Topic**：`adc/{product_key}/{device_name}/trigger/token/refresh`

```json
{
  "header": {
    "message_id": "msg-token-refresh-0001",
    "timestamp": 1783227601000,
    "version": "2.0",
    "type": "trigger.token.refresh",
    "qos": 1,
    "ttl": 7200,
    "trace_id": "evt-20260705-103008-LSVAU2180N2123456"
  },
  "body": {
    "task_id": "task-20260705-0001",
    "sts_credentials": {
      "access_key_id": "STS.yyyyyy",
      "secret_access_key": "******",
      "session_token": "******",
      "expiration": 1783234800000
    }
  }
}

```

**新格式：原body内容不变，增加message\_id，转换成二进制存入**byteData

**Topic:** UC/ADCU/${clientId}/TRIGGER/UPLOAD 

**QoS:1**

```json
{
  "protocol_version": "2.0",
  "vin": "LSVAU2180N2123456",
  "event_id": 100001,
  "service_id": 6,
  "service_function":5,
  "timestamp_ms": 1783227601000,
  "data_type": 0,
  "byteData": "{\"task_id\":\"task-20260705-0001\",\"sts_credentials\":{\"access_key_id\":\"STS.yyyyyy\",\"secret_access_key\":\"******\",\"session_token\":\"******\",\"expiration\":1783234800000}}"
}
```

**数据平台** **\->  adcu-worker** 

**Topic: adc-data-collection-upload-topic-test；adc-data-collection-upload-topic-prod**

```json
{
  // 目标车辆
  "vin": "LSVAU2180N2123456",
  // 事件ID
  "eventId": 100001,
  // 业务ID
  "serviceId": 6,
  // 业务子功能
  "subFunc": 5,
  // 消息发送时间
  "timestamp": 1783224000000,
  // 数据来源
  "source": "IOV_PLATFORM",
  // 上下文ID
  "tid": "evt-20260705-103008-LSVAU2180N2123456",
  // 业务消息体
  "body": "{\"task_id\":\"task-20260705-0001\",\"sts_credentials\":{\"access_key_id\":\"STS.yyyyyy\",\"secret_access_key\":\"******\",\"session_token\":\"******\",\"expiration\":1783234800000}}"
}
```

### 6.11 心跳 `trigger.heartbeat`

**Topic**：`adc/{product_key}/{device_name}/trigger/heartbeat`**方向**：车 -> 云   **QoS**：0

```json
{
  "header": {
    "message_id": "msg-heartbeat-0001",
    "timestamp": 1783227600000,
    "version": "2.0",
    "type": "trigger.heartbeat",
    "qos": 0,
    "ttl": 120,
    "trace_id": ""
  },
  "body": {
    "active_config_id": "cfg_prod",
    "active_config_version": 6,
    "engine_version": "trigger-engine-1.4.0",
    "upload_tasks": ["task-20260705-0001"],
    "mqtt_connected": true,
    "disk_usage_percent": 67.2
  }
}

```
---

**新格式：原body内容不变，增加message\_id，转换成二进制存入**byteData

**Topic:** UC/ADCU/${clientId}/TRIGGER/HEARTBEAT

**QoS:0**

```json
{
  "protocol_version": "2.0",
  "vin": "LSVAU2180N2123456",
  "event_id": 0,
  "service_id": 57,
  "service_function": 0,
  "timestamp_ms": 1783227600000,
  "data_type": 0,
  "byteData": "{\"active_config_id\":\"cfg_prod\",\"active_config_version\":6,\"engine_version\":\"trigger-engine-1.4.0\",\"upload_tasks\":[\"task-20260705-0001\"],\"mqtt_connected\":true,\"disk_usage_percent\":67.2}"
}
```

**adcu-worker ->** **数据平台**

**topic:adc-data-collection-heartbeat-topic-test02；adc-data-collection-heartbeat-topic-online01**

```json
{
  // 消息唯一ID
  "id": 583042872117680,
  // VIN
  "vin": "HLC3J2VF0TA604550",
  // 服务ID
  "serviceID": 57,
  // mqtt pyload 数据
  "jsonData": {
    // 协议版本
    "protocolVersion": "2.0",
    // VIN
    "vin": "HLC3J2VF0TA604550",
    // 事件ID
    "eventId": 0,
    // 服务ID
    "serviceId": 57,
    // 服务子类型
    "serviceFunction": 0,
    // 数据采集时间
    "timestampMs": 1783493424550
    "dataType": 0,
    // 数据
    "serviceData": {
      "jsonData": "{\"active_config_id\":\"cfg_prod\",\"active_config_version\":6,\"engine_version\":\"trigger-engine-1.4.0\",\"upload_tasks\":[\"task-20260705-0001\"],\"mqtt_connected\":true,\"disk_usage_percent\":67.2}"
    }
  },
  // 数据上报时间
  "reportedTime": "2026-07-08 15:23:56",
  // 接收时间
  "receiveTime": "2026-07-08 15:23:56",
  "traceId": "链路上下文ID"
}
```

### 6.12：主动获取待上传文件列表

上传模块重启、进程异常恢复或本地任务缓存失效时，车端可主动向云端请求当前车辆仍需上传的任务和文件列表。云端按车辆维度查询状态为未上传完成的上传任务，过滤已完成文件后返回待上传文件清单。

#### 6.12.1 待上传文件列表请求 `trigger.upload.files`

**方向**：车 -> 云

```json
{
  "header": {
    "message_id": "msg-upload-files-req-0001",
    "timestamp": 1783227800000,
    "version": "2.0",
    "type": "trigger.upload.files",
    "qos": 1,
    "ttl": 300,
    "trace_id": "upload-files-req-20260705-0001"
  },
  "body": {
    "task_ids": ["task-20260705-0001"], // 默认传空数组，代表获取所有未完成的task
    "max_tasks": 20,
    "reason": "upload_agent_restart"
  }
}

```

**新格式：将原始 JSON 消息整体转换成二进制存入**byteData

**Topic:** UC/ADCU/${clientId}/TRIGGER/UPLOAD

**QoS:1**

```json
{
  "protocol_version": "2.0",
  "vin": "LSVAU2180N2123456",
  "event_id": 0,
  "service_id": 56,
  "service_function": 6,
  "timestamp_ms": 1783227800000,
  "data_type": 0,
  "byteData": "{\"header\":{\"message_id\":\"msg-upload-files-req-0001\",\"timestamp\":1783227800000,\"version\":\"2.0\",\"type\":\"trigger.upload.files\",\"qos\":1,\"ttl\":300,\"trace_id\":\"upload-files-req-20260705-0001\"},\"body\":{\"task_ids\":[\"task-20260705-0001\"],\"include_failed_retryable\":true,\"max_tasks\":20,\"reason\":\"upload_agent_restart\"}}"
}

```

**adcu-worker ->** **数据平台，kafka，JSON字符串**

\*\*Topic:\*\***adc-data-collection-upload-topic-test02；adc-data-collection-upload-topic-online01**

```json
{
  // 消息唯一ID
  "id": 583042872117681,
  // VIN
  "vin": "HLC3J2VF0TA604550",
  // 服务ID
  "serviceID": 56,
  // mqtt pyload 数据
  "jsonData": {
    // 协议版本
    "protocolVersion": "2.0",
    // VIN
    "vin": "HLC3J2VF0TA604550",
    // 事件ID
    "eventId": 0,
    // 服务ID
    "serviceId": 56,
    // 服务子类型
    "serviceFunction": 6,
    // 数据采集时间
    "timestampMs": 1783227800000,
    "dataType": 0,
    // 数据
    "serviceData": {
      "jsonData": "{\"task_ids\":[\"task-20260705-0001\"],\"max_tasks\":20,\"reason\":\"upload_agent_restart\"}"
    }
  }
}

```

#### 6.12.2 待上传文件列表响应 `trigger.upload.files.response`

**方向**：云 -> 车

云端返回值为数组。数组中每个元素表示一个待恢复上传的事件和任务，复用上传授权结构中的任务、STS、对象存储和文件清单字段；车端收到后按 `task_id + file_path` 与本地进度合并，已完成文件不重复上传。

```json
{
  "header": {
    "message_id": "msg-upload-files-resp-0001",
    "timestamp": 1783227801000,
    "version": "2.0",
    "type": "trigger.upload.files.response",
    "qos": 1,
    "ttl": 7200,
    "trace_id": "upload-files-req-20260705-0001"
  },
  "body": [
    {
      "event": {
        "event_id": "evt-20260705-103008-LSVAU2180N2123456",
        "trigger_id": "trg_emergency_brake_001",
        "trigger_name": "emergency_brake",
        "trigger_time": 1783224000000,
        "priority": "high",
        "event_status": "uploading"
      },
      "task": {
        "task_id": "task-20260705-0001",
        "task_status": "uploading",
        "created_time": 1783224015000,
      },
      "sts_credentials": {
        "access_key_id": "STS.xxxxxx",
        "secret_access_key": "******",
        "session_token": "******",
        "expiration": 1783231215000
      },
      "bucket": "trigger-data",
      "region": "cn-north-1",
      "endpoint": "https://oss-cn-north-1.example.com",
      "upload_prefix": "trigger-data/L4/LSVAU2180N2123456/events/evt-20260705-103008-LSVAU2180N2123456/",
      "files": [
        {
          "file_path": "/opt/data/20260705_103000_103100.bag",
          "file_size": 820000000,
          "file_type": "rosbag",
          "priority": 1,
          "upload_status": "pending"
        }
      ],
      "upload_strategy": {
        "max_concurrent": 1,
        "rate_limit_kbps": 2048,
        "part_size_mb": 8,
        "allow_cellular": true
      }
    }
  ]
}

```

**新格式：将原始 JSON 消息整体转换成二进制存入**byteData

**Topic:** UC/ADCU/${clientId}/TRIGGER/UPLOAD

**QoS:1**

```json
{
  "protocol_version": "2.0",
  "vin": "LSVAU2180N2123456",
  "event_id": 0,
  "service_id": 6,
  "service_function": 7,
  "timestamp_ms": 1783227801000,
  "data_type": 0,
  "byteData": "{\"header\":{\"message_id\":\"msg-upload-files-resp-0001\",\"timestamp\":1783227801000,\"version\":\"2.0\",\"type\":\"trigger.upload.files.response\",\"qos\":1,\"ttl\":7200,\"trace_id\":\"upload-files-req-20260705-0001\"},\"body\":[{\"request_id\":\"upload-files-req-20260705-0001\",\"event\":{\"event_id\":\"evt-20260705-103008-LSVAU2180N2123456\",\"trigger_id\":\"trg_emergency_brake_001\",\"trigger_name\":\"emergency_brake\",\"trigger_time\":1783224000000,\"priority\":\"high\",\"event_status\":\"uploading\"},\"task\":{\"task_id\":\"task-20260705-0001\",\"task_status\":\"uploading\",\"created_time\":1783224015000,\"expires_at\":1783231215000,\"retry_count\":0},\"sts_credentials\":{\"access_key_id\":\"STS.xxxxxx\",\"secret_access_key\":\"******\",\"session_token\":\"******\",\"expiration\":1783231215000},\"bucket\":\"trigger-data\",\"region\":\"cn-north-1\",\"endpoint\":\"https://oss-cn-north-1.example.com\",\"upload_prefix\":\"trigger-data/L4/LSVAU2180N2123456/events/evt-20260705-103008-LSVAU2180N2123456/\",\"files\":[{\"file_path\":\"/opt/data/20260705_103000_103100.bag\",\"oss_object\":\"20260705_103000_103100.bag\",\"oss_key\":\"trigger-data/L4/LSVAU2180N2123456/events/evt-20260705-103008-LSVAU2180N2123456/20260705_103000_103100.bag\",\"file_size\":820000000,\"file_type\":\"rosbag\",\"checksum\":\"md5:abc123\",\"priority\":1,\"max_retries\":3,\"upload_status\":\"pending\"}],\"upload_strategy\":{\"max_concurrent\":1,\"rate_limit_kbps\":2048,\"part_size_mb\":8,\"allow_cellular\":true}}]}"
}

```

**数据平台 ->** **adcu-worker，只发送body**

**Topic: adc-data-collection-upload-topic-test；adc-data-collection-upload-topic-prod**

```json
{
  // 目标车辆
  "vin": "LSVAU2180N2123456",
  // 事件ID
  "eventId": 0,
  // 业务ID
  "serviceId": 6,
  // 业务子功能
  "subFunc": 7,
  // 消息发送时间
  "timestamp": 1783227801000,
  // 数据来源
  "source": "IOV_PLATFORM",
  // 上下文ID
  "tid": "upload-files-req-20260705-0001",
  // 业务消息体
  "body": "[\"event\":{\"event_id\":\"evt-20260705-103008-LSVAU2180N2123456\",\"trigger_id\":\"trg_emergency_brake_001\",\"trigger_name\":\"emergency_brake\",\"trigger_time\":1783224000000,\"priority\":\"high\",\"event_status\":\"uploading\"},\"task\":{\"task_id\":\"task-20260705-0001\",\"task_status\":\"uploading\",\"created_time\":1783224015000,\"expires_at\":1783231215000,\"retry_count\":0},\"sts_credentials\":{\"access_key_id\":\"STS.xxxxxx\",\"secret_access_key\":\"******\",\"session_token\":\"******\",\"expiration\":1783231215000},\"bucket\":\"trigger-data\",\"region\":\"cn-north-1\",\"endpoint\":\"https://oss-cn-north-1.example.com\",\"upload_prefix\":\"trigger-data/L4/LSVAU2180N2123456/events/evt-20260705-103008-LSVAU2180N2123456/\",\"files\":[{\"file_path\":\"/opt/data/20260705_103000_103100.bag\",\"oss_object\":\"20260705_103000_103100.bag\",\"oss_key\":\"trigger-data/L4/LSVAU2180N2123456/events/evt-20260705-103008-LSVAU2180N2123456/20260705_103000_103100.bag\",\"file_size\":820000000,\"file_type\":\"rosbag\",\"checksum\":\"md5:abc123\",\"priority\":1,\"max_retries\":3,\"upload_status\":\"pending\"}],\"upload_strategy\":{\"max_concurrent\":1,\"rate_limit_kbps\":2048,\"part_size_mb\":8,\"allow_cellular\":true}}]"
}

```

字段说明：

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `task_ids` | array | 否 | 扩展字段，不为空代表只拉取指定任务的文件列表 |
| `max_tasks` | integer | 否 | 本次最多返回任务数，避免一次响应过大。默认5条 |
| `reason` | string | 否 | 请求原因，如 `upload_agent_restart`、`cache_lost`、`manual_retry`。 |
| `event` | object | 是 | 事件摘要，包含事件 ID、Trigger 信息、触发时间、优先级和事件状态。 |
| `task` | object | 是 | 上传任务摘要，包含任务 ID、任务状态、创建时间、过期时间和重试次数。 |
| `sts_credentials` | object | 条件必填 | 存在待上传文件时返回，结构与 `trigger.upload.auth` 一致；如无待上传文件可不返回。 |
| `bucket` | string | 条件必填 | 对象存储 bucket，结构与上传授权一致。 |
| `region` | string | 条件必填 | 对象存储地域，结构与上传授权一致。 |
| `endpoint` | string | 条件必填 | 对象存储访问地址，结构与上传授权一致。 |
| `upload_prefix` | string | 条件必填 | 本任务允许上传的对象前缀，结构与上传授权一致。 |
| `files` | array | 是 | 待上传文件列表，仅返回未完成文件；空数组表示当前任务无需继续上传。 |
| `upload_strategy` | object | 否 | 上传策略，结构与 `trigger.upload.auth` 一致。 |

处理规则：

| 场景 | 处理 |
| --- | --- |
| 无待上传任务 | 云端返回空数组 `[]`。 |
| STS 即将过期或已过期 | 云端重新签发 STS 后返回，避免车端再发 Token 刷新请求。 |
| 文件已完成 | 不返回该文件；如车端重复上传完成通知，云端仍按 `task_id + file_path` 幂等处理。 |
| 任务已取消或合规策略变更禁止上传 | 不返回该任务，并在服务端记录恢复请求日志。 |

## 7. Trigger 配置 JSON 定义

### 7.1 配置 JSON Schema

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "title": "Trigger Configuration",
  "required": ["config_id", "version", "triggers"],
  "properties": {
    "config_id": {
      "type": "string",
      "description": "配置唯一标识"
    },
    "version": {
      "type": "integer",
      "minimum": 1
    },
    "description": {
      "type": "string"
    },
    "global_settings": {
      "type": "object",
      "properties": {
        "min_event_interval_sec": { "type": "number" },
        "default_pre_record_sec": { "type": "number" },
        "default_post_record_sec": { "type": "number" },
        "storage_max_mb": { "type": "integer" },
        "max_events_per_day": { "type": "integer" },
        "location_upload_policy": {
          "enum": ["off", "on", "follow_user_auth"]
        }
      }
    },
    "triggers": {
      "type": "array",
      "items": {
        "type": "object",
        "required": ["trigger_id", "type", "conditions", "data_collection"],
        "properties": {
          "trigger_id": { "type": "string" },
          "name": { "type": "string" },
          "description": { "type": "string" },
          "type": { "enum": ["event", "continuous", "periodic", "user_action"] },
          "conditions": { "$ref": "#/definitions/conditions" },
          "data_collection": { "$ref": "#/definitions/data_collection" },
          "upload_policy": { "$ref": "#/definitions/upload_policy" },
          "priority": {
            "enum": ["critical", "high", "medium", "low"],
            "default": "medium"
          },
          "enabled": {
            "type": "boolean",
            "default": true
          }
        }
      }
    }
  },
  "definitions": {
    "conditions": {
      "type": "object",
      "required": ["logic", "rules"],
      "properties": {
        "logic": { "enum": ["and", "or"] },
        "rules": {
          "type": "array",
          "items": {
            "type": "object",
            "required": ["signal", "operator", "value"],
            "properties": {
              "signal": { "type": "string" },
              "operator": {
                "enum": [">", "<", ">=", "<=", "==", "!=", "changed_to", "in_range"]
              },
              "value": {},
              "duration_ms": { "type": "integer" }
            }
          }
        }
      }
    },
    "data_collection": {
      "type": "object",
      "properties": {
        "pre_record_sec": { "type": "number" },
        "post_record_sec": { "type": "number" },
        "sensor_modules": {
          "type": "array",
          "items": { "type": "string" }
        },
        "topics": {
          "type": "array",
          "items": { "type": "string" }
        },
        "file_format": {
          "type": "string",
          "default": "bag"
        },
        "max_file_size_mb": { "type": "integer" },
        "compression": {
          "enum": ["none", "zstd", "snappy"]
        }
      }
    },
    "upload_policy": {
      "type": "object",
      "properties": {
        "upload_mode": {
          "enum": ["ask_cloud", "auto", "none"]
        },
        "allow_cellular": { "type": "boolean" },
        "rate_limit_kbps": { "type": "integer" },
        "forbidden_sensor_modules": {
          "type": "array",
          "items": { "type": "string" }
        }
      }
    }
  }
}

```

### 7.2 字段说明

#### 7.2.1 顶层字段

| 字段 | 类型 | 是否必填 | 说明 |
| --- | --- | --- | --- |
| `config_id` | string | 是 | Trigger 配置唯一标识，用于区分不同配置集合，如量产配置、测试配置或灰度配置。 |
| `version` | integer | 是 | 配置版本号，同一 `config_id` 下单调递增；车端 ACK 和版本对账均以该字段为准。 |
| `description` | string | 否 | 配置说明，用于描述配置适用范围、发布背景或变更摘要。 |
| `global_settings` | object | 否 | 全局默认参数，对所有 Trigger 生效；单个 Trigger 内配置可覆盖默认值。 |
| `triggers` | array | 是 | Trigger 规则列表，版本快照中需内嵌完整 Trigger 定义，保证车端可自包含加载。 |

#### 7.2.2 `global_settings` 字段

| 字段 | 类型 | 是否必填 | 说明 |
| --- | --- | --- | --- |
| `min_event_interval_sec` | number | 否 | 同类事件最小触发间隔，用于车端或云端频控，避免短时间内重复上报。 |
| `default_pre_record_sec` | number | 否 | 默认触发前录制时长，单个 Trigger 未配置 `pre_record_sec` 时使用该值。 |
| `default_post_record_sec` | number | 否 | 默认触发后录制时长，单个 Trigger 未配置 `post_record_sec` 时使用该值。 |
| `storage_max_mb` | integer | 否 | 车端 Trigger 数据缓存或锁定空间上限，用于控制本地存储占用。 |
| `max_events_per_day` | integer | 否 | 单车每日最大事件上报数量，用于整体限流和成本控制。 |
| `location_upload_policy` | enum | 否 | 定位信息上传策略：`off` 禁止上传，`on` 允许上传，`follow_user_auth` 按用户授权状态执行。 |

#### 7.2.3 `triggers[]` 字段

| 字段 | 类型 | 是否必填 | 说明 |
| --- | --- | --- | --- |
| `trigger_id` | string | 是 | Trigger 规则唯一标识，贯穿配置、事件上报、上传任务和数据查询链路。 |
| `name` | string | 否 | Trigger 展示名称，供前端、工单和运营页面展示。 |
| `description` | string | 否 | Trigger 业务描述，说明触发场景、判定口径或使用目的。 |
| `type` | enum | 是 | Trigger 类型：`event` 事件型，`continuous` 连续检测型，`periodic` 周期型，`user_action` 用户主动触发型。 |
| `conditions` | object | 是 | 触发条件定义，描述信号、操作符、阈值、持续时间和多条件组合关系。 |
| `data_collection` | object | 是 | 数据采集配置，定义触发后需要锁定和回传的数据范围、topic、格式和压缩方式。 |
| `upload_policy` | object | 否 | 上传策略配置，定义是否上传、是否允许蜂窝网络、限速和禁止上传的数据类型。 |
| `priority` | enum | 否 | 事件优先级：`critical`、`high`、`medium`、`low`；默认 `medium`。 |
| `enabled` | boolean | 否 | 是否启用该 Trigger；为 `false` 时车端应加载配置但不执行触发判定。 |

#### 7.2.4 `conditions` 字段

| 字段 | 类型 | 是否必填 | 说明 |
| --- | --- | --- | --- |
| `logic` | enum | 是 | 多条规则之间的组合关系：`and` 表示全部满足，`or` 表示任一满足。 |
| `rules` | array | 是 | 条件规则列表，每条规则描述一个信号判定条件。 |
| `rules[].signal` | string | 是 | 被判定的车端信号路径或抽象字段名，如 `vehicle.speed_kmh`。 |
| `rules[].operator` | enum | 是 | 判定操作符，支持大小比较、等值比较、状态变化和区间判断。 |
| `rules[].value` | any | 是 | 判定阈值或目标值，类型由具体信号和操作符决定。 |
| `rules[].duration_ms` | integer | 否 | 条件需要持续满足的时长，用于过滤瞬时抖动或毛刺触发。 |

#### 7.2.5 `data_collection` 字段

| 字段 | 类型 | 是否必填 | 说明 |
| --- | --- | --- | --- |
| `pre_record_sec` | number | 否 | 触发前采集窗口，未配置时使用 `global_settings.default_pre_record_sec`。 |
| `post_record_sec` | number | 否 | 触发后采集窗口，未配置时使用 `global_settings.default_post_record_sec`。 |
| `sensor_modules` | array | 否 | 需要采集或上传的传感器/功能模块，如 `chassis`、`planning`、`camera_front`。 |
| `topics` | array | 否 | 需要采集的消息 topic 列表，用于车端订阅、文件筛选和上传决策。 |
| `file_format` | string | 否 | 采集文件格式，默认 `bag`，可根据车端数据格式扩展。 |
| `max_file_size_mb` | integer | 否 | 单文件大小上限，用于控制切片粒度和弱网传输风险。 |
| `compression` | enum | 否 | 压缩方式：`none`、`zstd`、`snappy`。 |

#### 7.2.6 `upload_policy` 字段

| 字段 | 类型 | 是否必填 | 说明 |
| --- | --- | --- | --- |
| `upload_mode` | enum | 否 | 上传模式：`ask_cloud` 表示云端决策，`auto` 表示自动上传，`none` 表示不上传。 |
| `allow_cellular` | boolean | 否 | 是否允许蜂窝网络上传，用于控制带宽成本和弱网影响。 |
| `rate_limit_kbps` | integer | 否 | 上传限速，单位 kbps；云端下发上传任务时可继续调整。 |
| `forbidden_sensor_modules` | array | 否 | 禁止上传的模块列表，用于敏感数据、合规策略或成本控制。 |

### 7.3 配置 JSON 示例

```json
{
  "config_id": "cfg_prod",
  "version": 6,
  "description": "量产车Trigger规则集",
    "global_settings": {
    "min_event_interval_sec": 10,
    "default_pre_record_sec": 30,
    "default_post_record_sec": 30,
    "storage_max_mb": 10240,
    "max_events_per_day": 100,
    "location_upload_policy": "follow_user_auth"
  },
  "triggers": [
    {
      "trigger_id": "hard_brake_001",
      "name": "急刹车触发",
      "description": "纵向减速度超过阈值并持续一段时间",
      "type": "event",
      "conditions": {
        "logic": "and",
        "rules": [
          {
            "signal": "vehicle.acceleration.longitudinal",
            "operator": "<",
            "value": -7.0,
            "duration_ms": 200
          },
          {
            "signal": "vehicle.speed_kmh",
            "operator": ">",
            "value": 30
          }
        ]
      },
      "data_collection": {
        "pre_record_sec": 30,
        "post_record_sec": 30,
        "sensor_modules": ["chassis", "planning", "camera_front"],
        "topics": ["/vehicle/chassis", "/planning/control"],
        "file_format": "bag",
        "max_file_size_mb": 1024,
        "compression": "zstd"
      },
      "upload_policy": {
        "upload_mode": "ask_cloud",
        "allow_cellular": true,
        "rate_limit_kbps": 2048,
        "forbidden_sensor_modules": ["raw_gps", "raw_point_cloud"]
      },
      "priority": "high",
      "enabled": true
    }
  ]
}

```
---

### 7.4 1期支持的trigger配置

[请至钉钉文档查看附件《strategy.json》。](https://alidocs.dingtalk.com/i/nodes/gvNG4YZ7JnwlBLPAsN76NK6Y82LD0oRE?iframeQuery=anchorId%3DX02msdzzk72bhknans2ozi)

```json
{
    "config_id": "cfg_prod",
    "version": 1,
    "description": "量产车Trigger规则集",
    "global_settings": {
        "min_event_interval_sec": 60,
        "default_pre_record_sec": 20,
        "default_post_record_sec": 20,
        "storage_max_mb": 10240,
        "mem_cache_mb": 1024,
        "max_events_per_day": 100,
        "location_upload_policy": "follow_user_auth",
        "topic_groups": [
            {
                "name": "chassis",
                "topics": [
                    "/data_interface/chassis/chassis_info",
                    "/data_interface/chassis/vehicle_body"
                ],
                "compression_enabled": true
            },
            {
                "name": "hucomm",
                "topics": [
                    "/data_interface/hucomm/hu_data",
                    "/data_interface/hucomm/hu_req"
                ],
                "compression_enabled": true
            },
            {
                "name": "radar",
                "topics": [
                    "/data_interface/sensor/front_radar",
                    "/data_interface/sensor/leftfront_radar",
                    "/data_interface/sensor/leftrear_radar",
                    "/data_interface/sensor/rightfront_radar",
                    "/data_interface/sensor/rightrear_radar"
                ],
                "compression_enabled": true
            },
            {
                "name": "localization",
                "topics": [
                    "/data_interface/sensor/gps_data",
                    "/data_interface/sensor/imu_data",
                    "/data_interface/sensor/ins_data",
                    "/data_interface/sensor/ins_imu_data",
                    "/imu_offset_data",
                    "/ins_offset_data",
                    "/gps_offset_data",
                    "/localization/output",
                    "/vehicle_data_flag"
                ],
                "compression_enabled": true
            },
            {
                "name": "v2v",
                "topics": [
                    "/v2v/data_interface/chassis/chassis_info",
                    "/v2v/data_interface/chassis/vehicle_body",
                    "/v2v/hmi/vehicle_config",
                    "/v2v/localization/output",
                    "/v2v/platoon/copmm",
                    "/v2v/pnc/control",
                    "/v2v/pnc/planning"
                ],
                "compression_enabled": true
            },
            {
                "name": "em",
                "topics": [
                    "/perception/em/inner/lidar_trailer_detection",
                    "/perception/em/inner/obstacles",
                    "/perception/em/inner/occ_polygons",
                    "/perception/em/lanes",
                    "/perception/em/obstacles",
                    "/perception/em/occ_points",
                    "/perception/em/occ_polygons",
                    "/perception/em/occ_polygons_target",
                    "/perception/em/prediction",
                    "/perception/em/predictionleadervehicle",
                    "/perception/em/safety_related_obstacles",
                    "/perception/em/trailer_angle"
                ],
                "compression_enabled": true
            },
            {
                "name": "nn",
                "topics": [
                    "/perception/nn/fuod",
                    "/perception/nn/lod",
                    "/perception/nn/tan",
                    "/perception/nn/tlr",
                    "/perception/nn/vld"
                ],
                "compression_enabled": true
            },
            {
                "name": "pnc",
                "topics": [
                    "/pnc/control",
                    "/pnc/control/predicted_trajectory_topic",
                    "/pnc/debug_marker",
                    "/pnc/occ_cluster",
                    "/pnc/planning",
                    "/pnc/safety_control",
                    "/pnc/safety_monitor"
                ],
                "compression_enabled": true
            },
            {
                "name": "map",
                "topics": [
                    "/map_mark_info",
                    "/map/fence",
                    "/map/routing"
                ],
                "compression_enabled": true
            },
            {
                "name": "platoon",
                "topics": [
                    "/diagnosis_output",
                    "/hmi/vehicle_config",
                    "/platoon/copmm",
                    "/platoon/hmi_cmd",
                    "/psc/state_output"
                ],
                "compression_enabled": true
            }
        ],
        "log_list": [
            "trace_point_manager.log"
        ]
    },
    "triggers": [
        {
            "trigger_id": "manual_trigger",
            "name": "手动触发",
            "description": "手动触发",
            "type": "event",
            "enabled": false,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 20,
                "post_record_sec": 20,
                "min_event_interval_sec": 60,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "log_list": [
                "trace_point_manager.log"
            ],
            "topic_groups": [
                "chassis",
                "hucomm",
                "radar",
                "localization",
                "v2v",
                "em",
                "nn",
                "pnc",
                "map",
                "camera",
                "platoon"
            ],
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "mrm_side_parking",
            "name": "侧方停车触发",
            "description": "侧方停车触发",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "mrm_lane_parking",
            "name": "车道停车触发",
            "description": "车道停车触发",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "emergency_parking",
            "name": "急停按键触发",
            "description": "急停按键触发",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "brake_takeover",
            "name": "刹车接管触发",
            "description": "刹车接管触发",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "steer_takeover",
            "name": "方向盘接管触发",
            "description": "方向盘接管触发",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "acc_takeover",
            "name": "加速接管触发",
            "description": "加速接管触发",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "front_collision_vehicle",
            "name": "前碰撞-车辆目标",
            "description": "前碰撞-车辆目标",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "front_collision_vru",
            "name": "前碰撞-VRU目标",
            "description": "前碰撞-VRU目标",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "front_collision_occ",
            "name": "前碰撞-OCC目标",
            "description": "前碰撞-OCC目标",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "side_collision_vehicle",
            "name": "侧碰撞-车辆目标",
            "description": "侧碰撞-车辆目标",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "side_collision_vru",
            "name": "侧碰撞-VRU目标",
            "description": "侧碰撞-VRU目标",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "traj_overlap_obstacle",
            "name": "轨迹障碍物重叠",
            "description": "轨迹障碍物重叠",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "slippery_road_risk",
            "name": "湿滑路面风险",
            "description": "湿滑路面风险",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "rollover_risk",
            "name": "侧翻风险",
            "description": "侧翻风险",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "drifting_risk",
            "name": "漂移风险",
            "description": "漂移风险",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "lateral_error_exceed",
            "name": "横向误差过大",
            "description": "横向误差过大",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "longitudinal_error_exceed",
            "name": "纵向误差过大",
            "description": "纵向误差过大",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "acceleration_error_exceed",
            "name": "减速度误差过大",
            "description": "减速度误差过大",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "steer_error_exceed",
            "name": "转向误差过大",
            "description": "转向误差过大",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "vdcu_drive_error_exceed",
            "name": "vdcu扭矩响应误差过大",
            "description": "vdcu扭矩响应误差过大",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "heading_error_exceed",
            "name": "转向误差过大",
            "description": "转向误差过大",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "speed_error_exceed",
            "name": "速度偏差过大",
            "description": "速度偏差过大",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "serpentine_driving_error",
            "name": "画龙",
            "description": "画龙",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "cross_line_error",
            "name": "压线",
            "description": "压线",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "em_monitor_loc_heading_err",
            "name": "定位偏航误差过大",
            "description": "定位偏航误差过大",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "em_monitor_loc_speed_err",
            "name": "定位速度异常",
            "description": "定位速度异常",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "em_monitor_loc_deviation_err",
            "name": "定位偏移异常",
            "description": "定位偏移异常",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "eaeb_brake",
            "name": "电子AEB",
            "description": "电子AEB",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "locp_ltcp",
            "name": "侧向目标防撞",
            "description": "侧向目标防撞",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "eaes",
            "name": "电子AES",
            "description": "电子AES",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "insufficient_braking_capacity",
            "name": "制动能力不足",
            "description": "制动能力不足",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "em_fuse_heading_err",
            "name": "融合目标heading偏差",
            "description": "融合目标heading偏差",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "em_fuse_lat_err",
            "name": "融合目标横向偏差大",
            "description": "融合目标横向偏差大",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        },
        {
            "trigger_id": "em_fuse_lon_err",
            "name": "融合目标纵向偏差大",
            "description": "融合目标纵向偏差大",
            "type": "event",
            "enabled": true,
            "priority": "high",
            "data_collection": {
                "pre_record_sec": 40,
                "post_record_sec": 10,
                "min_event_interval_sec": 120,
                "file_format": "ebag",
                "max_file_size_mb": 1024,
                "compression": "zstd"
            },
            "upload_policy": {
                "upload_mode": "auto",
                "allow_cellular": true,
                "rate_limit_kbps": 2048,
                "forbidden_sensor_modules": [
                    "raw_gps",
                    "raw_point_cloud"
                ]
            }
        }
    ]
}
```

以下是 `triggers` 字段中所有 `trigger_id` 和 `name` 的对照表格：

共 **35** 条触发规则。

| trigger\_id | name |
| --- | --- |
| manual\_trigger | 手动触发 |
| mrm\_side\_parking | 侧方停车触发 |
| mrm\_lane\_parking | 车道停车触发 |
| emergency\_parking | 急停按键触发 |
| brake\_takeover | 刹车接管触发 |
| steer\_takeover | 方向盘接管触发 |
| acc\_takeover | 加速接管触发 |
| front\_collision\_vehicle | 前碰撞-车辆目标 |
| front\_collision\_vru | 前碰撞-VRU目标 |
| front\_collision\_occ | 前碰撞-OCC目标 |
| side\_collision\_vehicle | 侧碰撞-车辆目标 |
| side\_collision\_vru | 侧碰撞-VRU目标 |
| traj\_overlap\_obstacle | 轨迹障碍物重叠 |
| slippery\_road\_risk | 湿滑路面风险 |
| rollover\_risk | 侧翻风险 |
| drifting\_risk | 漂移风险 |
| lateral\_error\_exceed | 横向误差过大 |
| longitudinal\_error\_exceed | 纵向误差过大 |
| acceleration\_error\_exceed | 减速度误差过大 |
| steer\_error\_exceed | 转向误差过大 |
| vdcu\_drive\_error\_exceed | vdcu扭矩响应误差过大 |
| heading\_error\_exceed | 转向误差过大（重复名称，但ID不同） |
| speed\_error\_exceed | 速度偏差过大 |
| serpentine\_driving\_error | 画龙 |
| cross\_line\_error | 压线 |
| em\_monitor\_loc\_heading\_err | 定位偏航误差过大 |
| em\_monitor\_loc\_speed\_err | 定位速度异常 |
| em\_monitor\_loc\_deviation\_err | 定位偏移异常 |
| eaeb\_brake | 电子AEB |
| locp\_ltcp | 侧向目标防撞 |
| eaes | 电子AES |
| insufficient\_braking\_capacity | 制动能力不足 |
| em\_fuse\_heading\_err | 融合目标heading偏差 |
| em\_fuse\_lat\_err | 融合目标横向偏差大 |
| em\_fuse\_lon\_err | 融合目标纵向偏差大 |

## 8. Trigger 事件 JSON 定义

### 8.1 事件 Body Schema

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "title": "Trigger Event Report Body",
  "required": ["event_id", "trigger_id", "trigger_time", "config_version", "files"],
  "properties": {
    "event_id": { "type": "string" },
    "trigger_id": { "type": "string" },
    "trigger_time": { "type": "integer" },
    "config_id": { "type": "string" },
    "config_version": { "type": "integer" },
    "priority": {
      "enum": ["critical", "high", "medium", "low"]
    },
    "scene_desc": { "type": "string" },
    "vehicle_state": {
      "type": "object"
    },
    "files": {
      "type": "array",
      "items": {
        "type": "object",
        "required": ["file_path", "file_size", "file_type"],
        "properties": {
          "file_path": { "type": "string" },
          "file_size": { "type": "integer" },
          "file_type": { "type": "string" },
          "sensor_modules": {
            "type": "array",
            "items": { "type": "string" }
          },
          "start_time": { "type": "integer" },
          "end_time": { "type": "integer" },
          "topics": {
            "type": "array",
            "items": { "type": "string" }
          },
          "checksum": { "type": "string" },
          "description": { "type": "string" }
        }
      }
    }
  }
}

```

### 8.2 字段说明

#### 8.2.1 顶层字段

| 字段 | 类型 | 是否必填 | 说明 |
| --- | --- | --- | --- |
| `event_id` | string | 是 | Trigger 事件唯一标识，由车端生成，云端以该字段做事件幂等、链路追踪和数据关联。 |
| `trigger_id` | string | 是 | 命中的 Trigger 规则 ID，用于关联配置规则、统计事件类型和查询分析。 |
| `trigger_time` | integer | 是 | Trigger 命中时间，Unix 毫秒时间戳；用于事件排序、数据切片和文件时间窗校验。 |
| `config_id` | string | 否 | 事件触发时车端生效的配置 ID，用于追溯事件来源配置。 |
| `config_version` | integer | 是 | 事件触发时车端生效的配置版本，用于版本对账和问题复现。 |
| `priority` | enum | 否 | 事件优先级：`critical`、`high`、`medium`、`low`；影响工单创建、上传优先级和告警策略。 |
| `scene_desc` | string | 否 | 事件场景描述，可由车端或 Trigger 规则生成，用于工单摘要和人工快速理解。 |
| `vehicle_state` | object | 否 | 事件触发瞬间的车辆状态快照，承载速度、加速度、挡位、里程等上下文信息。 |
| `files` | array | 是 | 待上传文件列表，云端规则引擎基于该列表生成上传任务和 STS 授权范围。 |

#### 8.2.2 `vehicle_state` 字段

| 字段 | 类型 | 是否必填 | 说明 |
| --- | --- | --- | --- |
| `speed_kmh` | number | 否 | 事件触发时车辆速度，单位 km/h。 |
| `acceleration_x` | number | 否 | 车辆纵向加速度，单位 m/s2，可用于急刹、急加速等事件分析。 |
| `yaw_rate` | number | 否 | 横摆角速度，用于转向、车身稳定性和轨迹异常分析。 |
| `gear` | string | 否 | 车辆挡位状态，如 `D`、`R`、`P`。 |
| `odometer_km` | number | 否 | 车辆累计里程，单位 km，用于车辆运行阶段和数据追踪。 |

`vehicle_state` 可按业务需要扩展更多字段，但应避免上传直接涉及个人敏感信息或未脱敏的位置、图像等数据。

#### 8.2.3 `files[]` 字段

| 字段 | 类型 | 是否必填 | 说明 |
| --- | --- | --- | --- |
| `file_path` | string | 是 | 车端本地文件路径，用于生成上传任务并与单文件上传状态做幂等匹配。 |
| `file_size` | integer | 是 | 文件大小，单位 byte；云端用于上传额度评估、完整性校验和入湖元数据记录。 |
| `file_type` | string | 是 | 文件类型，如 `rosbag`、`mcap`、`image`、`log`，用于决定解包方式和入湖表。 |
| `sensor_modules` | array | 否 | 文件包含的传感器或功能模块列表，用于上传策略、合规过滤和数据检索。 |
| `start_time` | integer | 否 | 文件覆盖的起始时间，Unix 毫秒时间戳。 |
| `end_time` | integer | 否 | 文件覆盖的结束时间，Unix 毫秒时间戳。 |
| `topics` | array | 否 | 文件中包含的 topic 列表，用于云端筛选、解包和分析。 |
| `checksum` | string | 否 | 文件校验值，如 `md5:abc123`；用于上传完成后的完整性校验和重复文件识别。 |
| `description` | string | 否 | 文件说明，如截图、日志摘要或特殊数据片段用途。 |

### 8.3 事件 Body 示例

```json
{
  "event_id": "evt-20260705-103008-LSVAU2180N2123456",
  "trigger_id": "hard_brake_001",
  "trigger_time": 1783224008123,
  "config_id": "cfg_prod",
  "config_version": 6,
  "priority": "high",
  "scene_desc": "Emergency braking at highway, decel -8.2m/s2",
  "vehicle_state": {
    "speed_kmh": 87.5,
    "acceleration_x": -8.2,
    "yaw_rate": 0.02,
    "gear": "D",
    "odometer_km": 25461.3
  },
  "files": [
    {
      "file_path": "/opt/data/20260705_103000_103100.bag",
      "file_size": 820000000,
      "file_type": "rosbag",
      "sensor_modules": ["chassis", "planning", "camera_front"],
      "start_time": 1783223978000,
      "end_time": 1783224038000,
      "topics": ["/vehicle/chassis", "/planning/control"],
      "checksum": "md5:abc123"
    }
  ]
}

```
---

## 9. 云端接口设计

| 方法 | Path | 说明 |
| --- | --- | --- |
| `POST` | `/api/trigger-definitions` | 创建 Trigger 规则 |
| `GET` | `/api/trigger-definitions` | 查询 Trigger 规则列表 |
| `PUT` | `/api/trigger-definitions/{trigger_id}` | 修改 Trigger 规则 |
| `POST` | `/api/trigger-configs` | 创建 Trigger 配置 |
| `GET` | `/api/trigger-configs` | 查询配置列表 |
| `POST` | `/api/trigger-configs/{config_id}/versions` | 创建配置版本 |
| `POST` | `/api/trigger-configs/{config_id}/versions/{version}/release` | 发布配置版本 |
| `POST` | `/api/trigger-configs/{config_id}/rollback` | 回滚配置 |
| `GET` | `/api/config-deliveries` | 查询配置下发状态 |
| `GET` | `/api/trigger-events` | 查询 Trigger 事件 |
| `GET` | `/api/trigger-events/{event_id}` | 查询事件详情 |
| `POST` | `/api/trigger-events/{event_id}/upload-task` | 手动创建或重试上传任务 |
| `GET` | `/api/upload-tasks/{task_id}` | 查询上传任务 |
| `POST` | `/api/upload-tasks/{task_id}/retry` | 重试上传任务 |
| `GET` | `/api/data-lake` | 查询入湖数据 |
| `POST` | `/api/data-lake/{id}/retry` | 重试入湖 |

---

## 10. 前端设计原型

[请至钉钉文档查看附件《trigger-cloud-ui-complete.html》。](https://alidocs.dingtalk.com/i/nodes/gvNG4YZ7JnwlBLPAsN76NK6Y82LD0oRE?iframeQuery=anchorId%3DX02mr8oz64x4uijhiihys)

---

## 11. 异常与容灾设计

### 11.1 配置下发失败

| **异常** | **处理** |
| --- | --- |
| 车辆离线 | Broker 保留 QoS 1 离线消息，车辆上线后补发 |
| ACK 超时 | 云端重发，最多 3 次 |
| checksum 错误 | 标记 delivery failed，暂停灰度并告警 |
| 解析失败 | 车端继续使用旧版本，云端记录错误原因 |
| 灰度失败率高 | 自动暂停后续批次 |

### 11.2 MQTT 断连与消息丢失

| **机制** | **说明** |
| --- | --- |
| 心跳 | 30 秒一次，连续 3 次无心跳判定离线 |
| 持久会话 | Broker 开启 persistent session |
| 离线消息 | 关键下行消息最多保留 1000 条或 7 天 |
| 去重 | 接收端缓存最近 10000 条 `message_id` |
| 业务幂等 | 事件按 `event_id`，文件按 `task_id + file_path` |

### 11.3 STS Token 过期

*   Token 默认有效期 2 小时。
    
*   车端发现有效期小于 10 分钟或收到对象存储 403 时，请求刷新。
    
*   云端校验 `task_id` 状态后下发新 Token。
    
*   刷新 Token 不改变 `task_id`，只更新 `trigger_upload_task.sts_meta_json`。
    

### 11.4 文件上传失败

| **异常** | **处理** |
| --- | --- |
| 网络中断 | 车端保存 Multipart Upload 状态，重连后续传 |
| 单文件失败 | 重试 3 次，仍失败上报 failed |
| 全量完成丢失 | 云端巡检全部文件 completed 后自动触发入湖 |
| checksum 不一致 | 标记文件 failed，重新下发上传授权 |

### 11.5 数据入湖失败

*   单文件入湖失败重试 3 次。
    
*   仍失败时 `trigger_data_lake.lake_status=failed`。
    
*   事件可标记 `partially_completed`，已入湖文件仍可查询。
    
*   支持通过前端或 API 手动重试。
    

---

## 12. 安全与合规

| **领域** | **设计** |
| --- | --- |
| MQTT 认证 | 使用设备证书或 IoT 设备密钥认证 |
| 传输安全 | MQTT over TLS，文件上传 HTTPS |
| Topic 权限 | 车辆只能发布/订阅自身 VIN Topic |
| STS 最小权限 | 仅授权本任务 prefix 下的 PutObject/Multipart 操作 |
| 敏感数据控制 | 规则引擎根据 sensor\_modules、topic、合规开关决定是否授权 |
| VIN 展示 | 前端默认脱敏展示，原始 VIN 仅授权角色可见 |
| 密钥保护 | STS secret 只通过 MQTT 下发给对应车端，云端日志和数据库不保存明文 |

---

## 13. 监控告警

| **指标** | **告警建议** |
| --- | --- |
| 配置下发成功率 | 10 分钟内成功率低于 95% 告警 |
| 配置 ACK 超时数 | 单批次超时超过 5% 暂停灰度 |
| MQTT 离线车辆数 | 超过阈值通知运维 |
| 事件上报量 | 突增或突降触发异常检测 |
| 上传任务失败数 | 10 分钟内失败超过 20 个告警 |
| Token 刷新失败数 | 连续失败 5 次告警 |
| 入湖失败数 | high 以上事件入湖失败立即告警 |
| PingCode 创建失败 | 连续失败 5 次告警 |

---

## 14. 实施建议

1.  第一阶段优先实现核心 8 张表、配置发布、事件上报、上传授权、上传完成和入湖状态闭环。
    
2.  MQTT 先统一 `header/body` 协议和 Topic 命名，再实现具体业务，避免车云两端后续反复改协议。
    
3.  云端以 `event_id`、`task_id`、`message_id` 做幂等核心，QoS 1 重复投递不应导致重复工单或重复任务。
    
4.  配置版本发布必须使用不可变快照和 checksum 校验，车端 ACK 成功才更新车辆生效状态。
    
5.  STS Token 不与事件 ACK 混在一起下发，必须经过规则引擎决策后通过 `upload/auth` 单独下发。
    
6.  对象存储文件完成以“车端完成消息 + 对象存储存在 + size/checksum 校验”共同确认。
    
7.  前端优先打通总览、配置版本、发布 ACK、事件详情、上传任务和入湖管理六个页面。
    

---

## 15. 开发计划

### 15.1 Trigger 二期 7A 小闭环

目标：优先打通“车端 Trigger 事件上报 -> 云端生成上传授权 -> 车端上传数据 -> 云端数据管理 -> 自动创建 PingCode”的数据小闭环。7A 阶段默认使用已有或静态 Trigger 配置，不强依赖云端配置下发能力。

| **阶段** | **模块** | **开发内容** | **主要产出** | **验收标准** |
| --- | --- | --- | --- | --- |
| 7A-1 | MQTT 接入 | 定义并接入 `event/report`、`event/ack`、`upload/auth`、`upload/status/single`、`upload/status/all` Topic | MQTT Topic、消息 Schema、Broker 路由规则 | 车端可上报 Trigger 事件，云端可稳定接收并 ACK |
| 7A-2 | 事件接收 | 实现 Trigger 事件解析、Schema 校验、幂等入库、事件状态流转 | `trigger_event` 写入逻辑、事件查询 API | 重复 `event_id` 不重复入库、不重复创建工单 |
| 7A-3 | PingCode 集成 | 根据事件优先级和策略自动创建 PingCode Bug/记录，回写工单 ID 和链接 | PingCode 创建服务、失败重试机制 | high 及以上事件可自动创建 PingCode，并在事件详情展示 |
| 7A-4 | 上传决策 | 根据事件文件列表、优先级、合规规则生成上传任务和文件清单 | `trigger_upload_task`、`trigger_upload_file`、上传策略 | 云端可为指定事件生成上传任务，支持跳过禁止上传文件 |
| 7A-5 | STS 授权 | 生成限定 prefix 的 STS Token，下发上传授权消息 | STS 服务、`upload/auth` 消息、Token 过期时间 | 车端可使用 Token 上传到指定对象存储目录，不能越权写入其他目录 |
| 7A-6 | 上传状态 | 接收单文件完成和全量完成消息，更新上传任务状态 | 上传状态 API、任务状态流转 | 文件级状态准确展示，全量完成后任务变为 `completed` |
| 7A-7 | 数据入湖 | 全量完成后触发入湖，校验对象存储文件并写入入湖索引 | `trigger_data_lake`、入湖任务、重试机制 | 已上传文件可在数据管理中查询到 OSS Key 和 lake path |
| 7A-8 | Trigger 数据管理 | 实现事件列表、事件详情、文件列表、上传任务、入湖状态、PingCode 链接展示 | 数据管理前端页面、查询 API | 用户可按车辆、时间、Trigger、状态检索事件和文件 |
| 7A-9 | 可靠性与告警 | 增加 MQTT 重复消息、上传失败、入湖失败、PingCode 创建失败监控 | 监控指标、告警规则、运维看板 | 关键失败可告警，失败任务可人工重试 |

### 15.2 Trigger 二期 7B 小闭环

目标：在 7A 数据链路闭环基础上，补齐“Trigger 云端管理 -> 配置版本生成 -> 灰度下发 -> 车端加载 ACK -> 版本一致性校验 -> 回滚”的配置小闭环。

| **阶段** | **模块** | **开发内容** | **主要产出** | **验收标准** |
| --- | --- | --- | --- | --- |
| 7B-1 | Trigger 规则管理 | 实现 Trigger 规则新增、编辑、复制、启停、查询 | `trigger_definition` 管理页面和 API | 可维护 Trigger 条件、采集需求、优先级、负责人 |
| 7B-2 | 配置组合管理 | 支持将多个 Trigger 规则组装为一个配置 | `trigger_config` 管理页面和 API | 可创建配置并选择多个 Trigger 规则 |
| 7B-3 | 配置版本管理 | 生成不可变配置版本，内嵌完整 Trigger 定义，计算 checksum | `trigger_config_version`、版本 Diff、JSON 预览 | 同一 `config_id` 版本单调递增，版本内容不可变 |
| 7B-4 | 配置校验 | 实现 JSON Schema 校验、语义校验、敏感 topic 校验 | 配置校验服务、校验结果展示 | 非法配置不可发布，错误原因可读 |
| 7B-5 | 灰度发布 | 支持按车型/项目、VIN 列表、车辆标签创建发布范围 | 发布页面、灰度规则、目标车辆列表 | 可对指定车辆批量下发配置版本 |
| 7B-6 | MQTT 配置下发 | 接入 `config/push`、`config/ack`、`config/version_check`、`config/version_report` Topic | 配置下发服务、delivery 状态跟踪 | 车端收到配置后可校验、加载并 ACK |
| 7B-7 | ACK 与版本对账 | 记录每辆车下发状态、ACK 状态、生效版本和错误原因 | `trigger_config_delivery`、发布详情页 | 可查看每辆车 `success/failed/timeout` 状态 |
| 7B-8 | 回滚能力 | 支持复制历史版本生成新版本并重新下发 | 回滚发布流程、回滚审计 | 配置异常时可一键回滚到指定历史内容 |
| 7B-9 | 发布可靠性 | 实现 ACK 超时重试、灰度暂停、失败告警、版本不一致补发 | 重试任务、告警规则、巡检任务 | ACK 超时可自动重试，心跳版本不一致可自动补发 |

### 15.3 二期里程碑建议

| **里程碑** | **范围** | **依赖** | **完成标志** |
| --- | --- | --- | --- |
| M1 | 7A 事件接收 + PingCode | MQTT Broker、PingCode API | 车端上报事件后云端可入库并创建 PingCode |
| M2 | 7A 上传授权 + 文件上传状态 | 对象存储、STS 服务、车端上传代理 | 车端可收到 STS 并上传文件，云端可看到文件级状态 |
| M3 | 7A 入湖 + 数据管理 | 入湖任务、数据湖环境 | 上传完成数据可入湖，前端可检索事件和文件 |
| M4 | 7B 配置管理 + 版本 | Trigger 规则模型、配置 Schema | 云端可创建配置版本并完成校验 |
| M5 | 7B 配置下发 + ACK | 车端 Trigger 引擎配置加载能力 | 指定车辆可收到配置、加载成功并回传 ACK |
| M6 | 7B 灰度 + 回滚 + 对账 | 车辆在线状态、心跳版本上报 | 可灰度发布、失败暂停、版本不一致补发、异常回滚 |