# 标签修改「最新优先」改造实施方案

| 项 | 内容 |
|---|---|
| 所属系统 | Clip Viewer Studio 标签工作台 — 打标记录 |
| 承载工程 | adc-data-mining（后端）+ cloud_viewer（前端） |
| 基准文档 | 《标签修改后端设计方案》v5.1（docs/tag-modify-backend-design.md） |
| 日期 | 2026-11-13 |
| 状态 | 待评审（需求基线已与需求方逐项确认） |

---

## 模块一：背景与目标

现状提交逻辑（`TagModifyRecordServiceImpl.submitBatch`）对「多人修改同一目标」的处理存在三类问题：

1. **静默合并**：同值同区间的第二人提交被并入他人记录，操作人不更新、第二人不留痕；
2. **冲突并存无收口**：同目标同区间、不同新值的多条待确认记录可并存，而确认/撤销接口尚未实现，无任何下游仲裁；
3. **裸数据库错误**：UPDATE/DELETE 同身份跨批提交撞唯一索引，抛 DB 错误而非友好提示。

**目标**：改为「最新优先（last-write-wins）」——同一目标的冲突修改在**提交期**裁决：最新一条为准，旧的在途记录自动置废弃态。全程留痕、逻辑收敛。

---

## 模块二：需求基线（已确认决策记录）

| # | 决策点 | 结论 |
|---|---|---|
| 1 | 核心规则 | 最新优先：新记录提交时，同目标在途且**区间重叠（含共端点）**的记录整条废弃；不相交区间互不影响、可并存 |
| 2 | 冲突判定键 | `clip_no + tag_code + target_id`（target 归一：null/空串视为无目标）。**不含 tag_value**——改成不同值也算冲突 |
| 3 | 废弃状态 | 新增 `record_status = 4 已废弃`（终态），与 `3 已撤销`（主动撤回）语义区分 |
| 4 | 覆盖溯源 | **不加新列**。被废弃记录的 `operator` 保留原提交人；废弃时显式把覆盖者写入该记录 `updater`（框架自动填充不覆盖非空值，必须手动 set） |
| 5 | 并发串行化 | 事务级咨询锁 `pg_advisory_xact_lock`（按 clip+tag+target 键），现有两个部分唯一索引继续做兜底 |
| 6 | 本期范围 | **仅 CREATE**。UPDATE/DELETE 行为完全维持现状（其旧身份识别 source_identity 随确认阶段接口另做） |
| 7 | 批内·同值重叠 | 合并为区间并集（f1-f4 + f3-f5 → f1-f5），保留现有合并语义 |
| 8 | 批内·异值重叠 | 按数组顺序后者覆盖前者（被覆盖项不落库） |
| 9 | 批内·不相交 | 存多条（f1-f3、f6-f9 → 两条） |
| 10 | 跨批同值重叠 | 也是「整条覆盖」，不做并集合并（与批内行为有意区分：跨批是独立提交，被废弃方可重提） |
| 11 | 错误码 30138 | 「已有待确认修改与本次提交区间重叠」退役（新规则下提交期不再拒绝重叠提交） |

---

## 模块三：行为对照表（旧 → 新）

**批内异值覆盖的后果（整条语义的自然推论，评审时请知悉）**：同批 `v1 [f1,f10]` + `v2 [f3,f5]` → 只剩 `v2 [f3,f5]`，v1 的 [f1,f3)、(f5,f10] 两段随整条丢弃，不会自动拆段保留（被覆盖方可重新提交）。批内被覆盖项**不落库、无审计记录**——草稿语义、同一用户、单次原子提交，可接受；跨批废弃才有完整留痕。

| 场景（同 target 在途记录存在时再提交） | 旧行为 | 新行为 |
|---|---|---|
| CREATE，同值 + 区间相同 | 静默合并进他人记录 | 旧记录置废弃（4），新记录落库 |
| CREATE，异值 + 区间相同 | 两条并存（无收口） | 旧记录置废弃（4），新记录落库 |
| CREATE，同值 + 区间部分重叠 | 合并为他人记录的区间并集 | 旧记录**整条**废弃，新记录落库（不合并） |
| CREATE，区间不相交 | 并存 | 并存（不变） |
| CREATE，结果表已有同键同区间 | 拒绝 30137「数据已经存在」 | 不变 |
| 自己覆盖自己的在途记录 | 拒绝 30138，需先撤销 | 直接重提即可，旧记录自动废弃 |
| 批内同值重叠 | 并集合并 | 并集合并（不变） |
| 批内异值重叠 | 两条都落库（隐藏 bug） | 后者覆盖前者 |
| UPDATE/DELETE 全部场景 | 现状 | **不变**（本期不动） |
| 记录确认/撤销后再次提交 | 允许 | 允许（不变） |

