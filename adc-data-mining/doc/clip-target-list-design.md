# Clip 目标物列表（目标物 × 标签 × 首尾帧）设计文档

> 适用范围：新接口 `GET /clips/tagSummary/targets`，单 clip 的全部目标物及其标签汇总展示。
> 与既有 `ClipTagSummaryService`（`/clips/tagSummary/byNo`，标签 × 首尾帧）是两条独立链路；
> 本链路复用其对齐帧、ts 归一化、帧号映射等基础设施，但数据维度不同——**按 target_id 分组**，
> 每个目标物组一行，内含该目标物的所有标签与汇总后的首尾帧。

## 1. 需求

把一个 clip 拥有的全部目标物列出来，每个目标物组展示：目标物 ID、它的全部标签、以及汇总后的首尾帧（首尾帧时间 + 帧编号）。

| # | 需求 | 落地口径 |
|---|---|---|
| 1 | 只要 `target_id` 非空都算目标物 | `WHERE target_id IS NOT NULL`，**不**按目录（如 `cate_participant_*`）过滤，**不**限制 `entity_type` |
| 2 | 一个目标物组一行 | 分组键 `target_id`，组内含该目标物全部标签 |
| 3 | 数值型不展示值 | `value_type ∈ (NUMBER, BOOL, JSON)` 时 `tagValue = NULL`（与汇总接口 valueless 口径一致） |
| 4 | 展示汇总后的首尾帧 | FRAME 级行取 `min/max start_time` 精确映射帧号；无 FRAME 行时用 CLIP 级区间向外取，见 §5 |
| 5 | 标签去重 | 组内标签去重键 `(tag_code, tag_value折叠后, result_source)` |
| 6 | 首尾帧要对应到帧编号 | 二分查找映射，(ts, no) 成对返回，ts 取对齐帧的 ts |
| 7 | 目标物要有名称 | `targetName` 取组内身份（目标物类型）标签的 `tagName` 与 `tagValue` 以「-」拼接（tagName 空时仅 tagValue；清单 `dataclip.query.tag-scope.identity-tag-codes`）；无身份标签或值为空时为 `null` |
| 8 | 目标物组带结果来源 | 同一目标物的标签来源一致，`resultSource` 取组内标签排序后第一条的 `result_source`；无标签时为 `null` |

## 2. 名词与口径

| 名词 | 定义 |
|---|---|
| **A** | 对齐帧全集：`dm_clip_frame.frame_ids` 解析 → 升序去重的 `long[]`，`frameNo = 下标 + 1`，`N = A.length` |
| **目标物** | `infra_tag_result.target_id` 非空的行所归属的对象，`target_id` 即分组键 |
| **目标物组** | 同一 `target_id` 的全部标签行聚合后的一行 |
| **标签条目** | 目标物组内按 `(tag_code, tag_value折叠后, result_source)` 去重后的一条标签 |
| **clipNo** | 全链路唯一标识，`infra_tag_result.entity_id`、`dm_clip_frame.clip_no` 装的都是 `clip_no`（历史命名问题，不需要 ID 转换） |

## 3. 数据源

| 用途 | 对象 | 库 | 关键字段 |
|---|---|---|---|
| 对齐帧全集 | `dm_clip_frame` | PG | `clip_no`、`frame_ids`(jsonb 数组，元素是纳秒 ts 字符串)、`deleted` |
| 目标物标签明细 | `infra_tag_result` | PG | `entity_type`、`entity_id`、`target_id`、`tag_code`、`tag_name`、`value_type`、`tag_value`、`result_source`、`start_time`、`end_time`（Long 时间戳，**单位由写入方决定**：数采人工链路毫秒、打标引擎纳秒，Java 侧按量级归一化为纳秒）、`deleted` |

选型说明：

- 只消费 `target_id IS NOT NULL` 的行，`entity_id` 装的就是 `clip_no`。
- `tag_name` / `value_type` 直接取 `infra_tag_result` 冗余列（写入时已随标签定义落地）；`tag_path` / `category_name_path` 由 `TagCategoryPathResolver` 按 `tag_code` 批量解析。
- 本语句必须 `@InterceptorIgnore(tenantLine = "true")` 跳过租户改写：`infra_tag_result` 无 `tenant_id` 列，
  `TenantLineInnerInterceptor` 会追加 `tenant_id` 条件运行期报列不存在；跳过租户过滤的安全性由上游「租户内校验 clip 存在」保证。
- PG 方言：列别名双引号保形（自 SelectDB 迁来时踩过的坑）。

