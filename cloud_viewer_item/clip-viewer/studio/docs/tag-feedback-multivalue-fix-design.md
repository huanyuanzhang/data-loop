# 同键多值反馈丢失修复 · 影响范围设计方案

> 状态：**待评审**（本文档为实施前设计，未改任何代码）
> 基线：修复方案已审批通过；V2 建表脚本已就绪 `studio/docs/tag_modify_record_v2.sql`；
> V1 原脚本 `adc-data-mining-server/src/main/resources/sql/tag-management/tag_modify_record.sql` **原样保留不动**，供对比校验。
> 后端仓库：`/Users/deepway/workshop/gitcode/adc-data-mining`（分支 `zhy/clipstudio_main`）
> 前端仓库：`studio/cloud_viewer/src`

---

## 1. 问题回顾（根因链）

多选 ENUM 标签（如 `tag_road_marking`，同键同区间最多 6 个值；全库多值键 30256 个）在结果表是**多行**，
但反馈链路四处把「同键多值」当成「一行」处理，导致跨值反馈互相覆盖、丢失：

| # | 位置 | 现状口径 | 后果 |
|---|------|----------|------|
| 1 | 后端批内裁决 `buildSupersedeKey` | clip+tag+target+区间，**不含值** | 删 v2 与改 v3 同键 → 后者把前者批内覆盖，只落 1 条 |
| 2 | 后端在途裁决 DB 唯一索引 `uk_modify_inflight_target` | 按**新值**（DELETE 新值=NULL） | 不同旧值的反馈撞索引 / 误废弃 |
| 3 | 前端反馈组键 `summaryGroupKey` | tagCode+level+targetId，**不含值** | 对 v3 反馈会整组清掉 v2 的草稿 |
| 4 | 前端提交映射 `useTagDrafts.saveAll` | **丢弃 oldValue** | 后端永远拿不到旧值，无法按值定位 |

数据探查结论：`result_source`/`source` 对同键+值**零区分度**（0 个键多来源），
反馈身份 = **键 + tag_value_old** 即可唯一确定原始行；19 个完全重复组（同来源 max 2 行）由 confirm 阶段 `source_snapshot` 数组承载，不在本次范围。

## 2. 目标与非目标

**目标**
- 同键不同值的反馈（修改/删除）**互不干扰、可并存**；同一旧值最新优先。
- 表仅增 3 列：`tag_value_old`、`tag_value_num_old`、`updater_name`；`source_snapshot` 原样保留承载整行审计。
- 记录列表展示「旧 → 新」与**更新人姓名**（覆盖废弃人）。

**非目标（已知边界，见 §10）**
- confirm/撤销写回（后端尚未实现，本次只把定位键备好）。
- 摘要接口补 targetId 维度、valueless 类型（NUMBER/BOOL/JSON）按值拆组。

**已确认决策**
1. DELETE 只删当前值（per-value），不删整键。
2. UPDATE 新值若同区间已存在 → 整批拒绝「数据已经存在」。
3. 不冗余 tag_code_old/tag_name_old/value_type_old（身份与定义不可变）。
4. 反馈身份统一 = 键 + tag_value_old。

---

## 3. 数据库变更（引用 V2 脚本，不重复 DDL）

执行脚本：[`tag_modify_record_v2.sql`](./tag_modify_record_v2.sql)（测试库**删表重建**，脚本内含 DROP TABLE/SEQUENCE + CREATE，单事务）。

相对 V1 的 6 处变更：

| # | 变更 | 说明 |
|---|------|------|
| 1 | +`tag_value_old VARCHAR(256)` / +`tag_value_num_old DOUBLE PRECISION` | 原始行定位键 + NUMBER 镜像 |
| 2 | 删 `uk_modify_inflight_target`；拆为 `uk_modify_inflight_create`（op=1，按新值）+ `uk_modify_inflight_modify`（op IN 2,3，按 `COALESCE(tag_value_old,'')`） | 在途幂等粒度修正 |
| 3 | `identity_hash` 口径升级为 operation_type+键+旧值+新值（注释同步） | 与代码 §5.2-H 对应 |
| 4 | +CHECK `ck_infra_tag_modify_record_old_value`：op=1 旧值必 NULL；op IN 2,3 旧值必 NOT NULL | 值-only 语义兜底 |
| 5 | start_time/end_time 注释修正（DELETE 携带原区间，非 NULL） | 仅注释 |
| 6 | +`updater_name VARCHAR(64)` | 与 updater（ID）配对，展示覆盖/确认/撤销人 |

