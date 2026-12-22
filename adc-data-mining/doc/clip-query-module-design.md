# Clip 多模态场景检索模块 — 详细设计

## 零、背景介绍与建设目标

### 项目背景

本项目是自动驾驶数据闭环平台中《数据挖掘》后端应用的核心模块。数据闭环平台管理自动驾驶采集的海量 Clip 数据，数据挖掘模块的核心能力是**多模态场景检索**——从数百万 Clip 中快速定位特定驾驶场景，支撑数据标注、模型训练、场景回归等下游业务。

> **“多模态”的含义**：对标量+矢量+向量、结构化+非结构化联合检索，这就是“多模态”。数据源数据结构不同，通过统一查询接口进行统一检索。

### 当前阶段目标

本模块聚焦**多模态场景检索**中的**标量检索**能力建设。核心检索范式为：**Metadata 与 Tagging 均存储于 SelectDB，通过统一查询接口并行检索、合并结果**。Metadata 承载 Clip 结构化属性，Tagging 承载标签化数据，一起搜索产出最终结果。结合分布统计能力，实现"查询 → 观察分布 → 细化查询"的检索闭环。仅限于小数据量场景，上万 Clip 级别需考虑功能扩展。

### 数据源说明

| 数据源 | 角色定位 | 说明 | 存储位置 |
|--------|---------|------|----------|
| **Metadata** | **结构化属性数据源** | Clip 结构化属性：时间、车辆、来源、质量、处理状态、产物、关联状态等，通过属性条件检索匹配的 Clip 集合 | SelectDB（OLAP） |
| **Tagging** | **标签化数据源** | 结构化标签表，承载 Clip 的标签化数据挂载，通过标签条件检索匹配的 Clip 集合 | SelectDB（OLAP） |
| **业务数据** | 业务实现 | Clip 详情记录等具体业务实现 | PostgreSQL |
| **未来扩展源** | 扩展 | 向量库、时序库等，通过 SPI 机制接入，扩展检索能力（相似度检索、时序模式匹配等） | - |

---

## 一、架构设计 / 思路

### 1.1 核心设计思路

| 设计原则 | 实现方式 |
|---------|--------|
| **统一查询入口** | `QueryEngine` 作为唯一查询门面，编排各数据源的检索与结果合并流程 |
| **并行检索 + 结果合并** | Metadata 和 Tagging 并行检索，各自返回 Clip ID 集合，ResultMerger 取交集合并结果 |
| **固定结构路由** | 当前架构采用结构即路由：`metadataFilter` 固定路由至 MetadataSourceAdapter，`tagFilter` 固定路由至 TaggingSourceAdapter，无需动态字段注册 |
| **SPI 扩展机制** | `DataSourceAdapter` 接口 + Spring Bean 自动发现，新增数据源（向量库等）零侵入，扩展多模态检索维度 |
| **双字段条件模型** | 查询条件拆为 `metadataFilter`(Metadata 平铺) + `tagFilter`(Tag 树形)，其中 Tag 条件支持 AND/OR 嵌套组合，Metadata 条件为独立字段平铺 |
| **并发执行** | `CompletableFuture` 并行调度各 Adapter，单源超时不阻塞整体 |
| **降级容错** | `CircuitBreaker` 熔断 + 严格一致性降级（任一源失败即返回空集 + 错误提示） |
| **可观测性** | 每个 Adapter 执行均产出 `SourceExecutionDetail` 埋点 |

### 1.2 端到端调用链路总览

以下从前端工作台视角，展示一次完整条件检索请求的端到端流程：

```
工作台(前端)
  │
  │── 发起条件检索请求
  │
  v
API Gateway （路由、负载均衡）
  │
  v
数据挖掘服务
  │
  ├── 1. 参数校验                                         
  │
  ├── 2. 业务编排                                          
  │
  ├── 3. 查询计划构建                                     
  │     解析 metadataFilter + tagFilter → 按结构路由拆分为 Metadata 源 + Tagging 源
  │
  ├── 4. 并行数据源检索                                    
  │     ├── Metadata 源：条件翻译为 SQL → SelectDB 查询 → 返回匹配 Clip ID 集合
  │     └── Tagging  源：条件翻译为 SQL → SelectDB 查询 → 返回匹配 Clip ID 集合
  │     两源并行执行，超时降级
  │
  ├── 5. 结果合并                                          
  │     多源结果取交集 → 应用分页
  │
  └── 6. 详情补充                                        
        PostgreSQL：批量获取 Clip 基础信息
        SelectDB：补充 Metadata 字段 + Tagging 标签
        组装最终响应
  │
  v
HTTP 200 返回工作台
  │
  v
工作台渲染结果列表 + 源执行详情 + 错误提示
```

### 1.3 分层架构总览

```
┌─────────────────────────────────────────────────────────────────────┐
│                        API Layer (Controller)                       │
│    ClipQueryController · DistributionController                     │
│         ClipStatisticsController · ClipDetailController             │
├─────────────────────────────────────────────────────────────────────┤
│                    Application Service Layer                        │
│   ClipQueryService · DistributionService                            │
│         ClipStatisticsService · ClipDetailService                   │
├─────────────────────────────────────────────────────────────────────┤
│                      Query Engine Layer (核心)                      │
│   QueryEngine · QueryPlanBuilder · QueryExecutor · ResultMerger     │
│   QueryContext · CircuitBreaker · QueryMetricsRecorder              │
├─────────────────────────────────────────────────────────────────────┤
│              Source Adapter Layer (SPI 扩展层)                      │
│   ┌─────────────────┐  ┌──────────────────┐  ┌──────────────────┐   │
│   │MetadataSource   │  │TaggingSource    │  │ FutureAdapter    │   │
│   │Adapter          │  │Adapter          │  │(Vector/TSDB...)  │   │
│   └─────────────────┘  └──────────────────┘  └──────────────────┘   │
├─────────────────────────────────────────────────────────────────────┤
│              Domain Model · Config                                  │
│   Clip · Tag · Condition · Props                                  │
├─────────────────────────────────────────────────────────────────────┤
│                    Infrastructure Layer                             │
│        PostgreSQL · SelectDB · HikariCP                           │
└─────────────────────────────────────────────────────────────────────┘
```

### 1.4 核心组件交互图

以下展示 QueryEngine 内部各组件的完整交互关系与职责分工：

```
                        ┌──────────────────────────────┐
                        │        QueryEngine           │
                        │   (查询门面，编排整体流程)     │
                        └─────────────┬────────────────┘
                                      │
                ┌─────────────────────┼─────────────────────┐
                │                     │                     │
                v                     v                     v
    ┌───────────────────┐ ┌───────────────────┐ ┌───────────────────┐
    │ QueryPlanBuilder  │ │  QueryExecutor    │ │  ResultMerger     │
    │ (条件解析与拆分→执行 │ │ (并行调度各      │  │ (多源结果合并      │
    │  计划构建)        │ │  Adapter+超时控制) │ │  交集+排序+分页)    │
    └─────────┬─────────┘ └─────────┬─────────┘ └─────────┬─────────┘
              │                     │                     │
              │                     v                     │
              │          ┌────────────────────┐           │
              │          │ DataSourceAdapter  │           │
              │          │   (SPI 接口)       │           │
              │          ├────────────────────┤           │
              │          │ MetadataSourceAdapter│           │
              │          │ TaggingSourceAdapter │           │
              │          │ (FutureAdapter...) │           │
              │          └─────────┬──────────┘           │
              │                    │                     │
              │                    v                     v
              │          ┌────────────────────┐ ┌───────────────────┐
              │          │ CircuitBreaker     │ │ ClipDetailFetcher │
              │          │ (熔断保护+状态机)   │ │ (PG 详情补充       │
              │          └────────────────────┘ │  + Metadata 字段  │
              │                                 │  + Tagging 标签)  │
              │                                 └───────────────────┘
              │
    ┌───────────────────────┐     ┌────────────────────────┐
    │    QueryContext       │     │ QueryMetricsRecorder   │
    │ (查询上下文，贯穿      │     │ (指标收集 + 结构化日志   │
    │  整个查询生命周期)     │     │ + Micrometer/Prometheus)│
    └───────────────────────┘     └────────────────────────┘
```

**组件职责与交互流程**：

1. **QueryEngine** 接收 `ClipQueryRequest`，构建 `QueryContext`，编排 Plan → Execute → Merge → Fetch 四阶段流程
2. **QueryPlanBuilder** 解析 `metadataFilter` + `tagFilter`，将条件拆分到各源，输出 `QueryPlan`（含 sourcePlans）
3. **QueryExecutor** 前置熔断检查（任一 CircuitBreaker 为 OPEN 则直接返回空集 + errors），通过后遍历 sourcePlans 为每个 plan 创建 `CompletableFuture`，调用 `AbstractDataSourceAdapter` 模板方法执行查询
4. **DataSourceAdapter** 各实现类（Metadata/Tagging）执行实际查询，返回 `SourceQueryResult`（clipId 集合 + 执行埋点）
5. **ResultMerger** 对多源 Clip ID 集合取交集，以 Metadata 源返回的有序列表为基准保留排序，应用分页，输出 mergedClipIds
6. **ClipDetailFetcher** 按 mergedClipIds 从 PostgreSQL 拉取 Clip 详情，从 SelectDB 补充 Metadata 字段和 Tagging 标签，组装 `ClipDTO`
7. **QueryMetricsRecorder** 全程收集各组件执行指标（耗时、命中量、超时、错误），产出 `SourceExecutionDetail` 和结构化日志

---

## 二、核心链路设计

### 2.1 统一查询主链路

```
Client          Controller        QueryService       QueryEngine        Adapters         ResultMerger        
  │                 │                  │                  │                 │                 │
  │── POST /query ─→│                  │                  │                 │                 │
  │                 │── query(req) ───→│                  │                 │                 │
  │                 │                  │── buildContext → │                 │                 │
  │                 │                  │                  │── buildPlan     │                 │
  │                 │                  │                  │  (拆分条件子树)  │                 │
  │                 │                  │                  │                 │                 │
  │                 │                  │                  │── async query ─→│ MetadataSourceAdapter
  │                 │                  │                  │── async query ─→│ TaggingSourceAdapter
  │                 │                  │                  │   (CompletableFuture 并行)         │
  │                 │                  │                  │                 │                 │
  │                 │                  │                  │←── SourceResult │ (clipId集合+统计)│
  │                 │                  │                  │←── SourceResult │ (含执行埋点)     │
  │                 │                  │                  │                 │                 │
  │                 │                  │                  │                 │                 │
  │                 │                  │                  │                 │                 │
  │                 │                  │                  │                 │                 │
  │                 │                  │                  │── merge ─────────────────────────→│
  │                 │                  │                  │   (交集 + 排序 + 分页)             │
  │                 │                  │                  │←── merged results ────────────────│
  │                 │                  │                  │                 │                 │
  │                 │                  │                  │── fetchDetails ──→│ PostgreSQL    │
  │                 │                  │                  │   (Clip详情从PG获取)│              │
  │                 │                  │                  │←── ClipDTO[]    │                 │
  │                 │                  │                  │                 │                 │
  │                 │                  │←── response ──── │                 │                 │
  │                 │←── response ─────│                  │                 │                 │
  │←── 200 OK ──────│                  │                  │                 │                 │
  │  (含sourceExecutions)              │                  │                 │                 │
```


### 2.2 条件解析与多源路由

**核心问题**：用户提交的查询条件横跨多个数据源（Metadata + Tagging），需拆分后分别路由。

```
用户请求 (ClipQueryRequest):
metadataFilter + tagFilter
├── metadataFilter (Metadata 条件平铺):
│   ├── collectTime: TimeRange{ start: "07-01", end: "07-14" }
│   ├── vehicleIds: ["V001", "V002"]
│   ├── sourceTypes: [DATA_COLLECTION]
│   ├── qualityStatus: PASS
│   ├── standardizationStatus: DONE
│   ├── artifactTypes: [MCAP]
│   ├── labelingStatus: true
│   └── datasetStatus: true
│
└── tagFilter (Tag 条件树，支持 AND/OR 嵌套):
    └── AND
        ├── scene.weather = rain
        └── OR
            ├── scene.type = cut_in
            └── scene.type = night_merge

        |
        v

QueryPlanBuilder 按字段类型将条件拆分到两个数据源:
  |- metadataFilter → 直接路由至 MetadataSourceAdapter (字段已固定，无需拆分)
  |- tagFilter      → 整体路由至 TaggingSourceAdapter (保留 AND/OR 结构)
  +- (未匹配任何源的 condition -> 跳过 + warning)
```

**关键设计**：
- Metadata 条件平铺为独立字段，直接路由至 MetadataSourceAdapter；Tag 条件整体路由至 TaggingSourceAdapter
- Tag 条件的 AND/OR 嵌套拆分遵循**最小子树原则**：尽量保持 Tag 子条件组完整性，避免过度拆分

### 2.3 多源并行查询与结果合并链路

**核心问题**：QueryEngine 编排 Plan → Execute → Merge → Fetch 四阶段流程，多数据源并行查询后对 Clip ID 集合取交集合并，再拉取详情。

```
QueryEngine.execute()
  │
  ├── Phase 1: QueryPlanBuilder.build()
  │     解析 metadataFilter + tagFilter → 按结构路由拆分为 Metadata 源 + Tagging 源
  │     输出 QueryPlan { sourcePlans }
  │
  ├── Phase 2: QueryExecutor.execute(plan)
  │     │
  │     ├── 前置熔断检查:
  │     │     遍历所有 sourcePlan 对应的 CircuitBreaker 状态
  │     │     若任一 CircuitBreaker 为 OPEN → 直接返回空集 + errors["source_circuit_open:{sourceName}"]
  │     │     （HALF_OPEN 允许放行探测请求，探测结果驱动状态回落 CLOSED 或再次 OPEN）
  │     │     (不执行任何 Adapter 查询)
  │     │
  │     ├── 遍历 sourcePlans，为每个 sourcePlan 创建 CompletableFuture:
  │     │     AbstractDataSourceAdapter.query(context) → 模板方法封装超时/埋点
  │     │
  │     ├── CompletableFuture #1:
  │     │     MetadataSourceAdapter.query()
  │     │       → MetadataQueryBuilder 翻译条件为 SQL
  │     │       → 执行 OLAP 查询
  │     │       ← 返回 SourceQueryResult { clipIds, hitCount, costMs, isTimeout, errorMsg }
  │     │
  │     ├── CompletableFuture #2:                           (与 #1 并行执行)
  │     │     TaggingSourceAdapter.query()
  │     │       → TaggingQueryBuilder 翻译条件为 SQL
  │     │       → 执行 OLAP 查询
  │     │       ← 返回 SourceQueryResult { clipIds, hitCount, costMs, isTimeout, errorMsg }
  │     │
  │     ├── CompletableFuture.allOf(...) + orTimeout(globalTimeoutMs)
  │
  ├── Phase 3: ResultMerger.merge()
  │     │
  │     ├── 严格一致性检查:
  │     │     遍历所有 sourceResults，检查 isTimeout / errorMsg
  │     │     若任一源超时/出错 → 返回空集 + errors["source_unavailable:{sourceName}"]
  │     │     (绝不返回部分结果)
  │     │
  │     ├── 全部源正常 → 多源结果取交集 (retainAll)
  │     ├── 应用排序 (ORDER BY sort 字段，默认按 collectTime DESC)
  │     └── 应用分页 (subList) → 输出 mergedClipIds (当前页)
  │
  └── Phase 4: ClipDetailFetcher.fetch()
        │
        ├── PostgreSQL:
        │     按 mergedClipIds 批量查询 Clip 基础信息 (ClipMapper)
        │     ← 返回 List<ClipDO>
        │
        ├── SelectDB:
        │     按 mergedClipIds 补充 Metadata 字段 (ClipMetadataMapper)
        │     ← 返回 Map<String, Object> 字段集合
        │
        └── SelectDB:
              按 mergedClipIds 补充 Tagging 标签 (TagMapper)
              ← 返回 List<String> 标签集合

        组装 List<ClipDTO> → ClipQueryResponse
  │
  v
ClipQueryController → HTTP 200 返回工作台
```

**关键设计**：
- 并行执行使用独立线程池 `query-executor`，与 Spring 默认线程池隔离
- 单源超时由 `CompletableFuture.orTimeout()` 控制，超时后该 future 异常完成但不影响其他源
- 降级策略：严格一致性语义。多源之间固定为**交集（AND）**关系，任一源超时/出错/熔断开启，统一返回空集 + 明确错误标识（标识具体哪个源不可用），绝不返回部分结果
- 排序策略：多源取交集后，由 **Metadata 源**负责排序（因排序字段如 `collectTime` 属于 Metadata）。具体实现：MetadataSourceAdapter 查询时携带 ORDER BY + 返回有序 clip_id 列表，ResultMerger 以该有序列表为基准取交集（保留顺序），再应用分页。**当前仅支持 Metadata 字段排序**（`collectTime` / `qualityScore` / `estimatedSampleCount`）；Tag 字段排序未来通过 Adapter 排序合并能力扩展

### 2.4 分布统计复用查询条件链路

**核心问题**：标签分布/时间分布/质量分布需复用当前查询条件，但不拉取 Clip 列表。

**核心约束**：任何分布统计都必须基于**满足全部查询条件（跨源交集）后的数据集**来计算，不能仅对单一源独立聚合。原因：查询条件可能横跨多个源（如时间范围条件 + 标签条件），若只在归属源上聚合，会丢失其他源的过滤约束，导致分布结果不准确。

