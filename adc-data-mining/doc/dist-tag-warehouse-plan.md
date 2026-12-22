# dist-tag 数仓直查（源表加列 + 查询期 join）— 数仓开发参考计划

> 面向：数仓开发（SelectDB）
> 对应应用侧代码：`DistributionServiceImpl.tagDistributionFast / tagDistributionFromWarehouse`
> 状态：待数仓改造；就绪前应用侧自动回退旧路径（clipIds 交集），无灰度压力
>
> **v2 修订**：废弃 v1 的"新建 clip×tag 打平表（ads_dm_clip_tag_df）"方案。
> 改为在现有标签统计表 `v_tag_code_stat_clip_di` 上新增采集时间列，
> metadata 过滤由应用侧查询期 join `ads_dm_clip_artifact` 解决（两表同一 SelectDB 实例，
> 跨 database join 为原生支持，无联邦查询问题）。数仓不再新建表、不新建作业。

---

## 1. 背景与目标

标签分布统计（dist-tag）现有链路：应用侧先经 `QueryEngine.intersectClipIds` 按
collectTime + metadataFilter 求出交集 clipIds（游标分页累积全部匹配），再分批下推
`v_tag_code_stat_clip_di` 做 `COUNT(DISTINCT clip_id)` 聚合，最后应用侧合并 top-N。
固定窗口大流量场景下预过滤 + 分批下推开销大。

优化目标：对**固定窗口**（近 30 天 / 近 3 个月 / 近 6 个月）且 **tagFilter 为空**的
直查场景，应用侧以**单条 SQL** 完成过滤 + 聚合，跳过 intersectClipIds 预过滤：

```
需求场景                          查询方式
─────────────────────────────────────────────────────────────
无 metadataFilter（最常见）        单表：WHERE collect_time 范围
                                  GROUP BY tag_code[, tag_value]
带 metadataFilter（直查护栏内）    join ads_dm_clip_artifact
                                  过滤 vehicle_id/source_type/... 后聚合
占比分母                          查 ads_dm_clip_artifact（现有表，数仓无需改动）
```

### 为什么不做预聚合桶表 / 打平表

直查场景 metadataFilter 仍可携带任意组合条件（见 §5.3）。`COUNT(DISTINCT clip_no)`
跨维度切片不可加，预聚合桶表无法支持任意条件组合；打平表虽可行但要求数仓新建表 +
新作业 + 冗余 8 个 metadata 列。而 `ads_dm_clip_artifact` 与标签表在**同一实例**，
查询期 join 即可覆盖 metadata 过滤，改造面最小。join 性能风险通过 §4.2 的评估与
压测闭环，若压测不达标再升级回打平表方案（v1 文档留存于 git 历史）。

---

## 2. 职责边界

| 事项 | 数仓 | 应用（Java） |
|---|---|---|
| `v_tag_code_stat_clip_di` 新增 `collect_time` 列 | ✅ | — |
| 分区改造 + 历史回补 ≥ 7 个月 | ✅ | — |
| 视图类型确认与谓词下推评估（§4.1） | ✅ | — |
| join 执行策略评估 / colocate 规划（§4.2） | ✅ | 压测配合 |
| 存量消费方兼容（§5.4） | ✅ | 验收比对 |
| 固定窗口判定（30d/3m/6m，按天数跨度容差） | — | ✅（`resolveFixedWindow`） |
| GROUP BY 聚合、top-N、占比 | — | ✅（单条 SQL + 应用侧格式化） |
| metadata 过滤 join 拼接 | — | ✅（动态 SQL，见 §6） |
| 表未就绪 / 数据异常时回退旧路径 | — | ✅（返回 null → clipIds 交集路径） |

窗口语义：前端"近 6 个月 / 近 3 个月 / 近 30 天"是**相对窗口**，应用侧物化为具体
start/end 后判定窗口类型。数仓不需要预计算窗口快照，只需保证 `collect_time` 列
可按范围过滤且能触发分区裁剪。