其余列/约束/索引/序列与 V1 完全一致。`uk_modify_inflight_hash`（按 identity_hash 的在途唯一）保留不变。

---

## 4. 接口契约变更

路径、方法、权限点均不变（`TagModifyRecordController` **零改动**）：

### 4.1 POST `/admin-api/mining/tag-modify/submit` — records[] 新增字段

| 字段 | 类型 | 规则 |
|------|------|------|
| `tagValueOld` | string | op=2/3 **必传**（null → 30136 拒绝）；ENUM 必须非空白；NUMBER/BOOL 允许空串（valueless 折叠边界，见 §10）；op=1 忽略 |

### 4.2 submit 响应 / GET `/admin-api/mining/tag-modify/page` — 行新增字段

| 字段 | 类型 | 说明 |
|------|------|------|
| `tagValueOld` | string \| null | 修改/删除前旧值；CREATE 为 null |
| `updaterName` | string \| null | 最近一次变更该记录的操作人姓名（当前仅覆盖废弃写入；confirm/撤销未来复用） |

### 4.3 兼容性矩阵（决定发布顺序，见 §8）

| 组合 | 行为 |
|------|------|
| 新后端 + 旧前端 | 旧前端 op2/3 不带 tagValueOld → **30136 拒绝，反馈保存失败**（破坏性） |
| 旧后端 + 新前端 | 多余字段被忽略，bug 依旧但不新增破坏 |
| 新后端 + 新前端 | 完整修复 |

⇒ **后端与前端必须协同发布**（后端先行、前端紧随，窗口期内旧前端反馈不可用）；测试库先删表重建。

---

## 5. 后端修改点（逐文件，行号为当前代码实测）

### 5.1 文件清单

| 文件 | 改动 |
|------|------|
| `dal/dataobject/tag/TagModifyRecordDO.java` | +3 字段 |
| `controller/vo/tag/TagModifySubmitItemVO.java` | +1 字段 |
| `controller/vo/tag/TagModifyRecordRespVO.java` | +2 字段 |
| `service/impl/TagModifyRecordServiceImpl.java` | 8 处方法级修改（§5.2） |
| `repository/tag/TagModifyRecordRepository.java` | 1 个方法签名+条件 |
| `enums/ErrorCodeConstants.java` | +1 错误码 |
| `controller/admin/tag/TagModifyRecordController.java` | **不改** |
| `dal/mapper/tag/TagModifyRecordMapper.java` | **不改**（MyBatis-Plus 泛型，自动映射新列） |
| `service/impl/ClipTagSummaryServiceImpl.java` | **不改**（GroupKey 已含 tagValue+resultSource，L310/L335/L828，ENUM 天然按值拆组） |
| `repository/tag/TagResultRepository.java` | **不改**（`selectByBusinessKeyForModifyCheck` L129 按值查询可直接复用，旧值当 tagValue 传入） |

### 5.2 `TagModifyRecordServiceImpl.java` 详细修改点

**A. `validateAndNormalize`（L212-269）— 旧值校验与归一**
- 在值处理分支（L244-256）后新增旧值处理：
  - op=1：`setTagValueOld(null)`、`setTagValueNumOld(null)`（忽略入参）。
  - op=2/3：`item.getTagValueOld() == null` → `throwItemInvalid("修改/删除必须携带旧值 tagValueOld")`；
    ENUM 且空白 → 拒绝；NUMBER/BOOL 空白 → 归一为 `""` 落库（满足 CHECK NOT NULL）；
    NUMBER 非空白 → `Double.parseDouble` 解析失败拒绝，成功写 `tagValueNumOld`；其余类型 `tagValueNumOld=null`。
- 旧值**不校验**是否在标签定义可选项内（旧值来自结果表历史数据，可能已不在当前定义中）。

