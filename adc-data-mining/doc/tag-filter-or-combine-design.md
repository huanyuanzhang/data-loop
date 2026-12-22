# 标签查询组间 OR 组合语义设计方案（含跨行域组间 OR）

> 适用范围：统一宽表查询路径（`TaggingSourceAdapter.queryUnified` → `TagFormRouter.splitByRowDomain` → `TaggingQueryBuilder.buildUnifiedWhereClause`，目标表 `v_tag_result_frame`）
> 前置阅读：`tag-cross-row-and-semantics.md`（行域模型与 HAVING 跨行求交语义）

## 当前实现约定

- 本文保留需求与选型过程；当前入口顺序以 §4.2 为准：原始协议校验 → 保序行域归一化 → 左结合折叠 → 跨域/结构校验 → 行域拆分与 SQL 编译。
- `logic` 仅组内，`joiner` 仅顶层、缺省 AND、首组忽略；纯 AND 的兼容目标是筛选语义与单扫描形态，不保留已确认错误的 SQL，也不承诺 dt 恢复后字节不变。
- 身份簇内要求同行；**所有身份簇之间跨行 AND**（每个身份叶子+跟随属性 = 一个目标物的完整描述，每个目标物都需在 clip 的某行命中；OR 只由显式 logic:OR 产生）；不保证不同 target_id 或同帧。AND 直接 conditions 在集合编译中不能逐叶拆散；纯 AND 容器的子组独立判行域。
- **SQL 扁平化（2026-09-22）**：现状渲染路径的 `tagWhereClause` 为完整单扫描 SELECT（dt 占位、dataset semi-join、双向游标由 Java 内嵌渲染，预过滤按断言单元 OR 切分），XML `tagSearchClipUnified`/`tagSearchCountUnified` 以 OGNL `startsWith('SELECT')` 判别直作子查询（外层仅分页 / `COUNT(*)` 包装）；块级布尔编译片段仍为 `clip_id IN (…)` 谓词片段，走 `unifiedFilter` 外套骨架。
- Phase 1 + Phase 2 已接入同一链路，跨域灰度开关默认关闭；新的 20007 和 dt 预检不受旧 `tag-scope.enabled` 开关影响。
- **宽表 `dt` 分区列当前环境不可用**：统一路径每个扫描宽表的分支与 XML 骨架暂以 `1==1` 占位（代码/XML 保留 `dt BETWEEN`
  注释位，就绪后恢复）；collectTime 无法派生 dt 时仍在查库前拒绝（10007），不得据占位 SQL 做性能结论。
- 本文 SQL 展示结构与逻辑；示例中的文字值用于阅读，实际实现通过 `#{query.tagValues[i]}` 绑定，不拼接用户值。

## 1. 问题定义

### 1.1 改造前行为

引入 joiner 之前，顶层 `tagFilter` 数组的组间关系**固定 AND**：

- `TagFormRouter.route` 将分组列表包装为合成 AND 树；
- `splitByRowDomain` 逐组处理，多行域组之间由 `buildUnifiedWhereClause` 渲染为「组间 OR 预过滤 + GROUP BY clip_id HAVING」——即**行域组之间是 clip 级 AND**；
- 顶层组的 `logic` 字段只作用于**组内** conditions/children 之间的连接。

### 1.2 用户诉求

入参为顶层平铺三组（每组一个条件），期望语义为左结合的 `(A OR B) AND C`——先满足 A or B，再与 C 求交：

```json
"tagFilter": [
  { "logic": "AND", "conditions": [vehicle=小型车] },
  { "logic": "OR",  "conditions": [cycling=两轮骑行] },
  { "logic": "AND", "conditions": [weather=晴天] }
]
```

改造前实际语义 = `A AND B AND C`：组2 是单条件 OR 组，组内 OR 无可连接对象，顶层组间又固定 AND，**OR 意图被完全忽略**。

### 1.3 实际场景约束

实际业务中**会出现跨行域组间 OR**（例如：参与者行条件 OR 自车行条件）。必须保留各分支的行域与内部存在性约束：纯行级谓词可以带各自行域直接 OR，含跨行 AND 的块则不能退化成一个行级谓词（见 §5.3）。本方案以 clip 集合语义为基准，当前对跨行域 OR 采用 UNION，将其作为核心设计目标。

## 2. 语义澄清与解析规则选型

### 2.1 两种候选解析规则（结果集不同）

`A OR B AND C` 存在两种经典解析规则：

| 规则 | 括号展开 | 集合语义 | 直观解读 |
|---|---|---|---|
| 从左到右（左结合） | `(A OR B) AND C` | `S(A) ∪ S(B)` 先并，再 `∩ S(C)` | C 约束**所有**分支 |
| AND 优先（SQL/布尔代数标准） | `A OR (B AND C)` | `S(A) ∪ (S(B) ∩ S(C))` | C 只约束 B 分支 |

