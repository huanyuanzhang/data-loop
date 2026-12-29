# 时空语义Scene挖掘\_参考文献与技术资料

# 时空语义 Scene Mining 参考文献与技术资料

> 面向 `Clip → Tag → Timeline → SceneDefinition → Scene → Dataset` 架构讨论的参考文献集 覆盖：Temporal Algebra、Temporal Query DSL / Planner / Runtime、CEP、自动驾驶 Scenario Mining、空间关系与定性空间推理、Scene Graph、SAM / CLIP / VLM、向量与空间索引，以及现有数据计算底座。 更新时间：2026-08

---

# 0. 阅读地图

这份资料按我们正在讨论的系统架构组织，而不是简单按论文年份排列：

```text
                           SceneDefinition
                                  │
                                  ▼
                ┌────────────────────────────────┐
                │       Scene / Query Algebra    │
                │                                │
                │ Temporal + Spatial + Semantic  │
                └───────────────┬────────────────┘
                                │
                                ▼
                        Temporal / Scene AST
                                │
                                ▼
                       Logical Query Plan
                                │
                                ▼
                   Rewrite / Normalize / Planner
                                │
             ┌──────────────────┼──────────────────┐
             ▼                  ▼                  ▼
          SelectDB            Spark              Flink
             │                  │                  │
             └──────────────────┼──────────────────┘
                                ▼
                              Scene
                                │
                                ▼
                    Dataset / Train / Sim / V&V
```

对应八条知识线：

1.  **时间关系基础**：Allen Interval Algebra、Temporal Database；
    
2.  **Temporal DSL / CEP**：SASE、Cayuga、CEL、MATCH\_RECOGNIZE；
    
3.  **Temporal Query Planner**：ZStream、CEP Join Optimization；
    
4.  **自动驾驶 Scenario**：nuPlan、Waymo WOMD、ScenarioNet、OpenSCENARIO；
    
5.  **空间关系基础**：9-Intersection、RCC8、Cardinal Direction、Qualitative Spatial Reasoning；
    
6.  **空间索引 / 计算几何**：KD-Tree、R-Tree、Quadtree、Voronoi/Delaunay、ANN；
    
7.  **视觉空间语义**：Scene Graph、CLIP、SAM、RegionCLIP、Alpha-CLIP、Grounding/VLM；
    
8.  **自动驾驶时空语义**：Road Scene Graph、RS2G、DriveVLM、GraphPilot、Semantic-Drive。
    

---

# 1. 最推荐优先读的 15 篇 / 项

| 优先级 | 文献 / 项目 | 对本方案的价值 |
| --- | --- | --- |
| ★★★★★ | Allen 1983 — _Maintaining Knowledge about Temporal Intervals_ | Temporal Algebra 的理论源头 |
| ★★★★★ | Demers et al. 2007 — _Cayuga_ | Algebra → DSL → Automata Runtime 的完整范例 |
| ★★★★★ | Mei & Madden 2009 — _ZStream_ | Cost-based Temporal / CEP Planner |
| ★★★★★ | Bucchi et al. 2017 — _Foundations of Complex Event Processing_ | Formal DSL → Rewrite → Automata |
| ★★★★★ | Kolchinsky & Schuster 2018 — CEP Join Optimization | CEP Planner 与 DB Join Planner 的连接 |
| ★★★★★ | Karnchanachari et al. 2024 — _nuPlan_ | 自动驾驶 Primitive → SQL → Scenario Mining |
| ★★★★★ | ASAM OpenSCENARIO DSL | 自动驾驶 Declarative Scenario DSL |
| ★★★★★ | Egenhofer & Franzosa 1991 | 9-Intersection / 拓扑空间关系经典基础 |
| ★★★★★ | Randell, Cui & Cohn 1992 | RCC / RCC8 定性空间推理经典 |
| ★★★★★ | Johnson et al. 2015 — Scene Graph | Object + Attribute + Relation 的结构化语义 |
| ★★★★★ | Radford et al. 2021 — CLIP | 开放语义检索入口 |
| ★★★★★ | Kirillov et al. 2023 — SAM | Region / Mask 空间 grounding 入口 |
| ★★★★☆ | Ettinger et al. 2021 — Waymo WOMD | Scene / Scenario 数据表示 |
| ★★★★☆ | Li et al. 2023 — ScenarioNet | 跨数据集统一 Scenario Representation |
| ★★★★☆ | Tian et al. 2020 — Road Scene Graph | Scene Graph 在自动驾驶中的直接实践 |

---

# 第一篇章：时间——Temporal Algebra / Temporal Database

## 2. Allen Interval Algebra

### \[T1\] James F. Allen. Maintaining Knowledge about Temporal Intervals. Communications of the ACM, 26(11):832–843, 1983.

*   DOI: https://doi.org/10.1145/182.358434
    
*   DBLP: https://dblp.org/rec/journals/cacm/Allen83
    

**核心贡献**

Allen 将两个确定时间区间之间的关系划分为 13 种互斥且完备的关系：

```text
before / after
meets / met-by
overlaps / overlapped-by
starts / started-by
during / contains
finishes / finished-by
equals
```

**对应本方案**

```text
BEFORE
AFTER
OVERLAP
DURING
CONTAINS
MEETS
```

自动驾驶还需要在此基础上增加：

```text
max_gap
min_duration
overlap_ratio
tolerance
```

即：**Allen qualitative relation + metric temporal constraint**。

**必读程度：★★★★★**

---

## 3. Temporal Database 的时间语义

### \[T2\] Richard T. Snodgrass, Ilsoo Ahn. A Taxonomy of Time in Databases. SIGMOD 1985.