## 4. 整体链路

```
① PG  dm_clip_frame by clipNo              → A（排序去重）、N
② PG  infra_tag_result by clipNo           → 目标物全部标签行（target_id 非空，一次扫描）
③ Java 分组 + 去重 + 帧号映射 + 目录路径解析 + 拼装
```

- ②包在 `QueryExecutor.executeGuarded("clip-tag-summary", …)` 内，熔断/超时失败**不做任何查库降级**（既有约束），直接返回错误码；①走 PG 不包熔断（与既有 PG 读取一致）。
- ②与既有 `selectTagSegments` 同源但**不复用**：后者用 `DISTINCT` 折叠了 `target_id`，本链路必须保留 `target_id` 作为分组维度，故新增独立查询 `selectTargetRows`。

## 5. 核心算法

### 5.1 ts 单位归一化

`infra_tag_result.start_time / end_time` 无全局单位约定（数采人工链路写毫秒、打标引擎写纳秒），复用
`ClipTagSummaryServiceImpl.toNanos`：`ts < 1e15` 视为毫秒 ×1e6，否则原样（纳秒纪元自 1970-01-12 起即大于 1e15，互不误判）。

### 5.2 首尾帧计算

目标物组的汇总首尾帧取该组所有行的最小首帧 / 最大尾帧：

| 行的 `entity_type` | 首帧号 | 尾帧号 |
|---|---|---|
| `FRAME` | `start_time` 精确匹配 A（`exactFrameNo`），不在 A 中丢弃该行 + WARN | 同左，取 `start_time` 的帧号 |
| `CLIP` | `start_time` 向外取（最后一个 `ts ≤ start_time` 的帧；null 取 1） | `end_time` 向外取（第一个 `ts ≥ end_time` 的帧；null 取 N） |

- `firstFrameNo = min(所有行首帧号)`，`lastFrameNo = max(所有行尾帧号)`。
- 首尾帧 ts 恒返回对齐帧的 ts（`A[firstNo-1]` / `A[lastNo-1]`），保证 (ts, no) 成对一致。
- 仅 CLIP 行且 `start_time/end_time` 均为 null → 退化为整段 clip（帧 1..N）。

### 5.3 标签去重与 level 派生

- 去重键 `(tag_code, tag_value折叠后, result_source)`；`value_type ∈ (NUMBER, BOOL, JSON)` 时 `tag_value` 折叠为 null，同 code 不同值合并为一条。
- `level` 由该标签条目命中行的 `entity_type` 派生：`FRAME` → `FRAME`，`CLIP` → `CLIP`；同一条目两层都命中时取 `FRAME`（帧级信息量更大）。

### 5.4 伪代码

```java
long[] A = parseAlignedFrames(clipFrame.getFrameIds());          // ①
List<TargetRow> rows = tagSegmentRepository.selectTargetRows(clipNo);  // ②（guarded）
normalizeTimestampsToNanos(rows);                                 // 5.1

Map<String, List<TargetRow>> byTarget = rows.stream()
        .collect(groupingBy(TargetRow::getTargetId, LinkedHashMap::new, toList()));

Map<String, TagPath> pathMap = tagCategoryPathResolver.resolve(
        rows.stream().map(TargetRow::getTagCode).toList());       // 批量解析一次

for (entry : byTarget) {
    String targetId = entry.getKey();
    int firstNo = min(entry.getValue().stream().map(this::firstFrameNo).toList());  // 5.2
    int lastNo  = max(entry.getValue().stream().map(this::lastFrameNo).toList());
    List<TagVO> tags = dedupTags(entry.getValue());               // 5.3
    emit(TargetVO{targetId, A[firstNo-1], A[lastNo-1], firstNo, lastNo, tags});
}
```

复杂度：一次扫描 + 组内线性去重 + 目录路径两次批量查询，全部在小数据上。

## 6. SQL

**新增** `TagSegmentMapper.selectTargetRows`（不回传 `hitFrames`/`lvl`，本链路不需要段哨兵）：

```sql
SELECT entity_type   AS "entityType",
       target_id     AS "targetId",
       tag_code      AS "tagCode",
       tag_name      AS "tagName",
       value_type    AS "valueType",
       tag_value     AS "tagValue",
       result_source AS "resultSource",
       start_time    AS "startTime",
       end_time      AS "endTime"
FROM infra_tag_result
WHERE entity_id = #{clipNo}
  AND target_id IS NOT NULL
  AND deleted = 0
ORDER BY target_id, tag_code, result_source
```