**B. `submitBatch` 操作人回填（L126-128）与分发调用（L156/L158）**
- 循环内 `setOperatorName` 旁补 `validatedRecord.setUpdaterName(operatorName)`（插入时 updater 由框架填 ID，姓名配对初始化）。
- `dispatchCreateRecord` / `dispatchModifyDeleteRecord` 调用增传 `operatorName`。

**C. `buildSupersedeKey`（L469-471）— 废弃键加旧值**
- 末尾追加 `\u0001 + (tagValueOld==null ? "" : tagValueOld)`。
- `resolveModifyDeletesInBatch`（L453-466）**代码不改**，调用 buildSupersedeKey 自动变为 per-旧值裁决。
- 同步注释：类 javadoc L63、方法 javadoc L448-451、L468 中「不含旧值」→「含旧值」。

**D. `dispatchCreateRecord`（L483-501）**
- 签名 +`String operatorName`；废弃块 L496 `setUpdater` 旁补 `inflightRecord.setUpdaterName(operatorName)`。
- 查询仍用 `selectInflightByTargetKey`（CREATE 只按目标键+区间重叠裁决，**不变**）。

**E. `dispatchModifyDeleteRecord`（L510-527）**
- 签名 +`String operatorName`；L514-516 查询增传 `survivedRecord.getTagValueOld()`；
- 废弃块 L522 旁补 `setUpdaterName(operatorName)`。

**F. `checkExistingTagResult`（L530-543）— 按操作类型分流**
- CREATE：现状不变（按新值查，区间全等 → `TAG_MODIFY_ALREADY_EXISTS` 30137）。
- UPDATE：① 按**新值**查，区间全等存在 → 30137 拒绝（决策 2）；
  ② `tagValueOld` 非空白时按**旧值**查，区间全等**必须存在**，否则抛新错误码「原标签记录不存在或已变更」。
- DELETE：`tagValueOld` 非空白时按旧值查，区间全等必须存在，否则同上拒绝；
  空白（NUMBER/BOOL 删除）→ **跳过存在性检查**（保持现状：valueless 类型摘要无值，无法定位）。
- 复用 `tagResultRepository.selectByBusinessKeyForModifyCheck(clipNo, tagCode, 值, targetId)`，时间归一比较逻辑（L536-539）不变。
- 删除 L531 的 TODO 注释中「定位在此处扩展」的过时表述（快照抓拍仍属 confirm 阶段）。

**G. 新错误码（`ErrorCodeConstants.java`）**
- `TAG_MODIFY_ORIGINAL_NOT_FOUND`，文案「原标签记录不存在或已变更：{}」，编号取 301xx 段当前空位（现有 30135/30136/30137/30139/30140，实施时确认 30138/30141 占用情况顺延）。

**H. `buildIdentityHash`（L572-592）— 指纹升级**
- rawIdentity 增加 `operationType` 与 `tagValueOld`（null→""），口径与 V2 注释一致：
  operation_type + clip + tag + target + 区间 + 旧值 + 新值。
- `resolveCreateGroup` 合并重算指纹（L421）与 `checkIdentityHashDuplicate`（L558）**代码不改**，自动一致。
- 表删表重建，无旧指纹迁移问题。

**I. `toRespVO`（L635-653）**
- +`respVO.setTagValueOld(record.getTagValueOld())`、`respVO.setUpdaterName(record.getUpdaterName())`。

**J. `describeBusinessKey`（L620-626）（诊断辅助）**
- op2/3 错误描述追加「旧值=…」，便于整批拒绝时定位是哪个值的反馈失败。

### 5.3 `TagModifyRecordRepository.java`

- `selectInflightModifyDeleteBySupersedeKey`（L103-121）：签名 +`String tagValueOld`，
  wrapper 增 `.eq(TagModifyRecordDO::getTagValueOld, tagValueOld)`
  （校验保证 op2/3 非 null，valueless 为 `""`，无需 isNull 分支）；javadoc L92-102「不含旧值」→「含旧值」。
- `selectInflightByBusinessKey`（L45-63）：**全仓库无调用方**（已核查），不动。
- `selectInflightByTargetKey`（L77-90）、`selectPage`（L129-140）、`lockTargetKey`：不动。

### 5.4 DO / VO 字段