---

## 3. 改造需求

### 3.1 新增列

在 `v_tag_code_stat_clip_di`（`${dbs.dws}` 库，即生产 dws 层）新增：

| 列名 | 类型 | 语义 |
|---|---|---|
| `collect_time` | DATETIME | 该 clip 的采集时间，**必须等于** `ads_dm_clip_artifact.start_time`（经 `clip_id = clip_no` 关联取得） |

约束：
- 等值语义必须严格成立（不做日期截断）。若数仓只能落日期粒度，需改为
  `collect_date DATE` 并同步告知应用侧——窗口过滤将改按日期比较，首尾日口径
  需与旧路径（start_time 时间戳过滤）在验收时按日对齐（见 §7.1）
- 存量行的 `collect_time` 不允许为 NULL（回补时一并填充）；确实无法关联到
  clip 元数据的孤儿行，允许 NULL 但需在交付说明中给出占比

### 3.2 分区改造

现状：该表**无 dt 分区**，6 个月窗口过滤会全表扫，加列收益归零。要求：

- 按 `collect_time`（取日）做 RANGE 分区，或采用 SelectDB 自动分区
- 应用侧查询模式固定为 `WHERE collect_time >= ? AND collect_time <= ?`，
  分区设计必须保证该谓词可触发**分区裁剪**（EXPLAIN 中 partitions 数 ≈ 窗口天数，
  而非全表分区数）

### 3.3 历史回补

- 回补范围：≥ 7 个月（最大固定窗口 6 个月 + 天数容差 + 缓冲）
- ⚠️ **回补不完整 = 统计静默偏小**：应用侧以"查询异常 / 结果全空"作为未就绪信号
  回退旧路径，但部分分区缺失不会触发回退。回补完整性必须在 §7.2 上线清单中验收

---

## 4. 两个关键风险点（数仓交付前必须评估）

### 4.1 风险一：`v_tag_code_stat_clip_di` 的对象类型与谓词下推

该对象以 `v_` 开头，应用侧配置注释（`SelectDbSchemaProperties`）称其为"视图"
（与 `v_tag_result_combine` / `v_tag_result_frame` 同族命名）。**如果它是视图，
加列与分区改造实际落在其上游基表**，视图定义需同步透出 `collect_time`。

谓词下推评估要求：

| 视图定义形态 | `WHERE collect_time` 能否穿到基表分区 | 数仓动作 |
|---|---|---|
| 简单视图（单表 SELECT，无聚合/join） | ✅ Doris 可下推 | 透出列即可 |
| 带 GROUP BY / JOIN 的复杂视图 | ⚠️ 可能先物化再过滤，分区裁剪失效 | 用 EXPLAIN 实测；失效则改为在基表加列 + 新建简单统计视图，或直接暴露基表 |
| 实为基表（命名误导） | ✅ 直接分区裁剪 | 按 §3 改造 |

**交付物**：对象类型确认结论 + 加列后带时间过滤的 `EXPLAIN` 结果
（证明分区裁剪生效）。此项不通过，整个方案收益不成立，应用侧继续走旧路径。

### 4.2 风险二：join 执行策略与性能

跨 database join 本身无问题（同一实例、同一连接、Doris 原生支持，账号已有两表
SELECT 权限；现有代码中 `${dbs.ads}.ads_dm_dataset_item` 跨库子查询已有先例），
需要关注的是执行策略：

1. **join 方式**：`ads_dm_clip_artifact` 经 `deleted=0` + metadata 过滤后的行数
   决定策略——行数小走 broadcast join（默认，代价低）；行数大走 shuffle join，
   两表分桶键（`clip_no` / `clip_id`）哈希不一致时产生 shuffle 开销
2. **colocate join（可选优化）**：若压测不达标，规划两表同 colocate group
   （同分桶键语义、同桶数），join 本地化免 shuffle。此项涉及基表重建，
   不作为第一期要求，作为压测不过时的预案
