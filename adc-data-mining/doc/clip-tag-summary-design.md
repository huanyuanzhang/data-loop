# Clip 标签汇总（标签 × 首尾帧）设计文档

> 适用范围：新接口 `GET /clips/tagSummary/byNo`，单 clip 的全部标签汇总展示。
> 与既有 `TagFrameRangeService`（`/clips/query` 的**查询条件**命中首尾帧补查）是两条独立链路，互不影响。

## 1. 需求

把一个 clip 拥有的全部标签汇总成列表，每行展示：标签所属目录（完整父子路径）、标签名称、标签值、来源、首帧时间、尾帧时间、首帧编号、尾帧编号。

| # | 需求 | 落地口径 |
|---|---|---|
| 1 | 按标签 code、value、来源分组 | 分组键 `(tag_code, g_value, result_source)` |
| 2 | 数值型不展示值，分组退化为 code + 来源 | `value_type ∈ (NUMBER, BOOL, JSON)` 时 `g_value = NULL` |
| 3 | 对齐帧列表需重排 + 编号 | `dm_clip_frame.frame_ids` 排序去重，帧号从 **1** 开始 |
| 4 | clip 级直接取首尾帧，多组首尾帧相交则合并 | 重叠**或帧相邻**即合并，取最小首帧 / 最大尾帧 |
| 5 | 帧级按对齐帧列表判连续性，断点处切段 | U-排名 islands（SQL）+ 空洞切分（Java），见 §5 |
| 6 | 非数值型按 tag_code 搜数据，排序后按 clip/frame 级处理 | 一次扫描同时产出两级，见 §4 |
| 7 | 首尾帧要对应到帧编号 | 二分查找映射，(ts, no) 成对返回 |
| 8 | 以数仓分组统计表为基础数据 | `v_tag_code_stat_clip_di` 为分组清单的**唯一权威** |
| 9 | 标注标签组在 clip 级 / 帧级出现 | group 上 `level: CLIP / FRAME`（同一分组两层数据拆成两个 group；无明细段时 null） |

## 2. 名词与口径

| 名词 | 定义 |
|---|---|
| **A** | 对齐帧全集：`dm_clip_frame.frame_ids` 解析 → 升序去重的 `long[]`，`frameNo = 下标 + 1`，`N = A.length` |
| **U** | 该 clip 在标签明细中出现过的帧全集（`entity_type='FRAME'` 的 `start_time` 去重），`U ⊆ A` |
| **空洞** | `A \ U`：完全没有任何标签的对齐帧。**clip 级属性，与分组无关** |
| **分组** | `(tag_code, g_value, result_source)`。层级**不进分组键**（跨层要合并） |
| **段** | 一个分组在时间轴上的一个连续区间，来源层级由所在 group 的 `level` 标注 |
| **clipNo** | 全链路唯一标识。分组统计表 `clip_id`、PG 明细表 `entity_id`、`dm_clip_frame.clip_no` 装的都是 `clip_no`（历史命名问题），不需要任何 ID 转换 |

## 3. 数据源

| 用途 | 对象 | 库 | 关键字段 |
|---|---|---|---|
| 对齐帧全集 | `dm_clip_frame` | PG | `clip_no`、`frame_ids`(jsonb 数组，元素是纳秒 ts 字符串)、`deleted` |
| 分组清单（权威） | `v_tag_code_stat_clip_di` | SelectDB `${dbs.dws}` | `clip_id`、`tag_code`、`tag_name`、`value_type`、`tag_value`、`result_source` |
| 标签明细 | `infra_tag_result` | PG（**2026-10-29 由数仓 `dwd_tag_result_di` 切换**，回切路径见 §12） | `entity_type`、`entity_id`、`tag_code`、`tag_value`、`result_source`、`start_time`、`end_time`（Long 时间戳，**单位由写入方决定**：数采人工链路 `DC_HISTORY_MANUAL` 写毫秒，打标引擎链路写纳秒；Java 侧按量级归一化为纳秒，见 §5.4）、`deleted` |