*   PDF: https://www2.cs.arizona.edu/~rts/pubs/SIGMOD85.pdf
    

经典地区分数据库中不同时间概念，例如 valid time、transaction time、user-defined time。

对自动驾驶 Tag 的直接启发是需要区分：

```text
event_time
ingest_time
processing_time
producer_version
```

Scene Mining 应主要基于 **event time / Run Timeline**。

---

### \[T3\] Richard T. Snodgrass (ed.). The TSQL2 Temporal Query Language. Kluwer Academic Publishers, 1995.

*   项目入口：https://www2.cs.arizona.edu/~rts/tsql2.html
    

代表 Temporal Database 如何从普通 relational SQL 扩展到 valid-time / transaction-time / temporal predicate。

适合作为“自己做 Scene DSL，还是扩展 SQL”的历史参考。

---

### \[T4\] James F. Allen, George Ferguson. Actions and Events in Interval Temporal Logic. Journal of Logic and Computation, 4(5):531–579, 1994.

*   DOI: https://doi.org/10.1093/logcom/4.5.531
    

Allen 1983 更偏 interval relation；本篇进一步进入 Action / Event / Process / Interval，对于 SceneDefinition 区分“行为、事件、状态持续”很有价值。

---

# 第二篇章：Temporal Query DSL / CEP / Scene Miner Runtime

## 4. SASE：Primitive Event → Pattern → Complex Event

### \[C1\] Eugene Wu, Yanlei Diao, Shariq Rizvi. High-Performance Complex Event Processing over Streams. SIGMOD 2006, pp. 407–418.

*   DOI: https://doi.org/10.1145/1142473.1142520
    
*   PDF: https://www.cs.columbia.edu/~ewu/files/papers/sase-sigmod06.pdf
    

较早系统地讨论：

```text
Primitive Event
       ↓
Complex Event Language
       ↓
Pattern Matching
       ↓
Complex Event
```

与我们可以直接映射：

```text
SASE Primitive Event   ≈ Temporal Tag
SASE Event Stream      ≈ Run Timeline
SASE Pattern           ≈ SceneDefinition
SASE Complex Event     ≈ Scene
```
---

### \[C2\] Daniel Gyllstrom et al. SASE: Complex Event Processing over Streams. CIDR 2007 / CoRR 2006.

*   arXiv: https://arxiv.org/abs/cs/0612128
    

更完整地把 Language、Query Processing、Event Cleaning、Storage、Runtime 组合成一个系统。

---

## 5. Cayuga：与 Scene Query Engine 最接近的经典系统

### \[C3\] Alan J. Demers, Johannes Gehrke, Biswanath Panda, Mirek Riedewald, Varun Sharma, Walker M. White. Cayuga: A General Purpose Event Monitoring System. CIDR 2007, pp. 412–422.

*   PDF: https://www.cs.cornell.edu/johannes/papers/2007/2007-CIDR-Cayuga.pdf
    
*   DBLP: https://dblp.org/rec/conf/cidr/DemersGPRSW07
    

核心架构：

```text
Cayuga Algebra
      ↓
Cayuga Event Language
      ↓
Query Processor
      ↓
Automata
      ↓
Runtime
```

映射到我们：

```text
Temporal / Scene Algebra
      ↓
SceneDefinition DSL
      ↓
Temporal AST
      ↓
Logical Temporal Plan
      ↓
Runtime
```

特别值得关注：Event start/end timestamp、Algebra→DSL、Automata 编译、多 Query Sharing、Index、状态生命周期。

**必读程度：★★★★★**

---

### \[C4\] Alan Demers et al. A General Algebra and Implementation for Monitoring Event Streams. Cornell Technical Report, 2005.

*   相关阅读入口：https://courses.cs.duke.edu/cps399.28/current/Readings.html
    

相比 Cayuga 系统论文，更偏 Algebra 本身。如果真正开始定义内部 Temporal AST / Logical Plan，这篇值得补读。

---

## 6. Pattern Runtime / Evaluation

### \[C5\] Jagrati Agrawal, Yanlei Diao, Daniel Gyllstrom, Neil Immerman. Efficient Pattern Matching over Event Streams. SIGMOD 2008, pp. 147–160.

*   DOI: https://doi.org/10.1145/1376616.1376634
    
*   PDF: https://www.cs.umass.edu/~yanlei/publications/sase-sigmod08-long.pdf
    

建立：

```text
Pattern Language
      ↓
Precise Evaluation Semantics
      ↓
Runtime Model
      ↓
Shared Storage / Shared Processing
```

适合参考 `FOLLOWED_BY`、Kleene closure、partial match、selection strategy 与共享执行。

---

## 7. Formal CEP：DSL → Rewrite → Automata

### \[C6\] Marco Bucchi, Alejandro Grez, Cristian Riveros, Martín Ugarte. Foundations of Complex Event Processing. 2017.

*   arXiv: https://arxiv.org/abs/1709.05369
    

核心链路：

```text
CEL
 ↓
Compositional Semantics
 ↓
Query Rewrite
 ↓
Complex Event Automata
 ↓
Efficient Evaluation
```

如果真正开始设计 SceneDefinition DSL / Temporal AST / Rewrite，这篇比直接设计 YAML 更值得先研究。

**必读程度：★★★★★**

---

## 8. Event Time / Imperfect Stream

### \[C7\] Roger S. Barga, Jonathan Goldstein, Mohamed Ali, Mingsheng Hong. Consistent Streaming Through Time: A Vision for Event Stream Processing. CIDR 2007.