结果差异示例（A=小型车、B=骑行者、C=晴天）：

| clip | 数据 | 左结合 `(A∨B)∧C` | AND 优先 `A∨(B∧C)` |
|---|---|---|---|
| clip1 | 有小型车(A✓)，雨天(C✗) | ✗ 被 C 拦掉 | ✓ A 单独命中 |
| clip2 | 有骑行者(B✓)，晴天(C✓) | ✓ | ✓ |

差异集中在「满足 A 但不满足 C」的 clip：AND 优先命中、左结合不命中。这是业务语义选择，非实现细节。

### 2.2 选型结论：左结合（业务确认）

**本方案采用从左到右（左结合）**：`A OR B AND C` = `(A OR B) AND C`——业务要求后置 AND 条件（如天气、场景类约束）作用于所有 OR 分支。

- AND 优先的「按 OR 切段 + 段内 AND 聚块单查 + 段间 UNION」实现虽更简单（跨行域问题自然消解、无 scene 外提陷阱），但其语义为「C 只约束相邻 AND 链」，与业务要求不符，**排除**；
- 若前端需要「满足 A，或同时满足 B 与 C」，应把 B/C 放入 AND 容器 D 的 `children`，顶层传 `[A,D]` 且 `D.joiner=OR`，显式表达 `A OR (B AND C)`，不改变解析规则；
- SQL 是声明式的，`(A OR B) AND C` 的结果与求值顺序无关，要表达的是**括号优先级**（先并后交），物理执行由优化器决定；
- 顶层平铺左结合序列与嵌套树同构：`A OR B AND C` ≡ 顶层 `AND( OR(A, B), C )`，协议落地的本质是把左结合序列折叠为现有递归树可表达的形态，再为编译器增加块级布尔组合能力。

### 2.3 左结合的一般化规则与被否决的「按 AND 拍平」简化

左结合是对**整个** joiner 序列逐个折叠，不是「OR 优先级高于 AND」。二者只在 `A OR B AND C` 上巧合一致，`A AND B OR C` 即分叉：

| 序列 | 左结合（本方案） | 「按 AND 切段、段内 OR」 |
|---|---|---|
| `A OR B AND C` | `(A OR B) AND C` | `(A OR B) AND C`（巧合一致） |
| `A AND B OR C` | `(A AND B) OR C`（**顶层 OR**） | `A AND (B OR C)`（语义不同） |

由此明确两条硬约束：

1. **折叠结果的根节点可能是 OrNode**（如 `A AND B OR C` = `OR(AND(A,B), C)`、`A OR B AND C OR D` = `OR(AND(OR(A,B),C), D)`）。编译器必须支持顶层 OrNode，不能假设根一定是 AND；
2. **否决「把所有 AND 条件抽出来拍平成单层 AND（交集）」的简化**：它等价于「OR 优先级高于 AND」，会在 `A AND B OR C` 上偏离已定的左结合语义，且**无法表达顶层 OR**（如 `(A AND B) OR C`）——而跨行域顶层 OR 是已确认的真实场景（§1.3）；此外把现状「同表多组一次扫描 HAVING 求交」强行拆成多子查询 `IN` 交会造成性能回退。因此块级布尔树按 §5 递归编译，`AndNode` 因子求交只是其中一条规则，而非全局形态。

## 3. 方案总览（两层递进）

| 阶段 | 内容 | 支持范围 | 改动量 |
|---|---|---|---|
| Phase 1 | `joiner` 协议 + 顶层左结合折叠 → 归一化为组内 OR | 同行域 OR 块（如 A、B 同为参与者标签） | 小（协议 + 折叠预处理 + 校验） |
| Phase 2 | clip 集合布尔代数编译器（UNION / IN 组合） | **跨行域组间 OR**（通用解） | 大（SQL 编译器重构 + 分页/count 全量回归） |

Phase 1 先闭环本场景并保证协议向后兼容；Phase 2 解锁跨行域 OR。两者共用同一折叠层。

## 4. Phase 1：joiner 协议 + 顶层左结合折叠

### 4.1 协议定义（向后兼容）

`ConditionGroupReqVO` 新增可选字段 `joiner`（枚举 AND/OR，缺省 AND），语义 = **该组与前一个累积块之间的连接词**，第一个顶层组的 joiner 忽略。不复用 `logic`（`logic` 保持组内语义），缺省值维持原有组间 AND 规则。

```json
"tagFilter": [
  { "logic": "AND", "conditions": [vehicle=小型车] },
  { "logic": "AND", "joiner": "OR", "conditions": [cycling=两轮骑行] },
  { "logic": "AND", "joiner": "AND", "conditions": [weather=晴天] }
]
```