```
Client                              Backend
  │                                    │
  │── POST /distribution/tags ────────→│  (携带当前查询条件)
  │                                    │
  │                    ┌───────────────┤
  │                    │ QueryEngine   │
  │                    │  分布统计模式  │
  │                    └───────┬───────┤
  │                            │         │
  │  ┌─ Phase 1: 条件过滤（复用 QueryPlanBuilder 同条件拆分）─┐
  │  │  并行执行各源 filter() → 仅返回符合条件的 clip_id 集合  │
  │  │            ┌─────────────┼───────┐                    │
  │  │            ↓                     ↓                    │
  │  │   MetadataSourceAdapter   TaggingSourceAdapter        │
  │  │   (filter→clip_ids)      (filter→clip_ids)           │
  │  │            └─────────────┬───────┘                    │
  │  │                          ↓                            │
  │  │              ResultMerger.intersect()                 │
  │  │              → 交集 clip_id 集合                      │
  │  └──────────────────────────┬────────────────────────────┘
  │                             │
  │  ┌─ Phase 2: 分布聚合（基于交集数据）────────────────────┐
  │  │  将交集 clip_id 集合作为 IN 约束下推到归属源执行 AGG   │
  │  │            ┌─────────────┼───────┐                    │
  │  │            ↓                     ↓                    │
  │  │   MetadataSourceAdapter   TaggingSourceAdapter        │
  │  │   (WHERE id IN ∩)         (WHERE id IN ∩)            │
  │  │   GROUP BY time/quality   GROUP BY tag               │
  │  │            └─────────────┬───────┘                    │
  │  │                          ↓                            │
  │  │              DistributionMerger                       │
  │  │              (组装各维度分布结果)                      │
  │  │                |- 标签分布: Tagging 源 AGG 结果       │
  │  │                |- 时间分布: Metadata 源 AGG 结果      │
  │  │                +- 质量分布: Metadata 源 AGG 结果      │
  │  └──────────────────────────┬────────────────────────────┘
  │                             ↓         │
  │←── distribution response ───────────│
```

**关键设计**：
- **两阶段执行**：Phase 1 先通过各源 `filter()` 获取符合各自条件的 clip_id 集合，取交集得到满足全部条件的数据范围；Phase 2 基于交集结果执行聚合
- 分布统计不走 `query()` 路径（不拉取 Clip 详情），Phase 1 走 `filter()` 路径（仅返回 clip_id），Phase 2 走 `aggregate()` 路径（仅返回聚合结果）
- 聚合归属源：标签分布由 Tagging 源执行 GROUP BY tag；时间/质量分布由 Metadata 源执行 GROUP BY time/quality。但所有聚合均以交集 clip_id 为前置过滤条件
- 降级策略与主查询一致：Phase 1 中任一源失败/超时/熔断，统一返回空分布 + 明确错误标识
- **优化**：当查询条件仅涉及单一源时（如只有标签条件、无 Metadata 条件），可跳过 Phase 1 的跨源交集，直接在归属源上执行带条件的聚合（退化为单源 AGG），减少一次查询往返

### 2.5 降级容错链路

**核心原则**：绝不返回不符合全部查询条件的数据。任一源失败/超时/熔断，统一返回空集 + 明确错误提示。

```
单源执行失败/超时
   |
   |- circuitBreaker().recordResult(success=false)
   |     +- 连续失败次数 >= failureThreshold -> 开启熔断（OPEN 期间前置检查直接拒绝，冷却时间 cooldownMs 到期后进入 HALF_OPEN 放行探测请求：探测成功回落 CLOSED，失败重新进入 OPEN）
   |
   |- SourceExecutionDetail 记录: {isTimeout=true, errorMsg="..."}
   |
   +- 降级决策 (在 ResultMerger 中):
       |- 任一源失败/超时/熔断开启:
       |   +- 统一返回空集 + errors: ["source_unavailable:{sourceName}"]
       |       (语义: "查询条件无法被全部数据源满足，拒绝返回不完整结果")
       |
       +- 全部源失败:
           +- 返回空集 + errors: ["all_sources_unavailable"]
```

**关键设计**：
- 严格一致性语义：多源之间固定为交集（AND）关系，任一源不可用则整体查询失败，绝不降级返回部分结果
- 熔断器状态机：CLOSED → OPEN（达到失败阈值）→ HALF_OPEN（恢复期，少量探测请求）→ CLOSED
- 任一源熔断开启（OPEN状态），直接返回空集 + 错误信息，不执行实际查询
- 错误信息通过 `errors` 字段返回前端，明确标识哪个数据源不可用（如 `"source_unavailable:tagging"`）

### 2.6 超时降级流程

```
QueryEngine
    │
    ├── 前置熔断检查: 遍历所有Adapter的CircuitBreaker状态
    │     └── 若任一CircuitBreaker为OPEN -> 直接返回空集 + errors["source_circuit_open:{sourceName}"]
    │
    ├── CompletableFuture.waitAll(allOf, globalTimeout)
    │
    ├── MetadataSourceAdapter: 120ms ✓ → SourceResult{hitCount=500}
    ├── TaggingSourceAdapter:   ... ⏱ timeout(3000ms)
    │                     └→ circuitBreaker().recordResult(false)  // 超时视为失败
    │                     └→ SourceExecutionDetail{is_timeout=true, error_msg="timeout"}
    │
    └── 降级策略 (严格一致性，任一源失败即整体失败):
        ├── if (仅Tag超时):     返回空集 + errors["source_timeout:tagging"]
        ├── if (仅Metadata超时): 返回空集 + errors["source_timeout:metadata"]
        └── if (全超时):        返回空集 + errors["all_sources_unavailable"]
```

#### 2.6.1 超时熔断实现链路

整个链路涉及 **配置层 → 执行层 → 熔断状态机** 三个层次，按时间顺序说明如下：

**① 前置熔断检查（执行前）**

`QueryExecutor.execute()` 开始时，若熔断功能已启用（`circuitBreakerProperties.isEnabled()`），通过 `CircuitBreakerRegistry.findOpenBreaker()` 遍历所有已注册的熔断器。若任一数据源的熔断器处于 OPEN 状态，直接短路返回，不再执行查询。

**② 并行执行 + 超时控制（QueryExecutor L53-68）**

```java
long timeoutMs = circuitBreakerProperties.getConfig(sourceName).getTimeoutMs();
CompletableFuture<SourceQueryResult> future = CompletableFuture.supplyAsync(
        () -> sourcePlan.adapter().query(context),
        queryExecutorPool
).orTimeout(timeoutMs, TimeUnit.MILLISECONDS)
        .exceptionally(ex -> {
            if (ex instanceof TimeoutException || ex.getCause() instanceof TimeoutException) {
                if (circuitBreakerProperties.isEnabled()) {
                    circuitBreakerRegistry.getBreaker(sourceName).recordResult(false);
                }
                return SourceQueryResult.timeout(timeoutMs, "timeout after " + timeoutMs + "ms");
            }
            log.error("[{}] execution error", sourceName, ex);
            return SourceQueryResult.error(0, ex.getMessage());
        });
```

- 从 `CircuitBreakerProperties` 获取该数据源的超时配置（支持 per-source 级别定制，未配置则走默认 3000ms）
- `CompletableFuture.supplyAsync(...)` 将实际查询提交到独立线程池 `queryExecutorPool`
- `.orTimeout(timeoutMs, MILLISECONDS)` — JDK 内置超时机制，到期后自动抛出 `TimeoutException`
- `.exceptionally(...)` 捕获异常：
  - 超时分支：调用 `circuitBreakerRegistry.getBreaker(sourceName).recordResult(false)` **显式记录失败**，返回 `SourceQueryResult.timeout(...)` 降级结果
  - 其他异常分支：记录错误日志，返回 `SourceQueryResult.error(...)`

**③ 熔断器状态机驱动**

`CircuitBreaker` 维护三态：

| 状态 | 含义 |
|---|---|
| **CLOSED** | 正常放行 |
| **OPEN** | 熔断，拒绝请求 |
| **HALF_OPEN** | 冷却到期，限量探测 |

`recordResult(false)` 的逻辑：
- **CLOSED 状态**：`consecutiveFailures++`，当连续失败次数 ≥ `failureThreshold`（默认5次）→ 状态翻转为 **OPEN**，记录 `lastFailureTime`
- **HALF_OPEN 状态**：失败 → 直接回退为 **OPEN**

`allowRequest()` 的逻辑（**同一调用链只允许调用一次**——HALF_OPEN 下每次调用都会消费一个探测名额）：
- **CLOSED** 状态：直接放行
- **OPEN** 状态：拒绝；冷却转换由 `state()` 自动完成——`当前时间 - lastFailureTime ≥ cooldownMs`（默认30秒）时 CAS 转 **HALF_OPEN**
- **HALF_OPEN** 状态：限制最多放行 `halfOpenMaxAttempts` 次探测请求

`rejectIfOpen()` 的逻辑（第二道检查，**不消费探测名额**）：仅当 OPEN（冷却未到期）时拒绝。生产链路为 QueryExecutor（`allowRequest()` 消费名额+限流）→ adapter（`rejectIfOpen()` 仅挡 OPEN）。若 adapter 层再调 `allowRequest()` 会对同一请求二次消费探测名额：探测请求被第二层拒绝且不走 recordResult，状态机永久滞留 HALF_OPEN——外在表现即 cooldown 到期后仍持续 `source_circuit_open`、无任何半开探测（2026-09 已修复）。

**④ 结果收集（QueryExecutor L72-94）**

`allOf().join()` 等待所有 future 完成后遍历结果。超时的 source 会被加入 `context.addError("source_timeout:xxx")`，供上层 QueryEngine 决策是否降级或返回部分结果。

**⑤ 完整链路图**

```
请求进入
  │
  ▼
前置检查: findOpenBreaker() ──OPEN──→ 直接短路返回
  │ CLOSED/HALF_OPEN
  ▼
并行提交 CompletableFuture + orTimeout(timeoutMs)
  │
  ├── 正常完成 → recordResult(true) → 重置连续失败计数
  │
  └── 超时 TimeoutException
        │
        ▼
      recordResult(false) → consecutiveFailures++
        │
        ├── failures < threshold → 保持 CLOSED
        │
        └── failures >= threshold → 翻转为 OPEN
                                    │
                                    ▼
                              下次请求被 findOpenBreaker() 拦截
                                    │
                              cooldownMs 到期
                                    │
                                    ▼
                              OPEN → HALF_OPEN → 探测请求
                                    │
                              成功 → CLOSED / 失败 → OPEN
```

**关键设计点**：超时事件在 `exceptionally` 分支中**显式调用** `recordResult(false)` 计入熔断失败计数，确保超时与熔断状态不会脱节。

### 2.7 TaggingQueryBuilder 标签条件转 SQL 链路

**核心问题**：`tagFilter` 是一个 `ConditionGroup` 树形结构（AND/OR 嵌套），需递归转换为 SelectDB SQL 查询语句，核心模式为 `entity_id IN (子查询)` + AND/OR 组合。

#### 2.7.1 转换总览

```
tagFilter (ConditionGroup 树)
  │
  │── TaggingQueryBuilder.buildWhereClause(group)
  │
  ├── Step 1: buildOptimizedConditions(conditions, logic)
  │     │
  │     ├── 判断 logic 类型:
  │     │   ├── logic=OR  → 进入合并优化分支
  │     │   └── logic=AND → 跳过合并，每个 condition 独立生成子查询
  │     │
  │     ├── 合并优化分支 (logic=OR):
  │     │   ├── 遍历 conditions，筛选 operator=EQ 的条件
  │     │   ├── 按 value 分组 (key = valueType:value)
  │     │   ├── 每组判断:
  │     │   │   ├── 组内 >1 个条件 → 合并: tag_code IN ('code1','code2',...) AND valueClause
  │     │   │   └── 组内仅 1 个条件 → 独立: tag_code = 'code' AND valueClause
  │     │   └── 非 EQ 条件 → 独立生成子查询
  │     │
  │     └── 输出: 当前层 conditions 对应的 SQL 片段列表
  │
  ├── Step 2: 递归处理 children（子条件组）
  │     └── 每个 child → "(" + buildWhereClause(child) + ")"
  │
  └── Step 3: 用 AND 或 OR 连接 Step 1 + Step 2 的所有部分
        └── 输出完整 WHERE 子句片段
```

**合并优化示意**：
```
输入: conditions = [scene.rain EQ true, scene.sunny EQ true]  logic=OR

Step 1 决策过程:
  ├── logic=OR → 进入合并优化分支
  ├── 两个条件均为 EQ ✓ → 可参与合并
  ├── 按 value 分组: { "BOOLEAN:true" → [scene.rain, scene.sunny] }
  └── 组内 2 个条件 > 1 → 合并

合并结果:
  entity_id IN (SELECT entity_id FROM tag_result
    WHERE deleted=0
    AND tag_code IN ('scene.rain','scene.sunny')
    AND tag_value = 'true')
```

**最终 SQL 拼装**：
```
SELECT entity_id
FROM tag_result
WHERE deleted = 0
  AND ( {buildWhereClause 输出} );
```

#### 2.7.2 叶子节点转换规则

每个 `Condition` 叶子节点包含 `field`、`operator`、`value`、`valueType` 四要素。转换有两种模式，由上层 `buildOptimizedConditions` 根据 OR 合并优化判定选择：

**模式 A — 独立子查询**（AND 逻辑 / 无法合并的 OR 条件）：
```
Condition { field, operator, value, valueType }
  │
  ├── field 即为 tag_code（field 本身是完整点分路径，无需转换）
  │     例: field="drive.speed"      → tag_code='drive.speed'
  │          field="road.highway"     → tag_code='road.highway'
  │          field="scene.weather"    → tag_code='scene.weather'
  │
  ├── valueType → 决定值转换方式
  │     INT    → CAST(tag_value AS BIGINT)
  │     BOOLEAN → tag_value（直接字符串比较）
  │     STRING  → tag_value
  │
  ├── operator → 决定比较子句
  │     EQ       → {valueCast} = {formattedValue}
  │     BETWEEN  → {valueCast} BETWEEN {v1} AND {v2}
  │     IN       → {valueCast} IN ({v1}, {v2}, ...)
  │
  └── 输出 SQL 片段:
        entity_id IN (
          SELECT entity_id FROM tag_result
          WHERE deleted = 0
            AND tag_code = '{resolvedTagCode}'
            AND {operatorClause}
        )
```

**模式 B — 合并子查询**（OR 合并优化命中时，多个条件合并为一条子查询）：
```
触发条件: logic=OR + operator=EQ + value 相同 + 多个不同 tag_code
  │
  ├── 多个 field 直接合并为 tag_code IN (...)
  │     例: [scene.rain, scene.sunny] → tag_code IN ('scene.rain','scene.sunny')
  │
  ├── valueType + value → 取组内第一条条件的值转换
  │
  └── 输出 SQL 片段:
        entity_id IN (
          SELECT entity_id FROM tag_result
          WHERE deleted = 0
            AND tag_code IN ('{tagCode1}','{tagCode2}',...)
            AND {operatorClause}
        )
```

**转换规则表**：

| 入参要素 | 转换规则 | 示例 |
|---------|---------|------|
| `field` | 直接作为 `tag_code`（独立模式）或合并入 `tag_code IN`（合并模式），field 本身即完整点分路径 | `field="road.highway"` → `tag_code='road.highway'` |
| `valueType=INT` | `CAST(tag_value AS BIGINT)` | `CAST(tag_value AS BIGINT) = 90` |
| `valueType=BOOLEAN` | 直接字符串比较 | `tag_value = 'true'` |
| `valueType=STRING` | 直接字符串比较 | `tag_value = 'rain'` |
| `operator=EQ` | `= value` | `CAST(tag_value AS BIGINT) = 90` |
| `operator=BETWEEN` | `BETWEEN v1 AND v2` | `CAST(tag_value AS BIGINT) BETWEEN 60 AND 90` |
| `operator=IN` | `IN (v1, v2, ...)` | `tag_value IN ('rain', 'snow')` |

> **模式选择**：由 Step 1 `buildOptimizedConditions` 决定（详见 2.7.1）。AND 逻辑下所有条件走模式 A；OR 逻辑下满足合并条件的走模式 B，不满足的走模式 A。

#### 2.7.3 递归转换过程

以 5.4 参数示例的 `tagFilter` 为例，展示完整递归转换过程：

```
buildWhereClause(根节点 logic=OR)
│
├── conditions: [] (空，跳过)
│
├── children[0]: buildWhereClause(子组1 logic=AND)
│   │
│   ├── conditions:
│   │   ├── drive.speed EQ 90 (INT)
│   │   │   → entity_id IN (SELECT entity_id FROM tag_result
│   │   │       WHERE deleted=0 AND tag_code='drive.speed'
│   │   │       AND CAST(tag_value AS BIGINT) = 90)
│   │   │
│   │   └── road.highway EQ true (BOOLEAN)
│   │       → entity_id IN (SELECT entity_id FROM tag_result
│   │           WHERE deleted=0 AND tag_code='road.highway'
│   │           AND tag_value = 'true')
│   │
│   └── children[0]: buildWhereClause(子子组 logic=OR)
│       ├── conditions:
│       │   ├── scene.rain EQ true (BOOLEAN)
│       │   └── scene.sunny EQ true (BOOLEAN)
│       │
│       ├── OR 合并优化步骤:
│       │   ├── 判断: logic=OR ✓, 两个条件均为 operator=EQ ✓, value 均为 true ✓
│       │   ├── 按 value 分组: { "BOOLEAN:true" → [scene.rain, scene.sunny] }
│       │   ├── 组内多个 tag_code → 合并: tag_code IN ('scene.rain','scene.sunny')
│       │   └── 生成合并子查询:
│       │       entity_id IN (SELECT entity_id FROM tag_result
│       │         WHERE deleted=0
│       │         AND tag_code IN ('scene.rain','scene.sunny')
│       │         AND tag_value = 'true')
│
│   子组1 AND 连接结果:
│   (子查询1 AND 子查询2 AND 子查询3)
│
├── children[1]: buildWhereClause(子组2 logic=AND)
│   ├── drive.speed BETWEEN [60,90] (INT)
│   │   → entity_id IN (SELECT entity_id FROM tag_result
│   │       WHERE deleted=0 AND tag_code='drive.speed'
│   │       AND CAST(tag_value AS BIGINT) BETWEEN 60 AND 90)
│   └── road.lowhighway EQ true (BOOLEAN)
│       → entity_id IN (SELECT entity_id FROM tag_result
│           WHERE deleted=0 AND tag_code='road.lowhighway'
│           AND tag_value = 'true')
│
│   子组2 AND 连接结果:
│   (子查询4 AND 子查询5)
│
└── 根节点 OR 连接:
    (子组1结果) OR (子组2结果)
```