3. **压测场景**（数仓交付前 + 应用侧联调各跑一轮）：
   - 最重单表：6 个月窗口、无 metadata 过滤、GROUP BY tag_code（SQL-A1 模式 1）
   - 最重 join：6 个月窗口 + join 全量 clip 表（仅 deleted=0，无其他条件）
   - 目标：P95 < 5s（应用侧 dist-tag 熔断超时 10s，见 application.yml per-source 配置）

---

## 5. 数据口径

### 5.1 时间与关联

- `collect_time` = `ads_dm_clip_artifact.start_time`（§3.1）
- join 键：`v_tag_code_stat_clip_di.clip_id` 实际存的是 **clip_no**（历史命名问题），
  与 `ads_dm_clip_artifact.clip_no` 等值关联
- 应用侧 SQL 的时间条件放在标签表侧（触发新分区裁剪）；只要等值语义成立，
  clip 表侧无需重复加 `start_time` 范围条件

### 5.2 行语义与去重

- 该表为 di 追加语义时，同 `(clip_id, tag_code, tag_value)` 可能多行；
  应用侧统计 SQL 使用 `COUNT(DISTINCT clip_id)` + `MAX(tag_name)`，天然折叠，
  **数仓无需（也不应）在写入侧去重**
- 需数仓书面确认当前写入模式：每日追加当日打标行，还是快照式重刷。
  若借本次改造改为重刷，须明确 clip 标签被修正/删除时旧行的清理策略，
  否则统计含脏数据

### 5.3 metadata 过滤维度（应用侧 join 后过滤，数仓无需承载）

应用侧直查护栏（`canDirectQuery`）只放行以下条件，全部落在
`ads_dm_clip_artifact` 现有列上，**数仓对该表零改动**：

| 应用侧条件键 | ads_dm_clip_artifact 列 | 匹配方式 |
|---|---|---|
| collectTimeStart / End | （由标签表 collect_time 承载） | 范围 |
| vehicleIds | vehicle_id | IN |
| sourceTypes（pingcodes 并入） | source_type | IN |
| qualityStatus | quality_status | 等值 |
| standardizationStatus | process_status | 等值 |
| lifecycleStatus | lifecycle_status | 等值 |
| sourceRefIds（与 pingcodes 并集） | source_ref_id | IN |
| cutSourceType | cut_source_type | 等值 |
| cutSourceIds | cut_source_id | IN |

不可直查字段（clipNo 模糊、artifactTypes、labelingStatus、taskType/taskTypeList、
datasetStatus）应用侧已自动回退旧路径。

### 5.4 存量消费方兼容（改造红线）

`v_tag_code_stat_clip_di` 不只服务分布统计，以下存量查询依赖其现有语义，
加列/分区改造**不得改变存量列语义、不得裁剪历史行、不得更改 clip_id 内容**：

| 消费方 | 查询 | 依赖语义 |
|---|---|---|
| `TagStatMapper.selectTagsByClipNos` | 详情页标签路径 | `WHERE clip_id IN (...)` GROUP BY 去重 + MAX(tag_name) |
| Tagger 链路 clip 标签查询 | 打标准入/状态 | 同上表同口径 |
| `TagStatMapper.tagSearchStats`（旧路径） | 分布统计交集下推 | `WHERE clip_id IN (...)` + COUNT(DISTINCT clip_id) |

验收方式：改造前后对上述查询各执行一轮，结果集完全一致（§7.1 第 3 条）。

---

## 6. 应用侧查询契约（数仓按此评估与压测）

表就绪后应用侧将执行以下 SQL（单窗口单条，无分批；`:start` / `:end` 为物化后的
窗口边界，示例取近 6 个月）。

### SQL-A1：无 metadataFilter，单表