### 4.2 折叠算法（保序归一化之后，行域拆分之前）

代码库条件树无独立 `AndNode/OrNode`，完全由 `ConditionGroupReqVO`（`@Data` class，字段 `logic` / `conditions` / `children`）递归嵌套表达。因此折叠分两步：先用**折叠期内部 `Node` 模型**做左结合（避免「fold 造出的合成组」与「用户 conditions 为空、仅有 children 的原始组」混淆），再转回 `ConditionGroupReqVO` 下发。

新增 `TagFilterFolder`（`service/adapter/tagging` 包），核心逻辑：

```java
// 折叠期内部模型，转换完即丢弃
sealed interface Node permits Leaf, And, Or {}
record Leaf(ConditionGroupReqVO group) implements Node {}   // 用户原始组
record And(List<Node> factors)         implements Node {}   // fold 造的 AND 复合
record Or (List<Node> operands)        implements Node {}   // fold 造的 OR 复合

List<ConditionGroupReqVO> fold(List<ConditionGroupReqVO> tagFilter):
  if size <= 1: return tagFilter
  if 无任一有效 joiner==OR: return tagFilter      // 首组 joiner 忽略，纯 AND 原样返回
  acc = Leaf(组0)                                 // 第 0 组 joiner 忽略
  for i in 1..n:
      acc = combine(joinerOf(组i), acc, Leaf(组i)) // 左结合
  if acc is And: return acc.factors.map(toGroup)  // 顶层 AND → 拍平脊柱为组间 AND 因子列表
  else:          return [ toGroup(acc) ]          // 顶层 OR（如 A AND B OR C）→ 单组整体下发

combine(joiner, acc, right):                       // 同 logic 并入，结合律拍平，防深层嵌套
  OR : acc is Or  ? Or(acc.operands + right) : Or([acc, right])
  AND: acc is And ? And(acc.factors + right)  : And([acc, right])

toGroup(node):                                     // Node → ConditionGroupReqVO
  Leaf → 原始组
  Or   → of(OR,  [], operands.map(toGroup))        // conditions 为空、children 承载操作数
  And  → of(AND, [], factors.map(toGroup))
```

折叠推演（本例 `A(缺省) → B(OR) → C(AND)`）：

| 步骤 | acc |
|---|---|
| init | `Leaf(A)` |
| B, OR | `Or[A, B]` |
| C, AND | `And[ Or[A,B], C ]` |

根为 `And` → 拍平输出 `[ OR组(A,B), C ]`（组间 AND），其中 `OR组(A,B) = of(OR, [], [组A, 组B])`——即 `(A OR B) AND C`。

左结合一般性验证：`A AND B OR C` → `Or[ And[A,B], C ]`，根为 `Or` → 输出单元素 `[ of(OR,[],[ AND组(A,B), C ]) ]`（顶层 OR），符合 §2.3「折叠结果根可能是 OrNode」硬约束。

统一接入顺序（引擎预检、任务创建、`TaggingSourceAdapter.queryUnified` / `doCount`）：

```text
原始 tagFilter
  → validateProtocol（禁止嵌套 joiner）
  → normalizeFrameGrouping（按原序归入已判定行域，不重排身份与属性）
  → TagFilterFolder.fold（顶层 joiner 左结合）
  → validateCrossDomainOr（跨域开关与结构上限）
  → splitByRowDomain / 集合编译（旧 route 守卫按旧 enabled 开关保留）
```

入口同时解析 collectTime，缺少 dt 必须在查库前拒绝。引擎先执行原始协议校验，不允许归一化合成的容器掩盖非法嵌套 joiner。

下游约束：

- `route` 处理折叠后的 AND 因子列表，OR 块保留整体，不改变括号。
- `normalizeFrameGrouping` 不展开 OR 组；AND 拆分时保留叶子相对顺序。缺省/显式 AND 都输出相邻 AND 因子；joiner=OR 的组拆分后以 AND 容器承载整块。
- `splitByRowDomain` 递归展开纯 AND 容器，各子组独立确定 `target_id` 谓词；OR 组不拆为 AND。跨域 OR 由集合编译器逐分支处理，不能用整个 OR 范围并集统一覆盖行域。

约束：

- 顶层始终左结合：`A OR B AND C` = `(A OR B) AND C`，`A AND B OR C` = `(A AND B) OR C`；其他括号由 `children` 表达；
- 折叠不改变任何组内结构（conditions/children 原样保留），`joiner` 仅顶层有效，出现在 children 内由协议校验层拒绝；
- 属性绑定仅发生在同一 AND 组的直接 conditions 内。children 不隐式继承父身份；集合编译的 `flattenBlockMembers` 对 AND conditions 整组保留，仅 OR conditions 逐叶转为并集操作数。