- `TagModifyRecordDO`：`tagValueNum`（L43）后 +`tagValueOld`、`tagValueNumOld`；`operatorName`（L65）后 +`updaterName`；
  类 javadoc L21-22「只写新值列」→「写新值+旧值列，快照仍 confirm 阶段写」。
- `TagModifySubmitItemVO`：`tagValueNum`（L29）后 +`tagValueOld`（不加 Bean Validation 注解，必填语义在 service 按操作类型校验）。
- `TagModifyRecordRespVO`：`tagValue`（L29）后 +`tagValueOld`；`operatorName`（L50）后 +`updaterName`。

### 5.5 confirm 链路核查结论

全仓库 grep 确认：confirm/撤销**尚未实现**（仅 `confirmTime` 字段、`CONFIRMED` 枚举、L531 TODO）。
本次不改 confirm；`tag_value_old` + 区间即未来写回定位键，`source_snapshot` 承载整行旧貌审计。

---

## 6. 前端修改点（逐文件，行号为当前代码实测）

### 6.1 文件清单

| 文件 | 改动 |
|------|------|
| `services/clipTagSummaryApi.ts` | `summaryGroupKey` 加值+来源 |
| `services/tagModifyApi.ts` | 两个接口类型 +3 字段；mock 对齐 |
| `hooks/useTagDrafts.ts` | `saveAll` 提交映射补 `tagValueOld` |
| `pages/ViewerPage/components/workbench/TagSummaryList.tsx` | 在途匹配加旧值比较 |
| `pages/ViewerPage/components/workbench/TagModifyList.tsx` | 已保存行补旧值/更新人展示 |
| `pages/ViewerPage/components/workbench/WorkbenchPanel.tsx` | **不改**（已核查，见 §6.3） |

### 6.2 详细修改点

**A. `clipTagSummaryApi.ts` `summaryGroupKey`（L70-79）**

```ts
return `${group.tagCode}|${group.level}|${group.targetId ?? ''}|${group.tagValue ?? ''}|${group.resultSource}`
```

- 与后端摘要 GroupKey(tagCode, tagValue, resultSource) 对齐；多选 ENUM 每个值独立成组。
- 注释同步：组键 = tagCode+级别+targetId+**值+来源**。
- 连锁效应（均为期望行为，无需额外改码）：
  - `WorkbenchPanel.handleSummaryFeedback` 的 `removeDraftGroup(groupKey)` 只清**当前值**的草稿；
  - `TagSummaryList` 草稿按组键派生行状态天然 per-值。

**B. `tagModifyApi.ts`**
- `TagModifySubmitItem`（L36-50）：+`tagValueOld?: string`（注释：op2/3 必传，修改/删除前旧值；NUMBER/BOOL 可空串）。
- `TagModifyRecord`（L58-73）：+`tagValueOld?: string`、+`updaterName?: string`。
- mock（MOCK=false，仅保持一致性）：`mockSubmit` 创建行携带 `tagValueOld: item.tagValueOld`，废弃时置 `updaterName`。

**C. `useTagDrafts.ts` `saveAll`（L113-127）**
- records 映射补一行 `tagValueOld: d.oldValue`。
  （`TagDraft.oldValue` L47 已存在；打标面板 op1 草稿 oldValue=undefined → JSON 序列化自动省略，后端 CREATE 忽略。）

**D. `TagSummaryList.tsx` 在途匹配（L166-178）**
- L168 targetId 比较后插入：

```ts
if ((r.tagValueOld ?? '') !== (g.tagValue ?? '')) continue
```

- 匹配键变为 tagCode+targetId+区间+**旧值**；NUMBER/BOOL 删除记录旧值 `''` 与摘要 undefined→`''` 相等，行为不变。
- 记录表无 resultSource 列且数据证实零区分度，匹配无需来源维度。
- 头部注释「精确匹配（tagCode + targetId + 区间起止时间戳）」同步补「+ 旧值」。

**E. `TagModifyList.tsx`**
- `ModifyRow`（L55-74）：+`updaterName?: string`。
- `savedRows` 映射（L157-170）：+`oldValue: r.tagValueOld`、+`updaterName: r.updaterName`
  → 已保存的修改/删除行自动获得「旧 → 新」展示（L320-324 渲染逻辑**不改**，此前已保存行旧值恒为「—」）。