*   arXiv: https://arxiv.org/abs/cs/0612115
    

核心问题是：**Event 到达顺序并不等于 Event 真实发生顺序**。

这与 Run Timeline vs Clip/Pipeline Processing Order 直接对应，适合参考 late event、correction、consistency、version 等问题。

---

# 第三篇章：Temporal Query Planner / Cost-Based Optimization

## 9. ZStream：Cost-based Temporal Planner 的直接参考

### \[P1\] Yuan Mei, Samuel Madden. ZStream: A Cost-based Query Processor for Adaptively Detecting Composite Events. SIGMOD 2009, pp. 193–206.

*   DOI: https://doi.org/10.1145/1559845.1559867
    
*   DBLP: https://dblp.org/rec/conf/sigmod/MeiM09
    

问题例如：

```text
A AND B AND C AND D
```

应该按什么顺序组合？ZStream 用 tree-based execution plan、cost model、dynamic programming、adaptive plan 来优化。

与我们未来：

```text
CutIn
AND Rain
AND Highway
AND Speed
AND TTC
```

中的 Anchor Selection / Ordering 很接近。

**必读程度：★★★★★**

---

## 10. CEP Planner 与 DB Join Optimizer 的理论连接

### \[P2\] Ilya Kolchinsky, Assaf Schuster. Join Query Optimization Techniques for Complex Event Processing Applications. PVLDB 11, 2018.

*   arXiv: https://arxiv.org/abs/1801.09413
    
*   PDF: https://www.vldb.org/pvldb/vol11/p1332-kolchinsky.pdf
    

最重要的结论：对相当一类 CEP pattern，CEP Plan Generation 可以等价或归约到传统 Join Plan Generation。

这支持我们的两层 Planner：

```text
Domain Temporal Planner
  anchor / resolution /
  coarse-to-fine / executor
          ↓
SQL / CEP Plan
          ↓
DB / Spark / Flink CBO
```

即：**不要自己再实现一个数据库级 CBO。**

---

### \[P3\] Patricia G. Selinger et al. Access Path Selection in a Relational Database Management System. SIGMOD 1979.

*   DOI: https://doi.org/10.1145/582095.582099
    

经典 System R Optimizer 论文。理解 cardinality、selectivity、join order、cost model 的理论祖先。

---

# 第四篇章：现代 Runtime / SQL 工程参考

## 11. Apache Flink CEP

### \[R1\] Apache Flink — Complex Event Processing (CEP)

*   https://nightlies.apache.org/flink/flink-docs-stable/docs/libs/cep/
    

对应：

```text
A → B → C
WITHIN
optional
repeat
stateful pattern
event time
```

已有 Flink 时，未来 `FOLLOWED_BY / REPEAT / SEQUENCE` 应优先编译到 Flink，而不是自己造 NFA Runtime。

---

## 12. Flink SQL MATCH\_RECOGNIZE

### \[R2\] Apache Flink — MATCH\_RECOGNIZE

*   https://nightlies.apache.org/flink/flink-docs-stable/docs/dev/table/sql/queries/match\_recognize/
    

典型：

```sql
MATCH_RECOGNIZE (
    PARTITION BY object_id
    ORDER BY ts
    PATTERN (A B* C)
    WITHIN INTERVAL '5' SECOND
    DEFINE
      A AS ...,
      B AS ...,
      C AS ...
)
```

与 Scene DSL 中 FOLLOWED_BY / REPEAT / WITHIN / SAME_ENTITY 的映射很直接。

---

## 13. Esper EPL

### \[R3\] Esper EPL Reference

*   https://esper.espertech.com/release-9.0.0/reference-esper/html/
    

支持 AND / OR / NOT、`->`、timer:within、MATCH\_RECOGNIZE、context / partition。适合作为工业 DSL 可读性参考。

---

## 14. ASOF JOIN

### \[R4\] DuckDB — ASOF JOIN

*   https://duckdb.org/docs/stable/guides/sql_features/asof_join.html
    

### \[R5\] SelectDB / Doris — ASOF JOIN

*   https://docs.selectdb.com/enterprise/4.x/query-data/asof-join/
    
*   https://doris.apache.org/
    

### \[R6\] QuestDB — ASOF JOIN / WINDOW JOIN

*   https://questdb.com/docs/query/sql/asof-join/
    
*   https://questdb.com/docs/query/sql/window-join/
    

它们展示现代时序系统如何对齐 5Hz GPS、10Hz Planning、100Hz Vehicle State，而不是要求 timestamp 完全相同。

---

# 第五篇章：自动驾驶 Scenario Mining / Scene Representation

## 15. nuPlan：最直接的公开 Scenario Mining 范例

### \[A1\] Napat Karnchanachari et al. Towards Learning-Based Planning: The nuPlan Benchmark for Real-World Autonomous Driving. ICRA 2024, pp. 629–636.

*   arXiv: https://arxiv.org/abs/2403.04133
    

论文中的 Scenario Mining：

```text
完整数据集扫描
      ↓
Atomic Primitives
      │ speed / lane occupancy / transition
      ▼
SQL Query
      ↓
Trigger Timestamp
      ↓
Temporal Context
      ↓
Scenario
      ↓
Human QA
```

与我们直接映射：

```text
Atomic Primitive    ≈ Temporal Tag
SQL Query           ≈ SceneDefinition / Temporal Query
Trigger             ≈ Anchor
Temporal Context    ≈ EXPAND
Scenario            ≈ Scene
```

**必读程度：★★★★★**

---

### \[A2\] Holger Caesar et al. nuPlan: A Closed-Loop ML-Based Planning Benchmark for Autonomous Vehicles. 2021.