### 4.3 行域一致性校验（Phase 1 边界守卫）

折叠出的每个 OR 块，收集块内全部叶子条件的 TagScope 并集：

- 全部落同一行域（如均为 TARGET）→ 归一化为**一个 OR 组整组下发**，走现有链路：
  - `splitByRowDomain`：OR 组不拆，纯 TARGET 块判定为 `IS_NOT_NULL` 整组下发；
  - `buildRowDomainExpr` 对纯行级 OR 保持结构（含跨行 AND 子树则用复合 HAVING）：`(target_id IS NOT NULL AND (extra[cycling]='两轮骑行' OR extra[vehicle]='小型车'))`；
  - 生成 SQL（scene 条件经 EGO 提取进外部 WHERE）：

```sql
clip_id IN (SELECT clip_id FROM test.v_tag_result_frame
 WHERE 1==1  -- dt 就绪后改回 dt BETWEEN ? AND ?
   AND scene_tags['tag_environment_weather'] = '晴天'
   AND (target_id IS NOT NULL
        AND (extra_tags[...cycling]='两轮骑行' OR extra_tags[...vehicle]='小型车'))
 GROUP BY clip_id
 HAVING SUM(CASE WHEN (target_id IS NOT NULL AND (...OR...)) THEN 1 ELSE 0 END) > 0)
```

  即 `(A OR B) AND C`。等价性依据：OR 块内条件同属一个行域时，「存在一行满足 A 或存在一行满足 B」≡「存在一行满足 A∨B」（存在量词对析取可分配），HAVING 断言的正是后者。

- **跨行域（Phase 2 未启用时）→ 拒绝**：返回新错误码 **20007**（`FORM_REJECTED_CROSS_DOMAIN_OR`，风格对齐 `QueryEngineErrorCodeEnum` 现有 20004/20005；⚠️ 20006 已被 `CONDITION_RANGE_INVALID`「区间值非法」占用，不可复用），提示「OR 块内包含分属自车行/参与者行的条件，暂不支持，请调整条件」。

## 5. Phase 2：跨行域组间 OR —— clip 集合布尔代数

### 5.1 块级布尔模型

把折叠后的条件树编译为**块级布尔表达式**（操作数为 clip_id 集合）：

```text
Node  ::= Leaf(RowDomainGroup…) | AndNode(children) | OrNode(children)
SetExpr ::= 每个块（或块的布尔组合）编译为一个 clip_id 集合子查询
```

叶子块的内部语义不变：仍是现有「行域谓词 + 组内条件树 + GROUP BY clip_id HAVING 跨行求交」。

### 5.2 编译规则（递归下降 compile(node) → clip_id 集合 SQL）

编译入口对折叠后的块级布尔树递归下降，每个节点产出一段「返回单列 clip_id 的集合 SQL」：

```text
compile(node):
  case Leaf(rowDomainGroups…):
      → 现状单子查询：WHERE 组间 OR 预过滤 + GROUP BY clip_id HAVING 组间 AND
        （复用 buildUnifiedWhereClause 收集器，保留身份簇与各自行域）
  case OrNode(children):
      若整个块不含跨行域 OR：
        → 单扫描渲染；纯谓词用行级 OR，含跨行 AND 子树用复合 HAVING
      否则（含跨行域 OR）：
        → SELECT clip_id FROM ( compile(c1) UNION compile(c2) … ) t
  case AndNode(children):
      1) 把因子分两堆：
         - 「可单扫描的同表 Leaf / 同行域 OR 谓词」→ 合并进【一个】现状子查询
           （多行域组走组间 OR 预过滤 + HAVING 组间 AND，仍是一次扫描）
         - 其余（跨行域 OrNode / 需独立集合的因子）→ 各自 compile 成子查询
      2) 输出：clip_id IN (合并子查询) AND clip_id IN (compile(独立因子1)) AND …
         （只有单个合并因子、无独立因子时省去外层 IN 嵌套，与现状一致）
```

要点：

- **同行域 OR 不升 UNION**：纯谓词可直接行级 OR，包含多个身份簇的分支可在一次扫描内用复合 HAVING，不能把跨行簇退化成同行 AND；
- **纯 AND 主路径保留单扫描**：同表因子仍合并处理；修复身份簇与行域隔离（以及 dt 占位恢复）后不要求历史错误 SQL 字节不变；
- **集合交按需付费**：只有出现跨行域 OrNode 时才拆独立子查询做 `IN` 交。

### 5.3 跨行域 OR 的正确性论证

设块1 = 自车行条件（IS_NULL 行域，内部可能含跨行 HAVING），块2 = 参与者行条件（IS_NOT_NULL）：

