# Quality：数据闭环质量校验系统设计 Review

好看的 HTML版本：

[请至钉钉文档查看附件《Quality：自动驾驶数据全链路质量体系详细设计\_精简版\_更新版.html》。](https://alidocs.dingtalk.com/i/nodes/lyQod3RxJKyNXgGBhlwBQnZ5Wkb4Mw9r?iframeQuery=anchorId%3DX02mtsdpql61l109doctj1)

## 参考输入

*   《930 数据闭环架构设计》
    
*   《Clip：自动驾驶数据标准化详细设计》
    
*   《自动驾驶数据全链路质量检测方案》
    
*   《Tag 相关 Python SDK 概念设计说明》
    
*   《Tagger 打标开发者使用手册》
    
*   《930 数据闭环 Quality 开发框架》
    

## 文档导读

```text
为什么做 Quality
→ Quality 是什么
→ QualityFactDefinition 如何治理
→ Scanner / Fact / Rule / RuleSet / Result 如何协作
→ Fact 如何通过 Artifact 持久化
→ Q1～Q7 如何落地
```

| 章节 | 回答的问题 |
| --- | --- |
| §1 背景与定位 | 为什么需要统一 Quality？ |
| §2 领域模型 | 核心对象和职责边界是什么？ |
| §3 QualityFactDefinition | Fact 的语义、target 和 Tree 如何定义？ |
| §4 核心数据模型 | Quality 需要保存哪些控制面与结果数据？ |
| §5 Artifact | QualityFact 如何持久化、索引与追溯？ |
| §6 核心流程 | Scanner、Rule、RuleSet、Result 如何运行？ |
| §7 Q1～Q7 | 全链路质检点如何使用同一框架？ |
| §8 生命周期 | Fact / Rule / Result 如何版本化和复用？ |

---

# 1. 背景与定位

## 1.1 背景

自动驾驶数据从车端采集到标注、训练、仿真，会经历录制、归档、上传、切片、解析、对齐、送标、标注回传和仿真交付等阶段。各阶段都存在质量检查。

统一 Quality 需要解决：

| 问题 | 设计 |
| --- | --- |
| 事实与判断耦合 | QualityScanner 产 Fact，QualityRule 产判断 |
| 重复读取大数据 | QualityFact 复用 |
| RawData / Clip 范围误用 | subject + scope + target.granularity |
| 版本不可追溯 | Artifact / Scanner / FactDefinition / Rule version |
| 结果不可复现 | QualityResult 固化 fact_refs + rule_version |
| 检查项难治理 | QualityFactDefinition Tree + QualityRule Catalog |
| 阶段规则难组合 | QualityRuleSet |
| 执行与业务耦合 | Pipeline 管执行，Artifact 管产物，Quality 管事实与判断 |

核心关系：

```text
“观察数据得到事实”
与
“按某个用途解释事实”
分离。
```

## 1.2 Quality 定位

Quality 是 930 数据闭环的横切能力：

```text
Run / RawData / SliceData / Clip / Artifact / AnnotationResult / ...
                              │
                              ▼
                       QualityScanner
                              │
                              ▼
                        QualityFact[]
                              │
                              ▼
                    Artifact(quality.facts)
                              │
                              ▼
                        QualityRule
                              │
                              ▼
                       QualityResult
```

控制面：

```text
QualityFactDefinition Tree
    “平台能观察什么”

QualityRule Catalog
    “如何判断”

QualityRuleSet
    “某个阶段 / 用途执行哪些规则”
```

## 1.3 职责边界

| 责任域 | 权威系统 | Quality 关系 |
| --- | --- | --- |
| Run / RawData / SliceData / Clip | 930 Data | 作为 subject / inputs |
| Artifact / ArtifactLineage | Artifact 服务 | 承载 `quality.facts` 与输入血缘 |
| PipelineInstance / 日志 / 重试 | Pipeline | 执行 QualityScanner |
| QualityFactDefinition | Quality Registry | 统一 Fact schema / target / semantics |
| QualityRule / RuleSet | Quality Control Plane | 统一规则与用途组合 |
| QualityResult | Quality | 保存不可变判断 |
| Label / Simulation / Training | 业务系统 | 消费 QualityResult |
| Gate / Dashboard / Coverage | 下游服务 | 聚合和投影 QualityResult / Fact |

---

# 2. 领域模型

## 2.1 运行时核心对象

```text
QualityScanner
      ↓
 QualityFact
      ↓
 QualityRule
      ↓
QualityResult
```

| 对象 | 定义 | 一句话 |
| --- | --- | --- |
| **QualityScanner** | 读取输入并产生事实的程序 | 怎么观察 |
| **QualityFact** | 对业务对象的事实实例 | 看到了什么 |
| **QualityRule** | 对事实进行解释的不可变规则快照 | 怎么判断 |
| **QualityResult** | Rule 对指定 subject / scope 的判定 | 最终意味着什么 |

辅助运行时接口：

```text
QualityEvaluator
```

用于执行复杂 QualityRule。

控制面对象：

```text
QualityFactDefinition
QualityRuleSet
```

## 2.2 subject / inputs

`subject` 与 `inputs` 直接引用 930 已有业务对象。

典型 subject：

```text
RUN
RAW_DATA
SLICE_DATA
CLIP
ARTIFACT
ANNOTATION_RESULT
DATASET_VERSION
```

典型输入：

```text
RawData + raw.bag Artifact
Clip + parsed.* Artifact
AnnotationResult + LabelSchema / Validator Contract
RawData + TransferPlan / BOS Inventory
```

检查具体物理产物版本时，subject 为对应 Artifact。

## 2.3 scope

QualityFact / QualityResult 使用 `scope` 定位 subject 内的具体范围。

WHOLE：

```json
null
```

SPAN：

```json
{
  "stream_key": "camera.front",
  "start_time_ns": 100,
  "end_time_ns": 200
}
```

SAMPLE：

```json
{
  "stream_key": "lidar.front",
  "sample_id": "frame-1001",
  "time_ns": 150
}
```

时间范围统一：

```text
[start_time_ns, end_time_ns)
```

QualityScanner 批次覆盖：

```text
requested_scope
inspected_scope
uncovered_ranges
```

记录在 `quality.facts Artifact.metadata`。

## 2.4 QualityScanner

```python
class CameraHealthScanner(quality.BaseQualityScanner):
    scanner_id = "camera-health"
    scanner_version = "2.0.0"

    def scan(self, ctx):
        yield quality.QualityFact(...)
```

类型：

| 类型 | 说明 |
| --- | --- |
| Direct Scanner | 直接读取原始或标准化数据并计算 QualityFact。 |
| Adapter Scanner | 将 diagnostics / manifest / summary 转为 QualityFact。 |
| Import Scanner | 将车端工具、外部系统或历史结果导入为 QualityFact。 |
| Derived Scanner | 基于已有 QualityFact 与业务对象血缘派生目标对象 QualityFact。 |

## 2.5 QualityFact

```python
quality.QualityFact(
    code="sensor.camera.fps",
    subject=raw_data,
    scope={
        "stream_key": "camera.front",
        "start_time_ns": t1,
        "end_time_ns": t2,
    },
    value=14.72,
    unit="Hz",
)
```

字段：

```text
code
subject
scope
value
unit
details
refs
```

QualityFact 保持用途中立；用途阈值和 PASS / FAIL 由 QualityRule 表达。

Contract-relative QualityFact 在 `details` 中固化 Schema / Contract / Validator 版本。

## 2.6 QualityRule

```python
quality.QualityRule(
    code="LABEL_CAMERA_FPS",
    version="v7",
    required_facts=["sensor.camera.fps@v2"],
    evaluator="min_value@v2",
    params={"min_value": 14.0},
    severity="BLOCKER",
    category={
        "stage": "Q5",
        "domain": "sensor.camera",
        "use_case": "LABEL",
        "subject_type": "CLIP",
    },
)
```

字段：

```text
code
version
required_facts
evaluator + version
params
severity
category
```

## 2.7 QualityRuleSet

```yaml
code: Q5_LABEL
version: 5

rules:
  - Q5_LABEL_REQUIRED_SENSORS@3
  - Q5_LABEL_CAMERA_FPS@7
  - Q5_LABEL_LIDAR_HEALTH@4
  - Q5_LABEL_ARTIFACT_VALID@2
```

典型 RuleSet：

```text
Q1_PRE_COLLECTION
Q2A_ARCHIVE
Q3_TRANSFER
Q2B_RAW_HEALTH
Q4_STANDARDIZATION
Q5_LABEL
Q6_ANNOTATION
Q7_SIMULATION
```

## 2.8 QualityResult

```text
subject
scope
rule_code
rule_version
fact_refs[]
outcome
severity
reason
details
execution_ref
```

outcome：

```text
PASS
FAIL
UNKNOWN
NOT_APPLICABLE
```

severity：

```text
INFO
WARNING
CRITICAL
BLOCKER
```

`WARNING` 是 severity，不是 outcome。

`fact_refs` 使用：

```text
artifact_id + fact_id
```
---

# 3. QualityFactDefinition

## 3.1 定义

QualityFactDefinition Registry 定义标准 Fact 的稳定语义：

```text
code
version
value_type
unit
target
description
status
```

例如：

```yaml
code: sensor.camera.fps
version: 2
value_type: float
unit: Hz

target:
  object_types:
    - RAW_DATA
    - CLIP
  granularity: SPAN

description: Observed frame count divided by observed duration.
status: ACTIVE
```

Definition 同时承担：

```text
Machine Contract
    value_type / unit / target

Semantic Contract
    code / version / description
```

## 3.2 target

```text
target
=
object_types × granularity
```

object\_types：

```text
RUN
RAW_DATA
SLICE_DATA
CLIP
ARTIFACT
ANNOTATION_RESULT
DATASET_VERSION
```

granularity：

```text
WHOLE
SPAN
SAMPLE
```

| granularity | 语义 | scope |
| --- | --- | --- |
| WHOLE | 整个 subject | `None` |
| SPAN | subject 内连续范围 | `start_time_ns + end_time_ns` |
| SAMPLE | subject 内单样本 | `sample_id` / `time_ns` |

`stream_key / sensor_key` 等是 scope 定位维度。

## 3.3 scalar / series

每秒一个 scalar fps：

```text
code = sensor.camera.fps
target = RAW_DATA / CLIP × SPAN
value_type = float
scope = 1s
```

一分钟包含每秒 fps：

```text
code = sensor.camera.fps_series
target = RAW_DATA / CLIP × SPAN
value_type = series<float>
scope = 1min
resolution = 1s
```

`window / stride / resolution` 描述计算和内部序列分辨率，不属于 granularity。

## 3.4 QualityFactDefinition Tree

Tree 按事实语义域组织：

```text
QualityFact
│
├── recording
├── archive
├── transfer
├── sensor
│   ├── camera
│   ├── lidar
│   ├── timestamp
│   └── sync
├── clip
├── artifact
├── annotation
└── simulation
```

示例：

```text
sensor
└── camera
    ├── fps
    ├── fps_series
    ├── max_gap_ms
    ├── decode_success_ratio
    └── red_ratio
```

叶子节点对应 QualityFactDefinition code：

```text
sensor.camera.fps
```

Tree taxonomy 与 `target.object_types × granularity` 正交。

Q1～Q7 通过 QualityRule Catalog / QualityRuleSet 组织。

---

# 4. 核心数据模型

## 4.1 ER 总览

```text
QualityFactDefinition
        │
        │ validates
        ▼
QualityFact ──────> Artifact(type=quality.facts)
        │                    │
        │ fact_refs          │ ArtifactLineage
        ▼                    ▼
QualityResult <──────── QualityRule
        ▲
        │
 QualityRuleSet
```

持久化核心：

```text
quality_fact_definition
quality_rule
quality_rule_set
quality_result

artifact
artifact_lineage
```

QualityFact payload 存于 `quality.facts Artifact`。

## 4.2 qualityfactdefinition

建议字段：

```text
code
version
name
description
value_type
unit
target JSONB
status
created_at
```

唯一键：

```text
(code, version)
```

`target`：

```json
{
  "object_types": ["RAW_DATA", "CLIP"],
  "granularity": "SPAN"
}
```

## 4.3 quality\_rule

建议字段：

```text
rule_code
rule_version
name
description
required_facts JSONB
evaluator_id
evaluator_version
params JSONB
severity
category JSONB
status
created_at
```

唯一键：

```text
(rule_code, rule_version)
```

category：

```json
{
  "stage": "Q5",
  "domain": "sensor.camera",
  "use_case": "LABEL",
  "subject_type": "CLIP"
}
```

## 4.4 qualityruleset

建议字段：

```text
rule_set_code
rule_set_version
name
description
rules JSONB
category JSONB
status
created_at
```

`rules` 固化到明确版本：

```json
[
  "Q5_LABEL_CAMERA_FPS@v7",
  "Q5_LABEL_LIDAR_HEALTH@v4"
]
```

唯一键：

```text
(rule_set_code, rule_set_version)
```

## 4.5 quality\_result

建议字段：

```text
result_id

subject_type
subject_id
scope JSONB

rule_code
rule_version

fact_refs JSONB

outcome
severity
reason
details JSONB

pipeline_instance_id
execution_ref
created_at
```

历史 Result append-only。

fact\_refs：

```json
[
  {
    "artifact_id": 9001,
    "fact_id": "a6c18af7-..."
  }
]
```
---

# 5. Artifact：quality.facts

## 5.1 发布单位

```text
一次 QualityScanner 原子执行
=
一个 Artifact(type=quality.facts)
```

一个 subject 可以同时拥有多个 `quality.facts` Artifact：

```text
RawData
├── camera-health
├── lidar-health
├── timestamp-health
└── sensor-sync
```

`quality.facts` cardinality：

```text
MULTI
```

`AVAILABLE` 表示该事实产物仍可读取和消费。

## 5.2 Artifact 结构

```text
Artifact
├── id
├── artifact_type = quality.facts
├── owner_type / owner_id
├── storage_uri
├── storage_format
├── pipeline_instance_id
├── producer_version
├── metadata
└── status
```

owner 表达 QualityFact 的 subject。

## 5.3 metadata

```json
{
  "scanner_id": "q2b-camera-health",

  "inputs": [
    {
      "type": "ARTIFACT",
      "id": "1001",
      "checksum": "sha256:abc..."
    }
  ],

  "requested_scope": {
    "start_time_ns": 100,
    "end_time_ns": 200
  },

  "inspected_scope": {
    "start_time_ns": 100,
    "end_time_ns": 200
  },

  "uncovered_ranges": [],

  "fact_codes": [
    "sensor.camera.fps",
    "sensor.camera.max_gap_ms"
  ],

  "fact_definition_versions": {
    "sensor.camera.fps": 2,
    "sensor.camera.max_gap_ms": 1
  },

  "fact_count": 182
}
```

Artifact.metadata 是批次级元数据权威来源。

## 5.4 payload

默认：

```text
quality.facts/
└── facts.parquet
```

逻辑字段：

```text
fact_id
code
subject
scope_json
value_json
unit
details_json
refs_json
```

大型时序 / 明细：

```text
quality.facts/
├── facts.parquet
└── data/
    ├── camera_front_fps.parquet
    └── sync_delta.parquet
```

物理布局按数据 shape / access pattern 组织，而不是按 camera / lidar / annotation 业务 taxonomy 组织。

## 5.5 Artifact 作为批次索引

查询路径：

```text
subject
    ↓
Artifact
  type = quality.facts
  owner = subject
    ↓
metadata
  scanner / inputs / scope / fact_codes / versions
    ↓
payload
    ↓
具体 QualityFact
```

全局查询通过分析投影：

```text
Artifact / QualityFact
        ↓ CDC / ETL
Paimon / ClickHouse / Doris / Search Index
```

Canonical Source 仍为 Artifact + payload。

## 5.6 ArtifactLineage

QualityScanner 输入为 Artifact 时：

```text
input Artifact
      │ DERIVED_FROM
      ▼
quality.facts Artifact
```

多个输入分别建立 lineage。

---

# 6. 核心流程

## 6.1 QualityScanner → QualityFact

```text
subject + inputs + scope
          ↓
    QualityScanner
          ↓
     QualityFact[]
          ↓
Artifact(type=quality.facts)
```

Runtime：

```text
校验 subject / inputs / scope
解析 QualityFactDefinition
执行 QualityScanner
校验 Fact
写 payload
注册 Artifact
写 ArtifactLineage
原子发布
```

0 Fact 仍发布完整 Artifact，并通过：

```text
requested_scope
inspected_scope
uncovered_ranges
fact_count = 0
```

证明扫描覆盖。

## 6.2 QualityFact 复用

直接复用要求：

```text
subject 兼容
inputs 兼容
scope 兼容
QualityFactDefinition version 兼容
semantic dependency 兼容
```

QualityRule threshold / severity / use\_case 变化：

```text
复用 Fact
→ 重新 evaluate
```

重扫条件：

```text
输入版本 / checksum 变化
scope 变化
Scanner 事实语义变化
FactDefinition 变化
Schema / Contract 变化
semantic config 变化
```

## 6.3 QualityRule Evaluation

单 Rule：

```text
QualityRule.required_facts
        ↓
查找 subject 对应 quality.facts Artifact
        ↓
按 inputs / scope / FactDefinition version 过滤
        ↓
加载 QualityFact
        ↓
QualityEvaluator
        ↓
QualityResult
```

RuleSet：

```text
QualityRuleSet
    ↓
多个 QualityRule
    ↓
多个 QualityResult
```

缺 required Fact / coverage：

```text
UNKNOWN
```

## 6.4 跨 subject

```text
RawData QualityFact
        ↓
Derived QualityScanner
        ↓
Clip QualityFact
        ↓
Clip QualityRule
```

跨 subject 不隐式投影。

## 6.5 Result 可复现

QualityResult 固化：

```text
rule_code
rule_version
fact_refs
```

fact\_refs：

```text
artifact_id + fact_id
```

因此可追溯：

```text
QualityResult
→ QualityRule version
→ quality.facts Artifact
→ QualityFact
→ input Artifact lineage
```
---

# 7. QualityRule Catalog 与 QualityRuleSet

## 7.1 Catalog

QualityRule 使用多维 category：

```text
stage
domain
use_case
subject_type
severity
```

按 stage：

```text
Q5
└── sensor.camera
    └── Q5_LABEL_CAMERA_FPS
```

按 domain：

```text
sensor.camera.fps
├── Q1_CAMERA_FPS
├── Q2B_CAMERA_FPS
├── Q5_LABEL_CAMERA_FPS
└── Q7_SIM_CAMERA_FPS
```

“质量校验树”是 Catalog 的动态 UI 视图。

## 7.2 RuleSet

RuleSet 是一个阶段 / 用途启用的 Rule 集合：

```text
Q1_PRE_COLLECTION
Q2A_ARCHIVE
Q3_TRANSFER
Q2B_RAW_HEALTH
Q4_STANDARDIZATION
Q5_LABEL
Q6_ANNOTATION
Q7_SIMULATION
```

同一个 QualityFactDefinition 可以被多个 Rule / RuleSet 复用。

---

# 8. Q1～Q7

| 阶段 | subject | QualityScanner | 主要 QualityFact | QualityRuleSet |
| --- | --- | --- | --- | --- |
| Q1 | Run | `q1-probe` | Topic / fps / timing / sync | `Q1_PRE_COLLECTION` |
| Q2A | RawData / SliceData | `q2a-archive` | file / checksum / coverage | `Q2A_ARCHIVE` |
| Q3 | RawData | `q3-arrival` | missing / extra / checksum | `Q3_TRANSFER` |
| Q2B | RawData | `q2b-central` | fps / gap / sync / content | `Q2B_RAW_HEALTH` |
| Q4 | Clip / Artifact | `q4-standardization` | coverage / schema / checksum / lineage | `Q4_STANDARDIZATION` |
| Q5 | Clip / Artifact | `q5-label-derived` | Clip-compatible Facts | `Q5_LABEL` |
| Q6 | AnnotationResult | `q6-annotation` | schema / geometry / track | `Q6_ANNOTATION` |
| Q7 | RawData / Artifact | `q7-simulation` | Topic / IMU / calibration / export | `Q7_SIMULATION` |

## 8.1 Q2B 的时序事实

scalar：

```text
sensor.camera.fps
    RAW_DATA × SPAN
    value_type = float
```

series：

```text
sensor.camera.fps_series
    RAW_DATA × SPAN
    value_type = series<float>
```

例如：

```text
scope = camera.front [10:00,10:01)
window = 1s
stride = 1s
resolution = 1s
```

granularity 都是 SPAN；resolution 描述 series 内部时间分辨率。

## 8.2 Q5 的跨对象派生

```text
RawData window QualityFacts
+
Clip lineage / scope
        ↓
Derived QualityScanner
        ↓
Clip QualityFact
        ↓
Q5_LABEL QualityRuleSet
```

## 8.3 Q6 的版本语义

```text
AnnotationResult v1
→ QualityFacts
→ QualityResults

AnnotationResult v2
→ QualityFacts
→ QualityResults
```

历史 append-only。

## 8.4 Q7 的产物独立性

```text
RawData Quality
≠
Simulation Artifact Quality
```

Simulation Artifact 转换后的 Topic / schema / checksum / completeness 由自身 Fact 判断。

---

# 9. 生命周期与版本

## 9.1 QualityFact

QualityFact 随 `quality.facts Artifact` 不可变发布。

同一 subject 可以存在：

```text
不同 Scanner
不同 Scanner version
不同 inputs
不同 scope
不同 FactDefinition version
```

产生的多个事实 Artifact。

## 9.2 QualityFactDefinition

Definition 语义变化：

```text
version++
```

旧 Definition 保留，旧 Fact 继续可追溯。

## 9.3 QualityRule

QualityRule 不可变：

```text
threshold / params / evaluator / severity / required_facts 改变
→ 新 rule_version
```

## 9.4 QualityRuleSet

RuleSet 固化 Rule version：

```text
Q5_LABEL@v5
→ Q5_LABEL_CAMERA_FPS@v7
```

集合变化：

```text
rule_set_version++
```

## 9.5 QualityResult

QualityResult append-only。

outcome：

```text
PASS
FAIL
UNKNOWN
NOT_APPLICABLE
```

severity：

```text
INFO
WARNING
CRITICAL
BLOCKER
```

## 9.6 quality\_status

Clip / Dataset 等对象上的：

```text
quality_status
```

是默认 QualityRuleSet 的聚合投影。

例如：

```text
存在 FAIL + BLOCKER / CRITICAL → FAIL
仅存在 FAIL + WARNING         → WARNING
全部 required Rule PASS / N/A → PASS
required Rule 存在 UNKNOWN    → UNKNOWN
```

权威来源仍是 QualityResult。

---

# 10. 对象存储

示例：

```text
adc-data-process-{env}/
└── quality/
    └── {tenant_id}/
        └── {yyyyMMdd}/
            └── {subject_type}/
                └── {subject_id}/
                    └── {scanner_id}/
                        └── {execution_id}/
                            ├── facts.parquet
                            └── data/
                                └── ...
```

`Artifact.storage_uri` 是权威物理入口；路径只承担存储组织，不承担业务关系推断。

---

# 附录 A：核心对象速查

| 对象 / 能力 | 职责 |
| --- | --- |
| **QualityScanner** | 读取输入并产生 QualityFact |
| **QualityFact** | 可复用、可追溯的事实实例 |
| **QualityFactDefinition** | 定义 Fact code / value\_type / target / semantics |
| **QualityFactDefinition Tree** | Fact taxonomy 与发现入口 |
| **QualityRule** | 对 Fact 做用途判断 |
| **QualityRule Catalog** | 多维组织 QualityRule |
| **QualityRuleSet** | 某阶段 / 用途启用的 Rule 集合 |
| **QualityEvaluator** | 执行复杂 QualityRule |
| **QualityResult** | 不可变规则判定 |
| **Artifact(type=quality.facts)** | 一次 Scanner 的事实物理产物与批次索引 |
| **ArtifactLineage** | 输入 Artifact 血缘 |
| **PipelineInstance** | 调度、状态、日志、失败与重试 |

# 附录 B：一句话总结

```text
QualityScanner 负责观察数据。
QualityFact 负责保存事实。
QualityFactDefinition Tree 负责定义平台能够观察什么。
Artifact(type=quality.facts) 负责保存一批事实及其输入与覆盖信息。
QualityRule 负责解释事实。
QualityRuleSet 负责定义某个阶段 / 用途执行哪些规则。
QualityResult 负责保存可复现的判断。
Pipeline 负责执行。
```