```sql
-- 模式 1：全标签分布（bucketSpec.tagCategory 为空）
SELECT tag_code AS tagCode, MAX(tag_name) AS tagName,
       NULL AS tagValue, COUNT(DISTINCT clip_id) AS clipCount
FROM dws.v_tag_code_stat_clip_di
WHERE collect_time >= CAST('2026-04-22T00:00:00' AS timestamptz)
  AND collect_time <= CAST('2026-10-22T23:59:59' AS timestamptz)
GROUP BY tag_code
ORDER BY clipCount DESC
LIMIT 50;

-- 模式 2：指定类别按标签值分布（tagCategory 非空）
SELECT tag_code AS tagCode, MAX(tag_name) AS tagName,
       tag_value AS tagValue, COUNT(DISTINCT clip_id) AS clipCount
FROM dws.v_tag_code_stat_clip_di
WHERE collect_time >= CAST('2026-04-22T00:00:00' AS timestamptz)
  AND collect_time <= CAST('2026-10-22T23:59:59' AS timestamptz)
  AND tag_code = 'cate_ego_basic_status'
GROUP BY tag_code, tag_value
ORDER BY clipCount DESC
LIMIT 50;
```

### SQL-A2：带 metadataFilter，join `ads_dm_clip_artifact`

时间条件放 t 侧（分区裁剪），`deleted = 0` 与 metadata 条件放 c 侧，
与旧路径"预过滤 SQL（deleted=0 + 条件）∩ 标签表"口径完全一致：

```sql
SELECT t.tag_code AS tagCode, MAX(t.tag_name) AS tagName,
       t.tag_value AS tagValue, COUNT(DISTINCT t.clip_id) AS clipCount
FROM dws.v_tag_code_stat_clip_di t
JOIN ads.ads_dm_clip_artifact c ON c.clip_no = t.clip_id
WHERE t.collect_time >= CAST('2026-04-22T00:00:00' AS timestamptz)
  AND t.collect_time <= CAST('2026-10-22T23:59:59' AS timestamptz)
  AND t.tag_code = 'cate_ego_basic_status'      -- 仅模式 2
  -- ↓ 按 metadataFilter 动态拼接（与 buildDirectConditions 键一一对应）
  AND c.deleted = 0                              -- 恒定，必带
  AND c.vehicle_id IN ('V001', 'V002')           -- vehicleIds
  AND c.source_type IN ('PINGCODE')              -- sourceTypes
  AND c.quality_status = 'PASS'                  -- qualityStatus
  AND c.process_status = 'STANDARDIZED'          -- standardizationStatus
  AND c.lifecycle_status = 'ACTIVE'              -- lifecycleStatus
  AND c.source_ref_id IN ('PC-1001')             -- sourceRefIds
  AND c.cut_source_type = 'xxx'                  -- cutSourceType
  AND c.cut_source_id IN ('cut-1')               -- cutSourceIds
GROUP BY t.tag_code, t.tag_value
ORDER BY clipCount DESC
LIMIT 50;
```

### SQL-B：占比分母（与桶查询分开执行）

分母 = 窗口内满足 metadata 条件的**全部 clip**（含无标签 clip，INNER JOIN 的桶和
会漏掉它们），口径与旧路径"交集 clipIds.size()"一致。查现有表，数仓零改动：

```sql
SELECT COUNT(DISTINCT clip_no)
FROM ads.ads_dm_clip_artifact
WHERE deleted = 0
  AND start_time >= CAST('2026-04-22T00:00:00' AS timestamptz)
  AND start_time <= CAST('2026-10-22T23:59:59' AS timestamptz)
  -- ...与 SQL-A2 完全相同的 c 侧 metadata 条件
;
```

### 契约要点

1. **LIMIT 回归 SQL 端**：快路径单条 SQL 无分批，`ORDER BY clipCount DESC LIMIT
   maxBuckets`（默认 50）直接在 SQL 完成，应用侧不再做 top-N 聚合；
   占比 = clipCount / SQL-B 分母，应用侧 `formatPercentage` 格式化
