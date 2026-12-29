# Quality：Q1～Q7 Scanner 与规则参考

好看的 HTML版本：

[请至钉钉文档查看附件《Quality：Q1-Q7 Scanner与规则Catalog\_更新版.html》。](https://alidocs.dingtalk.com/i/nodes/G1DKw2zgV2e3M0P6Cvr3b5aQWB5r9YAn?iframeQuery=anchorId%3DX02mtsdsckv5sv5r1amajs)

## 1. 目标

本文维护 Q1～Q7 各质检布点的：

```text
subject
QualityScanner
QualityFact
QualityRule
QualityRuleSet
输入依赖
复用关系
```

统一运行时模型：

```text
930 业务对象
    ↓
QualityScanner
    ↓
QualityFact[]
    ↓
Artifact(type=quality.facts)
    ↓
QualityRule / QualityRuleSet
    ↓
QualityResult
```

控制面：

```text
QualityFactDefinition Tree
    定义“能观察什么”

QualityRule Catalog
    定义“如何判断”

QualityRuleSet
    定义“某个阶段 / 用途执行哪些规则”
```
---

# 2. Catalog 总览

| 阶段 | subject | 主要 QualityScanner | 主要 QualityFact | QualityRuleSet |
| --- | --- | --- | --- | --- |
| Q1 录制前探针 | Run | `q1-probe` | Topic / fps / timing / sync | `Q1_PRE_COLLECTION` |
| Q2A 归档轻检 | RawData / SliceData | `q2a-archive` | files / checksum / coverage | `Q2A_ARCHIVE` |
| Q3 传输验收 | RawData | `q3-arrival` | missing / extra / checksum mismatch | `Q3_TRANSFER` |
| Q2B 中央深检 | RawData | `q2b-central` | parse / fps / gap / sync / content | `Q2B_RAW_HEALTH` |
| Q4 标准化检查 | Clip / Artifact | `q4-standardization` | coverage / schema / checksum / lineage | `Q4_STANDARDIZATION` |
| Q5 送标准备 | Clip / Artifact | `q5-label-derived` | Clip-compatible QualityFacts | `Q5_LABEL` |
| Q6 标注结果 | AnnotationResult | `q6-annotation` | schema / geometry / track / stats | `Q6_ANNOTATION` |
| Q7 仿真交付 | RawData / Artifact | `q7-simulation` | Topic / IMU / calibration / export | `Q7_SIMULATION` |

QualityScanner 类型：

| 类型 | 说明 |
| --- | --- |
| **Direct Scanner** | 直接读取原始或标准化数据并计算 QualityFact。 |
| **Adapter Scanner** | 将已有 diagnostics、manifest、summary 等结果转换成 QualityFact。 |
| **Import Scanner** | 将车端工具、外部系统或历史质检结果导入为 QualityFact。 |
| **Derived Scanner** | 基于已有 QualityFact 与业务对象血缘派生目标对象的 QualityFact。 |

---

# 3. QualityFactDefinition Target 约定

每个 QualityFactDefinition 固定：

```text
target
=
object_types × granularity
```

支持的 granularity：

```text
WHOLE
SPAN
SAMPLE
```

| granularity | 语义 | QualityFact.scope |
| --- | --- | --- |
| `WHOLE` | 整个 subject | `None` |
| `SPAN` | subject 内一段连续范围 | `start_time_ns + end_time_ns` |
| `SAMPLE` | subject 内单个样本 | `sample_id` 和 / 或 `time_ns` |

`stream_key`、`sensor_key` 等属于 `scope` 的定位维度。

典型 Fact：

| QualityFact code | object\_types | granularity | value\_type |
| --- | --- | --- | --- |
| `recording.topic_names` | RUN | WHOLE | `list<string>` |
| `archive.file_keys` | RAW_DATA / SLICE_DATA | WHOLE | `list<string>` |
| `transfer.missing_object_keys` | RAW\_DATA | WHOLE | `list<string>` |
| `sensor.camera.fps` | RAW\_DATA / CLIP | SPAN | `float` |
| `sensor.camera.fps_series` | RAW\_DATA / CLIP | SPAN | `series<float>` |
| `sensor.lidar.point_count` | RAW\_DATA / CLIP | SAMPLE | `int` |
| `artifact.checksum_valid` | ARTIFACT | WHOLE | `bool` |
| `annotation.schema_valid` | ANNOTATION\_RESULT | WHOLE | `bool` |

---

# 4. Q1：录制前探针

## 4.1 subject

```text
RUN
```

## 4.2 输入

```text
短录 db3 / ebag
VehicleSensorProfile
设备信息
标定摘要
```

## 4.3 QualityScanner

```text
q1-probe
```

类型：

```text
Direct Scanner
```

## 4.4 推荐 QualityFact

| code | granularity | 说明 |
| --- | --- | --- |
| `recording.topic_names` | WHOLE | 实际 Topic 清单 |
| `sensor.camera.fps` | SPAN | Camera 时间窗 fps |
| `sensor.lidar.fps` | SPAN | LiDAR 时间窗 fps |
| `sensor.timestamp.backward_jump_count` | SPAN | 时间戳倒退次数 |
| `sensor.sync.max_delta_ms` | SPAN | Sensor 最大同步差 |
| `sensor.camera.red_ratio` | SAMPLE / SPAN | 单帧或窗口内容统计 |
| `sensor.lidar.point_count` | SAMPLE | 单帧点数 |

## 4.5 QualityRule

```text
Q1_REQUIRED_TOPICS
Q1_CAMERA_FPS
Q1_LIDAR_FPS
Q1_TIMESTAMP_MONOTONIC
Q1_SENSOR_SYNC
Q1_CAMERA_BASIC_CONTENT
Q1_LIDAR_BASIC_CONTENT
```

## 4.6 QualityRuleSet

```text
Q1_PRE_COLLECTION
```

Q1 QualityFact 描述短录样例的实际观测；VehicleSensorProfile 和阈值由 QualityRule 解释。

---

# 5. Q2A：归档轻检

## 5.1 subject

```text
RAW_DATA
SLICE_DATA
```

## 5.2 输入

```text
数据盘目录
BagFile / 文件索引
metadata
有限抽样
```

## 5.3 QualityScanner

```text
q2a-archive
```

类型：

```text
Direct Scanner / Adapter Scanner
```

## 5.4 推荐 QualityFact

| code | granularity | value\_type |
| --- | --- | --- |
| `archive.file_keys` | WHOLE | `list<string>` |
| `archive.file_sizes` | WHOLE | `map<string,int>` |
| `archive.file_checksums` | WHOLE | `map<string,string>` |
| `archive.file_count` | WHOLE | `int` |
| `archive.time_range` | WHOLE | `time_range` |
| `archive.recording_segments` | WHOLE | `list<time_range>` |
| `archive.container_parse_success` | WHOLE | `bool` |

## 5.5 QualityRule

```text
Q2A_REQUIRED_FILES
Q2A_FILE_SIZE
Q2A_CHECKSUM
Q2A_RECORDING_COVERAGE
Q2A_CONTAINER_READABLE
```

## 5.6 QualityRuleSet

```text
Q2A_ARCHIVE
```
---

# 6. Q3：传输验收

## 6.1 subject

```text
RAW_DATA
```

## 6.2 输入

```text
DataTransferPlan
Transfer Manifest
BOS Inventory
对象 metadata
```

## 6.3 QualityScanner

```text
q3-arrival
```

类型：

```text
Adapter Scanner
```

## 6.4 核心集合核对

```python
planned = set(plan.object_keys)
arrived = set(bos_inventory.object_keys)

missing = planned - arrived
extra = arrived - planned
matched = planned & arrived
```

对 matched 再核对：

```text
size
checksum
ETag
registration
```

## 6.5 推荐 QualityFact

| code | granularity | value\_type |
| --- | --- | --- |
| `transfer.planned_object_keys` | WHOLE | `list<string>` |
| `transfer.arrived_object_keys` | WHOLE | `list<string>` |
| `transfer.missing_object_keys` | WHOLE | `list<string>` |
| `transfer.extra_object_keys` | WHOLE | `list<string>` |
| `transfer.checksum_mismatch_keys` | WHOLE | `list<string>` |
| `transfer.size_mismatch_keys` | WHOLE | `list<string>` |

## 6.6 QualityRule

```text
Q3_OBJECT_SET_COMPLETE
Q3_NO_EXTRA_OBJECT
Q3_CHECKSUM_MATCH
Q3_SIZE_MATCH
Q3_REGISTRATION_COMPLETE
```

## 6.7 QualityRuleSet

```text
Q3_TRANSFER
```
---

# 7. Q2B：中央深检

## 7.1 subject

```text
RAW_DATA
```

## 7.2 输入

```text
Q3 已确认到达的 BOS 对象
calibration
时间参考
semantic config
```

## 7.3 QualityScanner

```text
q2b-central
```

类型：

```text
Direct Scanner
```

Q2B 可以按 camera / lidar / timing / sync 等能力拆成多个可并行 Scanner，最终都发布独立 `quality.facts` Artifact。

## 7.4 推荐 QualityFact

```text
container.parse_success
topic.names
topic.message_count

sensor.camera.fps
sensor.camera.fps_series
sensor.camera.max_gap_ms
sensor.camera.decode_success_ratio
sensor.camera.red_ratio

sensor.lidar.fps
sensor.lidar.point_count
sensor.lidar.empty_frame_ratio

sensor.timestamp.backward_jump_count
sensor.timestamp.max_gap_ms

sensor.sync.max_delta_ms
sensor.sync.p95_delta_ms

calibration.ref
```

## 7.5 SPAN 与 series

窗口标量：

```text
sensor.camera.fps
    RAW_DATA × SPAN
    value_type = float

camera.front [10:00:00,10:00:01) fps=14.8
camera.front [10:00:01,10:00:02) fps=14.2
camera.front [10:00:02,10:00:03) fps=13.1
```

时序：

```text
sensor.camera.fps_series
    RAW_DATA × SPAN
    value_type = series<float>

scope
    camera.front [10:00:00,10:01:00)

value
    window = 1s
    stride = 1s
    resolution = 1s
    60 个 fps 值
```

`granularity` 描述一条 QualityFact 的挂载范围；`window / stride / resolution` 描述计算与时序分辨率。

## 7.6 QualityRule

```text
Q2B_CONTAINER_READABLE
Q2B_REQUIRED_TOPICS
Q2B_CAMERA_FPS
Q2B_CAMERA_GAP
Q2B_LIDAR_FPS
Q2B_LIDAR_POINT_COUNT
Q2B_TIMESTAMP_CONTINUITY
Q2B_SENSOR_SYNC
Q2B_CALIBRATION_AVAILABLE
```

## 7.7 QualityRuleSet

```text
Q2B_RAW_HEALTH
```
---

# 8. Q4：Clip / Artifact 检查

## 8.1 subject

```text
CLIP
ARTIFACT
```

具体物理产物版本检查使用：

```text
subject = ARTIFACT
```

## 8.2 输入

```text
clip_manifest.json
artifacts.json
checksums.jsonl
diagnostics/*
aligned/*/quality_summary
```

## 8.3 QualityScanner

```text
q4-standardization
```

类型：

```text
Adapter Scanner
```

## 8.4 推荐 QualityFact

Clip：

```text
clip.source_coverage_ratio
clip.topic_names
clip.time_range
```

Artifact：

```text
artifact.schema_valid
artifact.checksum_valid
artifact.message_count
artifact.time_range
artifact.lineage_valid
artifact.complete
```

典型 target：

```text
clip.source_coverage_ratio
    CLIP × WHOLE

artifact.schema_valid
    ARTIFACT × WHOLE
```

## 8.5 QualityRule

```text
Q4_CLIP_SOURCE_COVERAGE
Q4_REQUIRED_TOPICS
Q4_MESSAGE_CONSERVATION
Q4_ARTIFACT_SCHEMA
Q4_ARTIFACT_CHECKSUM
Q4_ARTIFACT_LINEAGE
Q4_ARTIFACT_COMPLETE
Q4_ALIGNMENT_COVERAGE
```

## 8.6 QualityRuleSet

```text
Q4_STANDARDIZATION
```

QualityFact 绑定具体 Artifact 版本；例如 `parsed.camera v3` 的事实只描述 v3。

---

# 9. Q5：送标准备

## 9.1 subject

```text
CLIP
ARTIFACT
```

## 9.2 输入

```text
LabelSpec
当前 Clip / Artifact
Clip-compatible QualityFacts
```

## 9.3 QualityScanner

```text
q5-label-derived
```

类型：

```text
Derived Scanner
```

该 Scanner 基于 RawData 细粒度 QualityFact、Clip source/time lineage 与 Clip scope 产生 Clip 级 QualityFact。

## 9.4 推荐 QualityFact

```text
sensor.camera.fps
sensor.camera.max_gap_ms
sensor.lidar.point_count
clip.source_coverage_ratio
artifact.schema_valid
artifact.checksum_valid
```

## 9.5 QualityRule

```text
Q5_LABEL_REQUIRED_SENSORS
Q5_LABEL_TIME_COVERAGE
Q5_LABEL_CAMERA_FPS
Q5_LABEL_LIDAR_HEALTH
Q5_LABEL_ARTIFACT_VALID
Q5_LABEL_BATCH_READY
```

## 9.6 QualityRuleSet

```text
Q5_LABEL
```

RawData 整体统计不能直接用于局部 Clip；QualityRule 只消费 subject / inputs / scope / version 兼容的 QualityFact。

---

# 10. Q6：标注结果

## 10.1 subject

```text
ANNOTATION_RESULT
```

## 10.2 输入

```text
AnnotationResult
LabelSchema
LabelSpec
Validator Contract
Geometry Contract
```

## 10.3 QualityScanner

```text
q6-annotation
```

类型：

```text
Direct Scanner / Adapter Scanner
```

## 10.4 推荐 QualityFact

```text
annotation.schema_valid
annotation.object_count
annotation.invalid_geometry_count
annotation.track_break_count
annotation.required_attribute_missing_count
annotation.class_distribution
annotation.empty_frame_count
```

Contract-relative QualityFact 在 `details` 中绑定实际 Schema / Validator / Contract 版本。

## 10.5 QualityRule

```text
Q6_SCHEMA
Q6_REQUIRED_ATTRIBUTES
Q6_GEOMETRY
Q6_TRACK_CONTINUITY
Q6_EMPTY_FRAME
Q6_CLASS_DISTRIBUTION
Q6_REWORK_ACCEPTANCE
```

## 10.6 QualityRuleSet

```text
Q6_ANNOTATION
```

每个 AnnotationResult 版本独立产生 QualityFact 与 QualityResult，历史结果 append-only。

---

# 11. Q7：仿真交付

## 11.1 subject

```text
RAW_DATA
ARTIFACT(export.simulation_package)
```

## 11.2 输入

```text
Simulation Profile
Raw Bag
或
当前 Simulation Artifact
```

## 11.3 QualityScanner

```text
q7-simulation
```

类型：

```text
Direct Scanner / Adapter Scanner
```

## 11.4 推荐 QualityFact

```text
simulation.topic_names
simulation.time_range
simulation.imu_available
simulation.calibration_available
simulation.required_field_presence
simulation.schema_valid
simulation.checksum_valid
simulation.export_complete
```

## 11.5 QualityRule

```text
Q7_REQUIRED_TOPICS
Q7_TIME_COVERAGE
Q7_IMU
Q7_CALIBRATION
Q7_REQUIRED_FIELDS
Q7_EXPORT_SCHEMA
Q7_EXPORT_CHECKSUM
Q7_DELIVERY_COMPLETE
```

## 11.6 QualityRuleSet

```text
Q7_SIMULATION
```

RawData 与 Simulation Artifact 分别拥有自己的 QualityFact；转换 / 导出后的 Artifact 由自身事实证明质量。

---

# 12. QualityFact 复用关系

直接复用要求：

```text
subject 兼容
inputs 兼容
scope 兼容
QualityFactDefinition version 兼容
semantic dependency 兼容
```

典型：

```text
Q2B RawData QualityFact
→ 多个 RawData QualityRule
```

跨对象：

```text
RawData QualityFacts
    ↓
Clip Derived QualityScanner
    ↓
Clip QualityFact
    ↓
Q5 QualityRule
```

Artifact Fact 跨阶段复用时必须引用同一个 Artifact 版本。

---

# 13. QualityFactDefinition Tree：建议首批 Codes

```text
QualityFact
│
├── recording
│   ├── topic_names
│   ├── time_range
│   └── duration
│
├── archive
│   ├── file_keys
│   ├── file_sizes
│   ├── file_checksums
│   ├── file_count
│   ├── time_range
│   └── recording_segments
│
├── transfer
│   ├── planned_object_keys
│   ├── arrived_object_keys
│   ├── missing_object_keys
│   ├── extra_object_keys
│   ├── checksum_mismatch_keys
│   └── size_mismatch_keys
│
├── sensor
│   ├── camera
│   │   ├── fps
│   │   ├── fps_series
│   │   ├── max_gap_ms
│   │   ├── decode_success_ratio
│   │   └── red_ratio
│   ├── lidar
│   │   ├── fps
│   │   ├── point_count
│   │   └── empty_frame_ratio
│   ├── timestamp
│   │   ├── backward_jump_count
│   │   └── max_gap_ms
│   └── sync
│       ├── max_delta_ms
│       └── p95_delta_ms
│
├── clip
│   └── source_coverage_ratio
│
├── artifact
│   ├── schema_valid
│   ├── checksum_valid
│   ├── message_count
│   ├── lineage_valid
│   └── complete
│
├── annotation
│   ├── schema_valid
│   ├── object_count
│   ├── invalid_geometry_count
│   ├── track_break_count
│   ├── required_attribute_missing_count
│   └── class_distribution
│
└── simulation
    ├── topic_names
    ├── time_range
    ├── imu_available
    ├── calibration_available
    ├── schema_valid
    └── export_complete
```

Tree 按事实语义域组织；Q1～Q7 通过 QualityRule Catalog / QualityRuleSet 组织。

---

# 14. QualityRule Catalog

QualityRule category 统一使用：

```text
stage
domain
use_case
subject_type
severity
```

示例：

```yaml
code: Q5_LABEL_CAMERA_FPS
version: 7

required_facts:
  - sensor.camera.fps@2

evaluator: min_value@2

params:
  min_value: 14.0

severity: BLOCKER

category:
  stage: Q5
  domain: sensor.camera
  use_case: LABEL
  subject_type: CLIP
```

同一 Rule Catalog 可以按 stage、domain、use\_case 等维度生成不同树形视图。

---

# 15. Catalog 维护规则

新增检查能力：

```text
1. 在 QualityFactDefinition Tree 中查找是否已有可复用 Fact。
2. 有兼容 Fact → 新增 / 调整 QualityRule。
3. 无兼容 Fact → 新增 QualityFactDefinition + QualityScanner 产出。
4. 将 QualityRule 加入对应 QualityRuleSet。
```

Fact Definition：

```text
稳定表达“观察什么”
不包含用途阈值
不按 Q1～Q7 重复定义
```

QualityRule：

```text
表达用途判断
固化 required_facts / evaluator / params / severity / category / version
```

QualityRuleSet：

```text
表达一个阶段 / 用途实际启用的 QualityRule 集合
规则引用固定到明确版本
```

QualityFact：

```text
WHOLE / SPAN / SAMPLE 粒度明确
subject / scope 明确
Contract-relative Fact 绑定契约版本
```