选型说明：

- `infra_tag_result` 是行模型（列形态见 `TagResultDO`）：`entity_type / entity_id / tag_code / tag_value / result_source / start_time / end_time` 均为独立列，按 `entity_id` 点查即可枚举一个 clip 的全部标签，无需 map 列 explode。
- 本链路只消费 `entity_type IN ('CLIP', 'FRAME')` 两类实体行；`entity_id` 装的就是 `clip_no`（`FRAME` 行同样）。
- 明细 SQL 是 CTE + UNION ALL 多段语句，必须 `@InterceptorIgnore(tenantLine = "true")` 跳过租户改写：`TenantLineInnerInterceptor` 会向所有 FROM 项（含 `d/uf/seg` 等 CTE 引用）追加 `tenant_id` 条件，运行期报列不存在；跳过租户过滤的安全性由上游「租户内校验 clip 存在」保证（§8）。
- PG 方言两处（自 SelectDB 迁来，勿改回）：列别名双引号保形；空列 `CAST(NULL AS TEXT)`——PG 无 `STRING` 类型，运行期报 `type "string" does not exist`。

## 4. 整体链路

```
① PG        dm_clip_frame by clipNo          → A（排序去重）、N
② SelectDB  v_tag_code_stat_clip_di by clipNo → 分组清单（决定展示哪些行 + 行序）
③ PG        infra_tag_result by clipNo        → 帧级 U-段 + clip 级区间 + U 全集（一次扫描；ts 单位由写入方决定，Java 侧按量级归一化为纳秒）
④ Java      空洞切段 → 帧号映射 → 跨层合并 → 按②的序拼装
```

- ①②③ 顺序依赖：②产出的 valueless tagCode 清单要下推给③；①与②③之间无依赖，可并行但收益有限，先做串行。
- ②③都包在 `QueryExecutor.executeGuarded("clip-tag-summary", …)` 内，熔断/超时失败**不做任何查库降级**（既有约束），直接返回错误。③ 明细源已切 PG，守卫有意保留（超时/熔断保护 + 统一错误码）。
- ①走 PG，不包熔断（与既有 PG 读取一致）。

### 4.1 以统计表为准的两个推论

- 统计表有、明细无段 → 该分组**仍然展示**，`segments` 为空数组。
- 明细有、统计表无（统计表 T+1 延迟时常见）→ **丢弃**该段并打 WARN 日志，不进响应。
- 因此本接口的数据新鲜度跟随统计表（T+1），当天新打的标签不会出现。这是刻意选择（需求 8），不是缺陷。

## 5. 核心算法

### 5.1 帧级：为什么"U-段 + 空洞切分"是精确的

SQL 里把每个分组的命中帧按 **U 中的排名**（而不是组内排名）做 gaps-and-islands。关键性质：

> 在同一个 U-段内部，相邻两个命中帧之间**不可能夹着任何 U 中的帧**——只要夹了，U-排名就不连续，SQL 已经把段切开了。

所以 U-段内部缺的帧**一定全部是空洞（`A \ U`）**。而空洞是 clip 级属性、所有分组共用，Java 拿到一次就能对所有分组精确切段，**不需要任何按分组的回查**。

```
A  : 1  2  3  4  5  6  7  8  9        (帧号)
U  : 1  2  3  -  5  6  -  8  9        (4、7 是空洞)
g  : 1  2  3  -  5  -  -  8  9        (分组 g 的命中帧；6 在 U 中但不属于 g)
     └─ U-段 [1,3] ─┘  └ U段[5,5] ┘   └ U-段 [8,9] ┘
      ↑ 6 属于 U 不属于 g → SQL 已切开
U-段 [1,3] 内有空洞 4？不在 (1,3) 内 → 不切，最终段 [1,3]
U-段 [8,9] 内无空洞 → 最终段 [8,9]
若 g 为 1,2,3,5：U-段 = [1,5]（因为 U 里 3 和 5 相邻），段内含空洞 4 → 切成 [1,3] 和 [5,5] ✅
```