#### 2.7.4 OR 优化 — 同 value 合并 tag_code

当同一层级 `logic=OR` 下存在多个 `operator=EQ` 且 `value` 相同、仅 `tag_code` 不同的条件时，将多个独立子查询合并为一个 `tag_code IN (...)` 子查询，减少子查询数量：

```
优化前（两个独立子查询）:
  entity_id IN (SELECT ... WHERE tag_code='scene.rain' AND tag_value='true')
  OR
  entity_id IN (SELECT ... WHERE tag_code='scene.sunny' AND tag_value='true')

优化后（合并为一个子查询）:
  entity_id IN (SELECT ... WHERE tag_code IN ('scene.rain','scene.sunny')
                AND tag_value='true')
```

**优化判定条件**：同一层级 + `logic=OR` + `operator=EQ` + `value` 相同 + `tag_code` 不同（多个不同 tag_code 共享同一个比较值）。

#### 2.7.5 TaggingQueryBuilder 组件设计

> **阶段说明**：当前阶段 `field` 本身即为 `tag_code`（完整点分路径），无需转换；`ConditionFieldRegistry` 当前暂未引入，`TaggingQueryBuilder` 内部仅维护已注册字段白名单用于校验。未来引入 Registry 后统一由 `fieldRegistry.validate(field)` 负责校验与元数据查询。

```java
public class TaggingQueryBuilder {

    /**
     * 当前阶段：已注册标签字段白名单（仅用于校验，field 本身即 tag_code）
     * 未来引入 ConditionFieldRegistry 后替换为:
     *   private final ConditionFieldRegistry fieldRegistry;
     */
    private final Set<String> registeredFields;

    /**
     * 入口方法：将 ConditionGroup 树递归转换为 SQL WHERE 子句片段
     * 1. 先对当前层 conditions 做 OR 合并优化（同 value + EQ → tag_code IN）
     * 2. 递归处理 children
     * 3. 用 AND 或 OR 连接所有部分
     */
    public String buildWhereClause(ConditionGroup group) {
        List<String> parts = new ArrayList<>();

        // 1. 处理当前层 conditions（叶子节点）
        //    先尝试 OR 合并优化，无法合并的走独立子查询
        parts.addAll(buildOptimizedConditions(group.conditions(), group.logic()));

        // 2. 递归处理 children（子条件组）
        for (ConditionGroup child : group.children()) {
            parts.add("(" + buildWhereClause(child) + ")");
        }

        // 3. 用 AND 或 OR 连接所有部分
        String joiner = " " + group.logic().name() + " ";
        return String.join(joiner, parts);
    }

    /**
     * OR 合并优化：
     * 当 logic=OR 时，将同一层中 operator=EQ 且 value 相同的条件
     * 按 value 分组合并，生成 tag_code IN (...) 子句，减少子查询数量。
     *
     * 示例:
     *   入参: [scene.rain EQ true, scene.sunny EQ true]  logic=OR
     *   优化: tag_code IN ('scene.rain','scene.sunny') AND tag_value='true'
     *
     * AND 逻辑或无法合并的条件直接走独立子查询。
     */
    private List<String> buildOptimizedConditions(List<Condition> conditions, ConditionLogic logic) {
        List<String> parts = new ArrayList<>();

        if (logic == ConditionLogic.OR) {
            // 按 (valueType + value) 分组，收集可合并的 EQ 条件
            Map<String, List<Condition>> mergeGroups = new LinkedHashMap<>();
            List<Condition> unmergeable = new ArrayList<>();

            for (Condition c : conditions) {
                if (c.operator() == ConditionOperator.EQ) {
                    // key = valueType:value，相同 value 的条件可合并为 tag_code IN (...)
                    String key = c.valueType() + ":" + c.value();
                    mergeGroups.computeIfAbsent(key, k -> new ArrayList<>()).add(c);
                } else {
                    unmergeable.add(c);
                }
            }

            // 合并组: 多个 tag_code + 同一 value → tag_code IN (...)
            for (Map.Entry<String, List<Condition>> entry : mergeGroups.entrySet()) {
                List<Condition> group = entry.getValue();
                if (group.size() > 1) {
                    // 合并: tag_code IN ('code1','code2',...) AND {valueCast} = value
                    parts.add(buildMergedSubQuery(group));
                } else {
                    // 单个条件无法合并，走独立子查询
                    parts.add(buildConditionSubQuery(group.get(0)));
                }
            }

            // 不可合并的条件（非 EQ）走独立子查询
            for (Condition c : unmergeable) {
                parts.add(buildConditionSubQuery(c));
            }
        } else {
            // AND 逻辑不合并，每个条件独立子查询
            for (Condition c : conditions) {
                parts.add(buildConditionSubQuery(c));
            }
        }

        return parts;
    }

    /**
     * 合并子查询：多个 tag_code 合并为 IN 子句
     * 例: tag_code IN ('scene.rain','scene.sunny') AND tag_value='true'
     */
    private String buildMergedSubQuery(List<Condition> group) {
        Condition first = group.get(0);
        String valueCast = resolveValueCast(first.valueType());
        String operatorClause = buildOperatorClause(first.operator(), first.value(), valueCast);

        String tagCodes = group.stream()
            .map(c -> "'" + resolveTagCode(c.field()) + "'")
            .collect(Collectors.joining(","));

        return "entity_id IN ("
            + "SELECT entity_id FROM tag_result "
            + "WHERE deleted = 0 AND tag_code IN (" + tagCodes + ") "
            + "AND " + operatorClause + ")";
    }

    /**
     * 单个 Condition → entity_id IN (子查询)
     * 注：上方 SQL 拼接仅用于展示结构，实际实现中 `tag_code`、`tag_value` 等循环变量默认
     * 通过 MyBatis `#{}` 参数绑定传入底层，仅 `resolveTagCode` 白名单命中的 field 才
     * 写入 tag_code，防止 SQL 注入。
     */
    private String buildConditionSubQuery(Condition condition) {
        String tagCode = resolveTagCode(condition.field());
        String valueCast = resolveValueCast(condition.valueType());
        String operatorClause = buildOperatorClause(
            condition.operator(), condition.value(), valueCast);

        return "entity_id IN ("
            + "SELECT entity_id FROM tag_result "
            + "WHERE deleted = 0 AND tag_code = '" + tagCode + "' "
            + "AND " + operatorClause + ")";
    }

    /**
     * field 即为 tag_code，当前阶段仅作白名单校验（未注册字段直接拒绝）
     * 未来阶段：委托 ConditionFieldRegistry.validate(field) 与元数据查询
     */
    private String resolveTagCode(String field) {
        if (!registeredFields.contains(field)) {
            throw new IllegalArgumentException("Unknown tag field: " + field);
        }
        return field;
    }
}
```

#### 2.7.6 TaggingSourceAdapter 调用链路

```
TaggingSourceAdapter.doQuery(QueryContext context)
  │
  ├── TaggingQueryBuilder.buildWhereClause(context.tagFilter())
  │     递归转换 ConditionGroup 树 → WHERE 子句片段（含 OR 合并优化）
  │
  ├── 拼装完整 SQL:
  │     "SELECT entity_id FROM tag_result WHERE deleted = 0 AND (" + whereClause + ")"
  │
  ├── 执行 SelectDB 查询
  │
  └── 返回 SourceQueryResult { clipIds: Set<String>, hitCount, costMs }
```

**完整 SQL 输出示例**：对应 5.4 入参的 tag 查询 SQL 见 [5.4 参数示例](#54-参数示例)（tag_code 直接采用请求 field，并展示了 OR 合并优化效果）。

> **OR 合并优化效果**：同一层级下 `scene.rain` 与 `scene.sunny` 两个条件（logic=OR, operator=EQ, value=true）合并为一条 `tag_code IN ('scene.rain','scene.sunny')` 子查询，而非两条独立子查询，减少一次子查询开销。

**关键设计**：
- **field 即 tag_code**：入参 `field` 本身为完整点分路径（如 `road.highway`、`scene.weather`），直接作为 `tag_code` 使用，无需转换；`TaggingQueryBuilder` 仅对 `field` 做已注册白名单校验，未来引入 `ConditionFieldRegistry` 后统一由注册表管理
- **SQL 注入防护**：`field` 经白名单校验后才写入 `tag_code`，`value` 使用 MyBatis `#{}` 参数绑定
- **递归终止条件**：叶子节点（`conditions` 非空、`children` 为空）是递归基线
- **OR 合并优化**：同层级 `logic=OR` + `operator=EQ` + `value` 相同的多个条件合并为 `tag_code IN (...)` 子句，减少子查询数量
- **参数化查询**：实际实现中 `tag_code`、`tag_value` 等值通过 MyBatis `#{}` 参数绑定，而非字符串拼接，防止 SQL 注入


---

## 三、支撑性设计

### 3.1 扩展点设计和使用

系统预留的完整扩展点清单：

| 扩展点 | 机制 | 扩展方式 | 零侵入 |
|--------|------|---------|--------|
| **新增数据源** | `DataSourceAdapter` SPI + Spring Bean 自动发现 | 实现接口 + `@Component` + `@ConditionalOnProperty` + YAML 配置 | ✅ 主流程零修改 |
| **新增分布类型** | `DistributionService` + `aggregate()` 路径 | 新增 `DistributionType` 枚举 + 对应源的聚合逻辑 | ✅ 聚合路径独立 |
| **新增快捷条件** | 用户落库数据（`mining_quick_condition`） | 用户在前端保存条件快照，无需改代码或配置 | ✅ 零发布 |

### 3.2 配置化

系统通过 YAML 配置驱动核心行为，所有关键参数均可配置化：

```yaml
dataclip:
  query:
    # 引擎核心配置
    engine:
      global-timeout-ms: 5000           # 全局查询超时
      max-concurrent-queries: 50        # 最大并发查询数
      slow-query-threshold-ms: 3000     # 慢查询阈值，查询总耗时超过此值时打印 WARN 日志
      slow-query-log-enabled: true      # 慢查询日志开关

    # 数据源配置
    sources:
      metadata:
        enabled: true
        timeout-ms: 2000
      tagging:
        enabled: true
        timeout-ms: 3000
```

**配置与 Java 类的对应关系**：

| 配置块 | Java 配置类 | 作用 |
|--------|------------|------|
| `engine` | `QueryEngineProperties` | 引擎全局参数（超时、并发、慢查询阈值与开关） |
| `sources` | 各 Adapter `@ConditionalOnProperty` | 数据源启停与独立超时 |

### 3.3 错误处理策略

| 错误码 | 业务错误码 | HTTP | 描述 | 处理方式 |
|--------|-----------|------|------|--------|
| `10001` | `invalid_condition` | 400 | 条件不合法（字段不存在/操作符不支持） | 直接返回错误 |
| `10002` | `page_out_of_range` | 400 | 分页超出范围 | 直接返回错误 |
| `10003` | `source_timeout:{sourceName}` | 200 | 单源超时（业务态降级） | 返回空集 + `errors` 标明具体源 |
| `10004` | `all_sources_unavailable` | 200 | 全部源超时/不可用（业务态降级） | 返回空集 + `errors["all_sources_unavailable"]` |
| `10005` | `source_unavailable:{sourceName}` | 200 | 单源不可用（业务态降级） | 返回空集 + `errors` 标明具体源 |
| `10006` | `source_circuit_open:{sourceName}` | 200 | 单源熔断开启（业务态降级） | 返回空集 + `errors` 标明熔断源 |
| `10007` | `internal_error` | 500 | 内部异常 | 返回 requestId 供排查 |

**关键设计**：严格一致性语义——任一源超时/不可用/熔断开启时，**以 HTTP 200 + 业务态 `errors` 列表**的方式返回空集，避免使用 5xx 将下游降级语义混同为异常；错误码为数字字符串类型，业务错误码采用小写下划线 + `:{sourceName}` 后缀标明具体不可用源。真正的 5xx 仅限于内部异常（代码 bug、序列化失败等）。

**响应体错误码双字段结构说明**：

所有响应（包括正常响应与错误响应）中的错误码字段均采用双码结构：

| 字段 | 类型 | 说明 |
|------|------|------|
| `errorCode` | `String` | 数字错误码（如 `"10003"`），便于前端统一处理与国际化映射 |
| `businessCode` | `String` | 业务错误码（如 `"source_timeout:tagging"`），便于开发排查与日志关联 |

**降级场景响应示例**（HTTP 200 + 单源超时）：
```json
{
  "errorCode": "0",
  "businessCode": "success",
  "message": "ok",
  "data": {
    "queryId": "q-abc123",
    "clips": [],
    "total": 0,
    "pageInfo": { "pageNum": 1, "pageSize": 20, "total": 0, "totalPages": 0 },
    "sourceExecutions": [
      { "sourceName": "tagging", "hitCount": 0, "costMs": 5000, "isTimeout": true, "errorMsg": "Read timeout" },
      { "sourceName": "metadata", "hitCount": 0, "costMs": 120, "isTimeout": false, "errorMsg": null }
    ],
    "errors": [
      { "errorCode": "10003", "businessCode": "source_timeout:tagging", "message": "数据源 tagging 查询超时" }
    ]
  },
  "requestId": "req-xyz789"
}
```

**参数错误响应示例**（HTTP 400）：
```json
{
  "errorCode": "10001",
  "businessCode": "invalid_condition",
  "message": "条件不合法：字段 'invalid.field' 不存在",
  "data": null,
  "requestId": "req-xyz790",
  "timestamp": 1753100000000,
  "details": { "field": "invalid.field" }
}
```

**内部异常响应示例**（HTTP 500）：
```json
{
  "errorCode": "10007",
  "businessCode": "internal_error",
  "message": "服务内部异常，请联系管理员",
  "data": null,
  "requestId": "req-xyz791",
  "timestamp": 1753100000000,
  "details": null
}
```

### 3.4 快捷条件设计

快捷条件是**用户自己保存的查询条件快照**（一行 = 一个用户的一条条件，可选共享给所有人），
落 PostgreSQL 表 `mining_quick_condition`，建表脚本见
`adc-data-mining-server/src/main/resources/sql/mining-quick-condition-schema.sql`。

> 历史方案：早期为 YAML 配置驱动的系统预设（`dataclip.query.quick-conditions` + `QuickConditionProperties`），
> 只能由研发改配置发版、无法承载用户自定义条件，已整体移除。

**字段**：

| 列 | 类型 | 说明 |
|----|------|------|
| `id` | BIGSERIAL | 自增主键，接口以它标识一条快捷条件 |
| `name` | VARCHAR(128) | 查询名称，最长 128 字符 |
| `condition_snapshot` | JSONB | 条件快照，与正式查询条件同构（`collectTime`/`metadataFilter`/`tagFilter`） |
| `visibility` | VARCHAR(16) | `USER` 仅自己可见 / `SHARED` 所有人可见，值域 = `QuickConditionVisibilityEnum` |
| `user_id` | BIGINT | 创建人用户 ID（取自登录态，归属权不可变） |
| `updater_user_id` | BIGINT | 最近更新操作人用户 ID（创建时=创建人，删除时=操作人） |
| `create_time` / `update_time` | TIMESTAMP | PG 无 `ON UPDATE CURRENT_TIMESTAMP`，所有 UPDATE 必须显式 `SET update_time = NOW()` |
| `deleted` | SMALLINT | 0 未删除 / 1 已删除（软删除） |

**关键口径**：

| 维度 | 设计 |
|------|------|
| 快照结构复用 | `QuickConditionSaveReqVO.conditionSnapshot` 直接复用挖掘任务的 `MiningTaskConditionSnapshotReqVO`（继承 `ClipQueryConditionReqVO`），保证「一条快捷条件 = 一次正式查询的入参」；出参按 `JsonNode` 原样回显嵌套 JSON，不裁剪字段 |
| 保存预检 | `collectTime` 的固定范围（`start`/`end`）与相对时间（`days`）两种形态互斥，同时出现报 `INVALID_COLLECT_TIME`(30006)，口径同挖掘任务创建预检 |
| 列表可见范围 | `deleted = 0 AND (user_id = 当前用户 OR visibility = 'SHARED')`，即自己的全部 + 他人共享的；按 `update_time DESC, id DESC` 排序（id 兜底同秒），不分页 |
| 索引 | OR 谓词由两个部分索引分别覆盖，交给 PG BitmapOr 合并：`idx_mqc_user_update(user_id, update_time DESC) WHERE deleted = 0`、`idx_mqc_shared_update(update_time DESC) WHERE deleted = 0 AND visibility = 'SHARED'` |
| 删除权限 | 仅创建者可删。Service 先 `selectById` 再软删——把 `user_id` 塞进 UPDATE 的 WHERE 后，影响行数 0 无法区分「不存在」与「无权限」；查-删窗口的唯一竞态是并发重复删，由影响行数兜底 |
| 登录态 | `user_id` 取自 `SecurityFrameworkUtils.getLoginUserId()`，未登录抛 `UNAUTHORIZED`。快捷条件是用户私有数据，**不做配置兜底**（兜底成 system 会把不同用户的私有条件混到同一身份下） |
| 错误码 | `QUICK_CONDITION_NOT_FOUND`(30013) / `QUICK_CONDITION_DELETE_FORBIDDEN`(30014)；业务失败由 Service 抛 `ServiceException`，框架 `GlobalExceptionHandler` 统一转 `CommonResult.error` |

