# Quality：Python SDK 设计参考

好看的 HTML版本：

[请至钉钉文档查看附件《Quality：Python SDK开发者手册\_更新版.html》。](https://alidocs.dingtalk.com/i/nodes/YQBnd5ExVE7yDxvBC6ZGvMx08yeZqMmz?iframeQuery=anchorId%3DX02mtsdt07xtrbufysruwh)

## 1. 目标

本文面向 QualityScanner / QualityEvaluator 开发者，说明：

```text
如何定义和产出 QualityFact
如何开发 QualityScanner
如何运行 Scanner
如何表达 scalar / series Fact
如何开发 QualityEvaluator
如何执行 QualityRule / QualityRuleSet
如何本地测试
如何处理异常
```

SDK namespace：

```python
adc.data.quality
```

推荐：

```python
from adc.data import quality
```
---

# 2. 开发者心智模型

```text
930 已有业务对象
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
    定义 code / value_type / target / semantics

QualityRule Catalog
    定义 required_facts / evaluator / params / severity

QualityRuleSet
    定义某个阶段 / 用途启用哪些 QualityRule
```

最常用 API：

```python
quality.QualityFact
quality.QualityRule
quality.QualityRuleSet
quality.QualityResult

quality.BaseQualityScanner
quality.BaseQualityEvaluator

quality.execute_scanner(...)
quality.evaluate(...)
```
---

# 3. subject / inputs / scope

`subject` 与 `inputs` 直接使用 930 已有业务对象。

```python
artifact = quality.execute_scanner(
    CameraHealthScanner(),
    subject=raw_data,
    inputs=[raw_bag_artifact],
    scope={
        "start_time_ns": start_ns,
        "end_time_ns": end_ns,
    },
    pipeline_instance_id=pipeline_instance_id,
)
```

常见 subject：

```text
Run
RawData
SliceData
Clip
Artifact
AnnotationResult
DatasetVersion
```

检查具体物理版本时，subject 使用对应 Artifact 实例。

## 3.1 scope

WHOLE：

```python
scope = None
```

SPAN：

```python
scope = {
    "stream_key": "camera.front",
    "start_time_ns": t1,
    "end_time_ns": t2,
}
```

SAMPLE：

```python
scope = {
    "stream_key": "lidar.front",
    "sample_id": "frame-1001",
    "time_ns": t,
}
```

时间范围使用：

```text
[start_time_ns, end_time_ns)
```
---

# 4. QualityFactDefinition

QualityFactDefinition Registry 的稳定字段：

```text
code
version
value_type
unit
target
description
status
```

`target`：

```text
object_types × granularity
```

granularity：

```text
WHOLE
SPAN
SAMPLE
```

示例：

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

开发者使用稳定 Fact code；Runtime 根据 Definition 校验 `subject / scope / value / unit`。

---

# 5. QualityFact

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

要求：

```text
code 已登记在 QualityFactDefinition Tree
subject 类型符合 target.object_types
scope 符合 target.granularity
value 符合 value_type
时间范围使用半开区间
```

## 5.1 Contract-relative QualityFact

```python
quality.QualityFact(
    code="annotation.schema_valid",
    subject=annotation_result,
    scope=None,
    value=True,
    details={
        "schema": "3d-box@v7",
        "validator": "annotation-validator@2.1",
    },
)
```

Fact 依赖技术契约时，`details` 固化实际 Schema / Contract / Validator 版本。

## 5.2 refs

辅助引用：

```python
quality.QualityFact(
    code="sensor.camera.red_ratio",
    subject=raw_data,
    scope=sample_scope,
    value=0.72,
    refs=[
        "data/red_sample_001.jpg",
    ],
)
```

`refs` 用于诊断文件、样例数据或其他 Artifact 引用。

---

# 6. granularity

## 6.1 WHOLE

```python
quality.QualityFact(
    code="transfer.missing_object_keys",
    subject=raw_data,
    scope=None,
    value=missing_keys,
)
```

Definition：

```yaml
target:
  object_types: [RAW_DATA]
  granularity: WHOLE
```

## 6.2 SPAN

```python
quality.QualityFact(
    code="sensor.camera.fps",
    subject=raw_data,
    scope={
        "stream_key": "camera.front",
        "start_time_ns": t0,
        "end_time_ns": t1,
    },
    value=14.8,
    unit="Hz",
)
```

Definition：

```yaml
target:
  object_types: [RAW_DATA, CLIP]
  granularity: SPAN
```

## 6.3 SAMPLE

```python
quality.QualityFact(
    code="sensor.lidar.point_count",
    subject=raw_data,
    scope={
        "stream_key": "lidar.front",
        "sample_id": frame_id,
        "time_ns": t,
    },
    value=82341,
)
```

Definition：

```yaml
target:
  object_types: [RAW_DATA, CLIP]
  granularity: SAMPLE
```

`stream_key / sensor_key` 是 scope 定位字段，不属于 granularity。

---

# 7. scalar 与 series

## 7.1 scalar SPAN Fact

每秒一个 fps：

```python
quality.QualityFact(
    code="sensor.camera.fps",
    subject=raw_data,
    scope={
        "stream_key": "camera.front",
        "start_time_ns": t0,
        "end_time_ns": t1,
    },
    value=14.8,
    unit="Hz",
)
```

对应：

```text
granularity = SPAN
scope = 1s
value_type = float
```

## 7.2 series SPAN Fact

一分钟内每秒一个 fps 值：

```python
quality.QualityFact(
    code="sensor.camera.fps_series",
    subject=raw_data,
    scope={
        "stream_key": "camera.front",
        "start_time_ns": t0,
        "end_time_ns": t60,
    },
    value={
        "window_ns": 1_000_000_000,
        "stride_ns": 1_000_000_000,
        "resolution_ns": 1_000_000_000,
        "points": [
            {"start_time_ns": t0, "end_time_ns": t1, "value": 14.8},
            {"start_time_ns": t1, "end_time_ns": t2, "value": 14.2},
        ],
    },
    unit="Hz",
)
```

对应：

```text
granularity = SPAN
scope = 1min
value_type = series<float>
resolution = 1s
```

`window / stride / resolution` 描述计算与序列分辨率，不属于 granularity。

大型 series 可将数据写入 `quality.facts/data/*`，QualityFact 通过 `refs` 指向 payload。

---

# 8. BaseQualityScanner

最小 Scanner：

```python
from adc.data import quality

class CameraFpsScanner(quality.BaseQualityScanner):
    scanner_id = "camera-fps"
    scanner_version = "1.0.0"

    def scan(self, ctx):
        frames = ctx.input.camera("front_wide")

        yield quality.QualityFact(
            code="sensor.camera.fps",
            subject=ctx.subject,
            scope={
                "start_time_ns": ctx.scope["start_time_ns"],
                "end_time_ns": ctx.scope["end_time_ns"],
                "stream_key": "camera.front_wide",
            },
            value=calculate_fps(frames),
            unit="Hz",
        )
```

QualityScanner 只产 QualityFact；QualityRule 负责 PASS / FAIL 解释。

## 8.1 Scanner 类型

| 类型 | 说明 |
| --- | --- |
| Direct Scanner | 直接读取原始或标准化数据并计算 QualityFact。 |
| Adapter Scanner | 将 diagnostics / manifest / summary 转为 QualityFact。 |
| Import Scanner | 将车端工具、外部系统或历史结果导入为 QualityFact。 |
| Derived Scanner | 基于已有 QualityFact 与业务对象血缘派生目标对象 QualityFact。 |

---

# 9. Scanner Context

Runtime 向 Scanner 提供：

```python
ctx.subject
ctx.inputs
ctx.scope
ctx.input
ctx.pipeline_instance_id
ctx.runtime_metadata
```

其中：

```text
ctx.subject
    当前检查对象

ctx.inputs
    本次执行冻结的输入对象

ctx.scope
    requested scope

ctx.input
    Runtime 提供的数据访问接口
```

QualityScanner 使用已有 PipelineInstance 执行。

---

# 10. execute\_scanner()

```python
artifact = quality.execute_scanner(
    CameraFpsScanner(),
    subject=raw_data,
    inputs=[raw_bag_artifact],
    scope={
        "start_time_ns": start_ns,
        "end_time_ns": end_ns,
    },
    pipeline_instance_id=pipeline_instance_id,
)
```

返回：

```text
Artifact(type=quality.facts)
```

Runtime：

```text
1. 校验 subject / inputs / scope
2. 解析 QualityFactDefinition
3. 判断是否已有兼容 quality.facts Artifact
4. 调用 QualityScanner.scan()
5. 校验 QualityFact
6. 写 QualityFact payload
7. 注册 Artifact(type=quality.facts)
8. 写 ArtifactLineage
9. 原子发布
```

Artifact 发布单位：

```text
一次 QualityScanner 原子执行
=
一个 quality.facts Artifact
```

失败时不发布部分 QualityFact。

---

# 11. quality.facts Artifact

Artifact metadata：

```json
{
  "scanner_id": "camera-fps",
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
    "sensor.camera.fps"
  ],
  "fact_definition_versions": {
    "sensor.camera.fps": 2
  },
  "fact_count": 60
}
```

默认 payload：

```text
quality.facts/
└── facts.parquet
```

大型时序 / 明细：

```text
quality.facts/
├── facts.parquet
└── data/
    └── camera_front_fps.parquet
```

Artifact.metadata 负责批次级粗定位，payload 负责单条 QualityFact 精确读取。

---

# 12. Scanner 幂等与重扫

结果身份由：

```text
subject
inputs
scope
scanner_id
scanner_version
QualityFactDefinition versions
影响 QualityFact 语义的 semantic config
```

决定。

重扫条件：

```text
输入版本 / checksum 变化
scope 变化
Scanner 事实语义变化
QualityFactDefinition 变化
Schema / Contract 变化
semantic config 变化
```

QualityRule threshold / severity / use\_case 变化直接复用兼容 QualityFact 重新 evaluate。

---

# 13. 0 QualityFact

Scanner 可以返回空 iterable。

Runtime 仍记录：

```text
requested_scope
inspected_scope
uncovered_ranges
fact_count = 0
```

例如：

```text
完整检查 60s
没有冻结事件
→ 0 QualityFact
```
---

# 14. Adapter Scanner 示例

```python
class ClipDiagnosticsScanner(quality.BaseQualityScanner):
    scanner_id = "clip-diagnostics"
    scanner_version = "1.0.0"

    def scan(self, ctx):
        diag = ctx.input.read_json(
            "diagnostics/channel_summary.json"
        )

        yield quality.QualityFact(
            code="artifact.message_count",
            subject=ctx.subject,
            scope=None,
            value=diag["message_count"],
        )
```
---

# 15. Derived Scanner 示例

```python
class ClipCameraFpsScanner(quality.BaseQualityScanner):
    scanner_id = "clip-camera-fps-derived"
    scanner_version = "1.0.0"

    def scan(self, ctx):
        raw_facts = ctx.input.quality_facts(
            code="sensor.camera.fps",
            subject=ctx.input.raw_data,
            scope=ctx.input.clip_source_scope,
        )

        yield quality.QualityFact(
            code="sensor.camera.fps",
            subject=ctx.subject,
            scope=ctx.scope,
            value=aggregate_fps(raw_facts),
            unit="Hz",
        )
```

跨 subject 时通过 Derived Scanner 产生目标 subject 的新 QualityFact。

---

# 16. Q3 Scanner 示例

```python
class TransferArrivalScanner(quality.BaseQualityScanner):
    scanner_id = "transfer-arrival"
    scanner_version = "1.0.0"

    def scan(self, ctx):
        planned = set(ctx.input.plan.object_keys)
        arrived = set(ctx.input.bos.object_keys)

        yield quality.QualityFact(
            code="transfer.missing_object_keys",
            subject=ctx.subject,
            scope=None,
            value=sorted(planned - arrived),
        )

        yield quality.QualityFact(
            code="transfer.extra_object_keys",
            subject=ctx.subject,
            scope=None,
            value=sorted(arrived - planned),
        )
```

对象集合差异直接作为 Fact；计数属于派生统计。

---

# 17. QualityRule

```python
quality.QualityRule(
    code="LABEL_CAMERA_FPS",
    version="v7",

    required_facts=[
        "sensor.camera.fps@v2",
    ],

    evaluator="min_value@v2",

    params={
        "min_value": 14.0,
    },

    severity="BLOCKER",

    category={
        "stage": "Q5",
        "domain": "sensor.camera",
        "use_case": "LABEL",
        "subject_type": "CLIP",
    },
)
```

QualityRule 固化：

```text
required_facts
evaluator + version
params
severity
category
version
```
---

# 18. QualityRuleSet

```python
quality.QualityRuleSet(
    code="Q5_LABEL",
    version="v5",
    rules=[
        "Q5_LABEL_REQUIRED_SENSORS@v3",
        "Q5_LABEL_CAMERA_FPS@v7",
        "Q5_LABEL_LIDAR_HEALTH@v4",
        "Q5_LABEL_ARTIFACT_VALID@v2",
    ],
)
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
---

# 19. BaseQualityEvaluator

简单规则使用内置 Evaluator：

```text
min_value
max_value
equals
contains
```

复杂规则：

```python
class SensorSyncEvaluator(quality.BaseQualityEvaluator):
    evaluator_id = "sensor-sync"
    evaluator_version = "2.1.0"

    def evaluate(self, *, subject, scope, facts, rule):
        camera_ts = facts.require("sensor.camera.timestamps")
        lidar_ts = facts.require("sensor.lidar.timestamps")

        stats = calculate_sync(camera_ts, lidar_ts)

        if stats["p95_delta_ms"] > rule.params["max_p95_ms"]:
            return quality.QualityResult(
                outcome="FAIL",
                reason="SYNC_DIFF_EXCEEDED",
                details=stats,
            )

        return quality.QualityResult(
            outcome="PASS",
            details=stats,
        )
```

QualityEvaluator 负责：

```text
多 QualityFact 联合判断
聚合
复杂时间逻辑
reason
details
```
---

# 20. QualityResult

字段：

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

`fact_refs`：

```text
artifact_id + fact_id
```

例如：

```python
quality.QualityResult(
    subject=clip,
    scope=clip_scope,
    rule_code="LABEL_CAMERA_FPS",
    rule_version="v7",
    fact_refs=[
        {
            "artifact_id": 9001,
            "fact_id": "a6c18af7-...",
        }
    ],
    outcome="PASS",
    severity="BLOCKER",
)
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

`FAIL + WARNING` 表示规则未满足但非阻塞；`FAIL + BLOCKER` 表示阻断。

---

# 21. evaluate()

单 Rule：

```python
result = quality.evaluate(
    subject=clip,
    scope=clip_scope,
    rule="LABEL_CAMERA_FPS@v7",
)
```

RuleSet：

```python
results = quality.evaluate(
    subject=clip,
    scope=clip_scope,
    rule_set="Q5_LABEL@v5",
)
```

Runtime：

```text
QualityRule / QualityRuleSet
    ↓
required_facts
    ↓
查询 subject 对应 quality.facts Artifact
    ↓
按 inputs / scope / fact code / Definition version 过滤
    ↓
加载兼容 QualityFact
    ↓
QualityEvaluator
    ↓
QualityResult
```

缺 required Fact 或 coverage 不足：

```text
UNKNOWN
```
---

# 22. Fact 兼容

直接消费要求：

```text
subject 兼容
inputs 兼容
scope 兼容
QualityFactDefinition version 兼容
semantic dependency 兼容
```

以下不成立：

```text
RawData overall fps
→ 直接判断局部 Clip
```

跨对象通过 Derived Scanner 产生目标对象 Fact。

---

# 23. InMemory Runtime / 本地测试

推荐：

```python
runtime = quality.InMemoryRuntime()

artifact = runtime.execute_scanner(
    CameraFpsScanner(),
    subject=raw_data,
    inputs=[raw_bag_artifact],
    scope=scope,
)
```

测试至少覆盖：

```text
QualityFact 数量
code / value
target / granularity 校验
scope
Scanner version
0 QualityFact
异常
Artifact 原子发布
```
---

# 24. Runnable Demo 验收

最小 Demo：

```text
1. QualityRule threshold 改变不重跑 QualityScanner。
2. 输入 Artifact 改变产生新的 quality.facts Artifact。
3. 不兼容 scope 的 QualityFact 不被误用。
4. Scanner 中途失败不发布部分 quality.facts。
5. Q3 正确识别 missing / extra。
6. QualityResult 可由 fact_refs + rule_version 复现。
7. RAW_DATA × SPAN 与 CLIP × SPAN 不隐式混用。
8. scalar fps 与 fps_series 保持独立稳定的 value_type。
```
---

# 25. 错误模型

| 异常 | 场景 | 处理 |
| --- | --- | --- |
| `QualityValidationError` | Fact code / target / value / scope 非法 | 修复 Scanner / Definition |
| `QualityInputError` | 输入缺失 / checksum 不一致 | 修复输入 |
| `QualityScannerError` | Scanner 运行异常 | Pipeline FAILED |
| `QualityWriteError` | BOS / Artifact 注册失败 | 按 retryable 重试 |
| `QualityFactNotFound` | Rule 缺兼容 Fact | UNKNOWN / 触发 Scanner |
| `QualityEvaluationError` | Evaluator 异常 | 不提交 QualityResult |

原则：

```text
Scanner 不吞未知异常。
无法确认 Artifact 完整性时不发布。
Evaluator 无法完成判断时不伪造 PASS / FAIL。
```
---

# 26. 推荐包结构

```text
adc/
└── data/
    └── quality/
        ├── __init__.py
        ├── model.py
        │   ├── QualityFact
        │   ├── QualityRule
        │   ├── QualityRuleSet
        │   └── QualityResult
        ├── scanner.py
        │   └── BaseQualityScanner
        ├── evaluator.py
        │   └── BaseQualityEvaluator
        ├── runtime.py
        │   ├── execute_scanner()
        │   └── evaluate()
        ├── registry.py
        │   └── QualityFactDefinitionClient
        └── errors.py
```
---

# 27. 开发 Checklist

## QualityScanner

*   [ ] subject 是明确的 930 业务对象。
    
*   [ ] inputs 固定到明确版本 / Artifact。
    
*   [ ] scope 使用绝对时间和半开区间。
    
*   [ ] scanner\_id 稳定。
    
*   [ ] Fact 语义变化时升级 scanner\_version。
    
*   [ ] Scanner 只产 QualityFact。
    
*   [ ] 0 Fact 时覆盖信息完整。
    
*   [ ] 发布以完整 `quality.facts` Artifact 为原子单位。
    

## QualityFact

*   [ ] code 已登记在 QualityFactDefinition Tree。
    
*   [ ] target.object\_types 匹配 subject。
    
*   [ ] granularity 与 scope 匹配。
    
*   [ ] value / unit 符合 Definition。
    
*   [ ] Contract-relative Fact 固化契约版本。
    
*   [ ] series 的 window / stride / resolution 明确。
    

## QualityRule / QualityEvaluator

*   [ ] required\_facts 明确。
    
*   [ ] Evaluator version 固定。
    
*   [ ] category 明确。
    
*   [ ] 缺 Fact 返回 UNKNOWN。
    
*   [ ] 只消费兼容 Fact。
    

## QualityRuleSet

*   [ ] code / version 稳定。
    
*   [ ] rules 固化到明确 QualityRule version。
    
*   [ ] 对应明确 stage / use\_case。
    

## QualityResult

*   [ ] fact_refs 使用 \`artifact_id + fact\_id\`。
    
*   [ ] QualityRule version 固化。
    
*   [ ] outcome 使用 PASS / FAIL / UNKNOWN / NOT\_APPLICABLE。
    
*   [ ] severity 与 outcome 分离。
    
*   [ ] 历史结果 append-only。