**/submit 响应变化**：仅返回本次新落库的记录列表；被废弃的旧记录不在响应中（可通过 /page 以 `recordStatus=4` 查询）。接口出入参结构不变，仅 `recordStatus` 值域扩展为 1/2/3/4。

---

## 模块四：数据库变更

### 4.1 存量库升级（在 `adc_test` 执行：删表重建，不做增量 ALTER）

表为本期新建、仅存在于测试库、无存量业务数据，直接删表后用更新后的建表脚本重建：

```sql
-- 删除旧表：OWNED BY 的序列随表自动删除，索引/约束一并移除
DROP TABLE IF EXISTS public.infra_tag_modify_record;
```

随后执行更新后的建表脚本重建（CHECK 已含状态 4）：
`adc-data-mining-server/src/main/resources/sql/tag-management/tag_modify_record.sql`

### 4.2 说明

- **无新表、无新列**；建表脚本 `tag_modify_record.sql` 已更新为含状态 4 的完整建表语句（删表重建与全新部署共用同一脚本）。
- **索引不动**：两个部分唯一索引（`uk_modify_inflight_hash` / `uk_modify_inflight_target`，`WHERE record_status = 1`）保留为兜底。新规则下插入前已把同键重叠的在途记录全部置废弃（状态 4 不在索引谓词内），剩余在途记录必与新记录区间不相交 → 区间不同 → 指纹/索引键必然不同，不会误拦。
- 废弃记录行完整保留（审计只追加，`deleted` 永不置 1）。

---

## 模块五：后端变更（adc-data-mining）

### 5.1 枚举 `TagModifyRecordStatusEnum`

```java
SUPERSEDED(4, "已废弃");
```

类注释「三态」改为「四态」。`isValid` 基于 values() 遍历，自动生效。

### 5.2 错误码 `ErrorCodeConstants`

删除 `TAG_MODIFY_INFLIGHT_OVERLAP`（30138）常量及其唯一引用（ServiceImpl）。**30138 编号不再复用**。

### 5.3 Repository `TagModifyRecordRepository`

新增（不动现有方法）：

```java
/** 按目标键查在途 CREATE 记录（不含 tag_value 过滤——异值冲突也要查出）。 */
List<TagModifyRecordDO> selectInflightByTargetKey(String clipNo, String tagCode, String targetId);
// 条件：clip_no = ? AND tag_code = ? AND record_status = 1 AND operation_type = 1
//       targetId 归一：null → (target_id IS NULL OR target_id = '')；非 null → 精确等值
// ⚠ 必须带 operation_type = 1：本期只裁决 CREATE 之间的冲突（决策 6），
//   若不带，CREATE 提交会误废弃同目标的在途 UPDATE/DELETE 记录，与「UPDATE/DELETE 维持现状」矛盾。
```

废弃动作不新增批量方法：对查出的待废弃记录逐条
`setRecordStatus(4)` + `setUpdater(String.valueOf(operatorId))` + `setUpdateTime(LocalDateTime.now())` 后 `updateById`（现有方法）。
> 关键：框架 `DefaultDBFieldHandler.updateFill` 仅在字段为 null 时填充，查库所得实体 `updater`/`updateTime` 非空，**必须显式 set**，否则覆盖者信息写不进去。

### 5.4 Mapper `TagModifyRecordMapper` 新增咨询锁

```java
/** 事务级咨询锁：同目标键的并发提交串行化，事务结束自动释放。 */
@Select("SELECT pg_advisory_xact_lock(hashtextextended(#{key}, 0))")
void lockTargetKey(@Param("key") String key);
```

锁键构造：`clipNo + "\u0001" + tagCode + "\u0001" + (targetId == null ? "" : targetId)`。

### 5.5 Service `TagModifyRecordServiceImpl`（核心）

`submitBatch` 新流程（单事务，`@Transactional` 不变）：

