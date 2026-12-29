# 时空语义Scene挖掘体系\_时间-空间-时空融合（调研 ING）

# 从 Clip / Tag / Dataset 到时空语义 Scene：自动驾驶数据组织与挖掘体系演进

> 讨论稿｜面向组内架构讨论 核心主线：**时间 → 空间 → 时间 × 空间 → Scene → Dataset**  
目标：在不推翻现有 `Clip / Tag / Dataset` 体系的前提下，逐步构建一套面向自动驾驶数据挖掘的 **Spatiotemporal Semantic Scene Mining System（时空语义场景挖掘系统）**。

[请至钉钉文档查看附件《时空语义Scene挖掘体系\_时间-空间-时空融合.md》。](https://alidocs.dingtalk.com/i/nodes/YMyQA2dXW7DZp2eBs1PD0ob3VzlwrZgb?iframeQuery=anchorId%3DX02mt8d7z26imrlu3l8pg)

[请至钉钉文档查看附件《时空语义Scene挖掘体系\_时间-空间-时空融合.html》。](https://alidocs.dingtalk.com/i/nodes/YMyQA2dXW7DZp2eBs1PD0ob3VzlwrZgb?iframeQuery=anchorId%3DX02mt8d7z1x2mes48blnvq)

[请至钉钉文档查看附件《时空语义Scene挖掘\_参考文献与技术资料.md》。](https://alidocs.dingtalk.com/i/nodes/YMyQA2dXW7DZp2eBs1PD0ob3VzlwrZgb?iframeQuery=anchorId%3DX02mt8d7z4pymcds1xf4l)

---

## 0. 背景：为什么需要从 Clip 继续往上抽象

我们当前的数据体系已经有几个比较稳定的核心对象：

```text
Run
 └── Clip
      ├── Stream / Frame
      ├── Artifact
      └── Tag

Dataset
 └── DatasetItem
```

其中，`Clip` 是一个非常好的工程对象。

它适合：

*   数据上传、存储与索引；
    
*   Pipeline 分片和并行计算；
    
*   可视化；
    
*   Artifact 挂载；
    
*   数据生命周期管理；
    
*   送标与回标；
    
*   数据质量检查。
    

例如，一个 Run 可以被稳定地切成 30 秒 Clip：

```text
Run Timeline
0s────────────────────────────────────────────────────────120s

Clip        [0────30)[30────60)[60────90)[90────120)
```

但问题是：

> **30 秒这个边界是工程边界，不是算法语义边界。**

算法真正关心的可能是：

```text
                    Clip 0              Clip 1
time        0────────────────30────────────────60

Cut-in            [──────]

Lane Change              [────────────]

Unprotected Left Turn                 [──────────────────]
                                      ↑
                                   跨 Clip
```

有些 Scene 只有 2~5 秒，有些可能 10~20 秒，有些复杂交互甚至会跨多个 Clip。

因此需要明确两个层次：

> **Clip 是 data-centric 的处理与存储单位。**

> **Scene 是 algorithm-centric 的语义数据单位。**

进一步看，算法使用的数据其实天然存在于一条连续的时间轴上：

```text
Run
 │
 ▼
══════════════════════════════════════════════ Timeline
 │
 ├── speed
 ├── acceleration
 ├── GPS
 ├── lane
 ├── weather
 ├── object
 ├── driving behavior
 └── semantic description
```

`Clip` 只是这条时间轴在工程实现上的分区。

因此本文的基本立场是：

> **生产侧强化 Clip，消费侧隐藏 Clip。**

数据处理继续以 Clip 为基本单位；上层挖掘、Dataset、训练和仿真则逐渐转向 Timeline / Scene。

---

# 第一部分：时间——从 Clip Tag 到连续 Timeline

---

## 1. 数据的真正语义坐标：Run Timeline

首先需要确立一个基本对象：

```text
Timeline = (run_id, clock_domain)
```

例如：

```text
Run #20260815_001

t0 ─────────────────────────────────────────────────── t1
                        Timeline
```

所有事实最终都应该被解释为：

```text
(run_id, timestamp)
```

或者：

```text
(run_id, start_ts, end_ts)
```

而不是：

```text
(clip_id, offset)
```

`clip_id` 可以继续存在，但它逐渐变成：

*   lineage；
    
*   physical partition；
    
*   producer context；
    
*   resolver hint；
    

而不是事实本身的时间语义。

---

## 2. Tag 从“Clip 属性”升级为“Timeline Fact”

今天最简单的 Tag 可能类似：

```text
clip_id
tag_code
value
```

例如：

```text
clip_102
weather = sunny
```

这种模型隐含的是：

> 一个 Tag 属于一个 Clip。

未来应该逐渐调整为：

> 一个 Tag 是 Timeline 上成立的一条事实，Clip 只是产生它的计算来源。

因此建议给 Tag 增加显式时间语义：

```text
TemporalTag
├── run_id
├── tag_code
├── subject
├── temporal_type
├── start_ts
├── end_ts
├── value
├── resolution
└── lineage
    ├── clip_id
    ├── artifact_id
    ├── producer
    └── version
```

其中最关键的是：

```text
temporal_type
```
---

## 3. 四种基础 Temporal Type

不同类型的事实，本来就不应该被强制采样到同一个 Hz。

建议至少支持四种基础时间语义。

### 3.1 POINT：点事件

例如：

```text
hard_brake @ 12.31s
cut_in_trigger @ 38.20s
pedestrian_enter_road @ 51.72s
```

模型：

```text
POINT(timestamp)
```

适合：

*   trigger；
    
*   状态突变；
    
*   行为锚点；
    
*   Pipeline 打点；
    
*   人工 PingCode；
    
*   模型检测事件。
    

---

### 3.2 INTERVAL：区间状态

例如：

```text
weather = rain
[10:03:21, 10:27:12)

road_type = highway
[10:11:40, 10:32:18)

lane_change
[23.1s, 27.3s)
```

模型：

```text
INTERVAL(start_ts, end_ts)
```

适合：

*   天气；
    
*   昼夜；
    
*   道路类型；
    
*   隧道；
    
*   拥堵状态；
    
*   连续驾驶行为；
    
*   目标遮挡状态。
    

这类事实完全没有必要复制到每一个 100ms：

```text
错误方式：

12:00:00.0 rain
12:00:00.1 rain
12:00:00.2 rain
...
```

应该直接表示：

```text
rain [12:00:00, 12:20:00)
```
---

### 3.3 SERIES：连续/高频信号

例如：

```text
ego.speed(t)
ego.acceleration(t)
ego.yaw_rate(t)
GPS.position(t)
TTC(object, t)
object.position(t)
```

它们天然可能是：

```text
5Hz
10Hz
15Hz
100Hz
```

SERIES 不应该强行塞成“一点一个 TagResult”，而应该作为：

```text
TagDefinition:
    code = ego.speed
    temporal_type = SERIES
```

其物理数据进入独立时序表或 block：

```text
ego_motion_series

run_id
timestamp
speed
accel
yaw_rate
...
```

逻辑上：

```python
timeline.series(
    run_id,
    "ego.speed",
    start_ts,
    end_ts,
)
```

物理上仍然可以按 Clip / 时间分区存储。

---

### 3.4 WINDOW / SUMMARY：时间窗口汇总

例如：

```text
speed@1s
[start, end)
min
max
avg
last
std
p95
```

或者：

```text
object_count@1s
min_ttc@1s
max_abs_accel@1s
```

WINDOW 是对原始 SERIES 的派生表示。

它的目的不是替代 raw signal，而是：

> **支持快速筛选和 coarse-to-fine query。**

---

## 4. 为什么不应该统一成 1Hz / 10Hz 大宽表

最直接的办法当然是：

```text
timestamp | weather | speed | accel | lane | ttc | ...
```

每秒一行或者每 100ms 一行。

这种方案可以作为 Query View，但不适合作为 canonical storage。

原因在于真实数据频率差异非常大：

```text
Weather        几分钟甚至几十分钟变化一次
RoadType       事件驱动
GPS            5Hz
Planning       10Hz
Camera         15Hz
Speed          100Hz
IMU            100Hz+
```

统一为 10Hz 会发生：

```text
Weather  → 重复几千次
GPS      → forward fill / 插值
Planning → 原始频率
IMU      → 丢失大量信息
```

因此更好的原则是：

> **Storage 保持 Native Temporal Resolution；Query 时再按需要 Alignment。**

---

## 5. ASOF JOIN：异频时间序列的基础算子

假设：

### Planning：10Hz

```text
time       target_speed
10.000     13.0
10.100     13.2
10.200     13.5
10.300     13.7
```

### GPS：5Hz

```text
time       longitude
10.020     120.001
10.220     120.002
10.420     120.003
```

普通：

```sql
planning.ts = gps.ts
```

几乎没有数据能 Join 上。

真正的问题是：

> Planning 在 10.300s 时，最近一次有效 GPS 状态是什么？

即：

```text
Planning @10.300
      │
      └── previous GPS @10.220
```

这就是 ASOF JOIN。

抽象：

```text
ASOF(
    target_stream,
    reference_time,
    direction = PREVIOUS,
    tolerance = 300ms
)
```

SQL 语义类似：

```sql
SELECT *
FROM planning p
ASOF LEFT JOIN gps g
  ON p.run_id = g.run_id
 AND p.ts >= g.ts;
```

必须强调：

> ASOF 不是插值，而是“截至该时刻最近的有效状态”。

同时应设置 tolerance：

```text
ASOF(
    gps.position,
    t,
    tolerance = 300ms
)
```

如果 GPS 最新状态已经是 10 秒前，就应该返回 `NULL / INVALID`，而不是继续无限 forward-fill。

---

## 6. Interval Join：状态与事件的时间关系

例如：

```text
Rain:
[10:30────────────────────────11:20)

CutIn:
             ▲ 10:42:13
```

判断 CutIn 是否发生在雨天：

```text
rain.start <= cutin.ts
AND
rain.end > cutin.ts
```

Scene 和 Weather 都是 Interval 时：

```text
Scene:
[10:20────────10:35)

Rain:
          [10:30────────────────)
```

可以产生不同查询语义：

### 是否有重叠

```text
scene.start < rain.end
AND
scene.end > rain.start
```

### 是否完整包含

```text
rain.start <= scene.start
AND
rain.end >= scene.end
```

### Scene 至少 80% 在雨天

```text
duration(scene ∩ rain) / duration(scene) >= 0.8
```
---

## 7. Allen Interval Algebra：时间关系的基本语法

James Allen 在 1983 年提出 Interval Algebra，将任意两个确定时间区间之间的关系划分为 13 种互斥、完备的关系。

核心七种及其逆关系：

```text
BEFORE

AAAA        BBBB


MEETS

AAAABBBB


OVERLAPS

AAAAAA
    BBBBBB


STARTS

AAAA
AAAAAAAA


DURING

  AAAA
BBBBBBBB


FINISHES

    AAAA
AAAAAAAA


EQUALS

AAAA
AAAA
```

再加：

```text
AFTER
MET_BY
OVERLAPPED_BY
STARTED_BY
CONTAINS
FINISHED_BY
```

总共 13 种。

对自动驾驶而言，可以把它们直接映射到：

```text
LaneChange DURING Highway

HighSpeed OVERLAPS CutIn

CutIn BEFORE HardBrake

PedestrianVisible STARTS DangerousInteraction
```

但实际自动驾驶数据具有噪声，所以需要加入 tolerance：

```text
MEETS(A, B, epsilon = 100ms)
```

以及 metric constraint：

```text
BEFORE(A, B, max_gap = 2s)

OVERLAP(A, B, duration >= 1s)
```

因此我们真正需要的是：

```text
Allen Relation
+
Metric Temporal Constraint
```
---

## 8. Signal Predicate → Interval：一个非常重要的降维

例如 speed 100Hz：

```text
78 79 81 83 85 86 84 82 79 ...
```

上层 Scene Query 不应该每次面对 raw 100Hz。

可以把：

```text
speed > 80
```

转成：

```text
HighSpeedInterval
[32.1s────────38.7s)
```

再进行：

```text
HIGH_SPEED OVERLAPS CUT_IN
```

类似：

```text
TTC < 1.5
         ↓
DangerousTTCInterval
```

这是一种非常重要的“Signal → Semantic Interval”转换。

---

## 9. Multi-resolution：不要只保留 Raw，也不要只保留 1Hz

例如 speed：

```text
                    Native 100Hz
                         │
              ┌──────────┴───────────┐
              ▼                      ▼
           10Hz View             Event Index
              │
              ▼
             1s
      min/max/avg/std/p95
              │
              ▼
            30s
       min/max/p95/count
```

为什么不能只取每秒最后一帧？

```text
100ms:

20  21  22  37  22  21  20
            ↑
         瞬间峰值
```

如果：

```text
1s last = 20
```

异常完全丢失。

而：

```text
min = 20
max = 37
avg = 23
last = 20
```

仍然可以通过：

```text
max > 35
```

发现候选，再回 raw 数据做精确判断。

---

## 10. Temporal Query 应采用 coarse-to-fine

例如：

> 雨天 + 高速 + ego > 80km/h + Cut-in + 随后急减速 + TTC < 1.5s

不要：

```text
Weather
JOIN Road
JOIN Speed@100Hz
JOIN Accel@100Hz
JOIN TTC@20Hz
JOIN CutIn
```

更合理：

```text
                     CutIn
                     sparse
                       │
                       ▼
                Weather / Road
                Interval Filter
                       │
                       ▼
                Speed@1s Summary
                     prune
                       │
                       ▼
                  TTC@10Hz
                       │
                       ▼
                 Accel@100Hz
                 exact verify
                       │
                       ▼
                     Scene
```

即：

> **Sparse → Dense**

> **Coarse → Fine**

> **Candidate Retrieval → Exact Verification**

---

## 11. Scene：Timeline Query 的结果

最初 Scene 不需要是一份新文件。

建议：

```text
Scene
├── scene_id
├── scene_type
├── run_id
├── start_ts
├── anchor_ts
├── end_ts
├── subjects[]
├── evidence[]
├── miner
├── miner_version
└── confidence
```

它首先是：

```text
(run_id, start_ts, end_ts)
```

例如：

```text
Clip100                  Clip101
[0────────30)            [30────────60)

                      CutIn @28.4s
                         ▲
                    [25.4────────40.4]
                           Scene
```

底层 Resolver：

```text
Scene [25.4, 40.4)
       │
       ├── Clip100 [25.4,30)
       └── Clip101 [30,40.4)
       │
       ▼
Continuous Stream View
```

因此：

> **跨 Clip Scene 不需要特殊处理。**

它只是时间范围跨越了多个物理分区。

---

## 12. 从简单 Scene Miner 开始：Anchor + Window

第一版不要追求精确 Scene start/end。

例如：

```text
CutIn @ t0
```

定义：

```text
Scene = [t0 - 5s, t0 + 8s)
```

代码可以非常简单：

```python
from dataclasses import dataclass

@dataclass
class Scene:
    scene_type: str
    run_id: str
    start_ts: float
    anchor_ts: float
    end_ts: float

def expand_event(event, before=5.0, after=8.0) -> Scene:
    return Scene(
        scene_type="cut_in",
        run_id=event.run_id,
        start_ts=event.ts - before,
        anchor_ts=event.ts,
        end_ts=event.ts + after,
    )
```

只有真实 workload 积累之后，再加入：

```text
CONTINUOUS
FOLLOWED_BY
WITHIN
OVERLAP
SAME_ENTITY
```
---

# 第二部分：空间——从 Tag 到 Grounded Semantic Representation

---

## 13. 为什么只有时间还不够

前面的 Timeline 模型主要回答：

```text
WHEN?
```

例如：

```text
什么时候下雨？
什么时候高速行驶？
什么时候 Cut-in？
```

但自动驾驶 Scene 本质还需要：

```text
WHO?
WHAT?
WHERE?
```

例如：

> 左前方一辆大型卡车正在靠近 ego lane。

这句话至少包含：

```text
WHO   = truck_123
WHAT  = merging / approaching
WHERE = left_front / adjacent_lane
WHEN  = [t1, t2]
```

所以最终事实模型应该从：

```text
Tag = f(time)
```

扩展为：

```text
Spatiotemporal Fact
=
(time,
 entity,
 spatial grounding,
 semantics,
 value,
 embedding)
```
---

## 14. 空间语义建议拆成四层：Region / Entity / Relation / Embedding

### 14.1 Region

最底层不是“卡车”这个词，而是图像里真实对应的区域：

```text
bbox
mask
polygon
point cloud cluster
BEV polygon
```

例如：

```text
Region {
    frame_id
    camera
    mask_ref
    bbox
}
```

Region 的价值是：

> **告诉系统“这条语义到底落在图像/点云的哪里”。**

---

### 14.2 Entity

多个 Region 沿时间关联后形成：

```text
Entity / Track
```

例如：

```text
frame t0     truck mask A
                 │
frame t1     truck mask A'
                 │
frame t2     truck mask A''
                 │
                 ▼
             entity_123
```

模型：

```text
Entity
├── entity_id
├── type
├── track
├── regions[]
├── trajectory
├── attributes
└── embeddings
```
---

### 14.3 Relation

Scene 之所以成为 Scene，不只是因为有对象，而是对象之间存在关系：

```text
truck LEFT_OF ego

pedestrian BEHIND truck

vehicle_123 IN ego_lane

cone_cluster NEAR lane_boundary
```

Relation 既可以是 metric：

```text
distance(vehicle, ego) < 20m
```

也可以是 qualitative：

```text
LEFT_OF
RIGHT_OF
IN_FRONT_OF
BEHIND
INSIDE
OVERLAP
NEAR
```
---

### 14.4 Embedding

Embedding 解决的是：

> **语义不是提前枚举好的 Tag 时，怎么搜索？**

例如：

```text
"临时施工导致道路变窄"
```

很可能 Tag ontology 里没有完整对应项。

可以：

```text
Text
 ↓
CLIP Embedding
 ↓
ANN Search
 ↓
Candidate Frame / Region / Scene
```

因此 Embedding 是开放语义检索的入口。

---

## 15. SAM / CLIP / VLM 分别扮演什么角色

它们不应该混成一个“AI 标签模型”。

### SAM / SAM 2 / SAM 3 类能力

主要解决：

```text
WHERE?
```

即：

```text
这个对象/概念具体位于哪些像素区域？
```

SAM 原始工作提出 promptable segmentation；后续 SAM 2 将 segmentation 扩展到视频/跟踪场景。

可以理解为：

```text
Image / Video
     ↓
Region / Mask
     ↓
Spatial Grounding
```
---

### CLIP

主要解决：

```text
WHAT IS IT SIMILAR TO?
```

CLIP 通过图像和文本共同 embedding，使得：

```text
Text Query
     ↓
Embedding
     ↓
Image / Region similarity
```

因此适合：

*   zero-shot semantic retrieval；
    
*   example-based retrieval；
    
*   相似场景召回；
    
*   open-vocabulary indexing。
    

---

### VLM

VLM 更适合产生：

```text
description
attribute
relation
reasoning
```

例如：

```text
"左侧卡车正在向本车道靠近，部分遮挡前方区域"
```

其优势不是单纯识别：

```text
truck
```

而是补充：

```text
truck + position + relation + behavior + scene context
```
---

## 16. 为什么 SAM 的价值不是“多生成一些 Tag”

如果只有 VLM：

```text
"前方有一辆卡车，旁边有施工区域。"
```

这是 global caption。

系统不知道：

```text
哪一辆是卡车？
施工区域具体在哪里？
下一帧是不是同一辆车？
```

有 Region / Mask 后：

```text
Frame
 │
 ├── Region A → truck
 │
 ├── Region B → cones
 │
 └── Region C → guardrail
```

再加 Tracking：

```text
Region A@t0
   │
Region A@t1
   │
Region A@t2
   ▼
Entity truck_123
```

这时才真正形成：

> **Grounded Semantic Fact（有空间锚点的语义事实）**

---

## 17. Spatial Algebra：建议做“够用的自动驾驶子集”

类似时间有 Allen Interval Algebra，空间也存在 qualitative spatial reasoning，例如 RCC（Region Connection Calculus）。

但工程上不建议直接实现完整 RCC8。

更适合先定义自动驾驶常用关系：

```text
LEFT_OF
RIGHT_OF

IN_FRONT_OF
BEHIND

INSIDE
CONTAINS

OVERLAPS
INTERSECTS

NEAR
FAR

SAME_LANE
ADJACENT_LANE
CROSSES_LANE_BOUNDARY

APPROACHING
MOVING_AWAY
```

其中一部分是：

```text
Topology
```

一部分是：

```text
metric geometry
```

另一部分是：

```text
ego-centric relation
```
---

## 18. 一个简单空间关系示例

假设 BEV 中：

```python
from shapely.geometry import Polygon

ego_lane = Polygon([
    (0, -1.8),
    (50, -1.8),
    (50, 1.8),
    (0, 1.8),
])

vehicle_polygon = Polygon([
    (20, 1.0),
    (24, 1.0),
    (24, 3.0),
    (20, 3.0),
])

if vehicle_polygon.intersects(ego_lane):
    print("vehicle intersects ego lane")
```

这类底层几何计算不应该由 Scene DSL 自己实现。

DSL 只表达：

```text
vehicle INTERSECTS ego_lane
```

底层 Spatial Runtime 再调用具体 Geometry Engine。

---

## 19. Scene Graph：比扁平 Caption 更适合机器挖掘

例如一帧场景：

```text
                 truck_123
                    │
               LEFT_FRONT_OF
                    │
                   ego
                    │
          ┌─────────┴─────────┐
          │                   │
       ON_LANE            NEAR
          │                   │
       lane_12           cone_group_3
```

Graph 数据可以表示为：

```json
{
  "entities": [
    {"id": "ego", "type": "vehicle"},
    {"id": "truck_123", "type": "truck"},
    {"id": "cone_group_3", "type": "traffic_cones"}
  ],
  "relations": [
    ["truck_123", "LEFT_FRONT_OF", "ego"],
    ["truck_123", "ADJACENT_LANE_OF", "ego"],
    ["cone_group_3", "IN_FRONT_OF", "ego"]
  ]
}
```

与一句：

```text
"前面有卡车和施工"
```

相比，Scene Graph：

*   可查询；
    
*   可绑定 entity；
    
*   可沿时间 track；
    
*   可组成 Temporal Pattern；
    
*   可用于 SceneDefinition。
    

---

## 20. 不要把所有 VLM 输出都塞成 Tag

例如：

```text
truck
large truck
blue truck
truck on left
heavy vehicle
vehicle blocking view
vehicle near ego
```

如果全部成为 TagResult：

```text
Tag 爆炸
Ontology 失控
版本治理困难
```

建议拆成：

```text
                 Semantic Layer
                      │
          ┌───────────┴────────────┐
          ▼                        ▼
   Structured Tag          Semantic Artifact
          │                        │
   稳定业务事实              丰富模型观察
   可索引/可组合              caption/mask/
                             embedding/relation
```

例如：

```text
SceneSemanticArtifact
├── global
│   ├── caption
│   └── embedding
│
├── entities[]
│   ├── entity_id
│   ├── track_id
│   ├── regions[]
│   ├── embedding
│   ├── class
│   └── attributes
│
├── relations[]
│   ├── subject
│   ├── predicate
│   └── object
│
└── provenance
```

Tag 只保留：

> **稳定、高价值、可索引、可组合的事实。**

---

# 第三部分：时间 × 空间——从 Timeline 到 Spatiotemporal Scene

---

## 21. 真正的 Scene 是 Who + What + Where + When

最终可以把 Scene 理解成：

```text
Scene Query
=
WHO
+
WHAT
+
WHERE
+
WHEN
```

例如：

> 找“左前方大车遮挡，随后突然出现行人，ego 两秒内急减速”的场景。

拆开：

```text
WHO
truck
pedestrian
ego

WHERE
truck left_front_of ego
pedestrian behind truck

WHEN
pedestrian becomes visible
FOLLOWED_BY
ego hard_brake within 2s

WHAT
occlusion → emergence → avoidance
```

这已经不再是简单 Temporal Query。

而是：

> **Spatiotemporal Semantic Query**

---

## 22. 从 Temporal Algebra 升级为 Scene Algebra

建议最终 Algebra 分成四组。

### 22.1 Temporal

```text
BEFORE
AFTER
MEETS
OVERLAPS
DURING
CONTAINS

WINDOW
ASOF

CONTINUOUS
DURATION

FOLLOWED_BY
WITHIN_DURATION
```
---

### 22.2 Spatial

```text
LEFT_OF
RIGHT_OF
IN_FRONT_OF
BEHIND

INSIDE
INTERSECTS
OVERLAPS

NEAR
DISTANCE

SAME_LANE
ADJACENT_LANE
CROSSES_LANE
```
---

### 22.3 Entity

```text
EXISTS
ANY
COUNT

SAME_ENTITY

TRACK
```

`SAME_ENTITY` 非常重要。

例如：

```text
车辆 A 发生 CutIn
车辆 B 的 TTC < 1.5
```

不能组合成同一个危险 Cut-in。

必须：

```text
SAME_ENTITY(
    CutIn.object,
    TTC.object
)
```
---

### 22.4 Semantic

```text
CLASS_IS

HAS_ATTRIBUTE

SIMILAR_TO_TEXT

SIMILAR_TO_IMAGE

SIMILAR_TO_SCENE
```

这组算子使 SceneDefinition 不再完全受限于提前定义好的 ontology。

---

## 23. 一个完整的 Dangerous Cut-in SceneDefinition

逻辑表达：

```text
EXISTS vehicle

vehicle performs CUT_IN

AND vehicle moves into ego_lane

AND ego.speed > 80km/h continuously for >= 3s

AND TTC(vehicle) < 1.5s

AND CutIn FOLLOWED_BY ego.accel < -3m/s² within 2s
```

结构化 DSL 可以是：

```yaml
scene: dangerous_cut_in
version: v1

entities:
  target:
    type: vehicle

anchor:
  event: behavior.cut_in
  entity: target

where:
  - road.type == highway

relations:
  - entity: target
    spatial: moves_into
    target: ego.lane

conditions:
  - continuous:
      expression: ego.speed > 80kmh
      duration: 3s
      before: anchor

  - aggregate:
      fn: min
      signal: target.ttc
      window: [-1s, +2s]
      condition: "< 1.5s"

  - followed_by:
      expression: ego.accel < -3mps2
      within: 2s

scene:
  before: 5s
  after: 8s
```
---

## 24. SAM + CLIP/VLM 会改变 Scene Mining 的入口

以前：

```text
Tag Query
    ↓
Scene
```

以后至少会有两条入口。

### 24.1 Symbolic Mining

```text
Tag
 ↓
Temporal / Spatial Query
 ↓
Scene
```

适合：

*   高精度；
    
*   可解释；
    
*   稳定 ontology；
    
*   数据闭环核心指标。
    

---

### 24.2 Semantic Mining

例如用户输入：

```text
"pedestrian suddenly emerging from behind a large vehicle"
```

流程：

```text
Text
 ↓
CLIP / Multimodal Embedding
 ↓
ANN Search
 ↓
Candidate Region / Frame / Scene
 ↓
Grounding / Entity Verification
 ↓
Temporal Verification
 ↓
Scene
```

适合：

*   长尾；
    
*   开放词汇；
    
*   临时数据需求；
    
*   Example-based mining；
    
*   新场景发现。
    

---

## 25. 最重要的新执行模式：Semantic Recall → Symbolic Verification

例如：

> 找“施工区域导致 ego 临时绕行”的场景。

第一步：

```text
CLIP / VLM
semantic recall

"temporary road construction"
"lane narrowing"
"construction cones"
```

召回：

```text
100,000 candidate frames
```

第二步：

```text
SAM / detector / tracking
```

验证：

```text
cone region
construction object
lane relation
```

缩到：

```text
10,000 candidate intervals
```

第三步：

```text
Temporal Tags
```

验证：

```text
ego lateral displacement
lane change
speed change
```

缩到：

```text
1,000 candidate scenes
```

第四步：

```text
raw track / planning / sensor
```

精确验证：

```text
100 final scenes
```

这与现代搜索系统很类似：

```text
Recall
  ↓
Rank
  ↓
Rerank
```

Scene Mining 对应：

```text
Semantic Recall
      ↓
Spatiotemporal Filter
      ↓
Exact Verification
```
---

## 26. 一个“遮挡后突然出现行人”的例子

传统 Tag 系统可能需要提前定义：

```text
large_vehicle
pedestrian
occlusion
pedestrian_emerge
```

甚至需要一个：

```text
pedestrian_emerge_from_occlusion
```

否则很难搜索。

新的体系可以组合产生。

### Step 1：语义召回

```text
Text:
"pedestrian emerging from behind a large truck"
```

Embedding Search 找到候选。

### Step 2：Grounding

```text
Entity A = truck
Entity B = pedestrian
```

### Step 3：空间关系

```text
pedestrian BEHIND truck
```

### Step 4：Temporal State

```text
PedestrianOccluded
[──────────)

PedestrianVisible
          [────────────)
```

### Step 5：行为响应

```text
PedestrianVisible
        ▲
        │<------ 2s ------->
                           EgoHardBrake
                               ▲
```

### Step 6：SceneDefinition

```text
pedestrian BEHIND truck

AND

visibility(pedestrian)
    0 → 1

AND

FOLLOWED_BY(
    pedestrian.becomes_visible,
    ego.hard_brake,
    within=2s
)
```

这说明：

> Scene 不一定要由一个现成 Tag 直接命中，也可以由多个低层 Fact 组合产生。

---

# 第四部分：SceneDefinition DSL 到执行引擎

---

## 27. 为什么需要 DSL，而不是让算法直接写 SQL

如果算法同学直接操作：

```sql
SELECT ...
FROM tag_a
JOIN tag_b
JOIN signal_c
JOIN object_track
...
```

会产生几个问题：

*   每个人重新理解数据结构；
    
*   相同时序关系被重复实现；
    
*   Scene 定义不可复用；
    
*   很难做统一优化；
    
*   很难做版本治理；
    
*   难以衔接 Simulation / Evaluation。
    

更合理：

```text
SceneDefinition
      ↓
Temporal / Spatial AST
      ↓
Logical Scene Plan
      ↓
Planner
      ↓
SelectDB / Spark / Flink
```

用户表达：

```text
WHAT
```

系统负责：

```text
HOW
```
---

## 28. Temporal / Scene AST

例如：

```text
CutIn
AND Highway
AND Speed > 80 for 3s
AND HardBrake within 2s
```

内部 AST：

```text
AND
├── EVENT
│   └── CutIn(target)
│
├── WITHIN
│   ├── CutIn
│   └── RoadType(Highway)
│
├── CONTINUOUS
│   ├── GT
│   │   ├── Ego.Speed
│   │   └── 80km/h
│   └── duration >= 3s
│
└── FOLLOWED_BY
    ├── CutIn
    ├── Ego.Accel < -3
    └── within = 2s
```

将来加入空间：

```text
AND
├── SAME_ENTITY(target, ttc.subject)
├── MOVES_INTO(target, ego_lane)
└── LEFT_FRONT_OF(target, ego)
```
---

## 29. Logical Temporal Plan

AST 描述“用户想找什么”。

Logical Plan 描述“需要执行什么”。

例如：

```text
FindEvent(CutIn)
      │
      ▼
IntervalFilter(Highway)
      │
      ▼
DurationFilter(
    Speed > 80,
    3s
)
      │
      ▼
WindowAggregate(
    TTC,
    [-1,+2],
    MIN
)
      │
      ▼
FollowedByFilter(
    Accel < -3,
    +2s
)
      │
      ▼
ExpandScene(-5,+8)
      │
      ▼
EmitScene
```
---

## 30. Query Rewrite / Normalize

这部分只做领域相关 rewrite。

例如：

### AFTER 转 BEFORE

```text
AFTER(A, B)
```

转换：

```text
BEFORE(B, A)
```

### Signal Predicate 转 Interval

```text
speed > 80 for 3s
```

转换：

```text
HighSpeedInterval
```

### Resolution Rewrite

逻辑条件：

```text
MAX(speed, 1s) > 80
```

如果存在：

```text
speed_summary_1s
```

Planner 应直接使用 summary，不读 raw 100Hz。

---

## 31. Temporal Query Planner 应该是“薄 Planner”

不要自己造数据库 CBO。

我们真正需要决定的是：

```text
① 哪个条件做 Anchor？

② 用 raw / 10Hz / 1s / 30s 哪个 resolution？

③ 哪些步骤先 coarse、哪些后 fine？

④ 交给 SelectDB / Spark / Flink 哪一个？

⑤ 哪些中间结果值得 materialize？
```

底层：

```text
join reorder
shuffle
hash join
runtime filter
predicate pushdown
physical plan
```

继续交给已有引擎。

---

# 第五部分：结合现有 Paimon + Spark/Flink + SelectDB

---

## 32. 总体技术分工

建议定位：

```text
Paimon
=
Canonical Timeline Store
“事实最终是什么”


SelectDB
=
Temporal / Semantic Index
“可能在哪里”


Spark / Flink
=
Temporal Compute / Scene Mining
“到底发生了什么”
```

完整链路：

```text
                    Raw Data
                       │
                       ▼
                  Clip Pipeline
                       │
              ┌────────┴────────┐
              ▼                 ▼
       Structured Tag    Semantic Artifact
              │                 │
              │           SAM / CLIP / VLM
              │                 │
              └────────┬────────┘
                       ▼
                 Paimon Timeline
                       │
            ┌──────────┼──────────┐
            ▼          ▼          ▼
         SelectDB    Spark      Flink
         Index       Batch      CEP
            │          │          │
            └──────────┼──────────┘
                       ▼
              Scene Query Engine
                       │
                       ▼
                     Scene
                       │
                       ▼
                    Dataset
```
---

## 33. Paimon 表建议

不要一个巨大的 `tag_result` 包打天下。

可以逐渐形成：

### Sparse Temporal Tag

```text
temporal_tag

run_id
tag_code
subject_id
temporal_type
start_ts
end_ts
value
producer_version
...
```

### Ego Signal

```text
ego_motion_signal

run_id
timestamp
speed
accel
yaw_rate
...
```

### Object Track

```text
object_track

run_id
object_id
timestamp
x
y
vx
vy
lane_id
ttc
...
```

### Summary

```text
ego_motion_summary_1s

run_id
window_start
window_end
speed_min
speed_max
speed_avg
accel_min
accel_max
...
```

### Scene

```text
scene

scene_id
scene_type
run_id
start_ts
anchor_ts
end_ts
subjects
evidence
version
```
---

## 34. SelectDB 的定位

SelectDB 主要放：

```text
Sparse Event
Interval
Scene
1s / 10s / 30s Summary
Tag Statistics
Semantic Candidate Index
```

交互式查询尽量先打 SelectDB：

```text
10 亿条事实
       ↓
SelectDB
candidate retrieval
       ↓
10 万 candidate
```

再交 Spark/Flink：

```text
10 万
 ↓
raw temporal verification
 ↓
1000 Scene
```
---

## 35. Spark 与 Flink 分工

### Spark

适合：

*   历史全量 batch；
    
*   Paimon 大规模扫描；
    
*   summary/materialization；
    
*   大范围 Scene 重算；
    
*   Dataset 初始化。
    

### Flink

适合：

*   streaming Tag；
    
*   Temporal Normalizer；
    
*   stateful detection；
    
*   CEP；
    
*   `A → B → C WITHIN 5s`；
    
*   在线/增量 Scene Mining。
    

例如复杂行为：

```text
Approach
   ↓
Enter Intersection
   ↓
Yield
   ↓
Turn Left
   ↓
Leave
```

可以使用 Flink CEP / `MATCH_RECOGNIZE` 等现成能力承担底层 pattern runtime。

---

# 第六部分：从现有体系一步一步演进

---

## 36. Phase A：让 Tag 真正进入 Timeline

### Step 1：Clip 补齐连续时间定位

必须确保：

```text
clip_id
run_id
start_ts
end_ts
sequence_no
```

稳定可靠。

---

### Step 2：TagResult 增加时间字段

第一版：

```text
run_id
start_ts
end_ts
temporal_type
```

先支持：

```text
POINT
INTERVAL
```

不要一开始解决所有 SERIES。

---

### Step 3：TimelineQuery API

例如：

```python
timeline.tags(
    run_id="run_123",
    start_ts=100.0,
    end_ts=180.0,
    tag_codes=[
        "weather",
        "road.type",
        "behavior.cut_in",
    ],
)
```

算法用户开始不需要知道 Clip。

---

### Step 4：Temporal Normalizer

把：

```text
Clip A sunny [0,30)
Clip B sunny [30,60)
Clip C sunny [60,90)
```

规范化：

```text
sunny [0,90)
```

承担：

```text
merge adjacent
deduplicate
gap tolerance
overlap resolution
version resolution
```
---

## 37. Phase B：处理高频信号

选少量高价值 SERIES：

```text
speed
accel
yaw_rate
TTC
position
```

生成：

```text
raw
10Hz
1s summary
30s summary
```

不要一开始覆盖所有 topic。

---

## 38. Phase C：让 Scene 出现

第一版只支持：

```text
Event Anchor + Before / After
```

例如：

```text
cut_in
      ↓
[-5s, +8s]
      ↓
Scene
```

然后 Dataset 支持：

```text
Dataset
FROM Scene
```

而不是只有：

```text
Dataset
FROM Clip
```

这一步价值非常直接：

> 算法数据正式摆脱 Clip 的固定 30 秒边界。

---

## 39. Phase D：积累 SceneDefinition

不要立刻设计复杂 DSL。

先配置：

```yaml
scene_type: cut_in

anchor:
  tag: behavior.cut_in

filters:
  road_type: highway

scene:
  before: 5s
  after: 8s
```

积累 20~50 个算法团队真实使用的 SceneDefinition：

```text
cut_in
cut_out
hard_brake
lane_merge
pedestrian_crossing
construction
congestion
unprotected_left_turn
close_following
...
```

从 workload 中观察真正需要哪些 Operator。

---

## 40. Phase E：再抽象 Temporal / Scene Algebra

真实场景中重复出现：

```text
WITHIN
OVERLAP
WINDOW
MIN/MAX
CONTINUOUS
FOLLOWED_BY
SAME_ENTITY
```

再正式抽成 AST。

原则：

> **先从 workload 长出 Algebra，不要从论文出发造 Algebra。**

---

## 41. Phase F：加入 SAM + CLIP/VLM

不要第一步就全量跑 VLM。

建议从“高价值候选区域”开始。

例如：

```text
Tag / detector
     ↓
候选 Clip
     ↓
每 1s keyframe
     ↓
CLIP embedding / VLM description
     ↓
SAM grounding
     ↓
Semantic Artifact
```

先证明：

> 这些开放语义是否真的能帮助发现原有 Tag 找不到的数据。

---

# 第七部分：一个端到端示例

---

## 42. 需求

算法同学：

> 找高速公路上，左前方大型车辆进入 ego lane，并在两秒内造成 ego 急刹的 Scene；同时希望支持“类似大车突然切入”的自然语言召回。

---

## 43. 数据生产

Clip Pipeline：

```text
Clip
 │
 ├── ego motion
 │      ↓
 │   speed / accel Tag/Series
 │
 ├── perception
 │      ↓
 │   object track
 │
 ├── map match
 │      ↓
 │   road.type
 │
 └── vision semantic
        ↓
      SAM / CLIP / VLM
        ↓
      entity / embedding / relation
```
---

## 44. Canonical Timeline

```text
Highway
[══════════════════════════════════════]

Speed >80
       [═══════════════════]

Truck Track
       [────────────────────────────]

Truck Left Front
           [─────────────]

Truck enters ego lane
                     ▲

Ego hard brake
                          ▲
                     <2s>
```
---

## 45. SceneDefinition

```yaml
scene: dangerous_truck_cut_in

entities:
  target:
    type: vehicle
    semantic:
      any_of:
        - truck
        - bus
        - heavy_vehicle

anchor:
  event: target.enters_ego_lane

where:
  road.type: highway

conditions:
  - continuous:
      expression: ego.speed > 80kmh
      duration: 3s
      before: anchor

  - spatial:
      expression: target LEFT_FRONT_OF ego
      before: anchor

  - followed_by:
      expression: ego.accel < -3mps2
      within: 2s

semantic_recall:
  text: "large vehicle suddenly cutting into ego lane"

scene:
  before: 5s
  after: 8s
```
---

## 46. Query Plan

```text
semantic query / cut_in event
             │
             ▼
      Candidate Retrieval
          SelectDB / ANN
             │
             ▼
       Highway Interval
             │
             ▼
       Speed@1s Summary
             │
           prune
             ▼
      Entity Spatial Check
             │
             ▼
      Accel@10/100Hz
        exact verify
             │
             ▼
           Scene
```
---

## 47. Dataset 初始化

```python
scenes = scene_service.query(
    scene_type="dangerous_truck_cut_in",
    version="v1",
)

dataset = Dataset.create(
    name="truck-cut-in-v1",
    source=scenes,
    transform={
        "history": "4s",
        "future": "5s",
        "sensors": ["9V", "3L", "planning", "ego"],
        "align": "planning@10Hz",
    },
)
```

底层：

```text
Scene
 ↓
TimelineResolver
 ↓
ClipSlice + ClipSlice + ...
 ↓
Aligned Stream
 ↓
DatasetItem
```
---

# 第八部分：几个重要的架构原则

---

## 48. Clip 不消失，而是退回正确的位置

```text
Clip
=
Physical Partition
+
Compute Unit
+
Lineage
```

不是：

```text
Clip
=
Algorithm Semantic Unit
```
---

## 49. Tag 不只是 Clip Metadata

逐渐演化：

```text
Tag
=
Fact on Timeline
```

并支持：

```text
POINT
INTERVAL
SERIES
WINDOW
```
---

## 50. Scene 不应该一开始就是复制的数据

逻辑 Scene：

```text
(run_id, start_ts, end_ts)
```

只有在：

```text
training
simulation
export
labeling
```

需要时再 materialize。

---

## 51. Semantic Artifact 与 Structured Tag 分工

```text
Structured Tag
=
稳定
高价值
可索引
可组合

Semantic Artifact
=
丰富
开放
模型产生
caption/mask/embedding/relation
```

不要把 VLM 每一句话都变成 Tag。

---

## 52. 不要自己造底层执行引擎

自己建设：

```text
SceneDefinition
Temporal / Spatial AST
Logical Scene Plan
Domain Rewrite
Temporal Query Planner
```

底层复用：

```text
Paimon
Spark
Flink
SelectDB
Geometry Library
ANN / Vector Index
```
---

## 53. Planner 首先 Rule-based，不要一开始 CBO

第一版规则即可：

```text
Event 优先做 Anchor

Sparse 优先 Dense

Summary 优先 Raw

Interactive → SelectDB

Large Batch → Spark

Sequence / CEP → Flink

Semantic Search → Vector Index
```

积累真实 workload 与执行统计之后再逐步：

```text
Rule Based
    ↓
Statistics Based
    ↓
Cost Based
```
---

# 第九部分：最终目标形态

---

## 54. 从 Temporal Semantic Layer 到 Spatiotemporal Semantic Layer

最终体系：

```text
                             Run
                              │
                    Canonical Timeline
                              │
       ┌──────────────────────┴──────────────────────┐
       │                                             │
Structured Facts                            Semantic Observation
       │                                             │
speed / accel / TTC                  SAM / CLIP / VLM
weather / road                      region / entity
behavior tag                        caption / embedding
       │                            relation / scene graph
       └──────────────────────┬──────────────────────┘
                              ▼
                   Spatiotemporal Semantic Index
                              │
                 ┌────────────┼─────────────┐
                 ▼            ▼             ▼
             Temporal      Spatial       Semantic
             Algebra       Algebra       Retrieval
                 │            │             │
                 └────────────┼─────────────┘
                              ▼
                       SceneDefinition
                              │
                              ▼
                      Scene Query Planner
                              │
                ┌─────────────┼─────────────┐
                ▼             ▼             ▼
            SelectDB        Spark          Flink
                │             │             │
                └─────────────┼─────────────┘
                              ▼
                            Scene
                              │
                ┌─────────────┼─────────────┐
                ▼             ▼             ▼
             Dataset       Training     Simulation/V&V
```
---

## 55. 最终可以用四句话定义体系

> **Run 是现实驾驶过程的时间域。**

> **Clip 是数据的物理计算和存储分区。**

> **Tag / Semantic Artifact 是时间与空间中的事实、观察和语义索引。**

> **Scene 是对 Who + What + Where + When 的联合查询结果。**

进一步：

```text
Dataset
=
FROM Scene
WHERE ...
TRANSFORM / ALIGN ...
```

于是完整主线变成：

```text
Run
 ↓
Clip
 ↓
Tag / Semantic Artifact
 ↓
Timeline + Space
 ↓
SceneDefinition
 ↓
Spatiotemporal Query
 ↓
Scene
 ↓
Dataset
 ↓
Sample
 ↓
Training / Simulation / Evaluation
```
---

# 第十部分：建议近期先做什么

如果以当前体系为基础，我建议第一阶段只推进以下事项：

1.  **让所有 Clip 可靠回到 Run 全局时间轴。**
    
2.  **TagResult 增加** `start_ts / end_ts / temporal_type`。
    
3.  **建立简单 TimelineQuery API，对上层隐藏 Clip。**
    
4.  **实现 POINT / INTERVAL 的 Temporal Normalizer。**
    
5.  **选择 speed / accel / TTC / position 等少量 SERIES，建立 1s Summary。**
    
6.  **实现第一个** `Scene = Anchor + Window`。
    
7.  **让 Dataset 支持 FROM Scene。**
    
8.  **选 5~10 个真实业务场景验证 SceneDefinition。**
    
9.  **再根据真实需求抽象 CONTINUOUS / FOLLOWED**_BY / SAME_ENTITY 等 Operator。
    
10.  **并行做一个小规模 SAM + CLIP/VLM Semantic Artifact POC，重点验证开放语义搜索是否明显补足现有 Tag。**
    

第一阶段暂时不要做：

```text
完整 Temporal DSL
复杂 Cost-based Planner
全量 VLM Caption
完整 Scene Graph Ontology
大规模 Vector Infrastructure
```

先证明：

```text
Clip
  ↓
Temporal Tag
  ↓
Timeline
  ↓
Scene
  ↓
Dataset
```

这条链路确实产生业务价值；然后再把空间与开放语义逐步叠加上去。

---

# 参考资料

## 时间 / Scene Mining

1.  James F. Allen, **Maintaining Knowledge about Temporal Intervals**, Communications of the ACM, 1983https://www.ics.uci.edu/~alspaugh/cls/shr/allen.html
    
2.  nuPlan, **Towards learning-based planning: The nuPlan benchmark for real-world autonomous driving**  
    https://arxiv.org/abs/2403.04133
    
3.  nuPlan 官方网站：Scenario Mininghttps://www.nuplan.org/nuplan
    
4.  Apache Flink CEPhttps://nightlies.apache.org/flink/flink-docs-stable/docs/libs/cep/
    
5.  ASAM OpenSCENARIO DSLhttps://www.asam.net/standards/detail/openscenario-dsl/
    
6.  ASAM OpenSCENARIO DSL Specificationhttps://publications.pages.asam.net/standards/ASAM_OpenSCENARIO/ASAM_OpenSCENARIO\_DSL/latest/introduction.html
    

## 空间 / 视觉语义

1.  Kirillov et al., **Segment Anything**, ICCV 2023https://arxiv.org/abs/2304.02643
    
2.  Radford et al., **Learning Transferable Visual Models From Natural Language Supervision (CLIP)**  
    https://arxiv.org/abs/2103.00020
    
3.  Meta Segment Anything / SAM 2 repositoryhttps://github.com/facebookresearch/segment-anything
    
4.  Xu et al., **Scene Graph Generation by Iterative Message Passing**  
    https://cs.stanford.edu/~danfei/scene-graph/
    
5.  Region Connection Calculus / RCC8 overviewhttps://qsrlib.readthedocs.io/en/latest/rsts/handwritten/qsrs/rcc8.html
    

---

# 附：组内讨论时可以重点抛出的几个问题

1.  **Clip 是否应该明确降级为纯物理/工程分区，而不是算法数据单位？**
    
2.  **现有 Tag 是否已经具备升级为 Temporal Fact 的基础？**
    
3.  **哪些 Tag 应该是 POINT / INTERVAL，哪些应该进入 SERIES？**
    
4.  **是否接受“原生频率存储、查询时对齐”，而不是统一 1Hz/10Hz？**
    
5.  **第一批最值得做 Multi-resolution Summary 的 Signal 是哪些？**
    
6.  **Scene 第一版是否只做 Anchor + Window？**
    
7.  **Dataset 是否应该正式支持** `FROM Scene`？
    
8.  **SAM + CLIP/VLM 的结果应该进入 Tag，还是 Artifact？边界如何定义？**
    
9.  **第一批最值得验证的开放语义场景是什么？**
    
10.  **长期是否认同 SceneDefinition 同时服务 Mining / Dataset / Simulation / Evaluation？**
    

如果这些问题能够形成一致意见，那么后续真正的工程实现路径会比较清晰：

```text
先时间化
   ↓
再 Scene 化
   ↓
再空间化
   ↓
最后开放语义化
```

而不是一开始就建设一个庞大的“时空语义查询平台”。