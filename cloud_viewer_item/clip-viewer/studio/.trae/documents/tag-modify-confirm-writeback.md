# 打标确认写回（confirm）设计方案

> 仅设计，未改代码。关联 [后端设计 v5.1](../../docs/tag-modify-backend-design.md) §6、[V2 DDL](../../docs/tag_modify_record_v2.sql)。
> 参考接口：查分区窗口 `ClipTagSummaryServiceImpl.loadTimeWindows`；写结果表 `TagResultApiImpl.createTagResult → TagResultService.createResults`。

## 1. 目标

补齐两段式第二段：把 `infra_tag_modify_record` 中**待确认（status=1）**记录写回结果表 `infra_tag_result`，记录置**已生效（status=2）**。当前 confirm 完全缺失，所有打标都不改结果表。

## 2. 决策

| # | 项 | 结论 |
|---|----|----|
| Q1 | 入口 | 单条确认 + 全部确认，均带**提示框** |
| Q2 | CREATE 的 entity_type | 按 targetId 推导：有→`FRAME`，无→`CLIP`；UPDATE/DELETE 继承原行。**不改表** |
| Q3 | 来源标识 | 复用现有字典 `TagResultSourceEnum.MANUAL`（人工打标）：`source = result_source = tagger_key = MANUAL`，**不新增枚举**；`source_id = 记录id` 溯源 |
| Q4 | 批量失败策略 | 逐条独立事务 + 明细报告（一条失败不阻塞其余） |
| Q5 | 时间分区 | **查询结果表必须带 `create_time` 分区窗口**（见 §3.1） |
| Q6 | 写回方式 | **B 方案**：confirm 自组装 `TagResultDO` + `insertBatch` 纯插入，不调 `createResults`（见 §3.4） |

## 3. 写回结果表逻辑（核心）

### 3.1 时间分区窗口（强制）

结果表按 `create_time` 分区。**任何查询都必须带分区窗口**，复用 `loadTimeWindows(clipNo)` 同源机制：

```
数仓 clipTagDateRepository.selectTagDateByClipNo(clipNo) 取 tag_date
  → 解析为 YearMonth 集合（恒含当月）→ 相邻月合并 → List<CreateTimeWindow>
```

`CreateTimeWindow(startInclusive, endExclusive)` 左闭右开；SQL 逐 OR 分支裸写 `create_time >= ? AND create_time < ?`，分区裁剪逐分支生效（不在 SQL 内做日期运算）。

> 落地：把 `loadTimeWindows`/`mergeMonthsToWindows`（现为 `ClipTagSummaryServiceImpl` 私有，含熔断守卫）抽为共享组件 `TagCreateTimeWindowResolver`，summary 与 confirm 共用。

### 3.2 定位原行（UPDATE/DELETE）

业务键 = `clipNo + tagCode + tagValueOld + targetId + 区间全等`，**带分区窗口**：

```sql
SELECT * FROM infra_tag_result
WHERE entity_id = #{clipNo} AND tag_code = #{tagCode}
  AND status = 1 AND deleted = 0
  AND tag_value = #{tagValueOld}                 -- 旧值空白(valueless)时不带此条件
  AND (target_id = #{targetId} OR (target_id IS NULL OR target_id = ''))
  AND ( <foreach timeWindows OR>
        (create_time >= #{w.startInclusive} AND create_time < #{w.endExclusive})
        </foreach> )
```

查回后 Java 侧用 `isIntervalExactlyMatched`（纳秒归一）筛**区间全等**行。命中 0 行 → 冲突 30144（引擎已改动），记录保持 status=1。

### 3.3 三种操作规则

| 操作 | 删旧 | 插新 | 快照 |
|------|------|------|------|
| **CREATE** | 不删（但重查新值同键同区间是否已存在，存在→30144） | 插 1 行 | NULL |
| **UPDATE** | 删全部命中原行 | **合并插 1 行**（继承原行身份，值换新） | 原行数组 |
| **DELETE** | 删全部命中原行 | 不插 | 原行数组 |

- 有 target：target_id 精确等值只命中单帧行；无 target：可能多行，全删后合并插 1 行。
- valueless 删除（NUMBER/BOOL/JSON，旧值=""）：定位不带值条件，仅键+target+区间。

### 3.4 新行字段映射（参考 `createResults.convertToDataObject` 约定）