---

## 四、项目包结构

```
adc-data-mining/                              # 父模块
├── adc-data-mining-api/                      # API 模块（供其他微服务 Feign 调用）
│   └── com/deepway/adc/datamini
│       ├── api/                              # Feign 接口定义
│       │   └── ClipQueryFeignApi.java
│       ├── enums/                            # 枚举与字典常量
│       │   
│       └── dto/                              # 跨服务传输对象
│           
│
└── adc-data-mining-server/                   # Server 模块（核心业务实现）
    └── com/deepway/adc/datamini
        ├── controller/
        │   ├── admin/                        # 管理后台 API
        │       ├── ClipQueryController.java          # 条件检索入口
        │       ├── ClipStatisticsController.java     # Clip/Sample 统计
        │       ├── DistributionController.java       # 标签/时间/质量分布
        │       ├── ClipDetailController.java         # Clip 详情 + 回放
		│       └── dto/                              # 跨服务传输对象
		│           ├── request/
		│           │   ├── ClipQueryRequest.java     # record
		│           │   ├── ConditionGroup.java       # record
		│           │   ├── Condition.java            # record
		│           │   ├── DistributionRequest.java  # record
		│           │   └── QuickConditionSaveReqVO.java   # 快捷条件保存入参
		│           └── response/
		│               ├── ClipQueryResponse.java    # record
		│               ├── ClipDTO.java              # record
		│               ├── ClipStatisticsResponse.java # record
		│               ├── TagDistributionResponse.java # record
		│               ├── TimeDistributionResponse.java # record
		│               ├── QualityDistributionResponse.java # record
		│               ├── PageInfo.java             # record
		│               ├── SourceExecutionDetail.java # record
		│               └── UnifiedErrorResponse.java # record
        │
		├── enums/                            # 枚举与字典常量
		│       ├── ConditionOperator.java
		│       ├── ConditionLogic.java
		│       ├── ConditionValueType.java
		│       ├── QualityStatus.java            # PASS / WARNING / FAIL
		│       ├── StandardizationStatus.java    # PENDING / PROCESSING / DONE / FAILED
		│       ├── DistributionType.java         # TAG / TIME / QUALITY
		│       └── DataSourceType.java           # METADATA / TAGGING / (future...)
		│
		│
		│
        ├── service/                          # 业务逻辑层
        │   ├── ClipQueryService.java                 # 查询编排接口
        │   ├── ClipStatisticsService.java            # 统计编排接口
        │   ├── DistributionService.java              # 分布编排接口
        │   ├── ClipDetailService.java                # 详情服务接口
        │   ├── QuickConditionService.java            # 快捷条件服务接口
        │   ├── impl/                                 # Service 实现
        │   │   ├── ClipQueryServiceImpl.java
        │   │   ├── ClipStatisticsServiceImpl.java
        │   │   ├── DistributionServiceImpl.java
        │   │   ├── ClipDetailServiceImpl.java
        │   │   └── QuickConditionServiceImpl.java
        │   ├── engine/                       # 查询引擎
        │   │   ├── QueryEngine.java                  # 查询引擎接口
        │   │   ├── QueryEngineImpl.java              # 引擎实现
        │   │   ├── QueryPlanBuilder.java             # 执行计划构建
        │   │   ├── QueryExecutor.java                # 并行执行器
        │   │   ├── ResultMerger.java                 # 结果合并器
        │   │   ├── ClipDetailFetcher.java            # Phase 4 详情拉取（PG基础+Metadata+Tagging）
        │   │   ├── QueryContext.java                 # 查询上下文
        │   │   ├── QueryPlan.java                    # 执行计划
        │   │   ├── SourceResult.java                 # 单源返回结果
        │   │   └── QueryTimeEstimator.java           # 查询耗时预估评估器
        │   ├── adapter/                      # 数据源适配器 (SPI)
        │   │   ├── DataSourceAdapter.java            # SPI 核心接口
        │   │   ├── AbstractDataSourceAdapter.java    # 模板基类
        │   │   ├── metadata/
        │   │   │   ├── MetadataSourceAdapter.java    # Metadata 适配器
        │   │   │   └── MetadataQueryBuilder.java     # 条件→OLAP SQL(SelectDB)
        │   │   ├── tagging/
        │   │   │   ├── TaggingSourceAdapter.java     # Tagging 适配器
        │   │   │   └── TaggingQueryBuilder.java      # 条件→SQL(多对多JOIN)
        │   │   └── ext/                              # 未来扩展适配器目录
        │   │       └── .gitkeep
        │
        ├── dal/                              # 数据访问层 (Mapper + DataObject)
        │   ├── mapper/
        │   │   ├── ClipMetadataMapper.java           # Metadata 数据访问(SelectDB)
        │   │   ├── TagMapper.java                    # Tag 数据访问(SelectDB)
        │   │   ├── ClipMapper.java                   # Clip 基础信息访问(PostgreSQL)
        │   │   ├── QuickConditionMapper.java         # 快捷查询条件访问(PostgreSQL)
        │   └── dataobject/
        │       ├── ClipDO.java
        │       ├── MetadataDO.java
        │       └── QuickConditionDO.java             # 快捷查询条件(PostgreSQL mining_quick_condition)
        │
        ├── framework/                        # 模块专属框架配置 (Security, RPC等)
        │   ├── config/
        │   │   ├── QueryEngineProperties.java        # 引擎配置(超时/并发数/降级策略)
        │   │   ├── TimeEstimateProperties.java       # 查询耗时预估配置(权重/阈值/建议开关)
        │   │   ├── CircuitBreakerProperties.java     # 熔断配置
        │   │   ├── SelectDBConfig.java               # SelectDB OLAP 配置
        │   │   ├── DataSourceConfig.java             # PostgreSQL 配置
        │   │   └── OpenApiConfig.java                # API 文档配置
        │   ├── handler/
        │   │   ├── GlobalExceptionHandler.java       # 全局异常处理
        │   │   └── QueryResponseAdvice.java          # 统一响应包装
        │   ├── observability/
        │   │   ├── QueryMetricsRecorder.java
        │   │   ├── QueryEvent.java
        │   │   └── CircuitBreaker.java
        │   ├── constant/
        │   │   ├── QueryConstants.java               # 查询常量
        │   └── util/
        │       ├── ConditionTreeSerializer.java      # Tag 条件树序列化
        │       └── QueryIdGenerator.java             # 查询 ID 生成器
        │
        └── job/                              # 定时任务 (XXL-JOB)
```

---

## 五、前端交互设计

### 5.1 统一查询接口条件描述

#### 5.1.1 Tag 条件

| 维度 | 说明 |
|------|------|
| **含义** | 基于多级标签路径的场景语义筛选，将非结构化的场景描述转化为可检索的结构化标签，不限定分级层数 |
| **数据结构** | 点分多级路径字符串，格式为 `路径1.路径2....标签名`（如 `scene.weather`、`drive.speed`、`road.highway.surface`），以最后一级为标签名，标签名 code 仍使用完整路径（如 `scene.weather`）；前缀部分为标签分类层级（如 `scene`、`drive`、`road.highway`） |
| **数据源** | Tagging（SelectDB）|
| **数据类型** | STRING / BOOLEAN / INT 等，标签值类型多样，由标签定义决定 |
| **适用操作符** | STRING 类型：EQ, IN, NOT_IN, LIKE；INT/NUMBER 类型：EQ, GT, LT, GTE, LTE, BETWEEN；BOOLEAN 类型：EQ（具体可用操作符取决于标签值类型） |
| **示例** | `scene.weather = rain`、`behavior.cut_in = true`、`scene.type IN ["night_merge", "cut_in"]`、`road.highway.surface = wet` |
| **关联关系** | 标签体系支持**多对多关系**：一个 Clip 可挂载多个标签，一个标签也可关联多个 Clip |
| **组合方式** | 支持 AND/OR 嵌套组合，通过 `ConditionGroup` 的 `children` 实现子条件组嵌套（如 `AND[scene.weather=rain, OR[scene.type=cut_in, scene.type=night_merge]]`）|

#### 5.1.2 时间条件

| 维度 | 说明 |
|------|------|
| **含义** | 基于 Clip 采集时间范围筛选，支持精确时间范围限定 |
| **数据结构** | 时间戳范围（Timestamp） |
| **代表字段** | `collectStartTime`（片段开始时间）、`collectEndTime`（片段结束时间） |
| **数据源** | Metadata（SelectDB） |
| **数据类型** | TIMESTAMP |
| **适用操作符** | BETWEEN（范围）、GT（大于）、LT（小于）、GTE（大于等于）、LTE（小于等于） |
| **示例** | `collectTime BETWEEN ["2026-07-01T00:00:00Z", "2026-07-14T23:59:59Z"]` |

#### 5.1.3 车辆条件

| 维度 | 说明 |
|------|------|
| **含义** | 基于采集车辆 ID 或所属车队筛选，定位特定车辆或车队的 Clip 数据 |
| **数据结构** | 字符串 ID 或数组 |
| **代表字段** | `vehicleId`（车辆ID）、`fleetId`（车队ID）、`fleetName`（车队名称） |
| **数据源** | Metadata（SelectDB） |
| **数据类型** | STRING / ARRAY |
| **适用操作符** | EQ（单车）、IN（多车）、NOT_IN（排除） |
| **示例** | `vehicleId IN ["V001", "V002"]`、`fleetId = "FLEET_A"` |

#### 5.1.4 来源条件

| 维度 | 说明 |
|------|------|
| **含义** | 基于 Clip 数据采集来源筛选，区分不同场景的数据产出方式 |
| **数据结构** | 枚举值（Enum） |
| **代表字段** | `sourceType` |
| **数据源** | Metadata（SelectDB） |
| **数据类型** | ENUM |
| **适用操作符** | EQ（单选）、IN（多选）、NOT_IN（排除） |
| **枚举值** | `DATA_COLLECTION`（数采）、`TEST_MARK`（测试打点）、`OPS_SLICE`（运营切片）、`PINGCODE`（PingCode 关联）、`TRIGGER`（触发器捕获） |
| **示例** | `sourceType IN ["DATA_COLLECTION", "OPS_SLICE"]` |

#### 5.1.5 质量条件

| 维度 | 说明 |
|------|------|
| **含义** | 基于 Clip 数据质量检查结果筛选，过滤质量不达标的数据 |
| **数据结构** | 枚举值 + 数值评分 |
| **代表字段** | `qualityStatus`（质量状态）、`qualityScore`（质量评分） |
| **数据源** | Metadata（SelectDB） |
| **数据类型** | ENUM / NUMBER |
| **适用操作符** | EQ, IN, NOT_IN（枚举筛选）；GTE, LTE, BETWEEN（数值筛选） |
| **枚举值** | `PASS`（通过）、`WARNING`（预警）、`FAIL`（失败） |
| **示例** | `qualityStatus = PASS`、`qualityScore GTE 80` |

#### 5.1.6 处理状态条件

| 维度 | 说明 |
|------|------|
| **含义** | 基于 Clip 数据处理流水线状态筛选，定位特定处理阶段的数据 |
| **数据结构** | 枚举值（Enum） |
| **代表字段** | `standardizationStatus`（标准化状态） |
| **数据源** | Metadata（SelectDB） |
| **数据类型** | ENUM |
| **适用操作符** | EQ（单选）、IN（多选）、NOT_IN（排除） |
| **枚举值** | `PENDING`（待处理）、`PROCESSING`（处理中）、`DONE`（已完成）、`FAILED`（处理失败） |
| **示例** | `standardizationStatus = DONE`、`standardizationStatus IN ["PROCESSING", "FAILED"]` |

#### 5.1.7 产物条件

| 维度 | 说明 |
|------|------|
| **含义** | 基于 Clip 是否包含指定产物类型筛选，产物是 Clip 经过处理后产出的数据文件 |
| **数据结构** | 数组（Array） |
| **代表字段** | `artifactTypes` |
| **数据源** | Metadata（SelectDB） |
| **数据类型** | ARRAY |
| **适用操作符** | EXISTS（是否存在任何产物）、IN（包含指定产物之一）、CONTAINS（包含全部指定产物） |
| **示例** | `artifactTypes CONTAINS ["MCAP", "ALIGNED_INDEX"]`、`artifactTypes EXISTS` |

#### 5.1.8 关联条件

| 维度 | 说明 |
|------|------|
| **含义** | 基于 Clip 与下游业务的关联关系筛选，判断 Clip 是否被特定业务覆盖 |
| **数据结构** | 布尔值（Boolean） |
| **代表字段** | `labelingStatus`（标注关联状态）、`datasetStatus`（数据集关联状态） |
| **数据源** | Metadata（SelectDB） |
| **数据类型** | BOOLEAN |
| **适用操作符** | EQ（布尔值判断） |
| **字段语义** | `labelingStatus`：标注关联状态 — Clip 的帧范围在标注任务帧范围内则为 `true`；`datasetStatus`：数据集关联状态 — Clip 已关联数据集则为 `true` |
| **示例** | `labelingStatus = true`、`datasetStatus = true` |


### 5.2 条件构建器

前端提供可视化的条件构建器，支持用户动态添加多个筛选条件，并灵活组合 AND / OR 逻辑。

**核心交互能力**：

| 能力 | 说明 |
|------|------|
| **条件类型选择** | 用户从结构化条件分类中选择条件类型（Tag / 时间 / 车辆 / 来源 / 质量 / 处理状态 / 产物 / 关联），每种类型提供对应的 UI 控件 |
| **Tag 条件构建** | 标签分类层级浏览 + 标签选择 + 操作符选择 + 值输入，多级路径结构以最后一级为标签名、完整路径为 code（如 `scene.weather = rain`、`road.highway.surface = wet`），值类型随标签定义变化 |
| **时间范围选择** | 日期时间范围选择器，支持快捷选项（最近7天/30天/自定义） |
| **枚举多选** | 车辆、来源、质量、处理状态等枚举型条件提供多选下拉框 |
| **AND / OR 组合（仅 Tag）** | Tag 条件组支持嵌套，用户可添加子条件组并切换 AND / OR 逻辑；Metadata 条件为扁平列表，不支持嵌套组合 |
| **条件增删** | 支持动态添加/移除单个条件或整个条件组 |
| **快捷条件** | 一键应用自己保存或他人共享的条件快照，展开为完整条件后可编辑；当前条件可随时存为新的快捷条件 |

**条件构建器 → 后端映射**：

```
前端条件构建器 → ClipQueryRequest
  │
  │  ┌─ metadataFilter (Metadata 条件直接平铺为独立字段):
  ├──┤  时间范围选择器      → metadataFilter.collectTime = TimeRange{ start, end }
  │  │  车辆/车队选择器     → metadataFilter.vehicleIds = ["V001","V002"]
  │  │  来源多选器          → metadataFilter.sourceTypes = ["DATA_COLLECTION"]
  │  │  质量状态选择器      → metadataFilter.qualityStatus = "PASS"
  │  │  处理状态选择器      → metadataFilter.standardizationStatus = "DONE"
  │  │  产物类型选择器      → metadataFilter.artifactTypes = ["MCAP"]
  │  └  关联状态开关        → metadataFilter.labelingStatus = true
  │  └  数据集关联开关      → metadataFilter.datasetStatus = true
  │
  │  ┌─ tagFilter (Tag 条件集合，支持 AND/OR 嵌套):
  └──┤  Tag 条件选择器      → Condition{ field: "scene.weather", operator: EQ, value: "rain" }
     │  Tag 条件选择器      → Condition{ field: "scene.type", operator: IN, value: ["night_merge","cut_in"] }
     └  AND/OR 逻辑切换     → ConditionGroup{ logic: AND/OR, conditions: [...], children: [...] }
```

### 5.3 参数示例
**入参**：
```json
{
  "metadataFilter": {
    "collectTime": { "start": "2026-07-01T00:00:00Z", "end": "2026-07-14T23:59:59Z" },
    "vehicleIds": ["V001", "V002", "V003"],
    "sourceTypes": ["TRIGGER", "PINGCODE"],
    "qualityStatus": "PASS",
    "standardizationStatus": "STANDARDIZED",
    "artifactTypes": ["CLIP_CALIB", "ALIGNED_INDEX"],
    "labelingStatus": true,
    "datasetStatus": true
  },
  "tagFilter": {
    "logic": "OR",
    "conditions": [],
    "children": [
      {
        "logic": "AND",
        "conditions": [
          { "field": "drive.speed", "operator": "EQ", "value": "90", "valueType": "INT" },
          { "field": "road.highway", "operator": "EQ", "value": "true", "valueType": "BOOLEAN" }
        ],
        "children": [
          {
            "logic": "OR",
            "conditions": [
              { "field": "scene.weather", "operator": "EQ", "value": "rain", "valueType": "STRING" },
              { "field": "scene.weather", "operator": "EQ", "value": "sunny", "valueType": "STRING" }
            ],
            "children": []
          }
        ]
      },
      {
        "logic": "AND",
        "conditions": [
          { "field": "drive.speed", "operator": "BETWEEN", "value": [60, 90], "valueType": "INT" },
          { "field": "road.lowhighway", "operator": "EQ", "value": "true", "valueType": "BOOLEAN" }
        ],
        "children": []
      }
    ]
  },
  "page": { "pageNum": 1, "pageSize": 20 },
  "sort": [{ "field": "collectTime", "direction": "DESC" }]
}
```

