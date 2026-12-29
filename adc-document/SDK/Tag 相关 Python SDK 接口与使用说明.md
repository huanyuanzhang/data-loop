# Tag 相关 Python SDK 接口与使用说明

[请至钉钉文档查看附件《Tag 相关 Python SDK 接口与使用说明.html》。](https://alidocs.dingtalk.com/i/nodes/jb9Y4gmKWrBa5wPqceogBnekWGXn6lpz?iframeQuery=anchorId%3DX02mtwa5rw82h8vju5a18n)

Tag SDK 位于 `adc.tag`，用于编写 Tagger 和提交 Tag 结果。

面向 Tagger 开发者的完整流程、典型示例和模块说明见 [Tagger 打标开发者使用手册](Tagger%20打标开发者使用手册.md)。

类的来源和设计原因见 [Tag 相关 Python SDK 概念设计说明](Tag%20相关%20Python%20SDK%20概念设计说明.md)。

## 1. 安装与导入

```bash
python -m pip install -e sdk/python
```
```python
import adc
```

## 2. 主要接口

### 2.1 核心类

| 类 | What：它是什么 | Why：为什么需要 |
| --- | --- | --- |
| `ClipTarget` | 整个 Clip 的结果目标，包含 `clip_id` 和 Clip 起止时间。 | 明确说明结果描述整个 Clip，避免由 TagDefinition 或 value 猜测作用范围。 |
| `SpanTarget` | Clip 内一个左闭右开的时间段。 | 用于表达变道、减速、拥堵等具有持续时间的结果。 |
| `SampleTarget` | 一个瞬时时刻，可额外引用 Stream Sample 或 Aligned Frame。 | Camera、LiDAR、Topic 和对齐帧都能使用同一种 SAMPLE 目标。 |
| `TagAssertion` | 一条逻辑 Tag 结果，由 Definition code、Target、value 和可选信息组成。 | 为所有标量、Embedding 和 EntitySet 提供统一的 Tagger 输出形式。 |
| `BaseTagger` | Tagger 抽象基类，要求声明 Tagger 身份并实现 `tag()`。 | 让业务打标逻辑与 HTTP、批次和提交逻辑分离。 |
| `TagWriteSession` | 绑定一个 PipelineInstance 的 Writer，负责分批、重试、暂存和最终提交。 | 让一次 Pipeline 运行可以可靠写入一个或多个 Clip，而不用 Tagger 自己管理协议细节。 |
| `HttpTagWriteTransport` | 调用 Java `putTags` 接口的 HTTP Adapter。 | 集中处理认证、JSON 编码、超时和网络错误。 |
| `FakeTagWriteTransport` | 完全在内存中工作的写入 Adapter。 | 本地开发和测试 Tagger 时不依赖 Java 服务。 |
| `TagCommitReceipt` | finalize 成功后返回的不可变提交回执。 | 调用方可以获得 `commit_id`、Manifest 地址、批次数和结果数。 |

### 2.2 其他接口

| 接口 | What / Why |
| --- | --- |
| `ResultTarget` | 三种 Target 的类型别名，方便函数和类型标注统一接收它们。 |
| `TagWriteTransport` | 写入 Adapter 需要满足的 Protocol，使 HTTP 和 Fake 可以在同一位置替换。 |
| `execute_tagger` | 推荐的执行入口；打开 Clip、调用 Tagger、分批写入并提交一次 PipelineInstance。 |
| `put_tags` | 单个 Clip 的快捷函数，内部自动创建 Session、写入并提交。 |
| `configure_tag_transport` | 设置进程级默认 Transport，避免每次 `bind_pipeline_instance()` 重复传入。 |
| `TagValidationError` | 输入不符合 Target 或 Assertion 约束时抛出，帮助调用方尽早发现数据问题。 |
| `TagWriteError` | 网络或服务端写入失败时抛出，并标记错误是否适合重试。 |
| `TagSessionStateError` | Session 调用顺序不正确时抛出，例如提交后继续写入。 |

## 3. 定义结果目标

### 3.1 整个 Clip

```python
target = adc.tag.ClipTarget(
    clip_id=clip.id,
    start_time_ns=clip.start_time_ns,
    end_time_ns=clip.end_time_ns,
)
```

### 3.2 Clip 内的时间段

```python
target = adc.tag.SpanTarget(
    clip_id=clip.id,
    start_time_ns=start_time_ns,
    end_time_ns=end_time_ns,
)
```

时间段使用左闭右开区间 `[start_time_ns, end_time_ns)`。

### 3.3 一个 Sample

引用普通 Stream Sample：

```python
target = adc.tag.SampleTarget(
    clip_id=clip.id,
    time_ns=message.timestamp_ns,
    stream_key="chassis.vehicle_body",
    sample_id=message.sample_id,
)
```

引用 Aligned Frame：

```python
target = adc.tag.SampleTarget(
    clip_id=clip.id,
    time_ns=frame.timestamp_ns,
    alignment_profile="default",
    frame_id=frame.frame_id,
)
```

如果不需要引用具体 Sample，也可以只传 `clip_id` 和 `time_ns`。

## 4. 创建 TagAssertion

`TagAssertion` 包含 TagDefinition code、目标和值：

```python
assertion = adc.tag.TagAssertion(
    tag_definition_code="scene.weather",
    target=adc.tag.ClipTarget(
        clip.id,
        clip.start_time_ns,
        clip.end_time_ns,
    ),
    value="SUNNY",
    confidence=0.96,
)
```

`value` 的类型由 TagDefinition 决定，调用方不传 `value_type`。 `tag_definition_code` 必须存在于本次 PipelineInstance 使用的 TagTreeVersion 中。

常见值示例：

```python
# NUMBER
speed = adc.tag.TagAssertion(
    tag_definition_code="vehicle.speed",
    target=sample_target,
    value=12.5,
)

# ENUM
behavior = adc.tag.TagAssertion(
    tag_definition_code="ego.behavior",
    target=span_target,
    value="DECELERATE",
)

# EMBEDDING
embedding = adc.tag.TagAssertion(
    tag_definition_code="scene.embedding.v1",
    target=sample_target,
    value=[0.10, -0.20, 0.30, 0.40],
)

# ENTITY_SET
objects = adc.tag.TagAssertion(
    tag_definition_code="perception.objects.v1",
    target=sample_target,
    value=[
        {
            "entity_id": "object-001",
            "class": "VEHICLE",
            "distance_m": 18.5,
            "confidence": 0.91,
        }
    ],
)
```

`metadata` 用于保存少量补充信息：

```python
assertion = adc.tag.TagAssertion(
    tag_definition_code="scene.weather",
    target=clip_target,
    value="RAINY",
    metadata={"prompt_version": "weather-v3"},
)
```

## 5. 编写 Tagger

Tagger 继承 `BaseTagger`，声明 `tagger_id` 和 `tagger_version`，并实现 `tag()`。

```python
from collections.abc import Iterable
from typing import ClassVar

import adc


class VehicleSpeedTagger(adc.tag.BaseTagger):
    tagger_id: ClassVar[str] = "vehicle-speed-rule"
    tagger_version: ClassVar[str] = "1.2.0"

    def tag(self, clip) -> Iterable[adc.tag.TagAssertion]:
        topic = clip.topic("chassis.vehicle_body")

        for message in topic:
            payload = message.as_dict()
            yield adc.tag.TagAssertion(
                tag_definition_code="vehicle.speed",
                target=adc.tag.SampleTarget(
                    clip_id=clip.id,
                    time_ns=message.timestamp_ns,
                    stream_key="chassis.vehicle_body",
                    sample_id=message.sample_id,
                ),
                value=payload["speed_mps"],
            )
```

`tag()` 只负责计算并返回 `TagAssertion`，不要在其中发送 HTTP 或提交结果。

## 6. 执行并写入 Tag 结果

### 6.1 推荐：执行整个 Tagger

```python
receipt = adc.tag.execute_tagger(
    VehicleSpeedTagger(),
    clips=[1001, 1002],
    pipeline_instance_id=pipeline_instance_id,
    tag_tree_version=tag_tree_version,
)
```

`execute_tagger()` 会依次完成：

```text
adc.data.clip(identifier)
→ tagger.tag(clip)
→ TagWriteSession 自动分批和暂存
→ commit
→ TagCommitReceipt
```

生产环境由 Pipeline Adapter 提供 Clip 列表、PipelineInstance 和 TagTreeVersion。Tagger 开发者只需要实现 `tag()`；如果任一 Clip 打开或打标失败，框架不会 finalize，本次暂存结果不可见。

### 6.2 创建 HTTP Transport

```python
transport = adc.tag.HttpTagWriteTransport(
    endpoint="https://adc.example.com/api/v1/tags:put",
    token=token,
)
```

### 6.3 手动绑定 PipelineInstance 并提交

```python
tagger = VehicleSpeedTagger()

writer = tagger.bind_pipeline_instance(
    pipeline_instance_id=pipeline_instance_id,
    tag_tree_version=tag_tree_version,
    transport=transport,
)

writer.put_tags(clip.id, tagger.tag(clip))
receipt = writer.commit()

print(receipt.commit_id)
print(receipt.manifest_uri)
print(receipt.assertion_count)
```

`pipeline_instance_id` 和 `tag_tree_version` 由 Pipeline 或调度系统传入。

Writer 会自动分批、重试和 finalize。一个 Session 在 `commit()` 后不能继续写入。

### 6.4 一个 PipelineInstance 处理多个 Clip

```python
writer.put_tags(clip_1.id, tagger.tag(clip_1))
writer.put_tags(clip_2.id, tagger.tag(clip_2))
receipt = writer.commit()
```

如果 Tagger 已完整处理 Clip，但没有产生结果，也要提交空列表：

```python
writer.put_tags(clip.id, [])
```

这表示用空结果替换该 Tagger 对这个 Clip 的旧结果。

## 7. 单个 Clip 的快捷写入

不需要复用 Session 时，可以直接调用 `adc.tag.put_tags()`：

```python
receipt = adc.tag.put_tags(
    clip_id=clip.id,
    assertions=tagger.tag(clip),
    tagger_id=tagger.tagger_id,
    tagger_version=tagger.tagger_version,
    pipeline_instance_id=pipeline_instance_id,
    tag_tree_version=tag_tree_version,
    transport=transport,
)
```

这个函数会完成写入和提交，并返回 `TagCommitReceipt`。

## 8. 配置默认 Transport

如果同一进程中的 Tagger 使用同一个服务，可以配置默认 Transport：

```python
adc.tag.configure_tag_transport(transport)

writer = tagger.bind_pipeline_instance(
    pipeline_instance_id=pipeline_instance_id,
    tag_tree_version=tag_tree_version,
)
```

## 9. 本地开发与测试

使用 `FakeTagWriteTransport` 不会发送网络请求：

```python
fake = adc.tag.FakeTagWriteTransport()

writer = tagger.bind_pipeline_instance(
    pipeline_instance_id="pipeline-instance-local-001",
    tag_tree_version="v2026.07",
    transport=fake,
    max_batch_items=100,
)

writer.put_tags(clip.id, tagger.tag(clip))
receipt = writer.commit()

print(receipt.assertion_count)
print(receipt.batch_ids)
```

完整 Demo：

```bash
cd sdk/python
python examples/tagger_put_tags_demo.py
python examples/clip_tagger_framework_demo.py \
  /data/clip-output 1001 pipeline-instance-123 v2026.07
```

## 10. 使用约束

*   `clip_id` 必须是正整数。
    
*   所有时间使用绝对纳秒。
    
*   `TagAssertion.value` 不能是 `None`，并且必须能转换为 JSON。
    
*   `confidence` 可选，范围是 `[0, 1]`；是否允许由 TagDefinition 决定。
    
*   `SampleTarget` 不能同时使用 Stream Sample 引用和 Aligned Frame 引用。
    
*   一次 `put_tags(clip_id, assertions)` 中，所有 Assertion 必须属于同一个 Clip。
    
*   `TagValidationError` 表示输入不合法。
    
*   `TagWriteError` 表示网络或服务端写入失败。
    
*   `TagSessionStateError` 表示 Session 的调用顺序不合法。
    

代码与样例：

*   [公开接口](../sdk/python/src/adc/tag/__init__.py)
    
*   [参考实现](../sdk/python/src/adc/tag/_tagging.py)
    
*   [完整 Demo](../sdk/python/examples/tagger_put_tags_demo.py)
    
*   [Clip + Tagger 框架 Demo](../sdk/python/examples/clip_tagger_framework_demo.py)