自检哨兵：SQL 回传的命中帧数 `hit_frames` 应恒等于 `(尾帧号 - 首帧号 + 1) - 段内空洞数`。不等说明数据或算法有问题，打 WARN（不影响响应）。

### 5.2 clip 级：帧号向外取

| 情况 | 首帧号 | 尾帧号 |
|---|---|---|
| 正常 | 最后一个 `ts ≤ start_time` 的帧 | 第一个 `ts ≥ end_time` 的帧 |
| `start_time < A[0]` | 1 | — |
| `end_time > A[N-1]` | — | N |
| `start_time` 为 null | 1 | — |
| `end_time` 为 null | — | N |
| 两者皆 null | 1 | N |

**首尾帧时间统一返回对齐帧的 ts，而不是原始 `start_time`/`end_time`**，保证 `(ts, no)` 永远成对一致。

### 5.3 层级拆分（取消跨层合并）

段先按层级分桶（`(tag_code, g_value, result_source, level)`），同一层级内按首帧号升序扫描：

```
合并条件（按帧号）：next.firstNo <= cur.lastNo + 1      // 重叠或帧相邻（仅同层）
合并结果：firstNo = min, lastNo = max
```

跨层不再合并：同一分组的 clip 级段与 frame 级段即使时间轴重叠也各保持一行，最终按 `level`
拆成两个 group（CLIP 在前、FRAME 在后）。历史「跨层合并」逻辑保留在
`ClipTagSummaryServiceImpl#mergeSegmentsCrossLevel`，默认路径不再调用，需要回到旧口径时直接调用该方法。

### 5.4 伪代码

```java
long[] A = parseSortedDistinct(clipFrame.getFrameIds());        // ①
List<TagGroupRow> groups = tagStatRepository.selectTagGroupsByClipNo(clipNo);  // ②
Set<String> valueless = groups.stream()
        .filter(g -> VALUELESS_TYPES.contains(g.getValueType()))  // NUMBER/BOOL/JSON
        .map(TagGroupRow::getTagCode).collect(toSet());
List<SegmentRow> rows = tagSegmentRepository.selectTagSegments(clipNo, valueless);  // ③

// ③ 行 ts 单位归一化：infra_tag_result 的写入方无全局单位约定（数采人工链路写毫秒，打标引擎写纳秒），
// 按量级识别：ts < 1e15 视为毫秒 ×1e6（纳秒纪元自 1970-01-12 起 > 1e15，互不误判）
normalizeTimestampsToNanos(rows);

// ④-1 拆解 ③ 的三类行
long[] U        = rows.filter(lvl == UNIVERSE).map(firstTs).sorted();
int[]  holeNos  = frameNosOf(diff(A, U));                        // 空洞帧号，升序
// ④-2 帧级段按空洞切分
for (SegmentRow r : rows.filter(lvl == FRAME)) {
    int p = frameNoOf(A, r.firstTs), q = frameNoOf(A, r.lastTs); // 精确匹配，失败丢段 + WARN
    for (int[] sub : splitAtHoles(p, q, holeNos)) emit(r.key(), FRAME, sub);
    checkSentinel(r.hitFrames, p, q, holeNos);                   // 5.1 哨兵
}
// ④-3 clip 级区间向外取帧号
for (SegmentRow r : rows.filter(lvl == CLIP)) {
    emit(r.key(), CLIP, outwardFrameNos(A, r.firstTs, r.lastTs));
}
// ④-4 分组内同层合并 + 排序 + 截断，再按 ② 的顺序按 level 拆组输出
```

复杂度：段数 × log N 的二分 + 一次线性合并，全部在小数据上。

## 6. SQL

### 6.1 ② 分组清单