**tag查询SQL示例**
```sql
-- 标签路径与请求参数中的 field 一一对应，多级路径结构，以最后一级为标签名，tag_code 使用完整路径
-- 注：实际实现中 tag_value 等参数默认通过 MyBatis `#{}` 参数绑定，以下字面量仅用于展示结构
SELECT entity_id
FROM tag_result
WHERE deleted = 0
  AND (
    -- ================= 第一组条件 =================
    -- (drive.speed=90 AND road.highway=true AND (scene.weather=rain OR scene.weather=sunny))
    (
      entity_id IN (
        SELECT entity_id FROM tag_result 
        WHERE deleted = 0 AND tag_code = 'drive.speed' AND CAST(tag_value AS BIGINT) = 90
      )
      AND
      entity_id IN (
        SELECT entity_id FROM tag_result 
        WHERE deleted = 0 AND tag_code = 'road.highway' AND tag_value = 'true'
      )
      AND
      -- OR 合并优化：同一 tag_code、operator=EQ、多个不同 value → tag_value IN (...)
      entity_id IN (
        SELECT entity_id FROM tag_result 
        WHERE deleted = 0 
          AND tag_code = 'scene.weather' 
          AND tag_value IN ('rain', 'sunny')
      )
    )
    
    OR 
    
    -- ================= 第二组条件 =================
    -- (drive.speed BETWEEN 60-90 AND road.lowhighway=true)
    (
      entity_id IN (
        SELECT entity_id FROM tag_result 
        WHERE deleted = 0 AND tag_code = 'drive.speed' AND CAST(tag_value AS BIGINT) BETWEEN 60 AND 90
      )
      AND
      entity_id IN (
        SELECT entity_id FROM tag_result 
        WHERE deleted = 0 AND tag_code = 'road.lowhighway' AND tag_value = 'true'
      )
    )
  );
```

**出参**：
```json
{
  "queryId": "q_20260713_abc123",
  "clips": [
    {
      "clipId": "clip_001",
      "thumbnailUrl": "/api/v1/clips/clip_001/thumbnail",
      "metadata": {
        "weather": "rain",
        "vehicleId": "V001",
        "startTime": "2026-07-01T10:00:00Z",
        "duration": 30.5
      },
      "source": "DATA_COLLECTION",
      "tags": ["night_merge", "heavy_traffic"],
      "artifacts": ["MCAP", "ALIGNED_INDEX"],
      "qualityStatus": "PASS",
      "standardizationStatus": "DONE",
      "labelingStatus": true,
      "datasetStatus": true,
      "estimatedSampleCount": 915,
      "playbackUrl": "/api/v1/clips/clip_001/playback"
    }
  ],
  "total": 500,
  "pageInfo": { "pageNum": 1, "pageSize": 20, "total": 500, "totalPages": 25 },
  "sourceExecutions": [
    { "sourceName": "metadata", "hitCount": 850, "costMs": 120, "isTimeout": false, "errorMsg": null },
    { "sourceName": "tagging", "hitCount": 500, "costMs": 85, "isTimeout": false, "errorMsg": null }
  ],
  "errors": []
}
```

### 5.4 条件构建器交互详情

#### 5.4.1 Metadata 条件面板

Metadata 条件为**平铺表单**，无嵌套逻辑。全部字段可选，未填写的字段不参与查询。

**各字段控件规格**：

| 字段 | 控件类型 | 交互说明 |
|------|---------|----------|
| 采集时间 | DateRangePicker | 支持日历选择 + 快捷按钮（最近7天/30天/自定义）；默认不限 |
| 车辆/车队 | SearchableMultiSelect | 支持多填；已选项以 Tag 形式展示，可逐个移除 |
| 数据来源 | CheckboxGroup | 枚举多选，Checkbox 平铺；未勾选任何项等价于不限 |
| 质量状态 | RadioGroup | 枚举单选 + "不限" 选项（默认不限） |
| 处理状态 | SingleSelect | 枚举单选下拉 + "不限" 选项 |
| 产物类型 | CheckboxGroup | 枚举多选 Checkbox 平铺 |
| 标注关联 / 数据集关联 | RadioGroup (三态) | 是 / 否 / 不限（默认不限）；选择"是"映射 `true`，选择"否"映射 `false`，不限则不传 |

#### 5.4.2 Tag 条件面板

Tag 条件支持**嵌套组合**，核心交互是条件组的递归构建。

```
┌─ Tag 条件 ───────────────────────────────────────────────────────┐
│                                                                   │
│  逻辑: [AND ▼ / OR]                              [+ 条件] [+ 组] │
│  ┌────────────────────────────────────────────────────────────┐   │
│  │ ① [scene.weather ▼] [= ▼] [rain        ] [STRING]    [×]  │   │
│  │ ② [drive.speed    ▼] [≥ ▼] [60          ] [INT]       [×]  │   │
│  ├────────────────────────────────────────────────────────────┤   │
│  │  子组 (OR)                               [+ 条件] [+ 组] [×]│   │
│  │  ┌─────────────────────────────────────────────────────┐   │   │
│  │  │ ③ [scene.type ▼] [IN ▼] [night_merge, cut_in] [×]  │   │   │
│  │  │ ④ [behavior.cut_in ▼] [= ▼] [true] [BOOLEAN]  [×]  │   │   │
│  │  └─────────────────────────────────────────────────────┘   │   │
│  └────────────────────────────────────────────────────────────┘   │
│                                                                   │
└───────────────────────────────────────────────────────────────────┘
```

**Tag 条件行交互流程**：

```
用户点击 [+ 条件]
    │
    ▼
┌─ 标签选择器（级联） ─────────────────────┐
│  第一级分类         第二级分类    标签名   │
│  ├─ scene      →   weather              │
│  ├─ drive      →   speed                │
│  ├─ road       →   highway      →  surface │
│  ├─ behavior   →   cut_in               │
│  └─ ...                                  │
└──────────────────────────────────────────┘
    │  选中标签后自动填充 field（如 scene.weather）
    ▼
┌─ 操作符选择 ─────────────────────────────┐
│  根据标签 valueType 动态过滤可用操作符：   │
│  STRING  → EQ, IN, NOT_IN, LIKE          │
│  INT     → EQ, GT, LT, GTE, LTE, BETWEEN│
│  BOOLEAN → EQ                            │
└──────────────────────────────────────────┘
    │  选中操作符
    ▼
┌─ 值输入控件（动态匹配） ─────────────────┐
│  EQ (STRING)  → 单行文本输入             │
│  EQ (BOOLEAN) → 是/否 开关               │
│  EQ (INT)     → 数字输入框               │
│  IN / NOT_IN  → 多值 Tag 输入框          │
│  BETWEEN      → 双数字输入（min ~ max）   │
│  LIKE         → 带通配符提示的文本输入    │
└──────────────────────────────────────────┘
```

**嵌套组操作**：

| 操作 | 触发方式 | 行为 |
|------|---------|------|
| 添加条件 | 点击 `[+ 条件]` | 在当前组末尾追加一个空白条件行 |
| 添加子组 | 点击 `[+ 组]` | 在当前组内创建一个新的 ConditionGroup（默认 AND），可继续嵌套 |
| 切换逻辑 | 点击组头 `[AND ▼]` 切换为 OR | 当前组内所有条件/子组的组合逻辑变更 |
| 删除条件 | 点击条件行右侧 `[×]` | 移除该条件；组内无条件且无子组时自动移除空组 |
| 删除子组 | 点击子组头右侧 `[×]` | 移除整个子组（含内部所有条件） |
| 嵌套深度限制 | — | 前端限制最大嵌套 3 层（参照 §5.3 示例：根 `tagFilter` → 第 2 层 `children[0]` → 第 3 层 `children[0].children[0]`），超出时 `[+ 组]` 按钮置灰并 Tooltip 提示 |

#### 5.4.3 标签级联选择器设计

标签选择器基于多级路径结构（`路径1.路径2....标签名`）设计级联浏览体验：

| 设计要素 | 说明 |
|---------|------|
| 数据加载 | 面板打开时一次性加载全部分类和标签数据（`GET /api/v1/tags/tree`），前端直接渲染完整标签树，用户按需展开选择。避免分级懒加载导致多次接口调用 |
| 展示形式 | 级联面板（Cascader），逐级展开（如 `scene` → `weather`），最终叶子节点为可选标签 |
| 搜索能力 | 面板顶部支持关键字搜索，模糊匹配标签名或路径，搜索结果以完整路径形式展示 |
| 选中回显 | 选中后在条件行显示完整路径（如 `scene.weather`），code 即为完整路径 |
| valueType 关联 | 选中标签后自动获取其 `valueType`，据此动态切换操作符列表和值输入控件 |

### 5.5 查询结果展示

#### 5.5.1 结果摘要

查询响应后，在结果摘要区展示关键指标：

| 指标 | 来源字段 | 异常态展示 |
|------|---------|------------|
| 命中 Clip 数 | `total` | — |
| 预估 Sample 数 | `clips[].estimatedSampleCount` 求和 | — |
| 各源耗时/状态 | `sourceExecutions[]` | 超时时标红 + 图标；`isTimeout=true` 显示 ⚠ "超时" |
| 警告信息 | `errors[]` | 源不可用时展示红色 Alert 条，文案来自后端 errors 数组（标明具体异常源） |

#### 5.5.2 结果列表

**表格视图列定义**：

| 列名 | 字段 | 宽度 | 说明 |
|------|------|------|------|
| Clip ID | `clipId` | 120px | 可点击跳转详情 |
| 采集时间 | `metadata.startTime` | 160px | 格式化展示 |
| 车辆 | `metadata.vehicleId` | 80px | — |
| 来源 | `source` | 80px | 中文映射 |
| 标签 | `tags` | 200px | Tag 列表，超出折叠 |
| 质量 | `qualityStatus` | 60px | 状态徽标（绿/红/灰） |
| 标准化 | `standardizationStatus` | 80px | 状态徽标 |
| Sample 数 | `estimatedSampleCount` | 80px | 数值 |
| 操作 | — | 100px | [▶ 回放] [详情] |

#### 5.5.3 Clip 详情侧滑面板

点击卡片或表格行"详情"按钮，从右侧滑出详情面板（不离开列表页）：

| 面板区域 | 内容 |
|---------|------|
| 头部 | Clip ID + 关闭按钮 |
| 缩略图/预览 | 大尺寸缩略图 + [▶ 播放回放] 按钮 |
| 元数据区 | 全部 metadata 字段键值对展示 |
| 标签区 | 完整标签列表，每个标签以 Tag 组件展示 |
| 产物区 | 产物类型列表 |
| 状态区 | 质量/标准化/标注/数据集状态 |
| 统计 | Sample 预估数 |

### 5.6 分布统计可视化

分布统计区默认折叠，用户点击"展开分布统计"后显示，通过 Tab 切换三种图表。

#### 5.6.1 标签分布（柱状图）

```
┌─ 标签分布 ──────────────────────────────────────────┐
│  标签分类: [scene ▼]                     Top 20     │
│                                                     │
│  night_merge  ████████████████████████  3200 (25.4%)│
│  cut_in       ████████████████████     2800 (22.3%) │
│  heavy_rain   ████████████             1500 (11.9%) │
│  highway_exit ██████████               1200 (9.5%)  │
│  ...                                                │
└─────────────────────────────────────────────────────┘
```

- 顶部提供标签分类下拉选择（`scene`、`drive`、`road` 等），按分类查看分布
- 柱状图 hover 显示 Tooltip（标签名 + 数量 + 占比）
- 点击柱状图某项可快速追加该标签为查询条件

#### 5.6.2 时间分布（折线图/面积图）

```
┌─ 时间分布 ──────────────────────────────────────────┐
│  粒度: [天 ▼]  范围: 2026-07-01 ～ 2026-07-14      │
│                                                     │
│  920│         *                                     │
│     │    *         *    *                           │
│  850│  *    *         *    *                        │
│     │                         *                     │
│  780│                              *                │
│     └──┬──┬──┬──┬──┬──┬──┬──┬──┬──┬──             │
│       7/1 7/2 7/3 7/4 7/5 7/6 7/7 7/8              │
└─────────────────────────────────────────────────────┘
```

- 粒度支持：小时 / 天 / 周（下拉切换）
- 时间范围跟随 Metadata 条件中的采集时间；若未设置采集时间，图表默认展示最近 30 天（注：图表需有界范围才能渲染有意义的时间轴，与主查询“不限”返回全量数据的行为不同，图表顶部应提示“当前仅展示最近 30 天，可设置采集时间扩大范围”）
- hover 显示具体日期和数量

#### 5.6.3 质量分布（饼图/环形图）

```
┌─ 质量分布 ──────────────────────────────┐
│                                         │
│       ┌───────┐                         │
│      ╱  PASS   ╲   PASS:    9800 (77.9%)│
│     │  77.9%    │  WARNING: 1580 (12.6%)│
│      ╲         ╱   FAIL:    1200 (9.5%) │
│       └───────┘                         │
│        total: 12580                     │
└─────────────────────────────────────────┘
```

- 环形图中心显示总数
- 右侧图例展示各状态数量和占比
- 颜色映射：PASS=绿色、WARNING=橙色、FAIL=红色

### 5.7 交互状态与反馈

#### 5.7.1 查询生命周期状态

| 状态 | UI 表现 | 触发条件 |
|------|---------|----------|
| 空闲态 | 查询按钮可点击；结果区展示上次结果或空态引导 | 页面初始 / 查询完成 |
| 加载态 | 查询按钮 Loading + 禁用；结果区 Skeleton 骨架屏。 | 点击查询 → 响应返回前 |
| 成功态 | 结果摘要 + 列表正常展示 | 接口 200 + data 非空 |
| 空结果态 | 结果区展示空态插图 + "未找到符合条件的 Clip，请调整筛选条件" | `total = 0` |
| 源不可用态（降级） | 红色 Alert 展示具体异常源信息；结果区正常展示已返回的部分数据 | `sourceExecutions` 中存在 `isTimeout=true` 或 `errorMsg` 非空的源，且主查询仍返回了部分结果（`total > 0`） |
| 错误态 | 红色 Alert 展示错误信息 + 重试按钮；结果区展示空态 | 接口返回非 200；或所有源均超时/不可用导致 `total = 0` 且 `errors` 非空 |

#### 5.7.2 条件校验与提示

| 校验场景 | 提示方式 | 规则 |
|---------|---------|------|
| 时间范围无效 | 字段下方红色文字 | `start > end` 时提示"开始时间不能晚于结束时间" |
| Tag 条件不完整 | 条件行高亮红色边框 | 标签已选但操作符或值为空时提示"请完善条件" |
| 嵌套深度超限 | Tooltip + 按钮置灰 | 超过 3 层嵌套时 `[+ 组]` 按钮不可用（层级计数同 §5.4.2：根 `tagFilter` 为第 1 层） |
| BETWEEN 值无效 | 字段下方红色文字 | min > max 时提示"范围下限不能大于上限" |
| 无任何条件提交 | 二次确认弹窗 | 无条件查询提示"未设置筛选条件，将返回全量数据，是否继续？" |

#### 5.7.3 响应式行为

| 行为 | 说明 |
|------|------|
| 条件变更不自动查询 | 条件修改后需手动点击"查询"按钮触发请求，避免频繁无效请求 |
| 分布统计独立请求 | 分布统计展开时独立调用统计接口，不阻塞主查询结果展示 |
| 分页不重置条件 | 翻页时复用当前条件，仅改变 `page.pageNum` |
| 排序重置分页 | 切换排序时自动回到第 1 页 |
| 重置清空全部 | 点击"重置"清空所有条件 + 结果 + 分布，恢复初始态 |

#### 5.7.4 大量标签选择器性能优化

当标签体系超过 50 个节点时，级联选择器需要针对渲染和搜索性能做专项优化：

**虚拟滚动方案**：

| 策略 | 说明 |
|------|------|
| 虚拟列表渲染 | 级联面板每级列表采用虚拟滚动（Virtual Scroll），仅渲染视口内可见的 20~30 条节点，DOM 节点数恒定不随标签总量增长 |
| 全量一次加载 | 面板打开时一次性请求全量标签树（`GET /api/v1/tags/tree`），前端直接持有完整数据，展开节点无需再次请求 |
| 搜索防抖 | 搜索输入框设置 300ms 防抖，输入停止后才触发过滤/请求 |
| 前端缓存 | 全量标签数据在面板打开期间缓存在内存中，面板关闭后释放；同一会话内再次打开时重新请求最新数据 |
| 搜索结果限制 | 模糊搜索最多展示 50 条匹配结果，超出时显示"更多结果请细化关键词"提示 |

**交互补充**：

```
┌─ 标签选择器（大量标签场景） ─────────────────────────────┐
│  🔍 [搜索标签名或路径...        ]                       │
│  ─────────────────────────────────────────────────────  │
│  ┌─ scene (32)    ┐  ┌─ scene.* ────────────────────┐  │
│  │  drive (18)    │  │  weather                     │  │
│  │  road (25)     │  │  type                        │  │
│  │  behavior (12) │  │  timeOfDay                   │  │
│  │  vehicle (8)   │  │  visibility                  │  │
│  │  ...           │  │  ...                         │  │
│  │  ↕ 虚拟滚动   │  │  ↕ 虚拟滚动                 │  │
│  └────────────────┘  └──────────────────────────────┘  │
│                                                         │
│  已选中: scene.weather (STRING)                         │
└─────────────────────────────────────────────────────────┘
```

| 性能指标 | 目标 |
|---------|------|
| 首次展开渲染 | < 100ms（仅加载第一级分类） |
| 搜索响应 | < 200ms（前端内存过滤）/ < 500ms（需请求后端） |
| 滚动帧率 | 保持 60fps，无卡顿 |
| 最大标签数支持 | 10,000+ 节点（虚拟滚动保证恒定 DOM） |

#### 5.7.5 嵌套组撤销/重做

Tag 条件构建器因支持多层嵌套，误操作（删除整组、逻辑切换）影响较大，需提供撤销/重做能力：

**操作栈设计**：

```
┌─ 条件构建器工具栏 ──────────────────────────────────────┐
│  逻辑: [AND ▼]      [↶ 撤销] [↷ 重做]   [+ 条件] [+ 组]│
└─────────────────────────────────────────────────────────┘
```

| 设计要素 | 说明 |
|---------|------|
| 操作粒度 | 每次用户操作（增/删/改条件或组、切换逻辑）产生一个快照入栈 |
| 栈深度 | 最近 30 步操作，超出时丢弃最早记录 |
| 快捷键 | `Ctrl+Z` 撤销、`Ctrl+Shift+Z` 重做（Mac: `Cmd+Z` / `Cmd+Shift+Z`） |
| 按钮状态 | 无可撤销操作时 `[↶]` 置灰；无可重做操作时 `[↷]` 置灰 |
| 栈清空时机 | 点击"重置"或应用快捷条件后清空操作栈，重新开始记录 |
| 仅限 Tag 面板 | 撤销/重做仅作用于 Tag 条件构建器内部，Metadata 平铺表单无此需求 |

**状态快照结构**（前端内存维护）：

```typescript
interface ConditionSnapshot {
  timestamp: number;                   // 操作时间戳
  action: 'ADD_CONDITION' | 'REMOVE_CONDITION' | 'ADD_GROUP' 
        | 'REMOVE_GROUP' | 'CHANGE_LOGIC' | 'EDIT_CONDITION';
  tagFilter: ConditionGroup;           // 操作后的完整 tagFilter 状态
}