- **行级不可行**：若块1/块2 内部含「跨行 AND」语义（如参与者块要求 clip 内两个不同参与者行分别命中），它已经不是单行谓词而是集合表达式（GROUP BY … HAVING …），两个集合表达式无法在行级 WHERE 里做 OR——行级混排要么恒空要么语义错；
- **集合级可行**：`S(块1) ∪ S(块2)` 中每个块独立编译（各带自己的 target_id 谓词与 HAVING），UNION 保留任一块命中的 clip_id，恰为组间 OR 语义；
- **行级 OR 优化项（可选）**：当参与 OR 的所有块都是「单行域纯谓词」（组内无跨行 AND）时，可降级为同一子查询内的行级互斥分支 OR（`(target_id IS NULL AND …) OR (target_id IS NOT NULL AND …)`），省去多子查询。作为性能优化保留，正确性以集合级为基准。

### 5.4 scene 外提边界（EGO 条件外提规则收紧）

现状 `buildEgoRowDomainExpr` 把 scene_tags 条件外提到子查询外部 WHERE（scene 全行冗余）。布尔组合下外提规则收紧为：

- 仅当 scene 条件约束**当前 AND 作用域所有分支**时，才可在该作用域内外提：`(S_A ∪ S_B) ∩ S_C` 中 C 的 scene 条件外提后语义不变；
- scene 条件位于 **OR 分支内部**时必须留在该分支的子查询内，不得外提到并集外层（否则会把 `(A OR B(scene))` 改写成 `(A AND scene) OR (B AND scene)`，语义错）。

### 5.5 游标与分页

- 现状完整 SELECT 路径的游标由 Java 内嵌渲染（双向 `renderCursorCondition`，`#{query.cursor}`），count 以无游标参数重建同一 SELECT；块级布尔编译路径的游标仅在 XML 最外层生效（`cursorCondition` include 作用于最终结果集），不重复进入 UNION 分支；
- `dt` 分区条件需覆盖每个扫描宽表的子查询（现状完整 SELECT 路径 dt 位于唯一内嵌 WHERE；块级路径外层骨架与各扫描分支都要带，非相关子查询不会继承外层 dt）；**当前环境宽表 dt 列不可用，
  各扫描与 XML 骨架暂以 `1==1` 占位**（代码与 XML 内保留 `dt BETWEEN` 注释位，就绪后一处开关式恢复）。
  缺 collectTime 时仍入口拒绝（10007）+ builder 硬保护；XML 在缺标签条件时兜底 `1=0`；
  ⚠️ 占位期间无分区裁剪，全表扫描风险需由 dataset 子查询与限流/超时兼容，不得当作性能基线；
- LIMIT 和排序位于 XML 最外层；当前统一路径 OFFSET 未启用，继续使用双向游标和既有 look-ahead。

### 5.6 count 路径对齐

`doCount` 复用 `buildUnifiedQuery`，以无游标、无分页参数重新构建同一标签筛选。`tagSearchCountUnified` 双分支：完整 SELECT（`startsWith('SELECT')` 判别）为 `SELECT COUNT(*) FROM ( tagWhereClause ) t`（dataset/dt 内嵌、天然无游标）；块级片段为独立 `COUNT(DISTINCT clip_id)` + 共用 `unifiedFilter`（保证 datasetId/versionId 和 tagWhereClause 一致，dt 就绪后同一片段同时承载分区条件）。count 不含 LIMIT、排序或游标。

此约定是标签 adapter 的全量 count；策略 D 的响应 `total` 仍为本页数量、`totalPages=0`，本次没有改成全量交集统计，不能据此宣称所有分页接口 total 与 dedicated count 相等。

### 5.7 校验与守卫

| 项 | 规则 |
|---|---|
| OR 块内否定 | 旧 enabled 开关开启时，在折叠树上运行 `findOrNegationTag`，保留 20004 守卫；本次未重做否定语义 |
| 未知 / 多范围 / 纯 FRAME | 不单独触发跨域拒绝；所在组仍由现有路由判定，不能承诺混合组统一 NONE 或绝不漏召 |
| frame-driven 形态判定（20005） | 保留旧 enabled 开关控制的 route 守卫，不改旧分阶段执行模型 |
| 结构上限 | 存在跨域 OR 且开关开启时检查整棵折叠树：深度 ≤ 3、OR 分支数 ≤ 8，超限 20007 |
| 行域校验 | 灰度开关关闭返回 20007；开启后 UNION 编译；不受旧 enabled 开关短路 |
| 协议 / dt | 原始嵌套 joiner 返回 20007；collectTime 无法派生 dt 返回 10007；均在执行器前拒绝，不计源失败 |
| count / intersectClipIds 的 20007 | 抛业务错误 FORM_REJECTED（30004），不能静默转 total=0 或空桶 |