**新增** `TagStatMapper.selectTagGroupsByClipNo`。**不要改** 既有 `selectTagsByClipNos`——它在分布统计链路上（`ClipDetailFetcher`），改了会波及 `/clips/query` 的 `tagDetails`。

```sql
SELECT tag_code      AS tagCode,
       MAX(tag_name) AS tagName,
       MAX(value_type) AS valueType,
       tag_value     AS tagValue,
       result_source AS resultSource
FROM ${dbs.dws}.v_tag_code_stat_clip_di
WHERE clip_id = #{clipNo}
GROUP BY tag_code, tag_value, result_source
ORDER BY tag_code, tag_value, result_source   -- 稳定行序，缺了前端会抖
```

`value_type` 用 `MAX()` 收敛：同一 tag_code 理论上只有一种类型，取聚合值可防脏数据导致的行翻倍。

### 6.2 ③ 帧段 + clip 级区间 + U 全集（一次扫描）

```sql
WITH d AS (
    SELECT entity_type, tag_code, result_source, start_time, end_time,
           -- 值抹除以 ② 的 value_type 为准；valueless 为空时退化为 tag_value
           CASE WHEN tag_code IN (<valuelessTagCodes>) THEN NULL ELSE tag_value END AS g_value
    FROM infra_tag_result
    WHERE entity_type IN ('CLIP', 'FRAME')             -- 只消费 clip 级与帧级两类实体行
      AND entity_id = #{clipNo} AND deleted = 0
),
uf AS (SELECT DISTINCT start_time AS frame_ts FROM d WHERE entity_type = 'FRAME'),
un AS (SELECT frame_ts, ROW_NUMBER() OVER (ORDER BY frame_ts) AS u_no FROM uf),
-- ⚠️ DISTINCT 必须有：同一帧同一标签会在多个 target_id 行上重复出现，
--    不去重会让下面的 ROW_NUMBER 整体偏移、段被切碎
gf AS (SELECT DISTINCT tag_code, g_value, result_source, start_time AS frame_ts
       FROM d WHERE entity_type = 'FRAME'),
seg AS (
    SELECT gf.tag_code, gf.g_value, gf.result_source, gf.frame_ts,
           un.u_no - ROW_NUMBER() OVER (PARTITION BY gf.tag_code, gf.g_value, gf.result_source
                                        ORDER BY gf.frame_ts) AS island
    FROM gf JOIN un ON un.frame_ts = gf.frame_ts
)
SELECT 'FRAME' AS lvl, tag_code AS "tagCode", g_value AS "gValue", result_source AS "resultSource",
       MIN(frame_ts) AS "firstTs", MAX(frame_ts) AS "lastTs", COUNT(*) AS "hitFrames"
FROM seg
GROUP BY tag_code, g_value, result_source, island
UNION ALL
-- clip 级原样回传（DISTINCT 去 target 重复），区间合并在 Java 做
SELECT DISTINCT 'CLIP' AS lvl, tag_code AS "tagCode", g_value AS "gValue", result_source AS "resultSource",
       start_time AS "firstTs", end_time AS "lastTs", CAST(NULL AS BIGINT) AS "hitFrames"
FROM d WHERE entity_type = 'CLIP'
UNION ALL
-- U 全集搭车回传，省掉一次独立查询和一次重复扫描
SELECT 'UNIVERSE' AS lvl, CAST(NULL AS TEXT) AS "tagCode", CAST(NULL AS TEXT) AS "gValue",
       CAST(NULL AS TEXT) AS "resultSource", frame_ts AS "firstTs", frame_ts AS "lastTs",
       CAST(NULL AS BIGINT) AS "hitFrames"
FROM uf
```

实现注意：