实现注意：

1. **不加** `entity_type IN ('CLIP', 'FRAME')`：需求 1 明确「只要 `target_id` 非空都算」；本链路实际只有 CLIP/FRAME 两类带 `target_id`，加过滤反而可能漏掉潜在形态。
2. 语句标注 `@InterceptorIgnore(tenantLine = "true")`；列别名双引号保形。
3. `start_time / end_time` 单位由写入方决定，**勿在本 SQL 乘系数放大**，Java 侧按量级归一化。
4. 行 DTO 用 Lombok class（`record` 在部分列查询下会抛 `ExecutorException`）。

## 7. 响应结构

```json
{
  "clipNo": "E2520_0038",
  "targets": [
    {
      "targetId": "obj_3",
      "resultSource": "AUTOLABEL",
      "targetName": "车辆-小型车",
      "firstFrameTs": "1789450034487306000",
      "lastFrameTs": "1789450094187306000",
      "firstFrameNo": 12,
      "lastFrameNo": 611,
      "tags": [
        {
          "tagCode": "tag_participant_type_vehicle",
          "tagName": "车辆",
          "tagPath": "cate_participant.cate_participant_type.tag_participant_type_vehicle",
          "categoryNamePath": "交通参与者.目标物类型",
          "valueType": "ENUM",
          "tagValue": "小型车",
          "resultSource": "AUTOLABEL",
          "level": "CLIP"
        },
        {
          "tagCode": "tag_participant_attr_speed",
          "tagName": "速度",
          "tagPath": "cate_participant.cate_participant_attr.tag_participant_attr_speed",
          "categoryNamePath": "交通参与者.目标物属性",
          "valueType": "NUMBER",
          "tagValue": null,
          "resultSource": "AUTOLABEL",
          "level": "FRAME"
        }
      ]
    }
  ]
}
```

- **无 `frameCount`**（需求明确不需要）。
- `targetName`：组内标签中命中身份（目标物类型）清单（`dataclip.query.tag-scope.identity-tag-codes`，与宽表查询锚判定共用）的标签，`tagName` 与 `tagValue` 以「-」拼接（tagName 空时仅 tagValue）；多个身份标签取去重标签序（tagCode 字典序）第一个，值被 valueless 折叠为 null 或清单为空时为 `null`。
- `resultSource`：目标物组级别（与 `targetId` 同级），同一目标物的标签来源一致，取组内标签排序后第一条的 `resultSource`；组内无标签时为 `null`。
- 纳秒 ts 一律 `String`（沿用既有避免 JS 精度丢失的约定）。
- 目录路径两个字段都给：`tagPath`（编码路径）+ `categoryNamePath`（名称路径），口径与 `ClipRespVO.TagInfoVO` 一致。
- `tagValue` 在数值型（NUMBER/BOOL/JSON）时为 `null`，前端按 `valueType` 决定是否展示值列。
- 排序：`targets` 按 `targetId` 字典序（SQL `ORDER BY target_id` 的天然序）；组内 `tags` 按去重键 `(tagCode, tagValue, resultSource)` 字典序。

## 8. 代码落点

| 层 | 文件 | 动作 |
|---|---|---|
| Mapper | `dal/mapper/tag/TagSegmentMapper.java` + `resources/mapper/pg/TagSegmentMapper.xml` | 新增 `selectTargetRows`（§6），标注 `@InterceptorIgnore(tenantLine="true")` |
| DTO | `dal/mapper/tag/dto/TargetRow.java` | 新增，Lombok `@Data`（不用 record），字段对齐 §6 列 |
| Repository | `repository/tag/TagSegmentRepository.java` | 新增委托方法，沿用 Mapper 原名，**禁止循环内单条查询** |
| VO | `controller/vo/clip/ClipTargetListRespVO.java` | 嵌套 `TargetVO` / `TagVO`，`@Schema` 注解齐全 |
| Service | `service/ClipTagSummaryService.java` + `service/impl/ClipTagSummaryServiceImpl.java` | 新增 `getTargetList(clipNo)`，复用 `parseAlignedFrames` / `toNanos` / `exactFrameNo` / `outwardFirstFrameNo` / `outwardLastFrameNo` / `ensureSourceSuccess` 等既有私有 helper |
| Controller | `controller/admin/ClipDetailController.java` | 加 `@GetMapping("/tagSummary/targets")`，返回 `CommonResult` |