### 5.8 编译示例：`(vehicle OR cycling) AND weather`

> 业务意图「小型车或两轮骑行的参与者，且天气晴天」。vehicle、cycling 同属参与者行（TARGET，同行域），weather 为 EGO scene。

joiner 入参（左结合序列 vehicle → cycling(OR) → weather(AND)，折叠为 `AND( OR(vehicle,cycling), weather )`）：

```json
"tagFilter": [
  { "logic": "AND", "conditions": [ { "field": "tag_participant_type_vehicle", "operator": "EQ", "value": "小型车" } ] },
  { "logic": "AND", "joiner": "OR",  "conditions": [ { "field": "tag_participant_type_cycling", "operator": "EQ", "value": "两轮骑行" } ] },
  { "logic": "AND", "joiner": "AND", "conditions": [ { "field": "tag_environment_weather", "operator": "EQ", "value": "晴天" } ] }
]
```

compile 过程：

- `OR(vehicle, cycling)`：两者同为参与者行 → 按 §5.2 降级为行级 OR 谓词叶子，不升 UNION；
- `weather`：EGO scene → AndNode 顶层因子，外提到子查询外部 WHERE（对所有 OR 分支生效，§5.4 合规）；
- AndNode 只有一个单扫描因子（含 scene 外提）→ 单子查询，无需 `IN` 交。

编译 SQL 结构示例（单合并因子且无独立因子时省去外层 `IN` 嵌套，现状路径直出完整 SELECT，与 §4.3 相同的筛选语义；仅块级多因子场景才包 `clip_id IN (…)`）：

```sql
SELECT clip_id FROM test.v_tag_result_frame
WHERE 1==1  -- dt 就绪后改回 dt BETWEEN #{query.dtStart} AND #{query.dtEnd}
  AND scene_tags['tag_environment_weather'] = '晴天'
  AND (target_id IS NOT NULL
       AND (extra_tags['tag_participant_type_vehicle'] = '小型车'
            OR extra_tags['tag_participant_type_cycling'] = '两轮骑行'))
GROUP BY clip_id
HAVING SUM(CASE WHEN (target_id IS NOT NULL
             AND (extra_tags['tag_participant_type_vehicle'] = '小型车'
                  OR extra_tags['tag_participant_type_cycling'] = '两轮骑行')) THEN 1 ELSE 0 END) > 0
```

对照：若 weather 与 vehicle 处于同一 AND 块再 OR cycling（顶层 OR，`(weather AND vehicle) OR cycling`），则 weather 落入 OR 分支内**不得外提**（§5.4），且 weather(EGO)+vehicle(TARGET) 与 cycling(TARGET) 跨行域 → 走 UNION 两块各自 `GROUP BY … HAVING` 编译。

### 5.9 编译示例（跨行域 OR → UNION）：`(晴天 OR 小型车) AND 两轮骑行`

折叠树 = `AND( OR(晴天, 小型车), 两轮骑行 )`。OR 块内 **晴天是 EGO scene、小型车是 TARGET → 跨行域**，当前按 §5.2 走 UNION，各分支保留独立谓词；再与两轮骑行（单扫描 leaf）`IN` 求交，即 `(S晴天 ∪ S小型车) ∩ S两轮骑行`：

```sql
SELECT DISTINCT clip_id FROM test.v_tag_result_frame
WHERE 1==1  -- dt 就绪后改回 dt BETWEEN #{query.dtStart} AND #{query.dtEnd}
  AND clip_id > #{query.cursor}                     -- 游标外提最外层（§5.5）
  AND clip_id IN (                             -- 因子1：(晴天 OR 小型车) 跨行域 → UNION
        SELECT clip_id FROM (
          SELECT clip_id FROM test.v_tag_result_frame
          WHERE 1==1  -- dt 就绪后改回 dt BETWEEN #{query.dtStart} AND #{query.dtEnd}
            AND scene_tags['tag_environment_weather'] = '晴天'
          GROUP BY clip_id
          UNION
          SELECT clip_id FROM test.v_tag_result_frame
          WHERE 1==1  -- dt 就绪后改回 dt BETWEEN #{query.dtStart} AND #{query.dtEnd}
            AND target_id IS NOT NULL
            AND extra_tags['tag_participant_type_vehicle'] = '小型车'
          GROUP BY clip_id
        ) t_or
      )
  AND clip_id IN (                             -- 因子2：两轮骑行（单扫描 leaf）
        SELECT clip_id FROM test.v_tag_result_frame
        WHERE 1==1  -- dt 就绪后改回 dt BETWEEN #{query.dtStart} AND #{query.dtEnd}
          AND target_id IS NOT NULL
          AND extra_tags['tag_participant_type_cycling'] = '两轮骑行'
        GROUP BY clip_id
      )
ORDER BY clip_id LIMIT #{query.limit}
```