1. `<valuelessTagCodes>` 用 `<foreach>` 绑定参数（`#{}`，绝不拼接），空集合时整个 `CASE` 退化为 `tag_value`（用 `<choose>` 包）。
2. `island` 公式依赖 `u_no`（U 中排名）与组内 `ROW_NUMBER` 的差值在连续段内恒定，两者的 `ORDER BY` 必须都是 `frame_ts` 升序。
3. `g_value` 为 NULL 时，窗口 `PARTITION BY` 与 `GROUP BY` 都把 NULL 归为同一组，符合预期。
4. 语句标注 `@InterceptorIgnore(tenantLine = "true")`（原因见 §3）；列别名双引号保形、空列 `CAST(NULL AS TEXT)`（PG 无 `STRING` 类型，切库时踩过：残留 `STRING` 运行期报 `type "string" does not exist`）。**Mapper 契约测试只解析 XML 不执行 SQL，测不出类型名/方言错误**，跨库迁移必须以人工在目标库跑通为准绳。

## 7. 响应结构

```json
{
  "clipNo": "…",
  "frameCount": 6013,
  "truncated": false,
  "groups": [
    {
      "tagCode": "tag_ego_speed",
      "tagName": "自车速度",
      "tagPath": "cate_ego.cate_ego_basic_status.tag_ego_speed",
      "categoryNamePath": "自车.自车状态",
      "valueType": "NUMBER",
      "tagValue": null,
      "resultSource": "RULE",
      "level": "FRAME",
      "segments": [
        {
          "firstFrameTs": "1789450034487306000",
          "lastFrameTs": "1789450094187306000",
          "firstFrameNo": 12,
          "lastFrameNo": 611
        }
      ]
    }
  ]
}
```

- 纳秒 ts 一律 `String`（沿用既有避免 JS 精度丢失的约定，参考 `TagFrameRangeRespVO`）。
- 目录路径两个字段都给：`tagPath`（编码路径）+ `categoryNamePath`（名称路径），与 `ClipRespVO.TagInfoVO` 口径一致。
- `tagValue` 在数值型（NUMBER/BOOL/JSON）时为 `null`，前端按 `valueType` 决定是否展示值列。
- 排序：分组间 `tagCode` 字典序，同 tagCode 内 `tagValue`、`resultSource` 次级；同一分组按 level 拆分时 CLIP 在前、FRAME 在后；分组内段按 `firstFrameNo` 升序。
- `level`：CLIP（clip 级）/ FRAME（帧级）；统计表有分组但明细无段时为 `null`。
- 截断：每分组 **300** 段、单 clip 总计 **5000** 段，超限按 `firstFrameNo` 升序保留前 N 并置 `truncated=true`（显式标注，不静默丢）。

## 8. 代码落点

| 层 | 文件 | 动作 |
|---|---|---|
| DO | `dal/dataobject/ClipFrameDO.java` | 新增，Lombok `@Data`（不用 record），字段对齐 `dm_clip_frame` |
| Mapper | `dal/mapper/ClipFrameMapper.java` + `resources/mapper/pg/ClipFrameMapper.xml` | `selectByClipNo`；只查 `clip_no, frame_ids`，别名避开 JSqlParser 保留字（`start`/`end` 之类） |
| Repository | `repository/ClipFrameRepository.java` | 委托方法沿用 Mapper 原名；租户条件由既有 `TenantLineInnerInterceptor` 自动追加，**不要手写 `tenant_id`** |
| Mapper | `dal/mapper/selectdb/TagStatMapper.java` + XML | 新增 `selectTagGroupsByClipNo`（§6.1），**不动** `selectTagsByClipNos` |
| Mapper | `dal/mapper/tag/TagSegmentMapper.java` + `resources/mapper/pg/TagSegmentMapper.xml` | 新增 `selectTagSegments`（§6.2），标注 `@InterceptorIgnore(tenantLine="true")`；行 DTO 用 Lombok class（`record` 在部分列查询下会抛 `ExecutorException`） |
| DTO | `dal/mapper/tag/dto/TagSegmentRow.java` | FRAME / CLIP / UNIVERSE 三类行共用一组列，Lombok `@Data` |
| Repository | `repository/tag/TagSegmentRepository.java` | 新增封装 |
| Service | `service/ClipTagSummaryService.java` + `service/impl/ClipTagSummaryServiceImpl.java` | 编排 ①②③ + §5 算法 |
| Service | `service/support/TagCategoryPathResolver.java` | 从 `ClipDetailFetcher.buildTagDetailMap`（L208）抽出目录路径拼装，两边共用，避免复制一份 |
| VO | `controller/vo/clip/ClipTagSummaryRespVO.java` | 嵌套 `TagGroupVO`（含 `level`）/ `TagSegmentVO`（无 `levels`），`@Schema` 注解齐全 |
| Controller | `controller/admin/ClipDetailController.java` | 加 `@GetMapping("/tagSummary/byNo")`，返回 `CommonResult`（统一响应模式） |
| 配置 | `config/SelectDbSchemaProperties.java` + `config/SelectDBConfiguration.java` | 新增 `dwd` 字段与 `variables.setProperty("dbs.dwd", dwd)`（**2026-10-29 起明细切 PG，本链路不再消费 `${dbs.dwd}`**，占位符机制保留备用，回切时复用，见 §12） |
| 配置 | `resources/application.yml` | `per-source` 新增 `clip-tag-summary: { timeout-ms: 10000, failure-threshold: 5, cooldown-ms: 30000, half-open-max-attempts: 1 }` |