| 列 | CREATE | UPDATE |
|----|--------|--------|
| entity_type | `targetId!=null?FRAME:CLIP` | 继承原行 |
| entity_id | clipNo | 继承原行 |
| entity_vin | `parseVin(clipNo)` | `parseVin(clipNo)`（与原行一致） |
| target_id | record.targetId | 继承原行 |
| tag_code / tag_name / value_type | record | record |
| tag_value / tag_value_num | record（新值，NUMBER 双写） | record（新值） |
| start_time / end_time | record（纳秒） | record（纳秒） |
| confidence / status | 1 / 1 | 1 / 1 |
| source / result_source / tagger_key | **MANUAL** | **MANUAL** |
| source_id / source_ext | `String(record.id)` / `""` | 同左 |
| tag_tree_version | 当前上线版本 | 当前上线版本 |
| creator / updater | `""` / `""`（防自动填充写 ID） | 同左 |

- **entity_vin 取值（CREATE/UPDATE 统一）**：从 `clipNo` 解析，**不查库、不依赖快照**。命名规则 `clip_{entity_vin}_{yyyyMMdd}_{start17位}_{end17位}`，entity_vin 自身可含下划线。解析：去前缀 `clip_`、去末尾 3 段（date/start/end，纯数字），剩余即 entity_vin。例：`clip_E2521_3318_20261116_20261116163744000_20261116163814000` → `E2521_3318`。兜底：clipNo 不合规则时 UPDATE 回退继承原行 entity_vin、CREATE 回退 `""`。（modify 表当初正因 VIN 可由 clipNo 推出而未设该列。）
- 上线版本：`TagDraftManager.getActiveVersionMetadata().getVersionCode()`，null→`""`。
- **写入方式（已定 B 方案）**：confirm 自行组装 `TagResultDO`，经 `TagResultRepository.insertBatch` **纯插入**落库（序列回填）；**不调用 `createResults`**。字段约定参考 `createResults.convertToDataObject`，映射集中一处维护并注释来源。理由：
  1. UPDATE 需从快照继承 `entity_type`（记录无此列，且 FRAME-无-target 无法由 targetId 推导），DO→DO 拷贝最精确；
  2. 删旧（全分区精确删原行，§3.5）与插新职责分离，不混入 `createResults` 的「当前季度判重删」；
  3. `tagValueNum` 已在 submit 归一，直接落库，避免重复解析；
  4. 写回集中在 confirm 自身事务内，配合快照审计，语义内聚、回滚边界清晰。
  （entity_vin 由 clipNo 解析直接落 DO，见上；不再构成复用 createResults 的障碍，但上述 1/2 仍成立。）

### 3.5 删旧（新增 `deleteByPrimaryKeys`，物理删，带分区键）

```xml
<delete id="deleteByPrimaryKeys">
  DELETE FROM infra_tag_result WHERE
  <foreach item="row" collection="rows" separator=" OR ">
    (create_time = #{row.createTime} AND id = #{row.id})
  </foreach>
</delete>
```

用快照行的 `(create_time, id)` 精确删，**带分区键裁剪、不限季度**（现有 `deleteByIdentity` 限当前季度会漏删历史旧行；`deleteById` 是逻辑删，均不可用）。OR 列等值规避 JSqlParser 对 `USING(VALUES)` 的限制。

### 3.6 快照与一致性

- 快照 = `JsonUtils.toJsonString(原行 List<TagResultDO>)` → `source_snapshot`（审计 + 删旧定位）；CREATE 为 NULL。
- 一致性守卫 = 定位时原行仍按身份存在（§3.2）；快照→删→插同事务+锁内，无干扰窗口。
- 局限：不识别「身份相同但 source/id 被引擎替换」（需 submit 期快照，本期不做）。

## 4. 事务 / 锁 / 幂等（单条）

`confirmRecord(id)` `@Transactional`，顺序：

1. 解析确认人（null→30139）。
2. 预读记录取 targetKey + 状态（不存在→30142，非 1→30143）。
3. **加咨询锁** `lockTargetKey(buildTargetKey)`。
4. **行锁重读** `selectByIdForUpdate(id)`（`wrapper.last("FOR UPDATE")`），复查 status=1。
5. 加载分区窗口 → 定位原行 + 一致性校验 + 快照（§3）。
6. 物理删旧（§3.5）→ 插新（§3.4）。
7. 置态：status=2、confirmTime=now、updater/updaterName=确认人、sourceSnapshot；`updateById`。

- **锁顺序**：与 submit 一致「咨询锁优先于记录行锁」，防死锁。
- **幂等**：并发重复确认，后者行锁重读 status=2 → 30143。

## 5. 批量「全部确认」