入参形式（不新增 `joiner`，用现有 `children` 嵌套树直接表达，无左结合歧义）：

```json
"tagFilter": [
  { "logic": "AND",
    "conditions": [ { "field": "tag_participant_type_cycling", "operator": "EQ", "value": "两轮骑行" } ],
    "children": [
      { "logic": "OR", "conditions": [
          { "field": "tag_environment_weather", "operator": "EQ", "value": "晴天" },
          { "field": "tag_participant_type_vehicle", "operator": "EQ", "value": "小型车" }
      ] }
    ]
  }
]
```

> 注（2026-09-22 更新）：单扫描内「为每个身份簇/行域生成独立存在性断言、按布尔树组合 HAVING」已实现；其行级预过滤按断言单元 OR 切分（单元=簇内 AND 链/单叶子，结构无关安全超集，剪枝强于逐叶 OR），与 HAVING 断言树镜像。UNION 与单扫描的选择仍需比较实际执行计划；否定不能直接套用预过滤收紧，正确性基准是 clip 集合语义。

## 6. 性能与压测要点

- **多次扫描成本**：UNION 分支、独立 AND 因子及 XML 外层都可能扫描宽表，不能仅按两次单块查询估算。各扫描带 dt 是分区
  裁剪的前提，但**当前 dt 不可用、各扫描为 `1==1` 占位**，因此无任何分区裁剪，实际扫描量必须在 dt 恢复后由 EXPLAIN/压测确认；
- 对比备选 `clip_id IN (S1) OR clip_id IN (S2)`（依赖优化器改写 semi-join union）：SelectDB 对 OR 谓词的 union 改写能力有限，**显式 UNION 更可控**，以实测执行计划为准；
- 不受本次语义修正影响的 AND 形态保留单扫描策略；用语义、参数和子查询数量断言回归，不把错误行域或残留历史 dt 谓词的
  错误 SQL 固化为基线；
- 分页深翻页（游标推进）与 look-ahead 截断在 UNION 结构下的行为需回归。

## 7. 实施计划与测试计划

### 7.1 实施步骤

> 交付范围：本次迭代 **Phase 1 + Phase 2 一并实现**（同行域 OR 与跨行域 OR 一起落地）；`cross-domain-or-enabled` 仍作灰度开关，关闭时跨行域回落 20007。

**Phase 1（同行域 OR，复用单扫描路径）**

1. **协议层**：`ConditionGroupReqVO` 增加 `joiner` 字段（`@Schema`）；**service 层**入参校验（joiner 仅顶层组合法，组内出现即拒绝）；
2. **折叠层**：新增 `TagFilterFolder`（§4.2），产出组间 AND 因子列表 / 顶层 OR 单组；无 OR joiner 时原样返回（向后兼容）；
3. **错误码**：`QueryEngineErrorCodeEnum` 新增 `FORM_REJECTED_CROSS_DOMAIN_OR("20007",…)`（20006 已被区间值非法占用），`isDeterministic` 纳入确定性；文案见 §4.3；
4. **接入 + 校验**：引擎、任务创建及 adapter 遵循 §4.2 顺序；跨域开关关闭时在引擎预检返回 20007，不进入数据源执行器；
5. **文档**：源码 Schema 与本地设计文档描述 joiner 和 20007；外部 Apifox 发布需单独安排，本次未执行。

**Phase 2（跨行域 OR，通用解）**

6. **块级布尔编译器**：`TaggingQueryBuilder` 保留同表 AND 单扫描，跨域 OR→UNION、独立因子→IN 交；保留身份簇、隔离行域，
   集合路径游标仅外层 + 分区条件就绪后下推每次扫描（当前 `1==1` 占位）+ count 筛选对齐；
7. **开关**：`tag-scope.cross-domain-or-enabled`（默认 false → 关闭时跨行域回落 20007，灰度放开为 UNION 编译）。

### 7.2 改动文件清单