- 状态单元格（L368-379）：`superseded` 行在「已废弃」下追加小字 `覆盖人：{updaterName}`（复用现有弱化文案样式，如 `ts-line`），title 保留原说明。
  → 满足「展示更新人姓名」诉求；confirm/撤销上线后同一列复用。

### 6.3 `WorkbenchPanel.tsx` 不改的依据（已逐行核查）

- `handleSummaryFeedback`（L426-464）：`oldValue: group.tagValue ?? ''`（L450）已正确；
  groupKey 经 `summaryGroupKey`（L429）派生，A 项改后自动 per-值；逐区间产草稿逻辑不变。
- `loadInflightRecords`（L159-179）：recordStatus=1 + op2/3 过滤，不变。
- `handleDeleteDraft`（L408-419）：按 groupKey 整组删，A 项改后只删当前值组，期望行为。

---

## 7. 端到端时序 + 6 值示例

**场景**：clip C 的 `tag_road_marking`（多选 ENUM），区间 [t1,t2] 结果表有 v1…v6 共 6 行。
用户：删除 v2；把 v3 改成 v7；随后又把 v3 改成 v8。

```mermaid
sequenceDiagram
    participant U as 用户
    participant SL as TagSummaryList<br/>(6 行,每值一组)
    participant WP as WorkbenchPanel<br/>handleSummaryFeedback
    participant DR as useTagDrafts
    participant BE as TagModifyRecordServiceImpl
    participant DB as infra_tag_modify_record

    U->>SL: 对 v2 行反馈「删除」
    SL->>WP: onFeedback(group_v2, '', note)
    WP->>DR: removeDraftGroup(key|v2) + addDraft(op3, oldValue=v2)
    U->>SL: 对 v3 行反馈「改为 v7」
    SL->>WP: onFeedback(group_v3, 'v7', note)
    WP->>DR: removeDraftGroup(key|v3) + addDraft(op2, oldValue=v3, tagValue=v7)
    Note over DR: 组键含值 → v2 草稿不被 v3 反馈清掉（修复点3）
    U->>DR: 保存草稿 saveAll
    DR->>BE: submit [op3{old:v2}, op2{old:v3,new:v7}]（修复点4：携带 tagValueOld）
    BE->>BE: validate：op2/3 旧值必填 ✓
    BE->>BE: 批内裁决 supersedeKey(...,v2) ≠ (...,v3) → 两条都存活（修复点1）
    BE->>BE: 结果表查重：DELETE v2 原行存在 ✓；UPDATE v7 不存在 ✓ 且 v3 原行存在 ✓
    BE->>DB: 在途查询按旧值各查各的 → 无互废 → insert 2 条（修复点2：索引按旧值）
    BE-->>DR: 2 条 status=1（含 tagValueOld）
    U->>SL: 刷新 → loadInflightRecords
    SL->>SL: 按 tagCode+targetId+区间+tagValueOld 匹配：v2 行=已删除，v3 行=已修改(v7)，其余 4 行无反馈
    U->>SL: 再对 v3 行反馈「改为 v8」→ 保存
    DR->>BE: submit [op2{old:v3,new:v8}]
    BE->>DB: 在途查询 supersedeKey(...,v3) 命中 v3→v7 记录
    BE->>DB: 先废弃：v3→v7 status=4, updater/updaterName=本次操作人
    BE->>DB: 再插入 v3→v8 status=1（v2 删除记录不受影响）
    Note over SL: 打标记录列表：v3→v7 行显示「已废弃 · 覆盖人：XXX」+「v3 → v7」
```

**落库结果对照**：

| 记录 | op | tag_value_old | tag_value | status | updater_name |
|------|----|---------------|-----------|--------|--------------|
| 删 v2 | 3 | v2 | NULL | 1 | （初始=提交人） |
| v3→v7 | 2 | v3 | v7 | **4** | 第二次提交人 |
| v3→v8 | 2 | v3 | v8 | 1 | （初始=提交人） |

修复前：第 1 次提交批内裁决同键 → 只剩 1 条（另一条静默丢失）；即便绕过批内裁决，DELETE 新值 NULL 与 DB 按新值的唯一索引也会冲突。