```
① 批量上限 / 登录态 / 逐条校验归一化            —— 不变
② 批内处理（仅 CREATE，替换现 mergeOverlappingCreates）：
   按 (clipNo, tagCode, targetId) 分组，组内按数组顺序处理，维护「存活列表」：
     对当前记录 r：
       - 存活列表中与 r 同值且区间重叠者 → 并集合并到该存活记录
         （取最小起/最大止，重算 identity_hash；因区间扩大需链式复查其他存活者）；
         r 被吸收，处理下一条；
       - 存活列表中与 r 异值且区间重叠者 → 该存活者被覆盖（移出列表），继续复查；
       - 无重叠 → r 加入存活列表。
   非 CREATE 记录不参与，原样保留。                        【决策 7/8/9】
③ 对每条存活记录分发：
   CREATE：
     a. 结果表查重（同键区间完全相同 → 30137）          —— 不变
     b. 咨询锁 lockTargetKey（同批多键时按键排序后依次加锁，防死锁）
     c. selectInflightByTargetKey 查在途（先加锁后读）
     d. 过滤区间重叠（含共端点，复用 isIntervalOverlapped）
     e. 重叠者逐条置废弃：status=4、updater=操作人、updateTime=now
     f. 新记录入待插入列表
   UPDATE/DELETE：直接入待插入列表                        —— 不变（决策 6）
④ 批内身份指纹兜底查重                                    —— 不变
⑤ 先逐条执行废弃 update（列表按记录 id 去重——同批多个不相交存活记录
   可能命中同一条在途记录，收集阶段彼此不可见，不去重会重复 update），
   再 insertBatch 新记录。
   ⚠ 顺序不可反：唯一索引违例在 INSERT 语句执行时刻检查，
   必须先把冲突在途记录置为状态 4（移出索引谓词）再插入，否则撞唯一约束。
   （原「合并更新在途记录」的 toUpdateList 路径删除）
```

日志补充：`提交 n 条，批内归并后 m 条，新增 x 条，废弃在途 y 条，操作人 z`。

### 5.6 /page 查询

- `recordStatus` 合法性提示改为「仅支持 1/2/3/4」（枚举自动支持 4）。
- 查询本身无需改动（`eqIfPresent` 透传）。

### 5.7 Controller

无签名变化，无注解变化。

---

## 模块六：并发设计

| 竞态 | 机制 |
|---|---|
| 两人同时提交同目标（在途为空，双插入） | 咨询锁按键串行：后到者加锁后能读到先到者已插入的记录 → 正常废弃；两者均提交时唯一索引兜底 |
| 两人同时提交，互相废弃/双插入 | 同上：锁内「读在途 → 废弃 → 插入」是串行原子段 |
| 同批多键加锁顺序不一致 → 死锁 | 批内按键字符串排序后依次加锁 |
| 确认阶段并发（后续） | 本期不涉及；确认接口实现时沿用设计稿 §6.3 行锁 + 快照校验 |

- 咨询锁为**事务级**（`pg_advisory_xact_lock`），COMMIT/ROLLBACK 自动释放，无需手动解锁；锁粒度为目标键，不相交区间、不同标签互不阻塞。同批多个同键存活记录重复加锁安全（咨询锁可重入，事务结束统一释放）。
- 锁调用必须与查写位于**同一 PG 连接/同一事务**（经同一 Mapper、同一 `@Transactional`，现状满足）；`hashtextextended` 不同键哈希碰撞只会造成假串行，不影响正确性。
- 不用 `SELECT FOR UPDATE` 的原因：在途为空时锁不住「空集」，双插入竞态仍在；咨询锁锁的是键而非行。
- 前提：单 PG 实例（现状满足）；若未来分库需重评。

---

## 模块七：前端变更（cloud_viewer）

### 7.1 `src/services/tagModifyApi.ts`

- `RecordStatus` 值域 `1|2|3` → `1|2|3|4`，注释补「4=已废弃」。
- 请求/响应结构无变化。
- mock 分支（`MOCK=false` 默认关闭）同步语义：同键同区间重复提交改为「废弃旧条 + 新增新条」，保持演示一致（低优先级）。

### 7.2 `src/pages/ViewerPage/components/workbench/TagModifyList.tsx`

- `RowStatus` 增加 `'superseded'`；`statusToSaved`：`status === 4 → 'superseded'`。
- `STATUS_OPTIONS` / `STATUS_CN` 增加「已废弃」筛选项与文案。
- 已废弃行状态徽标加 `title` 提示：「该记录已被同目标更晚的提交覆盖」。

### 7.3 `src/styles/annotation.css`

- 新增 `.tm-status.superseded` 样式（灰色系，对齐现有 submitted/confirmed/cancelled 徽标规格）。

---

## 模块八：验收用例

前置：clip=C，标签=T（ENUM），目标 target=X（无 target 场景同等覆盖一遍）。

