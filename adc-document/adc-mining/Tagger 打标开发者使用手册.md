# Tagger 打标开发者使用手册

[请至钉钉文档查看附件《Tagger 打标开发者使用手册.html》。](https://alidocs.dingtalk.com/i/nodes/ZgpG2NdyVXMzvA3XC7OdBlNQJMwvDqPk?iframeQuery=anchorId%3DX02mtwa640o6z9pqsxrjw)

> 适用范围：`adc.data` 与 `adc.tag` Python SDK  
适用读者：规则、模型、VLM、Embedding 和结果提取类 Tagger 的开发者  
最后更新：2026-07-29

## 1. 这套框架解决什么问题

Tagger 开发者只需要完成一件事：读取一个 Clip，返回它的 Tag 结果。

```text
Clip -> tagger.tag(clip) -> Iterable[TagAssertion]
```

Clip 打开、PipelineInstance 绑定、结果分批、HTTP 写入、失败重试和最终提交由框架处理。

推荐的最小开发方式是：

1.  继承 `BaseTagger`。
    
2.  声明 `tagger_id` 和 `tagger_version`。
    
3.  实现 `tag(clip)`，使用 `yield` 返回 `TagAssertion`。
    
4.  本地使用 `FakeTagWriteTransport` 验证。
    
5.  由 Pipeline Adapter 调用 `execute_tagger()` 正式执行。
    

## 2. 开发者需要理解的最小模型

```mermaid
flowchart LR
  PI["PipelineInstance"] --> E["execute_tagger()"]
  IDS["Clip id / clip_no"] --> E
  E --> C["adc.data.Clip"]
  C --> T["BaseTagger.tag()"]
  T --> A["TagAssertion"]
  A --> W["TagWriteSession"]
  W --> J["Java putTags"]
  J --> R["TagCommitReceipt"]
```

一条 `TagAssertion` 由三部分组成：

```text
TagDefinition code + Result Target + TagValue
```

例如：

```python
adc.tag.TagAssertion(
    tag_definition_code="scene.weather",
    target=adc.tag.ClipTarget(
        clip_id=clip.id,
        start_time_ns=clip.start_time_ns,
        end_time_ns=clip.end_time_ns,
    ),
    value="RAINY",
    confidence=0.96,
)
```

*   `tag_definition_code` 说明“这是什么标签”。
    
*   `target` 说明“标签描述 Clip 中哪一部分”。
    
*   `value` 只保存标签值。
    

## 3. 安装和配置

在仓库中安装参考 SDK：

```bash
python -m pip install -e sdk/python
```

导入统一使用：

```python
import adc
```

本地开发时配置 Clip 根目录：

```python
adc.data.configure(root="/data/clip-output")
```

生产环境由 ADC Data 服务解析 Clip：

```python
adc.data.configure(
    endpoint="https://adc.example.com",
    token=data_token,
)
```

Tag 写入使用独立的 Transport：

```python
tag_transport = adc.tag.HttpTagWriteTransport(
    endpoint="https://adc.example.com/api/v1/tags:put",
    token=tag_token,
)
```

## 4. 五分钟实现一个 Tagger

下面的 Tagger 读取 `chassis.vehicle_body` Topic，为每条消息生成一个车速 SAMPLE Tag。

```python
from collections.abc import Iterable
from typing import ClassVar

import adc


class VehicleSpeedTagger(adc.tag.BaseTagger):
    tagger_id: ClassVar[str] = "vehicle-speed-rule"
    tagger_version: ClassVar[str] = "1.0.0"

    def tag(
        self,
        clip: adc.data.Clip,
    ) -> Iterable[adc.tag.TagAssertion]:
        stream_key = "chassis.vehicle_body"

        for message in clip.topic(stream_key):
            if message.timestamp_ns is None:
                continue

            payload = message.as_dict()
            yield adc.tag.TagAssertion(
                tag_definition_code="vehicle.speed",
                target=adc.tag.SampleTarget(
                    clip_id=clip.id,
                    time_ns=message.timestamp_ns,
                    stream_key=stream_key,
                    sample_id=message.sample_id,
                ),
                value=float(payload["vehicle_speed_mps"]),
            )
```

这个类中没有 HTTP、批次和提交代码。`tag()` 可以返回列表，也可以像示例一样返回生成器；结果较多时推荐使用 `yield`，框架可以逐条消费并自动分批。

正式执行：

```python
receipt = adc.tag.execute_tagger(
    VehicleSpeedTagger(),
    clips=[1001, 1002],
    pipeline_instance_id=pipeline_instance_id,
    tag_tree_version=tag_tree_version,
    transport=tag_transport,
)

print(receipt.commit_id)
print(receipt.assertion_count)
```

`clips` 可以是一个 `id`、一个 `clip_no`，也可以是它们的 iterable：

```python
adc.tag.execute_tagger(tagger, clips=1001, ...)
adc.tag.execute_tagger(tagger, clips="clip_E2521_...", ...)
adc.tag.execute_tagger(tagger, clips=[1001, 1002], ...)
```

## 5. 第一步：确认 TagDefinition

写 Tagger 前，需要从标签管理系统确认以下信息：

*   `tag_definition_code`。
    
*   value 的类型和约束。
    
*   本次 PipelineInstance 使用的 `tag_tree_version` 中是否存在该 code。
    
*   该 code 是否属于这个 Tagger 约定的输出；首期不建立 TagProductionBinding，由团队约定治理。
    

Python 侧不复制 TagDefinition，也不要求调用方传 `value_type`：

```python
adc.tag.TagAssertion(
    tag_definition_code="ego.behavior",
    target=target,
    value="DECELERATE",
)
```

Python SDK 只检查 value 是否为合法 JSON；枚举候选、数值范围、Embedding 维度和 Entity Schema 由 Java 服务根据 TagDefinition 校验。Java 首期不根据 Tagger 与 Definition 的绑定关系限制写入。

## 6. 第二步：声明 Tagger 身份

每个 Tagger 都必须声明稳定身份：

```python
class WeatherTagger(adc.tag.BaseTagger):
    tagger_id: ClassVar[str] = "scene-weather-vlm"
    tagger_version: ClassVar[str] = "2.1.0"

    def tag(self, clip):
        ...
```

*   `tagger_id` 表示一个稳定的打标程序。
    
*   `tagger_version` 表示这次运行使用的发布版本。
    

代码、模型、Prompt 或规则发生会影响结果的变化时，应更新 `tagger_version`。Pipeline 资源、日志和状态不放进 `BaseTagger`，仍由 Pipeline 系统管理。

不要在 Tagger 实例中保存 `pipeline_instance_id`。同一个 Tagger 对象可以绑定不同 PipelineInstance，运行身份由执行框架传入。

## 7. 第三步：读取 Clip 数据

Tagger 直接使用 Clip SDK 的语义接口，不读取对象存储目录或 Index 文件。

### 7.1 Camera

```python
camera = clip.camera("front_wide")

for image in camera.between(clip.start_time_ns, clip.end_time_ns):
    input_array = image.resize(448, 448).as_numpy()
    # model(input_array)
```

### 7.2 LiDAR

```python
lidar = clip.lidar("front_long")
cloud = lidar[0]
points = cloud.crop_box(
    x=(-20, 80),
    y=(-30, 30),
    z=(-3, 5),
).as_numpy()
```

### 7.3 Topic

```python
for message in clip.topic("chassis.vehicle_body"):
    payload = message.as_dict()
```

### 7.4 Aligned Sample

```python
for frame in clip.aligned("default"):
    image = frame.camera("front_wide")
    cloud = frame.lidar("front_long")

    if image is None or cloud is None:
        continue

    image_array = image.as_numpy()
    points = cloud.as_numpy()
```

Tagger 只处理 SDK 已提供的 `Image`、`PointCloud`、`TopicMessage` 和 `AlignedSample`。Sample/Frame 的稳定 ID 已由 Clip Pipeline 写入对象存储 Index。

## 8. 第四步：选择结果目标

目标使用绝对纳秒时间。三种 Target 对应三种常见语义：

| Target | 什么时候用 | 时间约束 |
| --- | --- | --- |
| `ClipTarget` | 天气、道路类型等描述整个 Clip 的结果 | 起止时间等于 Clip 起止时间 |
| `SpanTarget` | 变道、减速、停车等持续行为 | 半开区间 `[start, end)`，且 `start < end` |
| `SampleTarget` | 速度、单帧感知对象、单帧 Embedding | `time_ns` 表示瞬时时刻 |

### 8.1 CLIP 结果

```python
target = adc.tag.ClipTarget(
    clip_id=clip.id,
    start_time_ns=clip.start_time_ns,
    end_time_ns=clip.end_time_ns,
)
```

### 8.2 SPAN 结果

```python
target = adc.tag.SpanTarget(
    clip_id=clip.id,
    start_time_ns=behavior_start_ns,
    end_time_ns=behavior_end_ns,
)
```

### 8.3 Stream SAMPLE 结果

```python
target = adc.tag.SampleTarget(
    clip_id=clip.id,
    time_ns=message.timestamp_ns,
    stream_key="chassis.vehicle_body",
    sample_id=message.sample_id,
)
```

### 8.4 Aligned SAMPLE 结果

```python
target = adc.tag.SampleTarget(
    clip_id=clip.id,
    time_ns=frame.timestamp_ns,
    alignment_profile="default",
    frame_id=frame.frame_id,
)
```

`SampleTarget` 不能同时引用 Stream Sample 和 Aligned Frame。如果结果只有时间语义，不需要回到某个物理 Sample，也可以只传 `clip_id` 和 `time_ns`。

## 9. 第五步：返回不同类型的 TagValue

所有结果统一使用 `TagAssertion`。value 保持 JSON 原生值，不创建多套写入接口。

### 9.1 标量和枚举

```python
yield adc.tag.TagAssertion(
    tag_definition_code="scene.weather",
    target=clip_target,
    value="SUNNY",
    confidence=0.96,
)
```
```python
yield adc.tag.TagAssertion(
    tag_definition_code="vehicle.speed",
    target=sample_target,
    value=12.5,
)
```

### 9.2 EntitySet

一帧有多个感知对象时，value 使用对象数组：

```python
yield adc.tag.TagAssertion(
    tag_definition_code="perception.objects.v1",
    target=sample_target,
    value=[
        {
            "entity_id": "vehicle-001",
            "class": "VEHICLE",
            "distance_m": 18.5,
            "confidence": 0.91,
        },
        {
            "entity_id": "pedestrian-002",
            "class": "PEDESTRIAN",
            "distance_m": 12.1,
            "confidence": 0.88,
        },
    ],
)
```

Python 逻辑仍把它当作一个 TagValue。Java 和湖仓层可按 TagDefinition 将 EntitySet 转换为头表及明细表。

### 9.3 Embedding

```python
yield adc.tag.TagAssertion(
    tag_definition_code="scene.embedding.v1",
    target=sample_target,
    value=[0.10, -0.20, 0.30, 0.40],
)
```

Embedding 在逻辑上仍是一种 TagValue，但服务端会写入独立的 `EmbeddingResult`。

### 9.4 metadata

少量、不参与主要检索语义的补充信息可以放入 `metadata`：

```python
yield adc.tag.TagAssertion(
    tag_definition_code="scene.weather",
    target=clip_target,
    value="RAINY",
    metadata={"prompt_version": "weather-v3"},
)
```

不要把本应成为正式 TagDefinition 的业务字段长期塞入 `metadata`。

## 10. 三种典型 Tagger 示例

### 10.1 Clip 级天气 Tagger

```python
class WeatherTagger(adc.tag.BaseTagger):
    tagger_id = "scene-weather-vlm"
    tagger_version = "1.0.0"

    def tag(self, clip):
        image = clip.camera("front_wide").nearest(
            clip.start_time_ns + 5_000_000_000,
            tolerance_ms=100,
        )
        if image is None:
            return

        weather, confidence = infer_weather(image.as_numpy())
        yield adc.tag.TagAssertion(
            tag_definition_code="scene.weather",
            target=adc.tag.ClipTarget(
                clip.id,
                clip.start_time_ns,
                clip.end_time_ns,
            ),
            value=weather,
            confidence=confidence,
        )
```

### 10.2 Span 级自车行为 Tagger

```python
class EgoBehaviorTagger(adc.tag.BaseTagger):
    tagger_id = "ego-behavior-rule"
    tagger_version = "1.0.0"

    def tag(self, clip):
        messages = clip.topic("chassis.vehicle_body")

        for start_ns, end_ns, behavior in detect_behavior_spans(messages):
            yield adc.tag.TagAssertion(
                tag_definition_code="ego.behavior",
                target=adc.tag.SpanTarget(
                    clip.id,
                    start_ns,
                    end_ns,
                ),
                value=behavior,
            )
```

一个 Clip 可以返回任意数量的 Span；不需要为每个 Span 单独调用写入接口。

### 10.3 单帧感知与 Embedding Tagger

```python
class PerceptionTagger(adc.tag.BaseTagger):
    tagger_id = "perception-model"
    tagger_version = "2.1.0"

    def tag(self, clip):
        for frame in clip.aligned("default"):
            image = frame.camera("front_wide")
            if image is None:
                continue

            objects, embedding = infer(image.as_numpy())
            target = adc.tag.SampleTarget(
                clip_id=clip.id,
                time_ns=frame.timestamp_ns,
                alignment_profile="default",
                frame_id=frame.frame_id,
            )

            yield adc.tag.TagAssertion(
                tag_definition_code="perception.objects.v1",
                target=target,
                value=objects,
            )
            yield adc.tag.TagAssertion(
                tag_definition_code="scene.embedding.v1",
                target=target,
                value=embedding,
            )
```

一个 `tag()` 可以为同一个 Sample 返回多个不同 code 的结果。

## 11. 本地验证

本地开发使用 `FakeTagWriteTransport`，不会发送 HTTP 请求：

```python
fake = adc.tag.FakeTagWriteTransport()

receipt = adc.tag.execute_tagger(
    VehicleSpeedTagger(),
    clips=[1001],
    pipeline_instance_id="pipeline-instance-local-001",
    tag_tree_version="v2026.07",
    transport=fake,
)

assert receipt.assertion_count > 0
committed = fake.committed_for("vehicle-speed-rule", 1001)
assert len(committed) == receipt.assertion_count
```

可运行的真实 Clip 示例：

```bash
cd sdk/python
python examples/clip_tagger_framework_demo.py \
  /data/clip-output \
  1001 \
  pipeline-instance-local-001 \
  v2026.07
```

这个 Demo 对应以下步骤：

1.  `adc.data.configure(root=...)` 配置本地 Clip Catalog。
    
2.  `execute_tagger()` 通过 `adc.data.clip()` 打开 Clip。
    
3.  `VehicleSpeedTagger.tag()` 遍历 Topic Message。
    
4.  每条消息产生一个 SAMPLE `TagAssertion`。
    
5.  `TagWriteSession` 分批发送到 Fake Transport。
    
6.  所有 Clip 成功后执行 commit，并打印回执。
    

需要验证 CLIP、SPAN、EntitySet 和 Embedding 时运行：

```bash
python examples/tagger_put_tags_demo.py
```

## 12. 生产 Pipeline 如何接入

Pipeline Adapter 负责提供以下运行信息：

```text
clips
pipeline_instance_id
tag_tree_version
TagWriteTransport / 默认写入配置
```

Tagger 开发者不应自己生成 `pipeline_instance_id`。它来自 Pipeline 系统已经创建的一次具体运行。

标准调用：

```python
receipt = adc.tag.execute_tagger(
    tagger,
    clips=pipeline_inputs.clip_ids,
    pipeline_instance_id=pipeline_instance.id,
    tag_tree_version=pipeline_inputs.tag_tree_version,
    transport=transport,
)
```

`execute_tagger()` 对所有 Clip 使用同一个 `TagWriteSession`。只有全部 Clip 打开和打标成功后才会 finalize。如果后续 Clip 失败，之前暂存的批次不会成为可见结果。

框架只提交 Tag 结果，不修改 PipelineInstance 的运行状态。Pipeline 是否成功仍由 Pipeline 系统决定。

## 13. 空结果、重跑和替换语义

### 13.1 空结果也是有效结果

如果 Tagger 完整处理了一个 Clip，但没有发现目标，`tag()` 可以不 yield 任何结果。

```python
def tag(self, clip):
    if not has_target(clip):
        return
    yield ...
```

`execute_tagger()` 仍会为该 Clip 调用 `put_tags(clip.id, iterable)`。Session 会把这个 Clip 放入 `replace_clip_ids`，commit 后用空快照替换该 Tagger 对该 Clip 的旧结果。

“没有发现结果”和“处理失败”不同：前者应正常返回空 iterable，后者应抛出异常并阻止 commit。

### 13.2 重跑

重跑应使用新的 `pipeline_instance_id`，并保留相同或更新后的 `tagger_version`。TagResult 允许更新和软删除，Java 服务提交后由 CDC 将变更同步到湖仓。

同一个已经 finalize 的 PipelineInstance 只能幂等重复相同 commit，不能用于提交不同内容。

## 14. 高级用法：手动控制写入 Session

普通 Tagger 优先使用 `execute_tagger()`。只有以下情况才需要直接使用 `TagWriteSession`：

*   调用方已经持有打开的 Clip。
    
*   需要自定义批次大小。
    
*   需要在一次 PipelineInstance 中显式控制多个 Clip 的处理顺序。
    

```python
tagger = VehicleSpeedTagger()
writer = tagger.bind_pipeline_instance(
    pipeline_instance_id=pipeline_instance_id,
    tag_tree_version=tag_tree_version,
    transport=tag_transport,
    max_batch_items=100,
    max_batch_bytes=512_000,
)

for clip in opened_clips:
    writer.put_tags(clip.id, tagger.tag(clip))

receipt = writer.commit()
```

一个 Session 的状态只能按以下方向变化：

```text
OPEN -> COMMITTED
OPEN -> FAILED
```

提交或失败后不能继续写入。

单个 Clip 的短脚本也可以使用 `adc.tag.put_tags()`；它会创建 Session、写入一个 Clip 并立即提交。正式 Pipeline 仍推荐统一使用 `execute_tagger()`。

## 15. 各模块与对象的作用

### 15.1 `adc.data.Clip`

What：一个已经由 Clip SDK 打开的 Clip 领域对象，提供 Camera、LiDAR、Topic、Aligned 和 Metadata 访问。

Why：屏蔽对象存储位置、Manifest、Index 和媒体解码细节，让 Tagger 只依赖数据语义。

开发者需要知道：不要自行拼接 `artifacts/parsed/...` 路径；使用 `clip.camera()`、`clip.lidar()`、`clip.topic()` 和 `clip.aligned()`。

### 15.2 `BaseTagger`

What：所有 Python Tagger 的抽象基类，要求声明身份并实现 `tag(clip)`。

Why：为规则、模型和结果提取程序提供统一调用方式，同时把业务计算与写入副作用分开。

开发者需要知道：`tag()` 只读取 Clip 和返回 Assertion，不发 HTTP，不 commit，也不修改 Pipeline 状态。

### 15.3 `TagAssertion`

What：一条完整的逻辑结果，组合 TagDefinition code、Target、value、可选 confidence 和 metadata。

Why：团队语义中的 TagValue 只是 value；Writer 又必须知道 code 和目标，因此需要一个独立对象把它们组合成写入单元。

开发者需要知道：value 不能为 `None`，必须由 JSON 原生值组成；一个 Assertion 的 target 必须属于当前写入的 Clip。

### 15.4 `ClipTarget / SpanTarget / SampleTarget`

What：三种不可变 Result Target，描述结果作用于整个 Clip、时间段还是瞬时时刻。

Why：目标粒度不由 TagDefinition 或 value 隐式推断；同一个 Definition 在技术上可以产生不同目标的结果。

开发者需要知道：CLIP 和 SPAN 要求 `start < end`；SAMPLE 在 REST Payload 中会转换成相等的 `start_time_ns/end_time_ns`。

### 15.5 `execute_tagger()`

What：面向 Pipeline Adapter 的标准执行函数，负责打开 Clip、调用 Tagger、写入所有结果并提交。

Why：这些步骤对所有 Tagger 相同，不应在每个业务代码中重复。

开发者需要知道：传入的 Clip 列表不能为空；任一 Clip 失败都会阻止 finalize；当前实现按顺序处理 Clip。

### 15.6 `TagWriteSession`

What：绑定 `tagger_id + tagger_version + pipeline_instance_id + tag_tree_version` 的可变写入生命周期。

Why：集中管理自动分批、有限重试、空快照、批次暂存和最终提交。

开发者需要知道：大多数 Tagger 不直接操作它。每次 `put_tags(clip_id, assertions)` 表示这个 Tagger 已完整处理该 Clip；`commit()` 一次性发布本 Session 中的 Clip 快照。

### 15.7 `TagWriteTransport`

What：Python Writer 到 Java `putTags` 的最小写入 Interface，只要求实现 `put_tags(request)`。

Why：Session 不需要知道结果通过 HTTP 发送还是在内存中验证。

开发者需要知道：生产使用 `HttpTagWriteTransport`，本地测试使用 `FakeTagWriteTransport`。一般不需要自行实现 Transport。

### 15.8 `HttpTagWriteTransport`

What：Java REST 接口的 HTTP Adapter，负责 JSON、Bearer Token、超时和网络错误转换。

Why：避免每个 Pipeline 或 Tagger 重复实现 HTTP 请求细节。

开发者需要知道：HTTP 408、429 和 5xx，以及网络连接错误，会被标记为可重试错误；Session 执行有限重试。

### 15.9 `FakeTagWriteTransport`

What：内存中的协议 Fake，模拟 stage、finalize、批次幂等和 committed result。

Why：本地开发不依赖 Java 服务，也能验证 Tagger 结果和提交行为。

开发者需要知道：它适合单元测试和 Demo，不是生产存储，也不代表完整的 SelectDB 当前态投影。

### 15.10 `TagCommitReceipt`

What：commit 成功后返回的不可变回执，包含 `commit_id`、PipelineInstance、Clip、批次、结果数量和 Manifest URI。

Why：Pipeline 可以记录提交结果，并把 Tag 写入与后续 CDC、湖仓处理联系起来。

开发者需要知道：收到 Receipt 表示 Java 服务已经接受 finalize；它不表示 CDC 和检索投影已经完成。

### 15.11 `pipeline_instance_id`

What：Pipeline 系统创建的一次具体运行 ID，也是本次 Tag 提交的运行身份。

Why：复用已有 Pipeline 运行模型，避免再创建重复的 TaggerRun。

开发者需要知道：不要自己生成或复用已提交后要改变内容的 PipelineInstance。

### 15.12 `tag_tree_version`

What：本次运行解析 TagDefinition code 和约束时使用的不可变标签树版本。

Why：同一个 code 周围的分类树和其他 Definition 会随版本变化；结果必须能追溯到当时使用的完整定义快照。

开发者需要知道：它由 Pipeline 输入或调度配置传入，不应在 Tagger 代码中写死。

### 15.13 Java `putTags`

What：统一接收标量、Embedding 和 EntitySet Assertion 的 REST 写入接口，包含 stage 与 finalize 两种请求。

Why：Python 侧保持一种提交模型，Java 侧负责权威校验、物理结果路由、Mutation Commit 和 CDC。

开发者需要知道：通常不直接调用 REST；由 `TagWriteSession` 封装协议。

## 16. 错误处理

| 异常 | 常见原因 | 处理方式 |
| --- | --- | --- |
| `TagValidationError` | code 为空、时间非法、value 不是 JSON、confidence 越界、Target 引用冲突 | 修正 Tagger 产生的数据，不要盲目重试 |
| `TagWriteError` | HTTP/网络失败、服务端拒绝、响应与请求不一致 | 查看 `retryable`；框架已完成有限重试，仍失败时让 Pipeline 失败 |
| `TagSessionStateError` | 未配置 Transport、空 Session commit、commit 后继续写入 | 修正 Pipeline Adapter 或 Session 调用顺序 |

Tagger 业务代码不应吞掉未知异常后继续 commit。无法确认结果完整时，应让异常向上抛出，由 Pipeline 标记本次运行失败。

## 17. 开发检查清单

提交一个新 Tagger 前确认：

*   `tag_definition_code` 已存在于指定 `tag_tree_version`。
    
*   `tagger_id` 稳定，`tagger_version` 能追溯本次实现。
    
*   `tag()` 没有 HTTP、commit 或 Pipeline 状态修改代码。
    
*   Target 使用绝对纳秒，并属于当前 Clip。
    
*   value 只包含 JSON 原生值，没有 NumPy 标量、数组或模型对象。
    
*   没有结果时正常返回空 iterable；处理失败时抛出异常。
    
*   使用 Fake Transport 验证 assertion 数量和主要 value。
    
*   使用真实 Clip 验证 Stream 名称、字段名、缺失数据和时间范围。
    
*   生产执行从 Pipeline 获取 `pipeline_instance_id` 与 `tag_tree_version`。
    

NumPy 结果需要先转换：

```python
value=float(numpy_scalar)
value=numpy_array.tolist()
```

## 18. 代码和相关文档

*   [Clip + Tagger 可运行示例](../sdk/python/examples/clip_tagger_framework_demo.py)
    
*   [CLIP、SPAN、EntitySet、Embedding 示例](../sdk/python/examples/tagger_put_tags_demo.py)
    
*   [Tag SDK 公开 Interface](../sdk/python/src/adc/tag/__init__.py)
    
*   [Tagger 执行框架](../sdk/python/src/adc/tag/_runner.py)
    
*   [Tag Writer 参考实现](../sdk/python/src/adc/tag/_tagging.py)
    
*   [Tag Python SDK 接口速查](Tag%20相关%20Python%20SDK%20接口与使用说明.md)
    
*   [Tag Python SDK 概念设计](Tag%20相关%20Python%20SDK%20概念设计说明.md)
    
*   [Java Writer OpenAPI](tag-result-writer.openapi.yaml)