*   arXiv: https://arxiv.org/abs/2106.11810
    

更偏 planning benchmark / closed-loop / scenario-specific metrics，与 2024 版本配合看。

---

## 16. Waymo Open Motion Dataset

### \[A3\] Scott Ettinger et al. Large Scale Interactive Motion Forecasting for Autonomous Driving: The Waymo Open Motion Dataset. ICCV 2021.

*   arXiv: https://arxiv.org/abs/2104.10133
    

其价值不在 DSL，而在 **Scenario 数据模型**。WOMD 的 Scene 包含 timestamps、tracks、object states、map features、dynamic map states、objects of interest 等。

适合参考：

```text
Logical Scene
       ↓ materialize
Algorithm Scene / DatasetItem
```
---

## 17. ScenarioNet

### \[A4\] Quanyi Li et al. ScenarioNet: Open-Source Platform for Large-Scale Traffic Scenario Simulation and Modeling. 2023.

*   arXiv: https://arxiv.org/abs/2306.12241
    
*   项目：https://metadriverse.github.io/scenarionet/
    

把 Waymo / nuScenes / Lyft L5 / nuPlan 转成统一 Scenario Description，再用于 Filtering / Simulation / Imitation Learning / RL。

与长期的 `Scene → Dataset → Simulation → Evaluation` 统一对象高度一致。

---

## 18. ASAM OpenSCENARIO DSL

### \[A5\] ASAM OpenSCENARIO DSL 2.x

*   官方：https://www.asam.net/standards/detail/openscenario-dsl/
    
*   Specification：https://publications.pages.asam.net/standards/ASAM_OpenSCENARIO/ASAM_OpenSCENARIO\_DSL/latest/
    

自动驾驶领域最正式的 Declarative Scenario DSL 参考之一，覆盖 actor、behavior、event、action、serial/parallel、environment、scenario composition 等。

尤其值得借鉴：**描述 what，而不是 how**。

---

## 19. CommonRoad

### \[A6\] Matthias Althoff, Markus Koschi, Stefanie Manzinger. CommonRoad: Composable Benchmarks for Motion Planning on Roads. IEEE IV 2017.

*   项目：https://commonroad.in.tum.de/
    

提供 Scenario / Planning Problem / Dynamic Obstacle / Lanelet / Goal Region 等对象体系。适合与 OpenSCENARIO / ScenarioNet 对照。

---

# 第六篇章：空间——经典 Spatial Relation / Qualitative Spatial Reasoning

这一部分是之前空间关系讨论中最重要的经典理论。

## 20. 9-Intersection：拓扑空间关系经典基础

### \[S1\] Max J. Egenhofer, Robert D. Franzosa. Point-Set Topological Spatial Relations. International Journal of Geographical Information Systems, 5(2):161–174, 1991.

*   DOI: https://doi.org/10.1080/02693799108927841
    
*   PDF: https://cise.ufl.edu/research/SpaceTimeUncertainty/STU-internal/STURefs/EF91.pdf
    

通过两个空间对象 interior / boundary / exterior 的交集是否为空来定义拓扑关系，是 9-Intersection Model 的经典基础。

Scene Spatial Algebra 中 `INSIDE / CONTAINS / OVERLAPS / INTERSECTS / TOUCHES` 都可追溯到这一理论路线。

**空间关系必读：★★★★★**

---

## 21. RCC / RCC8

### \[S2\] David A. Randell, Zhan Cui, Anthony G. Cohn. A Spatial Logic Based on Regions and Connection. KR 1992, pp. 165–176.

*   DBLP: https://dblp.org/rec/conf/kr/RandellCC92
    

Region Connection Calculus 从最基础的“两个 Region 是否 Connected”定义空间关系，并形成 RCC8：

```text
DC    disconnected
EC    externally connected
PO    partial overlap
EQ    equal
TPP   tangential proper part
NTPP  non-tangential proper part
TPPi / NTPPi inverse
```

可以把它看成空间里的 Allen Algebra：

```text
Allen → qualitative temporal relation
RCC8  → qualitative topological spatial relation
```

**空间关系必读：★★★★★**

---

## 22. DE-9IM / 复杂几何对象

### \[S3\] Eliseo Clementini, Paolino Di Felice, Max J. Egenhofer. A Model for Representing Topological Relationships Between Complex Geometric Features in Spatial Databases. Information Sciences, 90:121–136, 1996.

*   DOI: https://doi.org/10.1016/0020-0255(95)00289-8
    

将拓扑关系扩展到复杂 region、holes、复杂 line、多 component 对象。

现代 GIS 的 `intersects / contains / within / touches / crosses / overlaps` 与这一理论谱系直接相关。

---

### \[S4\] OGC Simple Feature Access / DE-9IM

*   https://www.ogc.org/standards/sfa/
    

工程意义：如果底层空间算子使用 PostGIS / GEOS / Shapely，大量关系已经有标准语义。

因此 Scene DSL 应只表达：

```text
vehicle INTERSECTS ego_lane
```

不应重新实现 Polygon topology。

---

## 23. Cardinal Direction / Orientation

### \[S5\] Andrew U. Frank. Qualitative Spatial Reasoning About Cardinal Directions. Auto-Carto 10, 1991.

*   PDF: https://frank.gerastree.at/PublicationList/resources/docs/docs\_afxxx/afcardinal91.pdf
    

研究如何以 N / NE / E / SE / S / SW / W / NW 等离散方向表示空间关系。

自动驾驶里可自然映射：

```text
FRONT
FRONT_LEFT
LEFT
REAR_LEFT
REAR
...
```
---