| 文件 | Phase | 改动 |
|---|---|---|
| `controller/vo/clip/ConditionGroupReqVO.java` | 1 | 新增 `joiner` 字段（`ConditionLogicEnum`，`@Schema`，缺省 AND）|
| `service/adapter/tagging/TagFilterFolder.java` | 1 | **新增**：左结合折叠器（§4.2 内部 Node 模型 + fold/combine/toGroup）|
| `enums/QueryEngineErrorCodeEnum.java` | 1 | 新增 20007；`isDeterministic` 纳入 |
| `service/adapter/impl/TaggingSourceAdapter.java` | 1/2 | query/count 共用原始校验 → 保序归一化 → fold → 跨域校验 |
| `service/adapter/tagging/TagFormRouter.java` | 1/2 | 保序归一化、递归 AND 容器行域拆分、跨域与结构守卫 |
| service 层（入参校验处） | 1 | joiner 仅顶层合法，组内出现即拒绝 |
| `service/adapter/tagging/TaggingQueryBuilder.java` | 2 | 集合编译、AND 直接 conditions 保留整簇、统一子查询分区条件暂以 `1==1` 占位 |
| `resources/mapper/selectdb/TagSearchMapper.xml` | 2 | 分页/count 共用 unifiedFilter，dataset + 标签条件一致（dt 注释待恢复），缺标签条件安全空集 |
| `config/TagScopeProperties.java` + `application*.yml` | 2 | `cross-domain-or-enabled` 开关 |
| 单测：`TagFilterFolderTest`（新增）/ `TagFormRouterTest` / `TaggingQueryBuilderTest` | 1/2 | 见 §7.3 |

> SQL 结构：同行域 OR 见 §4.3 / §5.8（单扫描）；跨行域 OR→UNION 见 §5.9。嵌套身份簇示例见前置文档。

### 7.3 测试计划

| 层 | 用例 |
|---|---|
| TagFilterFolderTest / TagFormRouterTest | 左结合两种次序、缺省/首组 joiner、嵌套协议、跨域开关与结构上限 |
| TaggingQueryBuilderTest | 身份+属性与 OR 子块共存、FRAME 归并保序、显式/缺省 AND、首 joiner 忽略、AND 容器各自行域、scene 分支隔离 |
| Adapter / MyBatis SQL 回归 | 原始与预归一化输入等价；page/count 捕获参数一致；每个扫描带 `1==1` 占位且不出 dt 谓词/绑定；dataset/version 一致；count 无游标/LIMIT；缺标签条件时 XML 兜底 1=0 |
| 引擎回归 | 旧 enabled=false 时 20007/10007 在执行器前拒绝；重复非法请求不进入熔断链；count/intersect 的 20007 抛 30004 |
| SelectDB 实测（待环境验证） | UNION / 单扫描 HAVING / OR-IN 计划对比；实际分区裁剪（需先恢复宽表 dt）；NEXT/PREV 深翻页与 look-ahead 无重无漏 |

## 8. 关键代码位置

- [TagFormRouter](../adc-data-mining-server/src/main/java/com/deepway/adc/datamini/service/adapter/tagging/TagFormRouter.java)：`normalizeFrameGrouping` 保序、`splitByRowDomain` 隔离行域、`validateCrossDomainOr` 校验。
- [TagFilterFolder](adc-data-mining-server/src/main/java/com/deepway/adc/datamini/service/adapter/tagging/TagFilterFolder.java)：原始协议校验与左结合折叠。
- [TaggingQueryBuilder](../adc-data-mining-server/src/main/java/com/deepway/adc/datamini/service/adapter/tagging/TaggingQueryBuilder.java)：`buildUnifiedWhereClause` 调度并产出完整单扫描 SELECT（`renderDatasetFilter`/`unifiedQueryHead` 内嵌 dataset 与游标）；`flattenBlockMembers` 保留 AND 直接条件；`buildClipLevelHaving` 逐簇断言（簇间 AND）+ 同遍收集行级单元供预过滤；`renderScanSetSql` 输出分区占位（dt 就绪后改回下推）。
- [TaggingSourceAdapter](../adc-data-mining-server/src/main/java/com/deepway/adc/datamini/service/adapter/impl/TaggingSourceAdapter.java)：`resolveUnifiedParts` / `buildUnifiedQuery` 为 query/count 共用入口。
- [QueryEngineImpl](../adc-data-mining-server/src/main/java/com/deepway/adc/datamini/service/support/impl/QueryEngineImpl.java)：原始协议与执行器前预检，count/intersect 拒绝通道。
- [TagSearchMapper.xml](../adc-data-mining-server/src/main/resources/mapper/selectdb/TagSearchMapper.xml)：统一分页/count 骨架及 `unifiedFilter`；`tagSearchClipUnified`/`tagSearchCountUnified` 以 `startsWith('SELECT')` 判别的完整 SELECT 扁平化双分支。

## 9. 一句话总结

joiner 保持左结合，先校验再保序归一化、折叠；身份簇内同行、所有身份簇之间跨行 AND（OR 只由显式 logic:OR 产生），分支各自行域，clip 集合语义负责跨行域组合。现状路径 tagWhereClause 为完整单扫描 SELECT（dt 占位/dataset/游标内嵌、XML 扁平化双分支），并以 UNION/IN 处理跨行域组合；宽表 dt 未就绪、各扫描暂以 `1==1` 占位。更长期可引入 RowPredicate /
ExistsRow / SetAnd / SetOr 类型化中间表示，减少按 VO 形状推断语义；本次不做完整编译器重构。