| # | 步骤 | 预期 |
|---|---|---|
| 1 | A 提交 CREATE v1 [f1,f4] | 成功，记录 #1 状态 1 |
| 2 | B 提交 CREATE v1 [f1,f4]（同值同区间） | 成功；#1 状态变 4、updater=B 的用户 ID；新记录 #2 状态 1、操作人 B |
| 3 | C 提交 CREATE v2 [f1,f4]（异值同区间） | 成功；#2 废弃；#3 落库 |
| 4 | D 提交 CREATE v1 [f3,f6]（部分重叠） | 成功；#3 **整条**废弃；#4 = v1 [f3,f6] |
| 5 | E 提交 CREATE v1 [f10,f12]（不相交） | 成功；#4 不受影响，两条并存 |
| 6 | 同批提交 [v1 f1-f4, v1 f3-f5] | 落库 1 条：v1 [f1,f5] |
| 7 | 同批提交 [v1 f1-f4, v2 f3-f5] | 落库 1 条：v2 [f3,f5]（后者覆盖） |
| 8 | 同批提交 [v1 f1-f3, v1 f6-f9] | 落库 2 条 |
| 9 | 结果表已有 v1 [f1,f4] 时提交同键同区间 | 拒绝 30137「数据已经存在」 |
| 10 | A 覆盖自己的在途记录 | 成功，旧记录废弃（不再出现 30138） |
| 11 | 两个客户端毫秒级并发提交同键 | 最终仅 1 条状态 1，另一条状态 4；无异常、无重复 |
| 12 | /page?recordStatus=4 | 可筛出废弃记录，操作人为原提交人 |
| 13 | 前端列表 | 废弃记录展示「已废弃」灰色徽标，可筛选 |

---

## 模块九：改动文件清单

**后端**（`/Users/deepway/workshop/gitcode/adc-data-mining/adc-data-mining-server`）：

| 文件 | 改动 |
|---|---|
| `src/main/resources/sql/tag-management/tag_modify_record.sql` | CHECK 约束与注释扩至状态 4（已完成）；存量库按 §4.1 删表重建，无增量脚本 |
| `enums/tag/TagModifyRecordStatusEnum.java` | 增 SUPERSEDED(4) |
| `enums/ErrorCodeConstants.java` | 删 30138 |
| `dal/mapper/tag/TagModifyRecordMapper.java` | 增咨询锁方法 |
| `repository/tag/TagModifyRecordRepository.java` | 增 selectInflightByTargetKey |
| `service/impl/TagModifyRecordServiceImpl.java` | 批内处理重写 + CREATE 分发重写（废弃-插入） |

**前端**（`/Users/deepway/workshop/gitcode/cloud_viewer_item/clip-viewer/studio/cloud_viewer`）：

| 文件 | 改动 |
|---|---|
| `src/services/tagModifyApi.ts` | RecordStatus 值域 |
| `src/pages/ViewerPage/components/workbench/TagModifyList.tsx` | 已废弃状态展示与筛选 |
| `src/styles/annotation.css` | 废弃徽标样式 |

### 9.1 部署顺序（强约束）

```
① DDL（删表重建，CHECK 含 1-4） → ② 后端发版 → ③ 前端发版（③ 可与 ② 同时）
```

- 后端先于 DDL 上线：表不存在（或旧表 CHECK 不含 4），提交直接报错——**① 必须先于 ②**。
- 前端先于后端上线无风险：状态 4 不会出现，新增的「已废弃」展示逻辑向前兼容。
- 后端先于前端上线有短暂窗口：前端 `statusToSaved` 兜底分支会把状态 4 误显示为「待确认」，故 ② ③ 尽量同批。

---

## 模块十：风险与遗留

| 项 | 说明 |
|---|---|
| 跨批同值重叠「覆盖」而非「并集」 | 与批内行为有意区分（已确认）。若后续反馈体验问题再议 |
| 结果表查重只拦「区间完全相同」 | 与结果表既有数据**部分重叠**的 CREATE 不被拦截（现状行为，本期不改），靠确认阶段快照一致性校验收敛 |
| `updater` 存覆盖者用户 ID（数字） | 框架约定 `Long.toString(loginUserId)`，非昵称；覆盖者姓名可见于新记录的 `operatorName`，不额外反查 |
| UPDATE/DELETE 粗糙点遗留 | 跨批同身份撞唯一索引仍是裸 DB 错误；随确认阶段接口 + source_identity 一并解决 |
| 确认/撤销接口未实现 | 本方案不依赖其落地；确认实现时同目标在途记录已恒两两不相交（重叠即覆盖），多人确认冲突的仲裁逻辑天然简化 |
| 乒乓覆盖 | A/B 反复覆盖对方：均发生在待确认阶段、未生效、全程留痕，可接受 |
| 30138 编号 | 永久保留不复用 |