错误码复用既有 `QueryEngineErrorCodeEnum`：`SOURCE_CIRCUIT_OPEN` / `SOURCE_TIMEOUT` / `SOURCE_UNAVAILABLE`，不新增。熔断数据源名沿用 `clip-tag-summary`（与 `application.yml` 的 `per-source` 同名，无新增配置）。

## 9. 边界与错误处理

| 场景 | 行为 |
|---|---|
| clip 不存在 | 抛 `ServiceException`（`CLIP_NOT_FOUND`，与 `ClipTagSummaryService.getTagSummary` 一致） |
| `dm_clip_frame` 缺行 / `frame_ids` 为空 | `targets` 为空，日志 WARN，不抛错（与汇总接口 §9 一致） |
| 该 clip 无任何 `target_id` 非空行 | `targets` 为空数组 |
| 熔断打开 / 超时 / 查询异常 | 返回错误码，**不做任何查库降级**、不返回半成品数据 |
| FRAME 行 `start_time` 不在 A 中 | 丢弃该行 + WARN（防御分支；`dm_clip_frame` 覆盖更新后老标签 ts 可能漂移） |
| CLIP 行 `start_time/end_time` 为 null | 首尾帧退化为 1 / N（见 §5.2） |
| `start_time > end_time` 的 CLIP 脏数据 | 收敛为单帧段（首帧号=尾帧号，与既有 clip 级逻辑一致） |
| ts 单位为毫秒（写入方单位异构） | 按量级归一化为纳秒（`ts < 1e15` 视为毫秒 ×1e6） |
| `tag_name` 为空 | 回显 null，`tag_path`/`category_name_path` 仍按 tagCode 解析 |

## 10. 测试清单

**算法单测**（不依赖 DB）

| 用例 | 断言 |
|---|---|
| 单一目标物、混合 CLIP/FRAME 标签 | 一个 target 组，tags 去重正确，首尾帧号正确 |
| 多目标物分组 | 按 targetId 分成多组，组间互不串 |
| 数值型（NUMBER）标签 | `tagValue` 为 null，同 code 不同值折叠为一条 |
| ENUM 标签多值 | 同 code 不同值分别成条 |
| 首尾帧取 min/max | FRAME 多行取最小首帧 / 最大尾帧 |
| 仅 CLIP 行目标物 | 用区间向外取帧号 |
| CLIP 行 start/end 为 null | 退化为 [1, N] |
| 毫秒写入方行 | 量级归一化后帧号正确映射 |
| FRAME 行 ts 不在 A 中 | 丢弃该行，不影响其他行 |
| 无目标物 clip | `targets` 为空数组 |
| 身份标签命中（需求 7） | `targetName` = 身份标签 `tagName-tagValue`（tagName 空时仅 tagValue）；无身份标签 / 值折叠为空时为 `null` |
| 目标物组结果来源（需求 8） | `resultSource` 取组内排序后第一条标签的来源；组内无标签时为 `null` |

**Mapper 契约测试**：列数/列名与 `TargetRow` 字段对齐；钉住 PG 方言（别名双引号）与 `@InterceptorIgnore(tenantLine)` 反射断言。

**接口契约测试**：响应字段齐全性、ts 为 String、无 `frameCount`、熔断失败时不返回数据。

**人工对账**：取一个带目标物的真实 clipNo，跑 §6 SQL 核对目标物数量与各组首尾帧是否与前端展示一致。

## 11. 性能与风险

| 项 | 评估 |
|---|---|
| 查询次数 | 2 次 PG（①对齐帧 + ②目标行）+ 目录路径 2 次批量查询（TagCategoryPathResolver） |
| 出库数据量 | 目标物标签行数（随目标物数量与标签密度增长），单 clip 点查 |
| 最大风险 | `infra_tag_result` 的 `(entity_id, target_id)` 索引覆盖情况（表 DDL 不在本仓库），上线前确认 |
| 单位异构 | 复用既有归一化（毫秒/纳秒均兼容），若发现微秒写入方（~1.8e15）需另加分支（与汇总接口同一待跟进项） |
| 缓解 | 熔断 10s 超时兜底；不缓存，先观察 QPS 与耗时再决定 |

## 12. 待跟进

- [ ] `infra_tag_result` 的 `(entity_id, target_id)` 索引覆盖情况
- [ ] `infra_tag_result` FRAME 级行的 `start_time` 单位实测（复用汇总接口同一待跟进项）
- [ ] `tag_name` 冗余列的覆盖率（是否所有写入方都回填了 `tag_name`，为空时是否需要回落查 `infra_tag_definition`）