### \[S6\] Christian Freksa. Using Orientation Information for Qualitative Spatial Reasoning. 1992.

研究 left/right、front/back、orientation、reference frame 的定性推理，是 Ego-centric Spatial Relation 的重要理论背景。

---

## 24. Direction + Distance + Reference Frame

### \[S7\] Eliseo Clementini, Paolino Di Felice, Daniel Hernández. Qualitative Representation of Positional Information. Artificial Intelligence, 95(2):317–356, 1997.

经典观点：定性位置通常由 orientation + distance + reference frame 共同表达。

这与自动驾驶中的：

```text
vehicle LEFT_FRONT_OF ego
AND NEAR ego
```

高度吻合。

---

## 25. 从经典理论提炼我们的 Spatial Algebra

```text
Spatial Algebra
│
├── Topology
│   ├── DISJOINT
│   ├── TOUCHES
│   ├── OVERLAPS
│   ├── INSIDE
│   └── CONTAINS
│
├── Direction
│   ├── LEFT_OF
│   ├── RIGHT_OF
│   ├── IN_FRONT_OF
│   └── BEHIND
│
├── Distance
│   ├── NEAR
│   ├── FAR
│   └── DISTANCE <
│
└── Driving Domain
    ├── SAME_LANE
    ├── ADJACENT_LANE
    ├── CROSSES_LANE
    └── MOVES_INTO
```

其中 Topology 尽量交给 GEOS/Shapely/PostGIS；Direction / Ego Frame 属于领域语义；Lane Relation 属于自动驾驶业务层。

---

# 第七篇章：空间索引 / 计算几何经典

## 26. KD-Tree

### \[G1\] Jon Louis Bentley. Multidimensional Binary Search Trees Used for Associative Searching. Communications of the ACM, 18(9):509–517, 1975.

*   DOI: https://doi.org/10.1145/361002.361007
    
*   PDF: https://cs.wmich.edu/gupta/teaching/cs6310/lectureNotes\_cs6310/kdtree-bentley.pdf
    

经典 point / low-dimensional range / nearest-neighbor search。

---

## 27. R-Tree

### \[G2\] Antonin Guttman. R-Trees: A Dynamic Index Structure for Spatial Searching. SIGMOD 1984, pp. 47–57.

*   DOI: https://doi.org/10.1145/602259.602266
    

面向 polygon / rectangle / non-zero-size spatial object 的经典数据库索引。

如果未来需要快速找“哪些 object track bbox 可能与 ego corridor 相交”，R-Tree 是重要理论背景。

---

## 28. Quadtree

### \[G3\] Hanan Samet. The Quadtree and Related Hierarchical Data Structures. ACM Computing Surveys, 16(2):187–260, 1984.

经典 `Space → Recursive Partition → Coarse-to-Fine` 思想。

与 Temporal Multi-resolution：

```text
30s → 1s → 10Hz → raw
```

存在很好的抽象对应。

---

## 29. Convex Hull / Graham Scan

### \[G4\] Ronald L. Graham. An Efficient Algorithm for Determining the Convex Hull of a Finite Planar Set. Information Processing Letters, 1(4):132–133, 1972.

*   DOI: https://doi.org/10.1016/0020-0190(72)90045-2
    

从 obstacle points 构造 footprint / polygon，是大量后续空间关系和 collision query 的基础。

---

## 30. Voronoi / Delaunay

### \[G5\] Georgy Voronoi. Nouvelles applications des paramètres continus à la théorie des formes quadratiques. 1908.

### \[G6\] Boris Delaunay. Sur la sphère vide. 1934.

核心问题：

```text
谁离谁最近？
哪些对象是空间邻居？
空间如何分区？
```

对 map topology、obstacle neighborhood、graph construction、高 clearance planning 都影响深远。

---

### \[G7\] Franco P. Preparata, Michael I. Shamos. Computational Geometry: An Introduction. Springer, 1985.

经典教材。系统补 Convex Hull、Voronoi、Delaunay、Range Search、Intersection 的推荐入口。

---

# 第八篇章：高维语义空间 / Vector Search

## 31. Locality-Sensitive Hashing

### \[V1\] Piotr Indyk, Rajeev Motwani. Approximate Nearest Neighbors: Towards Removing the Curse of Dimensionality. STOC 1998.

*   PDF: https://www.cs.princeton.edu/courses/archive/spr04/cos598B/bib/IndykM-curse.pdf
    

从低维 KD/R-Tree 进入 high-dimensional embedding 后，维数灾难成为核心问题；LSH 是 ANN 的经典路线之一。

---

## 32. HNSW

### \[V2\] Yu. A. Malkov, D. A. Yashunin. Efficient and Robust Approximate Nearest Neighbor Search Using Hierarchical Navigable Small World Graphs. 2016 / IEEE TPAMI.

*   arXiv: https://arxiv.org/abs/1603.09320
    

现在 CLIP / Scene Embedding 的大量相似检索都建立在 HNSW 或类似图索引思想之上。

它会成为：

```text
SIMILAR_TO_TEXT
SIMILAR_TO_IMAGE
SIMILAR_TO_SCENE
```

的底层候选之一。

---

# 第九篇章：Scene Graph——Object + Attribute + Relation

## 33. Scene Graph 用于 Query

### \[SG1\] Justin Johnson et al. Image Retrieval Using Scene Graphs. CVPR 2015, pp. 3668–3678.

*   CVF: https://openaccess.thecvf.com/content_cvpr_2015/html/Johnson_Image_Retrieval_Using_2015_CVPR_paper
    