// 操作栈
undoStack: ConditionSnapshot[];        // 最大 30
redoStack: ConditionSnapshot[];        // 新操作时清空 redo 栈
```

**交互流程**：

```
用户操作（如删除子组）
    │
    ├─ 1. 将当前 tagFilter 深拷贝压入 undoStack
    ├─ 2. 清空 redoStack
    └─ 3. 执行实际操作，更新 UI

用户点击 [↶ 撤销]
    │
    ├─ 1. 将当前状态压入 redoStack
    ├─ 2. 从 undoStack 弹出最近快照
    └─ 3. 用快照恢复 tagFilter，刷新 UI

用户点击 [↷ 重做]
    │
    ├─ 1. 将当前状态压入 undoStack
    ├─ 2. 从 redoStack 弹出最近快照
    └─ 3. 用快照恢复 tagFilter，刷新 UI
```

### 5.8 快捷条件交互

```
用户点击 [快捷条件 ▼]
    │
    ▼
┌─ 快捷条件下拉面板 ──────────────────────────┐
│  ┌───────────────────────────────────────┐  │
│  │ 🌙 夜间场景                           │  │
│  │    我的 · 按更新时间倒序               │  │
│  ├───────────────────────────────────────┤  │
│  │ 🌧 恶劣天气                           │  │
│  │    共享 · 创建人 1024                  │  │
│  ├───────────────────────────────────────┤  │
│  │ 🚗 高速场景                           │  │
│  │    共享 · 创建人 2048                  │  │
│  └───────────────────────────────────────┘  │
└─────────────────────────────────────────────┘
    │  用户点击某条快捷条件
    ▼
条件构建区自动填充该条 conditionSnapshot（collectTime + metadataFilter + tagFilter）
用户可在此基础上继续编辑、增减条件
```

| 交互要素 | 说明 |
|---------|------|
| 列表来源 | 调用 `GET /admin-api/mining/quick/conditions/getList` 获取，展示 name + 归属标记（我的 / 共享·创建人）。返回自己的全部 + 他人共享的，按更新时间倒序，不分页（详见 3.4） |
| 应用条件 | `getList` 已返回完整 `conditionSnapshot`，点击后前端**本地展开**填充到条件构建区，无需额外请求（旧方案的 `POST /conditions/quick/apply` 随系统预设一起移除） |
| 覆盖规则 | 应用时**替换**当前条件（非追加），应用前若已有条件则弹出确认"应用该条件将覆盖当前条件，是否继续？" |
| 应用后可编辑 | 条件展开为完整构建器状态后，用户可自由修改任意字段；改完的结果不会被写回原快捷条件 |
| 保存当前条件 | 点击"保存为快捷条件" → `POST /admin-api/mining/quick/conditions/save`，入参 `name` + `conditionSnapshot`（与正式查询入参同构）+ `visibility`，返回自增 `id` |
| 共享与删除 | `visibility=SHARED` 的条件所有人可见，但**只有创建者可删**（`DELETE /admin-api/mining/quick/conditions/delete/{id}`，否则 30014）；前端对非创建者隐藏删除入口，服务端仍强校验 |

### 5.9 排序与分页交互

| 交互项 | 说明 |
|--------|------|
| 默认排序 | `collectTime DESC`（最新采集优先） |
| 可排序字段 | 采集时间、质量评分、Sample 数量 — 表格视图列头点击切换升降序 |
| 分页大小 | 下拉选择 20 / 50 / 100 条/页 |
| 页码导航 | 显示首/末页 + 当前页前后各 2 页 + 省略号 |
| 快速跳转 | 输入页码直接跳转 |
| 总数展示 | "共 500 条结果，第 1/25 页" |

---

## 六、核心类和接口定义

> **DTO 规范**：所有 Controller 层入参/出参 DTO 使用 Java 17 `record` 语法定义为不可变对象。

### 6.1 Controller 层

| 类名 | 功能描述 |
|------|---------|
| `ClipQueryController` | 条件检索统一入口，提供查询/耗时预估/重置接口（快捷条件已拆到 `QuickConditionController`） |
| `ClipStatisticsController` | Clip 数量统计与 Sample 数量预估 |
| `DistributionController` | 标签分布、时间分布、质量分布统计 |
| `ClipDetailController` | Clip 详情查看、回放 URL 获取 |

### 6.2 Controller 层 DTO（均使用 record 定义）

#### 入参 DTO

| 类名 | 功能描述 |
|------|--------|
| `ClipQueryRequest` | 统一查询入参：`metadataFilter`(MetadataFilter，Metadata 条件平铺)、`tagFilter`(ConditionGroup，Tag 条件树)、`page`、`sort` |
| `MetadataFilter` | Metadata 条件平铺：`collectTime`(TimeRange)、`vehicleIds`(List\<String\>)、`sourceTypes`(List\<SourceType\>)、`qualityStatus`(QualityStatus)、`standardizationStatus`(StandardizationStatus)、`artifactTypes`(List\<ArtifactType\>)、`labelingStatus`(Boolean)、`datasetStatus`(Boolean)，所有字段可选 |
| `TimeRange` | 时间范围：`start`、`end`（ISO 8601 时间戳） |
| `ConditionGroup` | Tag 条件逻辑组：`logic`(AND/OR)、`conditions`(List\<Condition\>)、`children`(List\<ConditionGroup\> 嵌套) |
| `Condition` | 单条件叶子节点：`field`、`operator`、`value`、`valueType` |
| `ConditionOperator` | 枚举：`EQ, IN, NOT_IN, GT, LT, GTE, LTE, LIKE, BETWEEN, EXISTS, CONTAINS`（`NE`、`IS_NULL` 为将来预留） |
| `ConditionLogic` | 枚举：`AND`、`OR` |
| `ConditionValueType` | 枚举：`STRING`、`INT`、`NUMBER`、`BOOLEAN`、`TIMESTAMP` |
| `SourceType` | 来源条件枚举：`DATA_COLLECTION`（数采）、`TEST_MARK`（测试打点）、`OPS_SLICE`（运营切片）、`PINGCODE`、`TRIGGER` |
| `QualityStatus` | 质量条件枚举：`PASS`（通过）、`WARNING`（预警）、`FAIL`（失败） |
| `StandardizationStatus` | 标准化状态枚举：`PENDING`（待处理）、`PROCESSING`（处理中）、`DONE`（已完成）、`FAILED`（处理失败） |
| `ArtifactType` | 产物类型枚举：`MCAP`、`ALIGNED_INDEX` 等，可扩展 |
| `DistributionRequest` | 分布统计入参：复用 `ClipQueryRequest.metadataFilter` + `ClipQueryRequest.tagFilter` + `distributionType` + `bucketSpec` |
| `QuickConditionSaveReqVO` | 快捷条件保存入参：`name`(≤128)、`conditionSnapshot`(复用 `MiningTaskConditionSnapshotReqVO`)、`visibility`(USER/SHARED) |

#### 出参 DTO

| 类名 | 功能描述 |
|------|---------|
| `ClipQueryResponse` | 查询出参：`clips`(List<ClipDTO>)、`total`、`pageInfo`、`sourceExecutions`(List)、`errors`(List<ErrorInfo>，降级/不可用错误信息列表，含数字错误码与业务错误码双字段)、`queryId` |
| `ClipDTO` | Clip 标准化对象：`clipId`、`thumbnailUrl`、`metadata`(Map)、`source`(SourceType)、`tags`(List)、`artifacts`(List<ArtifactType>)、`qualityStatus`(QualityStatus)、`standardizationStatus`(StandardizationStatus)、`labelingStatus`(Boolean)、`datasetStatus`(Boolean)、`estimatedSampleCount`、`playbackUrl` |
| `ClipStatisticsResponse` | 统计出参：`clipCount`、`estimatedSampleCount`、`sourceExecutions` |
| `TagDistributionResponse` | 标签分布：`buckets`(List<TagBucket{tagName, count, percentage}>) |
| `TimeDistributionResponse` | 时间分布：`buckets`(List<TimeBucket{timeLabel, start, end, count}>) |
| `QualityDistributionResponse` | 质量分布：`passCount`、`warningCount`、`failCount`、`total`、`percentage` |
| `PageInfo` | 分页信息：`pageNum`、`pageSize`、`total`、`totalPages` |
| `SourceExecutionDetail` | 源执行详情：`sourceName`、`hitCount`、`costMs`、`isTimeout`、`errorMsg` |
| `UnifiedErrorResponse` | 统一错误响应：`errorCode`（数字错误码）、`businessCode`（业务错误码）、`message`、`requestId`、`timestamp`、`details` |
| `QuickConditionRespVO` | 快捷条件出参：`id`、`name`、`conditionSnapshot`（`JsonNode` 原样回显嵌套 JSON）、`visibility`、`userId`、`updaterUserId`、`createTime`、`updateTime` |

#### DTO 定义示例（record 语法）

```java
// 条件叶子节点 — 不可变
public record Condition(
    String field,
    ConditionOperator operator,
    Object value,
    ConditionValueType valueType
) {}

// 条件逻辑组 — 不可变，支持嵌套
public record ConditionGroup(
    ConditionLogic logic,
    List<Condition> conditions,
    List<ConditionGroup> children
) {}

// Metadata 条件平铺 — 不可变
public record MetadataFilter(
    TimeRange collectTime,
    List<String> vehicleIds,
    List<SourceType> sourceTypes,
    QualityStatus qualityStatus,
    StandardizationStatus standardizationStatus,
    List<ArtifactType> artifactTypes,
    Boolean labelingStatus,
    Boolean datasetStatus
) {}

// 时间范围 — 不可变
public record TimeRange(
    String start,
    String end
) {}

// 统一查询入参 — 不可变
public record ClipQueryRequest(
    MetadataFilter metadataFilter,
    ConditionGroup tagFilter,
    PageRequest page,
    List<SortRequest> sort
) {}

// Clip 标准化出参 — 不可变
public record ClipDTO(
    String clipId,
    String thumbnailUrl,
    Map<String, Object> metadata,
    SourceType source,
    List<String> tags,
    List<ArtifactType> artifacts,
    QualityStatus qualityStatus,
    StandardizationStatus standardizationStatus,
    Boolean labelingStatus,
    Boolean datasetStatus,
    long estimatedSampleCount,
    String playbackUrl
) {}

// 源执行详情 — 不可变
public record SourceExecutionDetail(
    String sourceName,
    long hitCount,
    long costMs,
    boolean isTimeout,
    String errorMsg
) {}

// 错误信息 — 不可变（双码结构：数字错误码 + 业务错误码）
public record ErrorInfo(
    String errorCode,
    String businessCode,
    String message
) {}

// 查询响应 — 不可变
public record ClipQueryResponse(
    String queryId,
    List<ClipDTO> clips,
    long total,
    PageInfo pageInfo,
    List<SourceExecutionDetail> sourceExecutions,
    List<ErrorInfo> errors
) {}

// 统一错误响应 — 不可变（双码结构：数字错误码 + 业务错误码）
public record UnifiedErrorResponse(
    String errorCode,
    String businessCode,
    String message,
    String requestId,
    long timestamp,
    Map<String, Object> details
) {}