2. **FRAME 范围标签**：clip 级表天然不含 FRAME 标签，与旧路径"FRAME 分组键 →
   空桶"口径一致，无需处理
3. **tag_value NULL/空串**：原样保留上游语义，应用侧聚合 key 已做空值兜底

---

## 7. 一致性验收与上线清单

### 7.1 对数验证（上线前必做）

抽样 N 组（窗口 × metadata 条件组合），同一请求分别走旧路径（intersectClipIds +
分批 tagSearchStats）与新路径（SQL-A + SQL-B），验收标准：

1. 每个桶 `(tagCode, tagValue, clipCount)` **完全一致**（COUNT DISTINCT 精确值，
   不允许近似）
2. SQL-B 分母与旧路径交集 clipIds.size() 一致
3. §5.4 存量消费方查询在改造前后结果集完全一致
4. `EXPLAIN` 证明时间过滤触发分区裁剪（§4.1 交付物）
5. §4.2 两个最重场景压测 P95 < 5s

已知可容忍差异（记录进验收报告）：
- 若 `collect_time` 落日期粒度：边界日 clip 的纳入与旧路径（时间戳过滤）存在
  当日差异，按日对齐后比较
- 旧路径受 `distribution.max-clip-ids` 截断的超大结果集场景，新路径无截断，
  结果更完整（收益，非缺陷）

### 7.2 上线清单

- [ ] 数仓确认 `v_tag_code_stat_clip_di` 对象类型（视图/基表）及定义（§4.1）
- [ ] `collect_time` 列语义书面确认：严格等于 `start_time`，或声明日期粒度（§3.1）
- [ ] 分区改造完成，EXPLAIN 分区裁剪验证通过（§3.2 / §4.1）
- [ ] 历史回补 ≥ 7 个月，分区完整性核对（§3.3）
- [ ] 写入模式（追加/重刷）与脏数据清理策略书面确认（§5.2）
- [ ] 存量消费方回归：selectTagsByClipNos / tagSearchStats 改造前后一致（§5.4）
- [ ] 压测：SQL-A1 最重单表 + SQL-A2 最重 join，P95 < 5s（§4.2）
- [ ] §7.1 对数验证报告（≥ 3 个窗口 × ≥ 5 组条件）
- [ ] 应用侧联调：`TagStatMapper` 新增快路径接口（SQL-A1/A2 动态拼接）+
      `tagDistributionFromWarehouse` 实现（就绪探测：查询异常/结果全空 →
      return null → 回退旧路径）
- [ ] 与前端校准固定窗口天数口径（`resolveFixedWindow` 容差：30d→29~31、
      3m→89~92、6m→181~184；前端按自然月生成 start/end 时需复核落在容差区间）

---

## 8. 边界与已知问题

1. **跨库 join 说明**：`dws` 与 `ads` 是同一 SelectDB 实例内的两个 database
   （仅生产分库，其余环境同库），join 走单条连接由 Doris 优化器本地处理，
   无联邦查询/外部 catalog 问题；账号权限现状已覆盖两表
2. **就绪探测的盲区**：部分分区缺失（回补不完整）不会触发应用侧回退，
   表现为统计偏小——依赖 §3.3 回补验收兜底，上线后如怀疑数据缺口，
   可比对 SQL-B 分母与桶覆盖 clip 数的合理性
3. **单分布公有端点**（`/distribution/tag` 单独调用）仍走旧交集路径，
   本方案仅服务 `allDistributions` 直查快路径；后续如需单端点接入由应用侧另行改造
4. **join 性能预案**：broadcast/shuffle join 压测不达标时，升级路径依次为
   ① colocate group（§4.2）→ ② v1 打平表方案（git 历史可溯）；
   应用侧 SQL 契约不变，仅数仓侧对象切换