*   DOI: https://doi.org/10.1109/CVPR.2015.7298990
    

核心结构：

```text
Object
+
Attribute
+
Relation
```

这说明复杂语义 Query 不应该只是一串扁平 Tag。长期 Scene Semantic Representation 会自然出现 Entity Graph + Spatial Relation + Temporal Relation。

---

## 34. Visual Genome

### \[SG2\] Ranjay Krishna et al. Visual Genome: Connecting Language and Vision Using Crowdsourced Dense Image Annotations. IJCV 123:32–73, 2017.

*   DOI: https://doi.org/10.1007/s11263-016-0981-7
    

把 object、attribute、relationship、region description 大规模放到同一个数据体系中，是 Grounded Scene Semantic Dataset 的经典范例。

---

## 35. Scene Graph Generation

### \[SG3\] Danfei Xu, Yuke Zhu, Christopher B. Choy, Li Fei-Fei. Scene Graph Generation by Iterative Message Passing. CVPR 2017.

*   arXiv: https://arxiv.org/abs/1701.02426
    

研究：

```text
Image
 ↓
Object + Relationship
 ↓
Scene Graph
```

对 Semantic Artifact 如何自动生成很有参考意义。

---

# 第十篇章：CLIP / SAM / Region Grounding

## 36. CLIP

### \[M1\] Alec Radford et al. Learning Transferable Visual Models From Natural Language Supervision. ICML 2021.

*   arXiv: https://arxiv.org/abs/2103.00020
    

对应 Text ↔ Image 共同 embedding space。在 Scene Mining 中主要承担 **Semantic Recall**，而不是最终 Scene 判定。

---

## 37. SAM

### \[M2\] Alexander Kirillov et al. Segment Anything. ICCV 2023.

*   arXiv: https://arxiv.org/abs/2304.02643
    

让一个语义概念从字符串进一步 grounding 到 Mask / Region，是空间语义层的关键基础。

---

## 38. SAM 2

### \[M3\] Nikhila Ravi et al. SAM 2: Segment Anything in Images and Videos. 2024.

*   arXiv: https://arxiv.org/abs/2408.00714
    

引入 video / masklet / streaming memory，更适合从 Region 走向 Temporal Entity / Track。

---

## 39. RegionCLIP

### \[M4\] Yiwu Zhong et al. RegionCLIP: Region-Based Language-Image Pretraining. CVPR 2022.

*   arXiv: https://arxiv.org/abs/2112.09106
    

指出 Whole-image CLIP 直接用于 Region 存在 domain shift，是 Region Semantic Embedding 的基础工作之一。

---

## 40. Alpha-CLIP

### \[M5\] Alpha-CLIP: A CLIP Model Focusing on Wherever You Want. CVPR 2024.

*   arXiv: https://arxiv.org/abs/2312.03818
    

不是简单 crop，而是 whole image + alpha mask，体现 **Focus Region ≠ Remove Context**。

---

## 41. Ferret

### \[M6\] Haoxuan You et al. Ferret: Refer and Ground Anything Anywhere at Any Granularity. 2023.

*   arXiv: https://arxiv.org/abs/2310.07704
    

支持 Point / Box / Free-form Region，并统一 Refer + Ground + Language。

---

## 42. Osprey

### \[M7\] Osprey: Pixel Understanding with Visual Instruction Tuning. 2023.

*   arXiv: https://arxiv.org/abs/2312.10032
    

从 Image-level / Box-level VLM 走向 Mask / Pixel-level VLM，适合理解 `Mask → Semantic Description`。

---

## 43. Segment and Caption Anything

### \[M8\] Segment and Caption Anything. 2023.

*   arXiv: https://arxiv.org/abs/2312.00869
    

直接研究 Segmentation + Caption 组合，适合内部轻量 PoC。

---

# 第十一篇章：近期 Region-aware / Dense Semantic Mining

## 44. MaTIR

### \[N1\] Li-Cheng Shen et al. Mask-Aware Text-to-Image Retrieval: Referring Expression Segmentation Meets Cross-Modal Retrieval. ICMR 2025.

*   arXiv: https://arxiv.org/abs/2506.22864
    

Pipeline 与我们的 PoC 非常接近：

```text
SAM 2 Masks
     ↓
Alpha-CLIP Region Embedding
     ↓
Vector Retrieval
     ↓
MLLM Reranking / Grounding
```

即 Semantic Recall → Grounded Verification。

**PoC 必读：★★★★★**

---

## 45. DenseWorld-1M

### \[N2\] Xiangtai Li et al. DenseWorld-1M: Towards Detailed Dense Grounded Caption in the Real World. 2025.

*   arXiv: https://arxiv.org/abs/2506.24102
    
*   Code: https://github.com/lxtGH/DenseWorld-1M
    

值得借鉴的数据生产 Pipeline：

```text
Mask
 ↓
Object Caption
 ↓
Spatial / Relational Dense Caption
```

很适合作为 `SceneSemanticArtifact` 设计参考。

---

## 46. Perceive Anything

### \[N3\] Weifeng Lin et al. Perceive Anything: Recognize, Explain, Caption, and Segment Anything in Images and Videos. 2025.

*   arXiv: https://arxiv.org/abs/2506.05302
    
*   项目：https://perceive-anything.github.io/
    

将 SAM 2 与 LLM/VLM 组合，使一个 Region 同时输出 segment / recognize / explain / caption。

---

# 第十二篇章：自动驾驶 Scene Graph / VLM / Long-tail Mining

## 47. Road Scene Graph