```

### 6.3 Service 层接口

| 接口名 | 功能描述 |
|--------|---------|
| `ClipQueryService` | 查询编排：接收请求 → 构建 Context → 调用 QueryEngine.execute → 补充 Clip 详情 → 返回 |
| `ClipStatisticsService` | 统计编排：复用查询条件 → 调用 QueryEngine.count → 返回数量统计 |
| `DistributionService` | 分布编排：复用查询条件 → 调用 QueryEngine.aggregate → 按类型路由到对应源归属→返回分布结果 |
| `ClipDetailService` | Clip 详情：查询单 Clip 完整信息 + 生成回放 URL |
| `QuickConditionService` | 快捷条件：条件快照落库的列表（自己 + 共享）、新增、软删除，归属校验与登录态取用户在 Service 内完成 |

### 6.4 Query Engine 层

| 类 / 接口名 | 功能描述 |
|------------|---------|
| `QueryEngine` | 查询引擎核心接口：`execute()` 查询、`aggregate()` 聚合（分布统计）、`count()` 计数 |
| `QueryEngineImpl` | 引擎实现：编排 前置熔断检查 → Plan → 并行执行 Adapters → 严格一致性合并 → 埋点 |
| `QueryPlanBuilder` | 执行计划构建器：解析 metadataFilter + tagFilter → 拆分到各源 → 构建执行计划 |
| `QueryExecutor` | 并行执行器：`CompletableFuture` 调度各 Adapter + 超时控制 |
| `ResultMerger` | 结果合并器：严格一致性检查（任一源失败即返回空集 + errors）+ 多源取交集 + 排序 + 分页 |
| `ClipDetailFetcher` | Phase 4 详情拉取：按已合并 clipIds 从 PostgreSQL 拉取基础信息、SelectDB 补充 Metadata 与 Tagging 标签，组装 List<ClipDTO> |
| `QueryContext` | 查询上下文：`requestId`、`metadataFilter`、`tagFilter`、`page`、`sort`、`sourceResults`、`executionDetails` |
| `CircuitBreaker` | 熔断器：`allowRequest()`（前置检查）、`recordResult(boolean)`（记录结果驱动状态转换）、`state()`（获取当前状态） — 基于 failureThreshold / cooldownMs / halfOpenMaxAttempts 配置的状态机 |
| `QueryMetricsRecorder` | 指标记录器：每次查询记录各源执行详情到日志/Micrometer |

**`QueryEngine` 接口定义**：
```java
public interface QueryEngine {
    ClipQueryResponse execute(ClipQueryRequest request);
    ClipStatisticsResponse count(ClipQueryRequest request);
    DistributionResponse aggregate(DistributionRequest request);
}
```

### 6.5 Source Adapter 层 (SPI)

| 接口 / 类名 | 功能描述 |
|------------|---------|
| `DataSourceAdapter` | **SPI 核心接口**：所有数据源适配器的统一契约 |
| `AbstractDataSourceAdapter` | 模板基类：封装通用超时/埋点逻辑，子类仅实现 `doQuery()` / `doAggregate()` |
| `MetadataSourceAdapter` | Metadata 数据源适配器：对接 SelectDB（OLAP），处理时间/车辆/来源/质量等条件查询与聚合 |
| `TaggingSourceAdapter` | Tagging 数据源适配器：对接 SelectDB，处理标签条件，直接实现 SQL 访问 |
| `MetadataQueryBuilder` | Metadata 条件翻译器：将 Condition 子树翻译为 OLAP SQL（SelectDB） |
| `TaggingQueryBuilder` | Tagging 条件翻译器：将 Condition 子树翻译为 SQL (含多对多 JOIN) |

**`DataSourceAdapter` 接口定义**：
```java
public interface DataSourceAdapter {
    String getSourceName();                           // 源标识，如 "metadata", "tagging"
    Set<String> getSupportedFields();                 // 声明支持哪些条件字段（用于未来动态路由扩展）
    boolean supports(ConditionGroup conditions);      // 当前架构下固定返回 true（结构即路由），未来引入 ConditionFieldRegistry 后用于动态判断
    SourceQueryResult query(QueryContext context);     // 执行查询，返回 Clip ID 集合
    SourceAggResult aggregate(QueryContext context,   // 执行聚合，返回分布/统计
                              AggregationSpec spec);
    SourceCountResult count(QueryContext context);    // 执行计数
}
```

> **说明**：当前架构采用固定结构路由（`metadataFilter` → MetadataSourceAdapter，`tagFilter` → TaggingSourceAdapter），`supports()` 和 `getSupportedFields()` 方法为未来引入 `ConditionFieldRegistry` 时的动态路由预留。当前实现中 MetadataSourceAdapter.supports() 固定返回 true（因路由由结构决定）。

### 6.6 Domain Model

| 类名 | 功能描述 |
|------|---------|
| `Clip` | 领域实体：`clipId`、`startTime`、`endTime`、`vehicleId`、`sourceType`、`qualityStatus`、`standardizationStatus`、`estimatedSampleCount` |
| `Tag` | 标签实体：`tagId`、`tagName`、`tagCategory`、`tagType` |
| `Metadata` | 元数据值对象：`clipId`、`fields`(Map<String, Object>) — 灵活 KV 结构 |

### 6.7 Observability 层

| 类名 | 功能描述 |
|------|---------|
| `SourceExecutionDetail` | 源执行详情（record）：`sourceName`、`hitCount`、`costMs`、`isTimeout`、`errorMsg` |
| `QueryMetricsRecorder` | 指标记录器：结构化日志(INFO) + 超时/错误/慢查询专用日志(WARN) + Micrometer/Prometheus 上报 |
| `QueryEvent` | 查询事件：`queryId`、`requestId`、`sourceName`、`eventType`、`duration`、`metadata` |
| `CircuitBreakerProperties` | 熔断配置：`enabled`、`timeoutMs`(per source)、`failureThreshold`、`recoveryTimeMs` |

---

### 6.10 API 设计

| HTTP | 路径 | 功能 |
|------|------|------|
| POST | `/api/v1/clips/query` | 统一查询接口，条件检索 Clip（分页） |
| POST | `/api/v1/clips/statistics` | Clip/Sample 数量统计 |
| POST | `/api/v1/clips/distribution/tags` | 标签分布（柱状图） |
| POST | `/api/v1/clips/distribution/time` | 时间分布（折线图） |
| POST | `/api/v1/clips/distribution/quality` | 质量分布（饼图） |
| GET | `/api/v1/clips/{clipId}` | Clip 详情 |
| GET | `/api/v1/clips/{clipId}/playback` | Clip 回放 URL |
| GET | `/api/v1/tags/tree` | 标签树元数据（一次性返回全量分类与标签，面板打开时调用） |
| GET | `/admin-api/mining/quick/conditions/getList` | 快捷条件列表（自己的 + 他人共享的，按更新时间倒序，不分页） |
| POST | `/admin-api/mining/quick/conditions/save` | 新增快捷条件 → 条件快照落库，返回自增 `id` |
| DELETE | `/admin-api/mining/quick/conditions/delete/{id}` | 软删除快捷条件（仅创建者可删） |
| POST | `/api/v1/conditions/share` | 存储查询条件短链（URL 过长降级时使用） |
| GET | `/api/v1/conditions/share/{shareId}` | 解析短链 → 返回完整查询条件 |

#### 6.10.1 统一查询接口，条件检索 Clip（分页）
入参出参详见（5.4 参数示例）

#### 6.10.2 Clip/Sample 数量统计

`POST /api/v1/clips/statistics`

**入参**：
```json
{
  "metadataFilter": {
    "collectTime": { "start": "2026-07-01T00:00:00Z", "end": "2026-07-14T23:59:59Z" },
    "qualityStatus": "PASS"
  }
}
```

**出参**：
```json
{
  "code": 0,
  "message": "success",
  "data": {
    "clipCount": 12580,
    "estimatedSampleCount": 385420,
    "sourceExecutions": [
      { "sourceName": "metadata", "hitCount": 12580, "costMs": 95, "isTimeout": false, "errorMsg": null }
    ]
  },
  "requestId": "req_stat_001"
}
```

#### 6.10.3 标签分布统计

`POST /api/v1/clips/distribution/tags`

**入参**：
```json
{
  "metadataFilter": {
    "collectTime": { "start": "2026-07-01T00:00:00Z", "end": "2026-07-14T23:59:59Z" }
  },
  "distributionType": "TAG",
  "bucketSpec": {
    "maxBuckets": 20,
    "tagCategory": "scene"
  }
}
```

**出参**：
```json
{
  "code": 0,
  "message": "success",
  "data": {
    "distributionType": "TAG",
    "buckets": [
      { "tagName": "night_merge", "count": 3200, "percentage": 25.4 },
      { "tagName": "cut_in", "count": 2800, "percentage": 22.3 },
      { "tagName": "heavy_rain", "count": 1500, "percentage": 11.9 },
      { "tagName": "highway_exit", "count": 1200, "percentage": 9.5 }
    ],
    "total": 12580
  },
  "requestId": "req_dist_tag_001"
}
```

#### 6.10.4 时间分布统计

`POST /api/v1/clips/distribution/time`

**入参**：
```json
{
  "metadataFilter": {
    "qualityStatus": "PASS"
  },
  "distributionType": "TIME",
  "bucketSpec": {
    "interval": "DAY",
    "startTime": "2026-07-01T00:00:00Z",
    "endTime": "2026-07-14T23:59:59Z"
  }
}
```

**出参**：
```json
{
  "code": 0,
  "message": "success",
  "data": {
    "distributionType": "TIME",
    "buckets": [
      { "timeLabel": "2026-07-01", "start": "2026-07-01T00:00:00Z", "end": "2026-07-01T23:59:59Z", "count": 850 },
      { "timeLabel": "2026-07-02", "start": "2026-07-02T00:00:00Z", "end": "2026-07-02T23:59:59Z", "count": 920 },
      { "timeLabel": "2026-07-03", "start": "2026-07-03T00:00:00Z", "end": "2026-07-03T23:59:59Z", "count": 780 }
    ],
    "total": 12580
  },
  "requestId": "req_dist_time_001"
}
```

#### 6.10.5 质量分布统计

`POST /api/v1/clips/distribution/quality`

**入参**：
```json
{
  "metadataFilter": {
    "collectTime": { "start": "2026-07-01T00:00:00Z", "end": "2026-07-14T23:59:59Z" }
  },
  "distributionType": "QUALITY"
}
```

**出参**：
```json
{
  "code": 0,
  "message": "success",
  "data": {
    "distributionType": "QUALITY",
    "passCount": 9800,
    "warningCount": 1580,
    "failCount": 1200,
    "total": 12580,
    "passPercentage": 77.9,
    "warningPercentage": 12.6,
    "failPercentage": 9.5
  },
  "requestId": "req_dist_quality_001"
}
```

#### 6.10.6 Clip 详情

`GET /api/v1/clips/{clipId}`

**入参**：路径参数 `clipId`（String）

**出参**：
```json
{
  "code": 0,
  "message": "success",
  "data": {
    "clipId": "clip_001",
    "metadata": {
      "weather": "rain",
      "vehicleId": "V001",
      "fleetId": "FLEET_A",
      "startTime": "2026-07-01T10:00:00Z",
      "endTime": "2026-07-01T10:00:30Z",
      "duration": 30.5,
      "sourceType": "DATA_COLLECTION",
      "collectTime": "2026-07-01T10:00:00Z"
    },
    "tags": ["night_merge", "heavy_rain", "highway_exit"],
    "qualityStatus": "PASS",
    "standardizationStatus": "DONE",
    "estimatedSampleCount": 915,
    "playbackUrl": "/api/v1/clips/clip_001/playback",
    "labelingStatus": true,
    "datasetStatus": true
  },
  "requestId": "req_detail_001"
}
```

#### 6.10.7 Clip 回放 URL

`GET /api/v1/clips/{clipId}/playback`

**入参**：路径参数 `clipId`（String）

**出参**：
```json
{
  "code": 0,
  "message": "success",
  "data": {
    "clipId": "clip_001",
    "playbackUrl": "https://playback.example.com/v1/clips/clip_001/stream",
    "expiresAt": "2026-07-15T12:00:00Z",
    "format": "MCAP"
  },
  "requestId": "req_playback_001"
}
```

#### 6.10.8 快捷条件列表

`GET /admin-api/mining/quick/conditions/getList`

**入参**：无（`user_id` 取自登录态）

返回自己的全部 + 他人共享的，按 `update_time DESC, id DESC` 排序，不分页。
`conditionSnapshot` 以嵌套 JSON 原样回显；`createTime`/`updateTime` 序列化为 epoch 毫秒。

**出参**：
```json
{
  "code": 0,
  "msg": "success",
  "data": [
    {
      "id": 12,
      "name": "夜间场景",
      "visibility": "SHARED",
      "userId": 1024,
      "updaterUserId": 1024,
      "createTime": 1767225600000,
      "updateTime": 1767225600000,
      "conditionSnapshot": {
        "collectTime": { "days": 7 },
        "metadataFilter": { "standardizationStatus": "STANDARDIZED" },
        "tagFilter": [
          {
            "logic": "AND",
            "conditions": [
              { "field": "scene.timeOfDay", "operator": "IN", "value": ["NIGHT", "DAWN"], "valueType": "ENUM" }
            ],
            "children": []
          }
        ]
      }
    }
  ]
}
```

#### 6.10.9 新增快捷条件

`POST /admin-api/mining/quick/conditions/save`

**入参**：`conditionSnapshot` 与正式查询条件同构（`collectTime` 必填，`dataset`/`metadataFilter`/`tagFilter`/`resultSources` 可选，
`tagFilter` 嵌套上限 5 层）；`visibility` 只接受 `USER`/`SHARED`。

```json
{
  "name": "夜间场景",
  "visibility": "SHARED",
  "conditionSnapshot": {
    "collectTime": { "start": "2025-01-01T00:00:00Z", "end": "2025-01-31T23:59:59Z" },
    "metadataFilter": { "standardizationStatus": "STANDARDIZED" },
    "tagFilter": [
      { "logic": "AND", "conditions": [], "children": [] }
    ]
  }
}
```

**出参**：`data` 为自增主键，供前端后续删除定位。

```json
{
  "code": 0,
  "msg": "success",
  "data": 12
}
```

#### 6.10.10 删除快捷条件

`DELETE /admin-api/mining/quick/conditions/delete/{id}`

软删除（置 `deleted = 1` 并记录 `updater_user_id`），仅创建者可删。

**出参**：
```json
{
  "code": 0,
  "msg": "success",
  "data": true
}
```

**业务失败**（Service 抛 `ServiceException`，由框架 `GlobalExceptionHandler` 转 `CommonResult`，`code` 表达业务结果）：

| code | 场景 |
|------|------|
| `401` | 未登录（三个接口通用；快捷条件是用户私有数据，不做身份兜底） |
| `30006` | 保存时 `collectTime` 的固定范围与相对时间同时传入 |
| `30013` | 条件不存在（含并发下已被删除） |
| `30014` | 删除他人创建的条件 |

> 前端契约以 `src/test/resources/contract/admin-api-routes.txt` 为准；本节路径是实现态，
> 文档前段 `/api/v1/*` 示例仍是设计期写法。

---

## 七、技术栈

### 技术选型
| 维度 | 技术 |
|------|------|
| 语言 | Java 17 |
| 框架 | Spring Boot 3.x |
| JSON 处理 | Jackson / Fastjson2 |
| 并发模型 | CompletableFuture |
| 数据库(业务数据) | PostgreSQL（HikariCP 连接池） |
| 数据库(检索数据) | SelectDB 等 OLAP 系统 |
| API 文档 | apiFox |
| 监控 | Micrometer + Prometheus |
| 日志 | Logback + 结构化 JSON |


### 初始 Java 项目构建考虑

| 维度 | 选型 / 说明 |
|------|------------|
| **构建工具** | Maven（`spring-boot-starter-parent:3.x`），`pom.xml` 管理 |
| **Java 版本** | Java 17（record 语法用于不可变 DTO） |
| **项目结构** | 双 Module：`adc-data-mining-api`（对外 Feign 接口 + DTO）+ `adc-data-mining-server`（核心业务实现），后续可按需拆分 `query-engine` 为独立 Module |
| **配置管理** | `application.yml` + Profile（`dev`/`staging`/`prod`），敏感配置走环境变量 |
| **连接池** | HikariCP（PostgreSQL + SelectDB JDBC），SelectDB 兼容 MySQL 协议 |
| **日志框架** | Logback + 结构化 JSON 输出（`logstash-logback-encoder`） |
| **健康检查** | Spring Actuator + 自定义 `QueryEngineHealthIndicator` |
| **异常处理** | `@RestControllerAdvice` 全局异常处理器 → `UnifiedErrorResponse` |
| **响应包装** | `ResponseBodyAdvice` 统一包装为 `{errorCode, businessCode, message, data, requestId}` |
| **JSON 处理** | Jackson（Spring Boot 默认），Tag 条件树序列化/反序列化用自定义 `JsonDeserializer` |
| **参数校验** | `jakarta.validation`（`@Valid` + `@Validated`），条件字段校验用自定义 `ConstraintValidator` |
| **并发控制** | `CompletableFuture.allOf` + `orTimeout()` 实现并行查询 + 全局超时 |
| **线程池** | `ThreadPoolTaskExecutor` 独立配置（`query-executor`），与 Spring 默认线程池隔离 |
| **安全** | `adc-common` Token 过滤器解析用户 ID，暂无权限校验 |

---

## 八、安全、质量与高可用设计

### 8.1 安全设计

| 安全维度 | 设计方案 | 实现方式 |
|---------|---------|----------|
| **认证** | Token 认证，通过 `adc-common` 提供的过滤器拦截请求并解析 Token，获取用户 ID | 引入 `adc-common` 服务 JAR 包，内置 Filter 自动完成 Token 解析，业务侧通过上下文获取当前用户 ID |
| **授权** | 暂无权限校验，后续按需扩展 | 当前仅做身份识别（用户 ID），不做角色/权限控制 |
| **SQL 注入防护** | 参数化查询 + 条件字段白名单 | MyBatis `#{}` 参数绑定 + MetadataFilter 字段白名单校验 |
| **参数校验** | 入参强制校验，拒绝非法条件 | `jakarta.validation`（`@Valid` + `@Validated`）+ 自定义 `ConstraintValidator` |
| **敏感数据脱敏** | 日志中不打印原始 Clip 数据，仅记录 queryId/clipId | Logback 脱敏 Appender + 结构化日志 |
| **审计日志** | 关键操作记录审计日志 | AOP + `@AuditLog` 注解，记录操作人/时间/操作类型 |

### 8.2 质量保障

#### 8.2.1 参数校验策略

| 校验层 | 校验内容 | 失败处理 |
|---------|---------|----------|
| **Controller 层** | `@Valid` 触发 DTO 基础校验（非空、格式、范围） | 返回 400 + `INVALID_CONDITION` 错误码 |
| **Service 层** | 业务规则校验（分页范围、条件字段合法性、操作符支持性） | 抛出 `BusinessException`，全局异常处理器返回 400 |
| **Engine 层** | Tag 条件树结构校验（嵌套深度 ≤ 3 层、叶子节点完整性） | 记录 warning + 跳过非法条件 |

#### 8.2.2 测试策略

| 测试类型 | 覆盖范围 | 工具/框架 |
|---------|---------|----------|
| **单元测试** | QueryPlanBuilder 条件拆分、ResultMerger 合并逻辑、CircuitBreaker 状态机 | JUnit 5 + Mockito |
| **集成测试** | Adapter 层 SelectDB 查询、PostgreSQL Mapper | Spring Boot Test + Testcontainers |
| **契约测试** | API 层入参出参结构一致性 | Spring Cloud Contract / Pact |
| **性能测试** | 多源并行查询耗时、深度分页性能、熔断降级场景 | JMH + Gatling |

#### 8.2.3 Code Review 检查项

| 检查项 | 要求 |
|---------|------|
| DTO 不可变性 | 所有 Controller 层 DTO 必须使用 `record` 定义 |
| 条件字段白名单 | MetadataFilter 字段固定，新增字段需扩展 record 定义；Tag 条件字段由 Adapter `supportedFields` 声明 |
| 异常处理 | 禁止吞异常，所有 catch 块必须记录日志或重新抛出 |
| 熔断保护 | 所有外部数据源调用必须经过 `CircuitBreaker` 检查 |
| 埋点完整性 | 每次查询必须产出 `SourceExecutionDetail`，禁止跳过埋点 |

### 8.3 高可用设计

#### 8.3.1 熔断降级策略

| 场景 | 降级策略 | 用户感知 |
|------|---------|----------|
| **单源超时** | 统一返回空集 + errors 标明超时源（HTTP 200，业务态降级） | `errors` 字段提示具体超时数据源（如 `source_timeout:tagging`） |
| **全部源超时** | 返回空集 + errors["all_sources_unavailable"]（HTTP 200） | 前端展示"查询超时，请稍后重试" |
| **熔断器开启** | 前置检查发现 OPEN 直接返回空集 + errors（HTTP 200），不执行实际查询 | `errors` 字段提示具体熔断数据源（如 `source_circuit_open:metadata`） |

**熔断器详细配置**：超时、失败阈值、恢复时间
```yaml
dataclip:
  query:
    circuit-breaker:
      enabled: true
      default-timeout-ms: 3000
      per-source:
        metadata:
          timeout-ms: 2000
          failure-threshold: 10       # 连续失败10次触发熔断
          cooldown-ms: 30000            # 熔断后30s尝试恢复（对应 Java 字段 cooldownMs）
        tagging:
          timeout-ms: 3000
          failure-threshold: 5
          cooldown-ms: 15000
          half-open-max-attempts: 1     # HALF_OPEN 最大探测次数
```

Java 配置类：CircuitBreakerProperties

**熔断器注册表（CircuitBreakerRegistry）**：

每个数据源持有独立的 `CircuitBreaker` 实例，通过 `CircuitBreakerRegistry` 以 `sourceName` 为 key 集中管理。新增数据源时无需手动注册——Adapter 首次调用 `getBreaker(sourceName)` 时自动创建，与 SPI 自动发现机制一致。

```java
@Component
public class CircuitBreakerRegistry {

    private final Map<String, CircuitBreaker> breakers = new ConcurrentHashMap<>();
    private final CircuitBreakerProperties properties;

    public CircuitBreakerRegistry(CircuitBreakerProperties properties) {
        this.properties = properties;
    }

    /** 获取指定源的熔断器（不存在则自动创建） */
    public CircuitBreaker getBreaker(String sourceName) {
        return breakers.computeIfAbsent(sourceName,
            k -> new CircuitBreaker(k, properties.getPerSource().getOrDefault(k, properties.getDefaultConfig())));
    }

    /** 前置检查：遍历所有熔断器，返回第一个处于 OPEN 状态的 sourceName */
    public Optional<String> findOpenBreaker() {
        return breakers.entrySet().stream()
            .filter(e -> e.getValue().state() == CircuitBreaker.State.OPEN)
            .map(Map.Entry::getKey)
            .findFirst();
    }
}
```

**AbstractDataSourceAdapter 中的使用方式**：

```java
public abstract class AbstractDataSourceAdapter implements DataSourceAdapter {