错误码复用既有 `QueryEngineErrorCodeEnum`：`SOURCE_CIRCUIT_OPEN` / `SOURCE_TIMEOUT` / `SOURCE_UNAVAILABLE`，不新增。

## 9. 边界与错误处理

| 场景 | 行为 |
|---|---|
| clip 不存在 | 抛 `ServiceException`（与 `ClipDetailService.getDetail` 一致，框架转 `CommonResult.error`） |
| `dm_clip_frame` 缺行 / `frame_ids` 为空 | `frameCount=0`、`groups` 为空，日志 WARN，不抛错 |
| 熔断打开 / 超时 / 查询异常 | 返回错误码，**不做任何查库降级**，不返回半成品数据 |
| 帧级段的边界 ts 不在 A 中 | 丢弃该段 + WARN（防御分支；`dm_clip_frame` 覆盖更新后老标签 ts 可能漂移） |
| 明细有段但统计表无对应分组 | 丢弃 + WARN（统计表为权威） |
| 统计表有分组但明细无段 | 分组照常展示，`level: null`、`segments: []` |
| clip 级 `start_time`/`end_time` 为 null | 按整段 clip 处理（帧 1..N），见 §5.2 |
| `infra_tag_result` 的 ts 单位为毫秒（写入方单位异构） | 按量级归一化为纳秒（`ts < 1e15` 视为毫秒 ×1e6），FRAME/CLIP/UNIVERSE 三类行一并处理 |
| 单帧段（`p == q`） | 正常输出，首尾帧相同 |
| 段数超限 | 截断 + `truncated=true` |

## 10. 测试清单

**算法单测**（不依赖 DB，是本需求的主战场）

| 用例 | 断言 |
|---|---|
| 无空洞的连续帧 | 单段，首尾帧号正确 |
| 段内含空洞（`A\U` 在区间内） | 切成多段，与期望边界逐一匹配 |
| 空洞恰好落在段边界外 | 不切段 |
| U 中有其他标签的帧夹在中间 | SQL 层已切（构造两条 U-段输入验证不再合并） |
| 多 target 重复帧 | 去重后帧号不偏移（针对 §6.2 的 DISTINCT） |
| clip 级 start/end 不落在对齐帧上 | 向外取，首尾帧 ts 返回对齐帧的 ts |
| clip 级 start/end 为 null | 退化为 [1, N] |
| 跨层重叠 | 拆成两个 group（CLIP / FRAME）各一段，不再合并 |
| 跨层帧相邻（号差 1） | 拆成两个 group，不再合并 |
| 跨层相隔一个帧 | 拆成两个 group，各一段 |
| 数值型（NUMBER/BOOL/JSON） | `tagValue` 为 null，同 code 不同值的行合并为一组 |
| 段数超限 | 截断且 `truncated=true` |
| 哨兵不一致 | 打 WARN 但响应正常 |
| 毫秒写入方的 CLIP 级段（数采人工链路） | 量级归一化后首尾帧号正确映射（线上 clip_E2507_2808 现象回归） |
| 毫秒写入方的 FRAME 级段与 UNIVERSE 行 | 精确匹配不丢段、空洞计算不误判 |