### \[D1\] Yafu Tian, Alexander Carballo, Ruifeng Li, Kazuya Takeda. Road Scene Graph: A Semantic Graph-Based Scene Representation Dataset for Intelligent Vehicles. 2020.

*   arXiv: https://arxiv.org/abs/2011.13588
    

直接将道路场景表示成 Object Node + Pair-wise Relation Edge，例如 following / waiting / passing by / may intersect。

这是“空间关系成为一等公民”的自动驾驶直接范例。

---

## 48. RS2G

### \[D2\] RS2G: Data-Driven Scene-Graph Extraction and Embedding for Robust Autonomous Perception and Scenario Understanding. 2023.

*   arXiv: https://arxiv.org/abs/2304.08600
    

从 Rule-based Relation 进一步走向 Data-driven Scene Graph Extraction + Graph Embedding，与未来 Scene Graph + Semantic Retrieval 高度相关。

---

## 49. DriveVLM

### \[D3\] DriveVLM: The Convergence of Autonomous Driving and Large Vision-Language Models. 2024.

*   arXiv: https://arxiv.org/abs/2402.12289
    

核心链路：

```text
Scene Description
       ↓
Scene Analysis
       ↓
Planning
```

提醒我们：VLM semantic reasoning 更适合与传统 geometry / perception fact 组合，而不是替代它们。

---

## 50. GraphPilot

### \[D4\] Fabian Schmidt, Markus Enzweiler, Abhinav Valada. GraphPilot: Grounded Scene Graph Conditioning for Language-Based Autonomous Driving. 2025.

*   arXiv: https://arxiv.org/abs/2511.11266
    
*   Code: https://github.com/iis-esslingen/GraphPilot
    

显式 Traffic Scene Graph 为 Language-based Driving Model 提供 relational prior，是 Raw Vision + Structured Relation + Language Model 融合的近期实践。

---

## 51. Semantic-Drive

### \[D5\] Semantic-Drive: Democratizing Long-Tail Data Curation via Open-Vocabulary Grounding and Neuro-Symbolic VLM Consensus. 2025.

*   arXiv: https://arxiv.org/abs/2512.12012
    

与：

```text
Open-vocabulary Search
      ↓
Grounding
      ↓
Symbolic Verification
      ↓
Long-tail Data Curation
```

方向直接相关。

> 注：较新的单篇工作更适合作为 PoC 方向参考，而不是已经充分验证的行业标准。

---

# 第十三篇章：与现有技术栈直接相关的官方资料

## 52. Apache Paimon

### \[E1\] Apache Paimon Documentation

*   https://paimon.apache.org/docs/master/
    

重点：Primary Key Table、Append Table、changelog、compaction、Spark integration、Flink streaming read/write。

系统定位：

```text
Paimon = Canonical Timeline Store
```
---

## 53. Apache Spark SQL / AQE

### \[E2\] Spark SQL Performance Tuning

*   https://spark.apache.org/docs/latest/sql-performance-tuning.html
    

重点：logical plan、physical plan、CBO、AQE、join strategy、runtime statistics。

我们的 Temporal Planner 负责：

```text
What data / resolution / executor should be queried?
```

Catalyst / AQE 负责：

```text
How should this relational plan be executed?
```
---

### \[E3\] SparkSessionExtensions

*   https://spark.apache.org/docs/latest/api/java/org/apache/spark/sql/SparkSessionExtensions.html
    

如果未来需要 custom parser / logical rule / pre-CBO rewrite，Spark 已有扩展入口；第一版不建议侵入 Catalyst。

---

## 54. Apache Flink

### \[E4\] Flink Documentation

*   https://nightlies.apache.org/flink/flink-docs-stable/
    

重点：event time、watermark、window、interval join、state、CEP、MATCH\_RECOGNIZE。

系统定位：

```text
Flink = Stateful Temporal Runtime / Incremental Scene Miner
```
---

## 55. Apache Doris / SelectDB

### \[E5\] Apache Doris Query Optimizer

*   https://doris.apache.org/docs/dev/query-acceleration/optimization-technology-principle/query-optimizer/
    

### \[E6\] Doris Runtime Filter

*   https://doris.apache.org/docs/dev/query-acceleration/optimization-technology-principle/runtime-filter/
    

Nereids 已负责 join reorder / CBO / runtime filter / physical execution，因此自己的 Temporal Planner 不应重复数据库内部 CBO。

系统定位：

```text
SelectDB = Temporal / Semantic Candidate Retrieval
```
---

# 第十四篇章：进一步补读的 Stream / Dataflow 思想

## 56. Signal-oriented Stream

### \[X1\] Lewis Girod et al. The Case for a Signal-Oriented Data Stream Management System. CIDR 2007.

当我们的 Temporal Type 中存在：

```text
Weather = Interval
CutIn = Point
Speed = Signal
```

就会发现 Signal 不一定适合传统 tuple stream 思维。这篇很适合补“Signal 作为一等时间对象”的认知。

---

## 57. Naiad / Timely Dataflow

### \[X2\] Derek G. Murray et al. Naiad: A Timely Dataflow System. SOSP 2013.

*   DOI: https://doi.org/10.1145/2517349.2522738
    

如果未来 Scene Mining 变成 iterative / incremental / stateful dataflow，Timely / Differential Dataflow 是另一条值得理解的计算模型路线。目前没有必要引入。

---

# 第十五篇章：按角色推荐阅读

## 58. SceneDefinition / DSL

```text
1. Allen 1983
2. Cayuga 2007
3. Foundations of CEP 2017
4. OpenSCENARIO DSL
5. Flink MATCH_RECOGNIZE
6. RCC8 / Egenhofer 9-Intersection
```