`confirmBatch(ids)` 本身不开事务，用 `TransactionTemplate` 对每个 id 调 `confirmRecord` 独立事务，捕获 `ServiceException` 收集失败项。按 id 升序处理。返回 `{successList, failureList[{id,tagCode,tagValue,reason}]}`。

> 同目标在途记录区间不相交（CREATE）或旧值/区间不同（UPDATE/DELETE），原行互不相同、写回互不干扰，故逐条独立安全。前端「全部确认」须先拉该 clip **全部**待确认 id（非仅当前页）。

## 6. 改动清单

**后端**（`adc-data-mining`）

| 文件 | 改动 |
|------|------|
| `enums/ErrorCodeConstants.java` | 新增 30142/30143/30144（§7）。**来源枚举不改**（复用 MANUAL） |
| `dal/mapper/tag/TagResultMapper.java` + `mapper/pg/TagResultMapper.xml` | 新增 `deleteByPrimaryKeys`（§3.5）、`selectOriginalRowsForConfirm`（带 timeWindows，§3.2） |
| `repository/tag/TagResultRepository.java` | 包装上述两方法（删旧分批 500） |
| `repository/tag/TagModifyRecordRepository.java` | 新增 `selectByIdForUpdate` |
| `service/support/TagCreateTimeWindowResolver.java`（新） | 抽 `loadTimeWindows`/`mergeMonthsToWindows` 共享（含守卫） |
| `service/TagModifyRecordService.java` + `impl/TagModifyRecordServiceImpl.java` | `confirmRecord` / `confirmBatch`；注入 Resolver、TagDraftManager、PlatformTransactionManager；复用 buildTargetKey/normalizeToNanos/isIntervalExactlyMatched/toRespVO |
| `controller/admin/tag/TagModifyRecordController.java` | `POST /confirm?id=`、`POST /confirm/batch` |
| `controller/vo/tag/` | `TagModifyConfirmBatchReqVO{ids}`、`...BatchRespVO{successList,failureList}`、`...FailureVO{id,tagCode,tagValue,reason}` |

**前端**（`studio/cloud_viewer/src`）

| 文件 | 改动 |
|------|------|
| `services/tagModifyApi.ts` | `confirmTagModify(id)`、`confirmTagModifyBatch(ids)` + 类型，镜像 submit 模式 |
| `workbench/TagModifyList.tsx` | 待确认行「确认」按钮 + 头部「确认全部（N）」；props onConfirm/onConfirmAll/confirming |
| `workbench/WorkbenchPanel.tsx` | handleConfirmRecord/handleConfirmAll；成功后刷新列表+在途+摘要；提示框状态 |
| 提示框 | 复用 `TaggingTaskConfirmDialog`/`ClipSwitchConfirmDialog` 模式（单条确认弹窗、全部确认弹窗、批量结果弹窗） |

## 7. 错误码

| 码 | 文案 |
|----|------|
| 30142 | 修改记录不存在或已删除：{} |
| 30143 | 该记录已处理（非待确认状态），请勿重复操作 |
| 30144 | 数据已被自动流程更新，请刷新后重新确认或撤销：{} |

## 8. 验证

1. 构建：后端 `mvn -pl adc-data-mining-server package -DskipTests`；前端 `tsc`+`vite build`。
2. 只读 SQL（psycopg2，adc_test 只读）：
   ```sql
   -- 确认后新行来源正确（MANUAL + source_id=记录id）
   SELECT id,entity_type,tag_value,source,result_source,tagger_key,source_id,tag_tree_version
   FROM infra_tag_result WHERE source='MANUAL' AND source_id='9001' AND deleted=0;
   -- 旧行物理消失
   SELECT count(*) FROM infra_tag_result WHERE id=5001;          -- 0
   -- 记录置态 + 快照
   SELECT record_status,confirm_time,source_snapshot,updater_name
   FROM infra_tag_modify_record WHERE id=9001;                    -- status=2
   ```
   覆盖：UPDATE 删旧插新 / CREATE 插新（entity_type 推导）/ DELETE 只删 / valueless 删除 / 幂等 30143 / 冲突 30144 / 批量逐条独立。
3. UI 冒烟：保存草稿 → 单条确认（提示框）→ 已生效；全部确认（提示框）→ 结果弹窗。
4. 红线：结果表写入只经后端 API；助手 DB 只读；**无 DDL**。

## 9. 实施顺序

后端（错误码→Mapper/Repository/Resolver→Service→Controller/VO）→ 构建+只读冒烟 → 前端（API→按钮/提示框→刷新）→ tsc/build → 用户 UI 验证。