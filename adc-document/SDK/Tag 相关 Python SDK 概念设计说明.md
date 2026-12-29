# Tag 相关 Python SDK 概念设计说明

[请至钉钉文档查看附件《Tag 相关 Python SDK 概念设计说明.html》。](https://alidocs.dingtalk.com/i/nodes/QG53mjyd80eODNpBCeEyRARbW6zbX04v?iframeQuery=anchorId%3DX02mtwa5gsyfc0qkz808z)

> 适用范围：`adc.tag`

> 适用读者：Tagger 开发、Pipeline、Java Writer 和 SDK 维护人员

> 最后更新：2026-07-29

## 1. 文档目的

本文解释 Tag Python SDK 中每个公开类从哪里来、解决什么问题，以及为什么需要它。

本文关注 Python Interface 的概念设计，不展开 Tag 管理页面、湖仓表、检索或 Java 服务内部实现。直接使用方法见 [Tag 相关 Python SDK 接口与使用说明](Tag%20相关%20Python%20SDK%20接口与使用说明.md)。

## 2. 类从哪里来

SDK 不是凭空定义一套 Python 对象，而是把已有领域对象映射成少量类型：

```mermaid
flowchart LR
  TD["TagDefinition"] --> A["TagAssertion"]
  TV["TagValue"] --> A
  RT["Result Target"] --> A

  C["CLIP"] --> RT
  S["SPAN"] --> RT
  P["SAMPLE"] --> RT

  T["Tagger"] --> B["BaseTagger"]
  D["Clip SDK"] --> E["execute_tagger"]
  PI --> E
  B --> E
  PI["PipelineInstance"] --> W["TagWriteSession"]
  E --> W
  A --> W

  W --> TP["TagWriteTransport"]
  TP --> H["HttpTagWriteTransport"]
  TP --> F["FakeTagWriteTransport"]
  W --> R["TagCommitReceipt"]
```

对应关系：

| 领域来源 | Python 表达 |
| --- | --- |
| TagDefinition 的稳定 code | `TagAssertion.tag_definition_code` |
| Tagger 产生的纯 TagValue | `TagAssertion.value` |
| CLIP / SPAN / SAMPLE 目标 | `ClipTarget / SpanTarget / SampleTarget` |
| 最小 Tagger 身份 | `BaseTagger` 的 `tagger_id + tagger_version` |
| Pipeline 的一次具体运行 | `pipeline_instance_id` |
| Clip 读取到结果提交的标准执行流程 | `execute_tagger` |
| PipelineInstance 级写入生命周期 | `TagWriteSession` |
| Java `putTags` 写入契约 | `TagWriteTransport` |
| Result Commit Manifest 回执 | `TagCommitReceipt` |

## 3. 总体设计考虑

### 3.1 Tagger 只产出业务结果

Tagger 最核心的工作是：读取 Clip，判断语义，产生 `TagAssertion`。

```text
Clip -> BaseTagger.tag() -> Iterable[TagAssertion]
```

### 3.2 统一执行框架隐藏运行样板代码

`execute_tagger()` 是 Pipeline Adapter 和本地集成示例使用的标准执行入口。它通过 Clip SDK 打开每个 Clip，将 `tag()` 的生成器交给同一个 TagWriteSession，并在全部 Clip 成功后提交。

```python
receipt = adc.tag.execute_tagger(
    VehicleSpeedTagger(),
    clips=[1001, 1002],
    pipeline_instance_id=pipeline_instance_id,
    tag_tree_version=tag_tree_version,
)
```

Why：Clip 打开、PipelineInstance 绑定、批次写入和 commit 对所有 Tagger 都相同，不应由每个业务实现重复编写。首期使用一个函数形成小 Interface，不增加公开 Runner 类、装饰器或自动发现机制。

分批、HTTP、重试和 finalize 不属于打标逻辑，统一放在 `TagWriteSession` 中。

### 3.3 PipelineInstance 是唯一运行身份

每次打标都必须由一个现有 `PipelineInstance` 承载。SDK 不再定义含义模糊的 TaggerRun，也不使用 `run_id` 作为 PipelineInstance ID 的别名。

```text
pipeline_instance_id
tag_tree_version
```

`BaseTagger.bind_pipeline_instance()` 使用这些字段创建独立的 `TagWriteSession`。

SDK 不复制完整 PipelineInstance 对象。Pipeline DAG、资源、日志和状态仍由 Pipeline 系统管理；Tag SDK 只接收写入结果需要的最小字段。

### 3.4 逻辑结果统一，物理存储隐藏

标量、Embedding 和 EntitySet 都使用 `TagAssertion`：

```python
adc.tag.TagAssertion(
    tag_definition_code="scene.weather",
    target=target,
    value="RAINY",
)
```

调用方不传 `value_type`，Java 服务通过 TagDefinition 判断最终写入哪类 Result。

### 3.5 对象尽量不可变

Target、TagAssertion、Transport 配置和 Commit Receipt 使用 frozen dataclass。创建后不再改变，可以安全传递、测试和复用。

`TagWriteSession` 是例外，因为它需要维护 `OPEN / COMMITTED / FAILED` 状态、批次编号和已处理 Clip。

## 4. Target 类

Target 回答一个问题：这条 TagAssertion 描述 Clip 中的哪一部分？

### 4.1 ClipTarget

来源：TagValueResult 的 `entity_type=CLIP`。

What：表示整个 Clip，保存 `clip_id`、`start_time_ns` 和 `end_time_ns`。

Why：明确告诉系统结果覆盖整个 Clip。例如天气、道路类型和采集场景通常属于 Clip 级结果。如果只传 clip\_id，服务端还需要猜测或重新查询时间范围。

```python
target = adc.tag.ClipTarget(
    clip_id=clip.id,
    start_time_ns=clip.start_time_ns,
    end_time_ns=clip.end_time_ns,
)
```

它不负责读取 Clip，也不负责判断起止时间是否与数据库中的 Clip 完全一致；Python 做基础检查，Java 做权威校验。

### 4.2 SpanTarget

来源：TagValueResult 的 `entity_type=SPAN`。

What：表示 Clip 内的半开时间区间 `[start_time_ns, end_time_ns)`。

Why：变道、减速、停车、拥堵等语义具有持续时间，不能压成整个 Clip，也不适合拆成大量离散 Sample。

```python
target = adc.tag.SpanTarget(
    clip_id=clip.id,
    start_time_ns=start_time_ns,
    end_time_ns=end_time_ns,
)
```

半开区间允许相邻结果使用 `[t0,t1)` 和 `[t1,t2)`，不会重复覆盖边界时刻。

### 4.3 SampleTarget

来源：TagValueResult 的 `entity_type=SAMPLE`，以及 Clip SDK 的 Stream Sample 和 Aligned Frame。

What：表示一个瞬时时刻，并可选择携带具体 Sample 或 Frame 引用。

Why：速度、单帧感知对象和单帧 Embedding 都发生在某个时刻，但它们不一定属于统一的“帧”。使用 SAMPLE 可以同时覆盖 Camera、LiDAR、Topic、CAN 和 Aligned 数据。

```python
# Stream Sample
target = adc.tag.SampleTarget(
    clip_id=clip.id,
    time_ns=message.timestamp_ns,
    stream_key="chassis.vehicle_body",
    sample_id=message.sample_id,
)
```
```python
# Aligned Frame
target = adc.tag.SampleTarget(
    clip_id=clip.id,
    time_ns=frame.timestamp_ns,
    alignment_profile="default",
    frame_id=frame.frame_id,
)
```

两组引用不能同时出现。稳定 Result Key 仍由 Clip 和绝对时间确定，Sample/Frame 引用主要用于回到对象存储中的原始数据。

### 4.4 ResultTarget

来源：三种目标类型的共同 Interface。

What：`ClipTarget | SpanTarget | SampleTarget` 的类型别名。

Why：让 `TagAssertion` 和业务函数可以统一接受三种目标，不需要建立一个只有少量转发逻辑的父类。

## 5. TagAssertion

来源：`TagDefinition code + ResultTarget + TagValue` 的逻辑断言。

What：Tagger 产出的一条待提交结果，包含：

```text
tag_definition_code
target
value
confidence?
metadata?
```

Why：TagValue 在团队语义中只是纯 value，不应同时携带 Definition code 和目标；但 Writer 又需要把三者作为完整写入单元。因此使用 TagAssertion 组合它们。

```python
assertion = adc.tag.TagAssertion(
    tag_definition_code="ego.behavior",
    target=span_target,
    value="DECELERATE",
    confidence=0.95,
)
```

TagAssertion 只做与 Definition 无关的结构校验，例如 value 不能为 `None`、confidence 位于 `[0,1]`、内容可以转换为 JSON。ENUM 候选、数值范围、Embedding 维度和 Entity Schema 由 Java 按 TagDefinition 校验。

## 6. BaseTagger

来源：控制面的最小 Tagger 身份，以及 Python 中统一的业务打标入口。

What：团队 Tagger 的抽象基类，只要求：

```text
tagger_id
tagger_version
tag(clip) -> Iterable[TagAssertion]
```

Why：所有正式 Tagger 都需要稳定的生产者身份和一致的调用方式；同时，基类不应复制控制面中的名称、类型、模型信息、Pipeline 定义和运行状态。

```python
class WeatherTagger(adc.tag.BaseTagger):
    tagger_id = "weather-vlm"
    tagger_version = "1.0.0"

    def tag(self, clip):
        yield adc.tag.TagAssertion(
            tag_definition_code="scene.weather",
            target=adc.tag.ClipTarget(
                clip.id,
                clip.start_time_ns,
                clip.end_time_ns,
            ),
            value="RAINY",
        )
```

BaseTagger 不保存可变的 PipelineInstance，不执行 HTTP，不管理 Pipeline 状态。`bind_pipeline_instance()` 返回新 Session，不修改 Tagger 本身。

## 7. TagWriteSession

来源：PipelineInstance 级 Tag Writer，以及 Java `putTags` 的 stage/finalize 协议。

What：绑定一个 Tagger 和一个 PipelineInstance 的可变写入 Session，负责：

*   固定 `tagger_id + tagger_version`。
    
*   固定 `pipeline_instance_id + tag_tree_version`。
    
*   接收一个或多个 Clip 的 Assertion iterable。
    
*   按条数和字节数自动分批。
    
*   使用稳定 batch\_id 执行有限重试。
    
*   通过 `commit()` finalize，并返回 `TagCommitReceipt`。
    

Why：这些行为对所有 Tagger 都相同。如果交给每个 Tagger 实现，会重复出现批次、重试、幂等和部分提交问题。

```python
writer = tagger.bind_pipeline_instance(
    pipeline_instance_id=pipeline_instance_id,
    tag_tree_version=tag_tree_version,
    transport=transport,
)

writer.put_tags(clip.id, tagger.tag(clip))
receipt = writer.commit()
```

Session 状态：

```text
OPEN -> COMMITTED
OPEN -> FAILED
```

COMMITTED 或 FAILED 后不能继续写入。一个 PipelineInstance 首期应由一个逻辑 TagWriteSession 负责批次编号和 finalize。

## 8. Transport 类

### 8.1 TagWriteTransport

来源：Python Writer 与 Java `putTags` 之间的写入 seam。

What：只定义一个 `put_tags(request)` 方法的 Protocol。

Why：TagWriteSession 只依赖统一 Interface，不需要知道结果是通过 HTTP 发送还是在内存中验证。HTTP 和 Fake 两个 Adapter 也让这个 seam 成为真实需求，而不是预留扩展点。

### 8.2 HttpTagWriteTransport

来源：Java Tag Result Writer 的 REST 接口。

What：生产使用的 HTTP Adapter，负责 JSON 编码、Bearer Token、请求头、超时和错误转换。

Why：网络细节需要集中维护，不能散落在 Tagger 或 TagWriteSession 调用方中。

```python
transport = adc.tag.HttpTagWriteTransport(
    endpoint="https://adc.example.com/api/v1/tags:put",
    token=token,
)
```

它不负责业务重试策略。Transport 将错误转换为带 `retryable` 标记的 `TagWriteError`，由 TagWriteSession 决定是否重试。

### 8.3 FakeTagWriteTransport

来源：与 HTTP Adapter 相同的 TagWriteTransport Interface。

What：内存实现，模拟批次暂存、幂等校验、finalize 和 Commit Receipt。

Why：开发者可以在没有 Java 服务的情况下验证 Tagger 和 Writer 调用流程。

```python
fake = adc.tag.FakeTagWriteTransport()

writer = tagger.bind_pipeline_instance(
    pipeline_instance_id="pipeline-instance-local",
    tag_tree_version="v2026.07",
    transport=fake,
)
```

Fake 不读取 TagDefinition，不校验 ENUM、Embedding 维度或 Entity Schema，也不模拟 PipelineInstance SUCCEEDED 后的 Current/Serving 更新。

## 9. TagCommitReceipt

来源：Java finalize 响应和 Result Commit Manifest。

What：提交成功后的不可变回执，包含：

```text
commit_id
pipeline_instance_id
replace_clip_ids
batch_ids
assertion_count
manifest_uri
```

Why：`commit()` 成功不仅需要一个布尔值；调用方还需要确认提交属于哪个 PipelineInstance、覆盖哪些 Clip，以及 Manifest 位于何处。

```python
receipt = writer.commit()

print(receipt.commit_id)
print(receipt.pipeline_instance_id)
print(receipt.manifest_uri)
```

Receipt 证明结果已经完整 finalize，但不代表 PipelineInstance 已经进入 `SUCCEEDED`。PipelineInstance 状态仍由 Pipeline Service 管理。

## 10. 异常类

### 10.1 TagValidationError

来源：Python Interface 能立即判断的输入约束。

What：Target、Assertion、PipelineInstance 字段或批次参数结构非法时抛出。

Why：明显错误应在发送网络请求前暴露，并与服务端业务校验失败区分。

### 10.2 TagWriteError

来源：Transport 失败或 Java Writer 返回的错误响应。

What：表示写入没有按预期完成，并通过 `retryable` 标记错误是否适合重试。

Why：TagWriteSession 需要统一处理网络错误、限流和服务端错误，而不是依赖具体 HTTP 异常类型。

### 10.3 TagSessionStateError

来源：TagWriteSession 的生命周期约束。

What：没有 Transport、未处理任何 Clip 就提交，或 Session 结束后继续调用时抛出。

Why：阻止同一个 Session 被重复绑定、重复提交或在失败后继续产生不确定结果。

## 11. 函数接口

### 11.1 put\_tags

What：单个 Clip 的一次性快捷入口，内部创建 TagWriteSession、写入并提交。

Why：短脚本和导入任务不需要手动管理 Session，但仍然使用同一套 stage/finalize 协议。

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

### 11.2 configuretagtransport

What：设置进程级默认 TagWriteTransport。

Why：同一进程运行多个 Tagger 时，避免每次绑定 PipelineInstance 都重复传入同一个 Transport。

显式传入 `transport=` 仍然优先，适合测试和多环境进程。

## 12. 一次完整调用

```python
import adc


class VehicleSpeedTagger(adc.tag.BaseTagger):
    tagger_id = "vehicle-speed-rule"
    tagger_version = "1.2.0"

    def tag(self, clip):
        for message in clip.topic("chassis.vehicle_body"):
            yield adc.tag.TagAssertion(
                tag_definition_code="vehicle.speed",
                target=adc.tag.SampleTarget(
                    clip_id=clip.id,
                    time_ns=message.timestamp_ns,
                    stream_key="chassis.vehicle_body",
                    sample_id=message.sample_id,
                ),
                value=message.as_dict()["speed_mps"],
            )


tagger = VehicleSpeedTagger()
transport = adc.tag.HttpTagWriteTransport(
    endpoint="https://adc.example.com/api/v1/tags:put",
    token=token,
)

writer = tagger.bind_pipeline_instance(
    pipeline_instance_id=pipeline_instance_id,
    tag_tree_version=tag_tree_version,
    transport=transport,
)
writer.put_tags(clip.id, tagger.tag(clip))
receipt = writer.commit()
```

## 13. 有意不做的事情

*   不定义第二个 TaggerRun；PipelineInstance 已经是运行身份。
    
*   不把完整 PipelineInstance 复制进 `adc.tag`。
    
*   不让 BaseTagger 保存可变的 PipelineInstance 状态。
    
*   不按 TagResult、EmbeddingResult、EntitySetResult 提供三套写入函数。
    
*   不让 Tagger 管理 batch\_id、HTTP 重试或 finalize。
    
*   不让 Writer 修改 PipelineInstance 状态。
    
*   不在 Python SDK 中复制 TagDefinition 管理模型和校验规则。
    

这些限制使调用方只需要理解少量 Interface，同时把共同的写入复杂度集中在 TagWriteSession 中。

## 14. 代码位置

*   [公开 Interface](../sdk/python/src/adc/tag/__init__.py)
    
*   [参考实现](../sdk/python/src/adc/tag/_tagging.py)
    
*   [可运行 Demo](../sdk/python/examples/tagger_put_tags_demo.py)
    
*   [REST OpenAPI](tag-result-writer.openapi.yaml)