重点回答：Operator 是否正交？Point / Interval / Series 如何转换？Spatial / Temporal 如何组合？

---

## 59. Query Planner

```text
1. ZStream
2. Join Query Optimization for CEP
3. Selinger / System R Optimizer
4. Spark Catalyst / AQE
5. Doris Nereids
```

重点：Anchor Selection、Selectivity、Resolution Selection、Coarse-to-Fine、Executor Selection、Materialization。

---

## 60. Scene Miner Runtime

```text
1. SASE
2. Cayuga
3. Efficient Pattern Matching over Event Streams
4. Flink CEP
5. MATCH_RECOGNIZE
6. CEDR
```

重点：event time、partial match、state lifecycle、late event、repeat、within、entity partition。

---

## 61. 空间关系 / Spatial Algebra

```text
1. Egenhofer 1991
2. RCC8 1992
3. Frank 1991
4. Freksa 1992
5. Clementini et al. 1996 / 1997
6. OGC Simple Features / DE-9IM
```

重点：Topology、Direction、Distance、Reference Frame、Driving-domain relation。

---

## 62. SAM / CLIP / VLM PoC

```text
1. CLIP
2. SAM / SAM 2
3. RegionCLIP
4. Alpha-CLIP
5. MaTIR
6. DenseWorld-1M
7. Perceive Anything
```

重点验证的不是 caption 写得是否漂亮，而是：Region-aware Retrieval、Grounding Accuracy、Open-vocabulary Recall、Temporal Tracking，以及是否明显补足现有 Tag。

---

# 第十六篇章：推荐阅读路径

## 63. 半天：建立整体认知

```text
Allen
 ↓
Cayuga
 ↓
nuPlan
 ↓
Egenhofer / RCC8
 ↓
Scene Graph
 ↓
CLIP + SAM
```

目标：看懂为什么最终会从 Temporal Query 走向 Spatiotemporal Semantic Query。

---

## 64. 一天：理解 Temporal Engine

```text
Allen
 ↓
SASE
 ↓
Cayuga
 ↓
ZStream
 ↓
Foundations of CEP
 ↓
Flink CEP / MATCH_RECOGNIZE
```

最终应能回答：SceneDefinition 为什么需要 AST？Logical Plan 是什么？哪些 Rewrite 我们做？哪些 Planner 交给底层数据库？

---

## 65. 一天：理解 Spatial Semantic Engine

```text
Egenhofer
 ↓
RCC8
 ↓
Frank / Freksa
 ↓
Johnson Scene Graph
 ↓
Visual Genome
 ↓
Road Scene Graph
 ↓
SAM / RegionCLIP / Alpha-CLIP
```

最终能回答 Region / Entity / Relation / Embedding 为什么应该是不同对象。

---

## 66. 半天：理解 Auto Scene

```text
nuPlan
 ↓
Waymo WOMD
 ↓
OpenSCENARIO
 ↓
ScenarioNet
```

最终区分：Scene Mining / Scene Representation / Scene Generation / Scene Simulation / Scene Evaluation。

---

# 第十七篇章：与我们架构的最终映射

```text
经典理论 / 系统                        我们的对象
────────────────────────────────────────────────────────

Allen Interval Algebra
          ↓
Temporal Relation                → Temporal Algebra

Egenhofer / RCC8
          ↓
Spatial Relation                 → Spatial Algebra

SASE / Cayuga
          ↓
Event Pattern Language           → SceneDefinition DSL

Foundations of CEP
          ↓
Formal AST / Rewrite             → Temporal / Scene AST

ZStream / CEP Join Optimization
          ↓
Cost / Plan Selection            → Temporal Query Planner

Flink CEP / MATCH_RECOGNIZE
          ↓
Automata Runtime                 → Scene Miner Runtime

nuPlan
          ↓
Primitive → SQL → Scenario       → Tag → Query → Scene

Waymo / ScenarioNet
          ↓
Scenario Representation          → Scene / DatasetItem

Scene Graph / Visual Genome
          ↓
Entity + Attribute + Relation    → Semantic Artifact

CLIP
          ↓
Semantic Embedding               → Semantic Recall

SAM
          ↓
Mask / Grounding                 → Region

Road Scene Graph / RS2G
          ↓
Traffic Relation Graph           → Driving Spatial Relation
```

最终组合：

```text
Run
 ↓
Clip
 ↓
Tag / Series / Semantic Artifact
 ↓
Timeline + Entity + Space
 ↓
SceneDefinition
 ↓
Temporal + Spatial + Semantic Algebra
 ↓
Query Planner
 ↓
SelectDB / Spark / Flink / Vector Index / Geometry Engine
 ↓
Scene
 ↓
Dataset / Training / Simulation / Evaluation
```
---

# 结论

这套系统的基础理论本身并不新：

```text
Temporal Algebra       → 1980s
Spatial Algebra        → 1990s
Temporal Database      → 1980s/1990s
CEP                    → 2000s
Cost-based CEP         → 2000s
Scene Graph            → 2010s
Vision-Language        → 2020s
```

真正值得探索的工程问题是：

> **如何把这些原本分散的成熟能力，组合成一个面向自动驾驶数据闭环的 Spatiotemporal Semantic Scene Query Layer。**

最终可以把问题浓缩成：

```text
WHEN
    Temporal Algebra

WHERE
    Spatial Algebra

WHO
    Entity / Track

WHAT
    Tag / Semantic / Embedding

HOW TO FIND
    Query Planner + Scene Miner

HOW TO USE
    Scene → Dataset / Simulation / Evaluation
```