    @Autowired
    protected CircuitBreakerRegistry circuitBreakerRegistry;

    /** 子类提供各自的 sourceName */
    protected abstract String getSourceName();

    /** 获取当前 Adapter 对应的熔断器 */
    protected CircuitBreaker circuitBreaker() {
        return circuitBreakerRegistry.getBreaker(getSourceName());
    }
}
```

**QueryEngine 前置熔断检查**：

```java
// QueryExecutor 前置熔断检查
Optional<String> openBreaker = circuitBreakerRegistry.findOpenBreaker();
if (openBreaker.isPresent()) {
    return QueryResult.empty(errors("source_circuit_open:" + openBreaker.get()));
}
```

> **设计要点**：Registry 模式确保新增数据源（如向量库 Adapter）只需实现 `getSourceName()` 即可自动获得独立熔断器，无需修改任何配置类或手动注册 Bean。

**CircuitBreaker 核心实现**：

每个 `CircuitBreaker` 实例维护独立的状态机，通过 `AtomicReference<State>` 保证线程安全的状态转换。状态机包含三种状态：

| 状态 | 含义 | 行为 |
|------|------|------|
| **CLOSED** | 正常通行 | 所有请求正常执行，记录成功/失败结果 |
| **OPEN** | 熔断开启 | 前置检查直接拒绝，不执行实际查询 |
| **HALF_OPEN** | 恢复探测 | 冷却时间到期后进入，放行有限次数的探测请求 |

**状态转换规则**：

```
CLOSED ──[连续失败次数 >= failureThreshold]──> OPEN
  ↑                                              │
  │                                              │ [冷却时间 cooldownMs 到期]
  │                                              ↓
  │                                         HALF_OPEN
  │                                              │
  │                                              ├─[探测成功]──> CLOSED（重置失败计数）
  │                                              │
  │                                              └─[探测失败]──> OPEN（重置冷却时间）
  └──────────────────────────────────────────────┘
```

**核心方法说明**：

```java
public class CircuitBreaker {

    public enum State { CLOSED, OPEN, HALF_OPEN }

    private final String sourceName;
    private final int failureThreshold;      // 连续失败次数阈值，达到后触发熔断
    private final long cooldownMs;           // 熔断冷却时间（ms），到期后进入 HALF_OPEN
    private final int halfOpenMaxAttempts;   // HALF_OPEN 状态下允许的最大探测次数

    private final AtomicReference<State> state = new AtomicReference<>(State.CLOSED);
    private final AtomicInteger consecutiveFailures = new AtomicInteger(0);
    private final AtomicInteger halfOpenAttempts = new AtomicInteger(0);
    private volatile long lastFailureTime;

    /**
     * 记录执行结果，驱动状态转换
     * - CLOSED 状态下：失败累加计数器，达到阈值则转 OPEN
     * - HALF_OPEN 状态下：成功则回落 CLOSED，失败则重新 OPEN
     */
    public void recordResult(boolean success) {
        State currentState = state.get();
        if (currentState == State.HALF_OPEN) {
            if (success) {
                // 探测成功，回落 CLOSED
                state.set(State.CLOSED);
                consecutiveFailures.set(0);
            } else {
                // 探测失败，重新进入 OPEN
                state.set(State.OPEN);
                lastFailureTime = System.currentTimeMillis();
                halfOpenAttempts.set(0);
            }
        } else if (currentState == State.CLOSED) {
            if (success) {
                consecutiveFailures.set(0);  // 成功则重置连续失败计数
            } else {
                int failures = consecutiveFailures.incrementAndGet();
                if (failures >= failureThreshold) {
                    state.set(State.OPEN);
                    lastFailureTime = System.currentTimeMillis();
                }
            }
        }
    }

    /**
     * 前置检查：判断当前是否允许请求通过
     * - CLOSED：直接放行
     * - OPEN：检查冷却时间，未到期则拒绝；到期则转 HALF_OPEN 放行探测
     * - HALF_OPEN：检查探测次数，未超限则放行
     */
    public boolean allowRequest() {
        State currentState = state.get();
        if (currentState == State.CLOSED) {
            return true;
        }
        if (currentState == State.OPEN) {
            if (System.currentTimeMillis() - lastFailureTime >= cooldownMs) {
                // 冷却时间到期，进入 HALF_OPEN 开始探测
                if (state.compareAndSet(State.OPEN, State.HALF_OPEN)) {
                    halfOpenAttempts.set(0);
                }
                return true;  // 放行一次探测请求
            }
            return false;  // 冷却中，拒绝请求
        }
        // HALF_OPEN：限制探测次数
        return halfOpenAttempts.incrementAndGet() <= halfOpenMaxAttempts;
    }

    public State state() {
        return state.get();
    }
}
```

**配置参数说明**：

| 参数 | 含义 | 典型值 | 备注 |
|------|------|--------|------|
| `failureThreshold` | 连续失败次数阈值 | metadata: 10, tagging: 5 | 达到后立即进入 OPEN 状态 |
| `cooldownMs` | 熔断冷却时间（ms） | metadata: 30000, tagging: 15000 | 到期后自动进入 HALF_OPEN 探测 |
| `halfOpenMaxAttempts` | HALF_OPEN 最大探测次数 | 1~3 | 探测全部失败则重新 OPEN；任一成功则回落 CLOSED |

> **设计要点**：`halfOpenMaxAttempts` 控制探测并发数，避免冷却期结束后大量请求同时涌入尚未恢复的数据源。默认建议设为 1，对延迟敏感的场景可适度调高至 3。

#### 8.3.2 超时控制体系

| 层级 | 超时配置 | 控制机制 |
|------|---------|----------|
| **全局查询超时** | 5000ms（可配置） | `CompletableFuture.allOf().orTimeout(globalTimeoutMs)` |
| **单源超时** | Metadata 2000ms / Tagging 3000ms（可配置） | `CompletableFuture.orTimeout(sourceTimeoutMs)` + `CircuitBreaker` |
| **HTTP 连接超时** | 3000ms | HikariCP `connectionTimeout` |
| **SQL 执行超时** | 跟随单源超时 | SelectDB `query_timeout` 参数 |

#### 8.3.3 限流策略

| 限流维度 | 策略 | 实现方式 |
|---------|------|----------|
| **全局限流** | 单实例最大并发查询数 50（可配置） | `ThreadPoolTaskExecutor` 线程池大小限制 |
| **线程池拒绝策略** | 队列满时拒绝新请求并下发 `too_many_requests` 错误码（HTTP 429） | `RejectedExecutionHandler` 自定义实现：捕获 `RejectedExecutionException` 转为 `BusinessException(too_many_requests, 429)`，避免直接 500 |
| **用户级限流** | 单用户 QPS 限制 10（预留） | 滑动窗口计数器 |
| **接口级限流** | 分布统计接口 QPS 限制 20（预留） | Spring Cloud Gateway 限流插件 |

#### 8.3.4 监控埋点设计

每次查询必须产出以下指标（通过 `QueryMetricsRecorder`）：

**结构化日志（每次查询一条，INFO 级）**：
```json
{
  "queryId": "q_20260713_abc123",
  "requestId": "req_xyz",
  "totalCostMs": 280,
  "conditionDigest": "metadata:{collectTime,vehicleIds}+tag:{scene.weather,scene.type}",
  "sources": [
    { "sourceName": "metadata", "hitCount": 850, "costMs": 120, "isTimeout": false, "errorMsg": null },
    { "sourceName": "tagging", "hitCount": 0, "costMs": 3000, "isTimeout": true, "errorMsg": "timeout after 3000ms" }
  ],
  "mergedCount": 0,
  "errors": ["source_timeout:tagging"]
}
```

**超时/错误专用日志（WARN 级，便于 grep 和告警）**：
当任一源超时或出错时，`QueryMetricsRecorder` 额外打印一条 WARN 级日志，便于快速定位异常请求：
```
WARN  [query-engine] queryId=q_abc123 source=tagging event=SOURCE_TIMEOUT costMs=3000 errorMsg="timeout after 3000ms" conditionDigest="tag:{scene.weather,scene.type}"
WARN  [query-engine] queryId=q_def456 source=metadata event=SOURCE_ERROR costMs=50 errorMsg="Connection refused" conditionDigest="metadata:{collectTime,vehicleIds}"
WARN  [query-engine] queryId=q_ghi789 source=metadata event=CIRCUIT_OPEN costMs=0 errorMsg="CircuitBreaker OPEN, consecutive failures=5"
```

**慢查询日志（WARN 级，可配置阈值）**：
当查询总耗时超过慢查询阈值时，额外打印慢查询日志，便于排查慢 SQL：
```
WARN  [query-engine] queryId=q_jkl012 event=SLOW_QUERY totalCostMs=4200 slowThresholdMs=3000 conditionDigest="metadata:{collectTime,vehicleIds,qualityStatus}+tag:{drive.speed,road.highway,scene.rain}" sourceCosts=[metadata:1800ms,tagging:2400ms]
```

**慢查询配置**：
```yaml
dataclip:
  query:
    engine:
      slow-query-threshold-ms: 3000    # 慢查询阈值，查询总耗时超过此值时打印 WARN 日志
      slow-query-log-enabled: true     # 慢查询日志开关
```

**Micrometer 指标**：
- `query.total.duration` (Timer) — 查询总耗时
- `query.source.duration{source=xxx}` (Timer) — 单源耗时
- `query.source.hits{source=xxx}` (Gauge) — 单源命中数
- `query.source.timeout{source=xxx}` (Counter) — 单源超时次数
- `query.source.error{source=xxx}` (Counter) — 单源错误次数
- `query.source.circuit_open{source=xxx}` (Counter) — 单源熔断开启次数
- `query.source_unavailable` (Counter) — 源不可用返回空集次数

#### 8.3.5 健康检查与容灾

| 维度 | 方案 |
|------|------|
| **健康检查** | Spring Actuator `/actuator/health` + 自定义 `QueryEngineHealthIndicator`（检查各 Adapter 连通性） |
| **优雅关闭** | `server.shutdown=graceful` + `spring.lifecycle.timeout-per-shutdown-phase=30s`，确保进行中的查询完成后再关闭 |
| **容灾预案** | SelectDB 不可用时：查询降级返回空集 + 错误提示；PostgreSQL 不可用时：Clip 详情接口降级，查询接口仍可返回 Clip ID 列表 |
| **数据备份** | PostgreSQL 定期备份（Flyway 管理 Schema）；SelectDB 由平台运维保障 |

#### 8.3.6 分页策略

- **默认分页**：Offset 分页（`LIMIT/OFFSET`），简单直接
- **深度分页优化**：当 `pageNum > 100` 时自动切换为 Keyset 分页（`WHERE id > last_id`），避免深翻性能问题
- **分布统计不分页**：聚合查询天然不分页，返回全量分布数据

---

## 九、扩展指南 — 新增数据源（3 步）

以新增**向量检索数据源**（Vector Source）为例：

### Step 1: 实现 `DataSourceAdapter` 接口

在 server 模块 `service/adapter` 包下新建子包 `vector`，创建 `VectorSourceAdapter`：

```
service/adapter/vector/VectorSourceAdapter.java

- getSourceName() → "vector_source"
- getSupportedFields() → Set.of("embedding_id", "similarity_score", "scenario_vector")
- supports() → 检查 tagFilter 是否包含向量相关字段
- doQuery() → 调用向量库 SDK，返回匹配 Clip ID 集合
- doAggregate() → 向量库支持的聚合（如聚类分布）
- doCount() → 向量库计数
```

继承 `AbstractDataSourceAdapter` 即可自动获得超时控制、埋点能力。

### Step 2: 注册为 Spring Bean + 配置

```yaml
# application.yml
dataclip:
  query:
    sources:
      vector_source:
        enabled: true
        timeout-ms: 5000
        endpoint: http://vector-db:8080
        circuit-breaker:
          failure-threshold: 5
          cooldown-ms: 30000
```

在 `VectorSourceAdapter` 上标注 `@Component` + `@ConditionalOnProperty` 即可被 Spring 自动发现并注入 `QueryEngine` 的 adapter 列表。

### Step 3: 前端新增输入入口（若引入新条件字段）

新数据源往往携带新的条件字段（如向量相似度、向量数组），需在1.1 双字段条件模型基础上拓展一个新的字段（如 `vectorFilter`）：

1. 在 `ClipQueryRequest` 新增 `vectorFilter` 字段（若仅复用 metadataFilter / tagFilter 已有字段，本步可省）
2. 新增对应的入参校验注解/自定义 `ConstraintValidator`
3. `QueryPlanBuilder` 根据新字段将请求路由给 `VectorSourceAdapter`（当前“结构即路由”模式下，新添字段自然命中对应 Adapter，无需修改路由代码）

> 若新数据源仅复用已有 metadataFilter / tagFilter 字段（仅拓展支持的字段集合），本步可完全省略；Step 1 中 `getSupportedFields()` 已对外声明支持字段，无需在本步重复。

**完成。** `QueryEngine` 会在下次查询时自动将向量相关条件路由到 `VectorSourceAdapter`，与其他源结果做交集合并。主流程代码**零修改**。

---

## 十、扩展指南 — 异步查询任务体系

**核心问题**：高复杂度查询（预估耗时 ≥ 15s）用户体验差，且长时间占用连接资源。需将高耗时查询转为后台异步任务，用户无需等待，完成后随时查看结果。

### 10.1 整体流程

```
前端                        后端                            存储
 │                           │                               │
 │── POST /query/estimate ─→│                               │
 │←── estimatedSeconds=25 ──│                               │
 │   (预估耗时 ≥ asyncTaskThreshold)│                       │
 │                           │                               │
 │── POST /query/async ────→│                               │
 │   (携带完整查询条件)     │── 创建任务记录 ────────→ PostgreSQL
 │                           │   AsyncQueryTask{             │
 │                           │     taskId, userId,           │
 │                           │     conditions,               │
 │                           │     status=PENDING}           │
 │                           │── 提交后台线程池 ──→│        │
 │←── taskId ────────────│                               │
 │   (提示"任务已提交")    │                               │
 │                           │                               │
 │                           │── [后台执行]                   │
 │                           │   status → RUNNING             │
 │                           │   QueryEngine.execute() 完整链路
 │                           │   status → COMPLETED           │
 │                           │── 结果持久化 ────────→ PostgreSQL
 │                           │                               │
 │── GET /query/tasks ─────→│                               │
 │   ?userId=xxx             │── 查询用户任务列表 ─→ PostgreSQL
 │←── tasks[] ─────────────│                               │
 │   (已完成任务 + 条件摘要)│                               │
 │                           │                               │
 │── 用户点击"查看结果"    │                               │
 │   (携带相同查询条件)     │── 查询任务结果 ──→ PostgreSQL     │
 │←── 即时返回结果 ────│                               │
 │←── 即时返回结果 ────│                               │
```

### 10.2 触发条件

| 触发方式 | 条件 | 说明 |
|---------|------|------|
| **自动建议** | `estimatedQuerySeconds >= asyncTaskThreshold`（默认 15s） | 预估接口响应中 `querySuggestion` 提示“建议转为后台任务” |
| **用户主动** | 用户在前端点击"后台执行" | 用户可主动选择异步模式，无论预估耗时多少 |
| **禁止强制** | — | 始终保留用户直接执行的权利，异步只是建议而非强制 |

### 10.3 任务生命周期

```
PENDING ─→ RUNNING ─→ COMPLETED
                  └──→ FAILED (记录 errorMsg)
```

| 状态 | 触发 | 前端展示 |
|------|------|----------|
| `PENDING` | 任务已创建，等待后台线程池调度 | 「排队中...」 |
| `RUNNING` | 后台线程开始执行 QueryEngine.execute() | 「查询执行中...」 |
| `COMPLETED` | 查询成功，结果已持久化 | 「已完成，点击查看」 |
| `FAILED` | 查询失败（源不可用/异常） | 「执行失败」+ errorMsg |

### 10.4 结果查看

用户点击“查看结果”时，携带任务 ID 直接查询已持久化的结果，后端从 PostgreSQL 中读取任务结果并返回。

### 10.5 关键设计

| 设计点 | 方案 |
|--------|------|
| **任务存储** | PostgreSQL 持久化任务记录与完整结果 |
| **用户维度隔离** | 任务按 `userId` 归属，前端仅查询当前用户的任务列表 |
| **结果持久化** | 任务完成后写入 PostgreSQL，保证结果不丢失 |
| **结果查看** | 用户查看结果时直接从 PostgreSQL 读取已持久化的结果 |
| **后台线程池** | 独立线程池，与同步查询线程池隔离，避免互相影响 |
| **任务清理** | 定时任务清理过期任务，避免表无限增长 |
| **幂等性** | 相同条件 + 相同用户重复提交时，返回已存在的 PENDING/RUNNING 任务，不重复创建 |

---