---

## 8. 迁移与发布顺序

1. **测试库**：执行 V2 脚本（删表重建，脚本自带 DROP+CREATE 单事务）。测试环境数据可弃，无迁移负担。
2. **后端**发布（含新错误码、VO/DO/Service/Repository）。
3. **前端**紧随发布（协同窗口见 §4.3：窗口期内旧前端反馈提交会被 30136 拒绝，建议低峰期连续发布）。
4. 生产环境未来升级：需另行设计增量 ALTER + 存量在途记录回填策略（本次仅测试库删表重建，不涉及）。
5. 回滚：后端回滚即恢复旧行为；表可重跑 V1 脚本重建（测试环境）。

## 9. 验证清单

**编译**
- [ ] 后端 `mvn compile`（adc-data-mining-server）通过
- [ ] 前端 `tsc` / build 通过

**数据库**
- [ ] V2 执行后 `\d infra_tag_modify_record`：3 新列、CHECK、`uk_modify_inflight_create`/`uk_modify_inflight_modify` 存在，`uk_modify_inflight_target` 不存在
- [ ] V1 文件 git diff 为空（未动）

**接口用例（测试环境）**
- [ ] 6 值场景：删 v2 + 改 v3→v7 同批提交 → 2 条 status=1 并存
- [ ] 同旧值再改 v3→v8 → v3→v7 置 4 且 updater/updaterName=新操作人；v2 删除记录不受影响
- [ ] 改值目标同区间已存在（如 v3→v4，v4 已在）→ 30137 整批回滚
- [ ] 旧值原行不存在（伪造 old=v9）→ 新错误码拒绝
- [ ] op2/3 缺 tagValueOld → 30136；ENUM 旧值空白 → 30136
- [ ] NUMBER/BOOL 删除（old=''）→ 正常落库，同键+区间最新优先（现状保持）
- [ ] CREATE 回归：同值合并/异值覆盖/在途废弃行为不变，updaterName 有值
- [ ] /page 与 submit 响应含 tagValueOld、updaterName

**前端手工**
- [ ] 多值行分别反馈互不覆盖草稿；整组删除只清当前值
- [ ] 保存后刷新，各行按值重建「已修改/已删除」状态
- [ ] 打标记录：已保存修改/删除行显示「旧 → 新」；废弃行显示覆盖人姓名

## 10. 已知边界（不在本次范围）

1. **摘要无 targetId**：`ClipTagSummaryServiceImpl` 全文无 targetId 维度（已核查），帧级目标维度标签在摘要中无法区分；前端 `targetId` 恒 undefined。本次不动。
2. **valueless 折叠**：NUMBER/BOOL/JSON 在摘要中折叠值（`VALUELESS_VALUE_TYPES` L73-76），反馈仅可删除、旧值=''，裁决退化为键+区间粒度（与现状一致，无回归）。
3. **confirm/撤销未实现**：tag_value_old 为未来写回定位键；source_snapshot 整行审计 confirm 阶段写入。
4. `selectInflightByBusinessKey` 无调用方，保留不动。

## 11. 影响范围总览

| 层 | 文件 | 改动量 | 风险 |
|----|------|--------|------|
| DB | V2 脚本（已就绪） | 删表重建 | 测试数据清空（已确认可弃） |
| 后端 | TagModifyRecordDO / SubmitItemVO / RespVO | +6 字段 | 低（ additive） |
| 后端 | TagModifyRecordServiceImpl | 8 处方法 | **中**：裁决/查重口径变化，需 §9 用例全覆盖 |
| 后端 | TagModifyRecordRepository | 1 方法签名 | 低（唯一调用方同步改） |
| 后端 | ErrorCodeConstants | +1 码 | 低 |
| 前端 | clipTagSummaryApi / tagModifyApi / useTagDrafts | 组键+字段+映射 | **中**：组键变化影响草稿覆盖语义（期望行为） |
| 前端 | TagSummaryList / TagModifyList | 匹配+展示 | 低 |
| 不改 | Controller / Mapper / 摘要服务 / WorkbenchPanel / V1 DDL | 0 | — |