**Mapper 契约测试**：列数/列名与 DTO 字段对齐（`record` 在部分列查询下会抛 `ExecutorException`，用 Lombok class 并锁定映射）；另钉住 PG 方言与租户逃生门——别名双引号、`CAST(NULL AS TEXT)`（禁止残留 `STRING`）、`@InterceptorIgnore(tenantLine)` 反射断言。

**接口契约测试**：响应字段齐全性、ts 为 String、熔断失败时不返回数据。

**人工对账**：取一个真实 clipNo，分别跑 §6.1 和 §6.2 的 SQL（② 在 SelectDB 跑，③ 在 PG 跑），核对分组数与段的首尾帧是否与前端展示一致。

## 11. 性能与风险

| 项 | 评估 |
|---|---|
| 查询次数 | 2 次 PG（①③）+ 1 次 SelectDB（②），全部 clip 级点查 |
| 出库数据量 | ②分组数（几十~几百行）+ ③段数（同量级）+ U（按 10Hz，10 分钟 clip 约 6000 行单列） |
| 最大风险 | `infra_tag_result` 按实体持续写入，`entity_type + entity_id` 点查性能取决于其索引设计（表 DDL 不在本仓库） |
| 单位异构 | `infra_tag_result` 的 `start_time`/`end_time` 单位由写入方自定（数采人工链路毫秒、打标引擎纳秒），Java 侧按量级归一化（§5.4）；**FRAME 级行的实际单位尚未实测确认**，现有归一化对毫秒/纳秒均兼容，若发现微秒写入方（~1.8e15）需另加分支 |
| 缓解 | 熔断 10s 超时兜底；**上线前确认 `infra_tag_result` 的 `(entity_type, entity_id)` 索引覆盖** |
| 未做的优化 | 结果缓存（同一 clip 反复打开详情页）。先观察实际 QPS 与耗时再决定 |

## 12. 待跟进（数仓侧）

- [ ] `infra_tag_result` 的 `(entity_type, entity_id)` 索引覆盖情况（§11）
- [ ] `v_tag_code_stat_clip_di` 的刷新时效（确认是否 T+1，影响 §4.1 的新鲜度说明）
- [ ] `infra_tag_result` FRAME 级行的 `start_time` 单位实测（找一个带帧级标签的 clip 验证，确认现有归一化兼容）
- [ ] 数仓明细链路回切条件：若数仓 `dwd_tag_result_di` 就绪需要切回，恢复 selectdb 四件套（`dal/mapper/selectdb` / `dal/mapper/selectdb/dto` / `repository/selectdb` / `mapper/selectdb`），§6.2 SQL 换回数仓写法（`${dbs.dwd}.dwd_tag_result_di` + `clip_id`），并重新验证 SelectDB 对「CTE + 多 `UNION ALL` 分支引用」的支持

## 13. 后续可选优化：帧全集下推

明细切到 PG 后，A（`dm_clip_frame`）与明细（`infra_tag_result`）**同库**，原「跨库无法 join」的前提已消失，下推优化变得直接——用 LATERAL 只展开目标 clip 那一行：

```sql
CROSS JOIN LATERAL jsonb_array_elements_text(dm_clip_frame.frame_ids) AS t(ts)
```

把排序、编号、连续性判定全部下推到一条 SQL，Java 退化为纯组装，并省掉 U 的回传。属于纯优化，不改变对外契约。
