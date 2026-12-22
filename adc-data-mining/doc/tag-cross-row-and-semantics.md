# 标签查询跨行 AND 语义说明：WHERE 组间 OR 预过滤 + HAVING 跨行求交

> 适用范围：统一宽表查询路径（`TaggingQueryBuilder.buildUnifiedWhereClause`，`v_tag_result_frame`）

## 最终语义与实现边界

本文以本节及身份锚规则为当前规范，后面的复核记录说明演进原因，不代表存在多套可选语义。

- `logic` 连接组内条件；顶层 `joiner` 缺省 AND、首组忽略，整个序列从左到右左结合。`A OR (B AND C)` 必须用 `children` 显式承载括号。
- 入口流水线统一为：**原始协议校验 → 保序 `normalizeFrameGrouping` → `fold` → 跨行域 OR / 结构校验 → 行域拆分与 SQL 编译**。非法嵌套 joiner 必须在结构变换前拒绝。
- 身份与属性绑定以同一 AND 组的直接 `conditions` 为边界；归一化保留同一行域内的原始相对顺序。集合编译不能逐叶拆散 AND 组的身份簇，`children` 不隐式继承父组身份。
- 纯 AND 容器的各个子组独立判断行域。缺省 AND、显式 AND、被忽略的首组 joiner 不得改变结果；OR 组拆分时须保留整块括号。
- 每个身份簇（身份+跟随属性）表示一个存在性约束，簇内同行；**所有身份簇之间跨行 AND**（每个身份叶子及跟随属性 = 一个目标物的完整描述，宽表一行仅承载一个目标物 → 每个目标物都需在 clip 的某行命中；OR 语义只由显式 `logic:OR` 产生）；**不强制不同 `target_id`，也不保证同帧**。需要实体去重计数或同帧语义时须另行建模。
- `scene_tags` 外提依赖同一 clip 所有行冗余一致，且仅限其所在 AND 作用域，不得跨 OR 分支外提。
- 统一宽表外层与每个扫描子查询都显式带分区过滤；**当前环境 `v_tag_result_frame` 的 dt 列不可用，SQL 暂以 `1==1` 占位**
  （与存量 DWD 路径一致，代码中保留 `dt BETWEEN` 注释位）；dt 就绪后必须同时回到外层骨架与每个扫描宽表分支。
  缺少 collectTime 时仍不得查库（预检 10007）；标签分页与 dedicated count 共享筛选条件，count 不含游标或分页。

## 背景

统一宽表 `v_tag_result_frame` 是**按 `target_id` 拆行**的行模型宽表：

- 每帧自车（EGO）对应 `target_id IS NULL` 的行；
- 每帧各参与者（TARGET）对应 `target_id IS NOT NULL` 的行；
- 同一个 clip 由多行组成。

`TagFormRouter.splitByRowDomain` 将入参条件按行域拆分为多个 `RowDomainGroup`（每组带 `TargetIdPredicate`），`TaggingQueryBuilder.buildUnifiedWhereClause` 负责把这些行域组渲染为 SQL 条件片段。

## 问题背景

用户入参为一个 AND 条件组（要求 2 个标签值都包含）：

| 条件 | 行域 | 命中行 |
|---|---|---|
| `tag_participant_type_vehicle = '小型车'` | 参与者行 | 「小型车参与者」那一行 |
| `tag_participant_type_cycling = '两轮骑行'` | 参与者行 | 「骑行参与者」那一行 |
| `tag_environment_weather = '晴天'` | EGO 行 | 自车行（scene_tags 全行冗余一致） |

设计目标 SQL（行级 OR 预过滤 + GROUP BY clip_id HAVING 跨行求交）：

```sql
SELECT clip_id FROM test.v_tag_result_frame
WHERE 1==1  -- dt 分区就绪后改为：dt BETWEEN ? AND ?
  AND scene_tags['tag_environment_weather'] = ?
  AND (target_id IS NOT NULL
       AND (extra_tags['tag_participant_type_vehicle'] = ?
         OR extra_tags['tag_participant_type_cycling'] = ?))
GROUP BY clip_id
HAVING SUM(CASE WHEN (target_id IS NOT NULL AND extra_tags['tag_participant_type_vehicle'] = ?) THEN 1 ELSE 0 END) > 0
   AND SUM(CASE WHEN (target_id IS NOT NULL AND extra_tags['tag_participant_type_cycling'] = ?) THEN 1 ELSE 0 END) > 0
```

疑问：两个目标物之间是 OR 关系，是否只要满足其中一个条件就能查出来，与入参 AND 语义不符？

## 历史复核（2026-09 用户实测）：组内多叶子曾被错误渲染为同行

上述 SQL 是**设计目标形态**，但修复前的实际产物并非如此：

- `splitByRowDomain` 对入参 AND 组不拆叶子——vehicle 与 cycling 同属一个参与者行域组；
- `buildRowDomainExpr` 把组内条件树渲染为**一个行级谓词**，即组内叶子「同一行 AND（同行共现）」。

用户实测（OR 复合组内含 AND 分支时）拿到的 SQL 片段：

```sql
-- 修复前实际产物：分支内两个标签要求同一行共现，两目标物分两行存储时恒空
(
  target_id IS NOT NULL
  AND (
    (
      extra_tags['tag_participant_type_cycling'] = '两轮骑行'
      AND extra_tags['tag_participant_type_vehicle'] = '小型车'
    )
    OR (
      extra_tags['tag_participant_type_vehicle'] = '大型车'
      AND extra_tags['tag_participant_type_cycling'] = '两轮骑行'
    )
  )
)
```

业务确认：`tag_participant_type_cycling` 与 `tag_participant_type_vehicle` 属于**两个不同目标物**（宽表两行）——正确做法是「行级 OR 预过滤，然后再 GROUP BY clip_id 合并逐条件算数量（HAVING SUM > 0）」。

## 修复：组内跨行求交（WHERE OR 预过滤 + HAVING 逐单元断言）

`TaggingQueryBuilder` 新增组内跨行判定与渲染（现状渲染路径与块级编译共用同一收集器）：

- **渲染**：断言表达式只绑定一次，预过滤与 HAVING 复用同一占位符：
  - WHERE：`(target_id 谓词 AND (U1 OR … OR Un))` —— U 为各断言单元的行级条件（簇内 AND 链带括号、单叶子裸写），行级 OR 仅预过滤（剪枝）；
  - GROUP BY clip_id 后 HAVING：条件树镜像，每簇/单元断言 `SUM(CASE WHEN (target_id 谓词 AND 单元条件) THEN 1 ELSE 0 END) > 0`，身份簇之间 OR 连接（后续修正：所有身份组统一「任一目标物命中即可」，不再区分同标签多值/跨标签；**2026-09-22 三次修正：簇间已定为跨行 AND，见「结论」与「身份锚模型」节**）。

当前 SQL 结构示例（本文首例入参，单参与者行域组 + weather scene 外提；2026-09-22 SQL 扁平化后现状路径 `tagWhereClause` 为完整单扫描 SELECT，XML 外层仅 ORDER BY/LIMIT 分页包装，dataset 过滤与游标内嵌于 WHERE，count 复用同一 SELECT 天然无游标）：

```sql
SELECT clip_id FROM test.v_tag_result_frame
WHERE 1==1  -- dt 就绪后：dt BETWEEN #{query.dtStart} AND #{query.dtEnd}
  -- 有 dataset 引用时此处还内嵌 clip_id IN (SELECT item_no FROM ads_dm_dataset_item …)，及双向游标
  AND scene_tags['tag_environment_weather'] = ?
  AND ((target_id IS NOT NULL
        AND (extra_tags['tag_participant_type_vehicle'] = ?
          OR extra_tags['tag_participant_type_cycling'] = ?)))
GROUP BY clip_id
HAVING (SUM(CASE WHEN target_id IS NOT NULL AND (extra_tags['tag_participant_type_vehicle'] = ?) THEN 1 ELSE 0 END) > 0
    AND SUM(CASE WHEN target_id IS NOT NULL AND (extra_tags['tag_participant_type_cycling'] = ?) THEN 1 ELSE 0 END) > 0)
```

组间组合（joiner 折叠出的 OR 复合组等）同理：各 AND 分支内的身份簇先按锚语义渲染（配置清单时簇间跨行 AND），分支间按组内 OR 逻辑连接 HAVING 断言。未配置清单（无锚）时保持 field 归并 AND（同 field 同行），如 `(骑行∧小型车) OR (大型车∧骑行)` 渲染为
`(SUM(骑行)>0 AND SUM(小型车)>0) OR (SUM(大型车)>0 AND SUM(骑行)>0)` ≡ `SUM(骑行)>0 AND (SUM(小型车)>0 OR SUM(大型车)>0)`。

## 身份锚模型（2026-09 二次修正）：属性跟随身份，不能盲拆

首版修复按「异 field 即拆」判定，用户指出两个新场景后二次修正为**身份锚模型**：

1. **属性跟随身份，不能拆**：`vehicle=小型车 AND 位置=A AND 姿态=X` 中位置/姿态是**同一个
   vehicle 目标物**的属性（同一行上有类型标签也有它的属性标签），按 field 拆成三个独立 SUM
   会把「vehicle 的位置」退化为「存在位置匹配的某行」——属性跟随语义丢失；
2. **平铺多目标物入参的属性错配**：`[vehicle、位置A、姿态X、cycling、位置B、姿态Y]` 按
   field 归并会把两个「位置」叶子合并成同行 AND（`位置=A AND 位置=B` 同行恒空）——比
   错配更糟，整查恒空；
3. **`A or (B and C)` 的表达**：顶层 joiner 语义是左结合（`A or B and C ≡ (A or B) and C`），
   要表达 `A OR (B AND C)` 用**组嵌套承载括号**：B and C 包成一个 AND 组 D，顶层序列
   `[A, D]`，`D.joiner=OR`——协议不变（joiner 仅顶层合法），折叠产出 OR 复合组后渲染链路
   递归树镜像，簇组在 HAVING 中整簇同行断言。
   **预处理与编译约束**：先校验原始协议，再保序归一化、fold。D 的纯 children 结构在
   归一化时保留，行域拆分时递归展开 AND 容器，B/C 各自判断行域；带叶子的混合行域组，
   缺省/显式 AND 均可输出相邻 AND 因子，只有 joiner=OR 的拆分组需要合成 AND 包装以保留括号。
   组内 logic=OR 始终不拆为 AND。归一化必须按原序将 FRAME 属性归入已判定的行域，不能先拼
   TARGET 条件再拼 FRAME 条件；集合编译时 AND 组的直接 conditions 必须整体保留身份簇。
   推荐每个身份及其属性显式组成独立 AND 子组，避免依赖跨组顺序或隐式继承。

### 锚语义

身份标签叶子（`identity-tag-codes` 精确清单，如 `tag_participant_type_vehicle` /
`tag_participant_type_cycling`）开启一个身份簇；**跟随属性叶子（位置、姿态等）归属其左侧最近的锚**，
与锚同行共现（入参顺序即簇结构）。**每个身份簇（身份+跟随属性）即一个目标物的完整描述，宽表一行仅
承载一个目标物 → 所有身份簇之间跨行 AND（每个目标物都需在 clip 的某行命中；OR 只由显式 logic:OR 产生）**，
不再区分同标签多值（如 `vehicle=大型车(+属性)` ∧ `vehicle=小型车(+属性)`）与跨标签（如 `vehicle(+属性)` ∧ `cycling(+属性)`）。
首个锚之前的属性叶子（无主单元）不属于任何身份组，独立断言后按组内 logic 连接。判定与渲染规则：

| 场景 | 锚数 | 渲染 |
|---|---|---|
| `[cycling、vehicle]`（不同身份标签） | 2 | 跨行切簇、簇间 AND：`(SUM(cycling)>0 AND SUM(vehicle)>0)`（每个目标物都需在某行命中） |
| `[vehicle=大型车、速度>1、前、vehicle=小型车、速度>2]`（同一标签多值） | 2 | 跨行切簇、簇间 AND：`(SUM(大型车∧速度>1∧前)>0 AND SUM(小型车∧速度>2)>0)`（每个取值的目标物都需在某行命中） |
| `[vehicle、位置A、姿态X]` | 1 | **行级渲染**：同一目标物行内共现，XML `SELECT DISTINCT clip_id` 去重即语义正确（免 GROUP BY 子查询） |
| 平铺 `[v、位A、姿X、c、位B、姿Y]`（不同标签） | 2 | 跨行 + 顺序切簇、簇间 AND：`(SUM(v∧位A∧姿X)>0 AND SUM(c∧位B∧姿Y)>0)`（属性不错配） |
| `[GTE、LTE]` 区间 / 纯 OR 树 / 单叶子 | 0 | 保留行级谓词语义；dt 占位恢复不承诺 SQL 字节不变 |
| 无锚异 field 多叶子 | 0 | 保留旧 field 归并行为，不保证身份属性关联 |

平铺多锚入参 SQL 结构示例（问题 2 场景，`?0` 等为值参数索引示意）：

```sql
SELECT clip_id FROM test.v_tag_result_frame
WHERE 1==1  -- dt 就绪后：dt BETWEEN #{query.dtStart} AND #{query.dtEnd}
  AND ((target_id IS NOT NULL AND ((v = ?0 AND 位A = ?1 AND 姿X = ?2) OR (c = ?3 AND 位B = ?4 AND 姿Y = ?5))))
GROUP BY clip_id
HAVING (SUM(CASE WHEN target_id IS NOT NULL AND (v = ?0 AND 位A = ?1 AND 姿X = ?2) THEN 1 ELSE 0 END) > 0
    AND SUM(CASE WHEN target_id IS NOT NULL AND (c = ?3 AND 位B = ?4 AND 姿Y = ?5) THEN 1 ELSE 0 END) > 0)
```

`A OR (B AND C)` 嵌套表达 SQL 结构示例（问题 3 场景，A=晴天，B=vehicle簇，C=cycling簇，跨行域 OR 开关开启）：

```sql
clip_id IN (
  SELECT clip_id FROM (
    SELECT clip_id FROM test.v_tag_result_frame
    WHERE 1==1  -- dt 就绪后：dt BETWEEN #{query.dtStart} AND #{query.dtEnd}
      AND scene_tags['tag_environment_weather'] = ?0
    GROUP BY clip_id
    UNION
    SELECT clip_id FROM test.v_tag_result_frame
    WHERE 1==1  -- dt 就绪后：dt BETWEEN #{query.dtStart} AND #{query.dtEnd}
      AND target_id IS NOT NULL
      AND ((v = ?1 AND 位A = ?2) OR (c = ?3 AND 位B = ?4))
    GROUP BY clip_id
    HAVING SUM(CASE WHEN target_id IS NOT NULL AND (v = ?1 AND 位A = ?2) THEN 1 ELSE 0 END) > 0
       AND SUM(CASE WHEN target_id IS NOT NULL AND (c = ?3 AND 位B = ?4) THEN 1 ELSE 0 END) > 0
  ) t_or
)
```

晴天分支没有参与者行要求，只有自车行的晴天 clip 也应命中。不能在整棵 OR 树上套
`target_id IS NOT NULL`。UNION 是本次采用的实现；使用各分支独立行域谓词的复合 HAVING
也能表达相同集合语义，是否采用需比较真实执行计划。

清单为空时关闭锚识别、恢复旧 field 归并行为；这不是完整版本回滚，也不保证属性绑定正确。配置位于
`application.yml` → `dataclip.query.tag-scope.identity-tag-codes`。

## 结论

**所有身份簇之间跨行 AND 由 HAVING 断言保证；同行/跨行的边界由身份锚划分。** WHERE 里的 OR（组间与组内同款）只是**预过滤（剪枝）**——按断言单元切分（单元 = 簇内 AND 链/单叶子，单元命中行集是任意断言树所需行集的结构无关安全超集，剪枝强于逐叶 OR），真正的语义由 `GROUP BY clip_id HAVING` 逐簇/逐单元断言实现：每个身份簇（身份+跟随属性 = 一个目标物的完整描述）生成一个存在性断言，**簇间跨行 AND（每个目标物都需在 clip 的某行命中）**；单锚组（一个目标物及其属性）行级渲染即语义正确，无需跨行。修复前「组内多叶子渲染为同一行 AND」与行域模型不符，已修正；首版「异 field 即拆」无法表达属性跟随语义，已二次修正为身份锚模型；三次修正「簇间 OR」→「簇间跨行 AND」（2026-09-22 终版：OR 只由显式 logic:OR 产生，平铺多锚与 children 显式分组语义一致，children 仍用于承载嵌套 OR 子树）。

## SQL 三层结构解析

1. **EGO scene 条件外提（行级过滤）**
   `scene_tags` 在同一 clip 的所有行中冗余一致，行级过滤即等价于 clip 级过滤，因此可在同一 AND 作用域内提升到 WHERE 作为预过滤器，无需参与跨行求交；若处于 OR 分支，必须留在该分支内。

2. **单元/组间 OR —— 仅预过滤**
   保留「至少完整命中其中一个断言单元（簇内 AND 链 / 单叶子 / 子树断言）」的行，缩小后续 `GROUP BY` 的分组规模。OR 放进来的行只是候选，不决定最终语义。

3. **HAVING —— 逐簇/逐单元断言（真正的语义门）**
   每个行域组、组内每个跨行簇/单元各生成 `SUM(CASE WHEN 单元谓词 THEN 1 ELSE 0 END) > 0`，按身份锚模型组合：**所有身份簇之间跨行 AND**（每个目标物都需在某行命中，不同簇可由不同行满足）。含义：**该 clip 内每个身份簇都需存在至少一行满足其完整条件**；簇内条件（锚+跟随属性）要求**同一行**共现。

## 为什么 WHERE 不能直接用 AND

- 同一个参与者行不可能既是小型车又是两轮骑行。
- 若渲染为行级 AND（`extra_tags[vehicle]='小型车' AND extra_tags[cycling]='两轮骑行'` 要求**同一行**同时满足），将**恒空**——任何 clip 都查不出来。
- 单个行级 AND 无法表达「同一 clip 的**不同行**各自满足各自条件」的语义。本实现以 `GROUP BY clip_id` + HAVING 逐簇断言；独立 EXISTS/集合交也是等价的实现方式。

## 数据验证：只满足一个条件的 clip 会被排除

| clip | 参与者行 | WHERE(OR) | HAVING | 结果 |
|---|---|---|---|---|
| clip A | 只有 1 行：小型车 | vehicle 行保留，进入分组 | vehicle SUM=1>0，但 cycling **SUM=0** | 被HAVING排除 |
| clip B | 2 行：小型车 + 两轮骑行 | 两行都保留 | vehicle SUM>0 **AND** cycling SUM>0 | 命中 |

「只满足其中一个就能查出来」的担心不成立——OR 放进来的行只是候选，HAVING 会把两个条件没有全部命中的 clip 整组过滤掉。

## 关键代码位置

- `TaggingQueryBuilder.buildUnifiedWhereClause`：现状路径产出完整单扫描 SELECT（dt 占位/dataset 过滤/双向游标内嵌，
  XML 以 `startsWith('SELECT')` 判别直作子查询、外层仅 ORDER BY/LIMIT；count 复用同一 SELECT 天然无游标）；
  块级布尔路径仍产出 `clip_id IN (…)` 谓词片段走 unifiedFilter 外套骨架；
- `TaggingQueryBuilder.needsClipLevelIntersection`：组内跨行判定（身份锚模型：AND 平组锚数 ≥2 → 跨行；
  单锚+跟随属性 → 行级；无锚组维持原判定：异 field 多叶子/混排 → 跨行，同 field AND 链、纯 OR 树、单叶子 → 行级）；
- `TaggingQueryBuilder.buildClipLevelExpr` / `buildClipLevelHaving`：组内跨行渲染
  （WHERE 行级单元 OR 预过滤——单元=簇内 AND 链/单叶子，与 HAVING 同遍收集、值只绑定一次
  + HAVING 树镜像逐簇 SUM>0，锚叶子开簇、属性顺序跟随；
  身份簇之间跨行 AND、无主单元/子树按组内 logic 连接）；
- `TaggingQueryBuilder.isIdentityAnchor` / `countIdentityAnchors`：身份锚识别
  （`identity-tag-codes` 精确清单匹配，空清单时恒 false=回滚开关）；
- `TaggingQueryBuilder.collectUnifiedGroupExprs`：现状主体与块级编译共用收集器
  （EGO scene 外提 / 组内跨行 / 行级谓词三分支）；
- `TagScopeProperties.identityTagCodes` + `application.yml` → `dataclip.query.tag-scope.identity-tag-codes`：
  身份标签精确清单（初始含 tag_participant_type_vehicle / tag_participant_type_cycling，按业务新增身份标签维护）。

## 一句话总结

簇内同行；身份簇之间跨行 AND（每簇需在 clip 的某行独立命中，HAVING 逐簇 SUM>0 以 AND 连接）；WHERE 按断言单元 OR 只预过滤；OR 只由显式 logic:OR 产生。预处理和集合编译都必须保留身份簇及各自行域；跨行域 OR 当前采用 UNION，各分支独立过滤，不能把参与者限制或 scene 条件扩散到其他分支。
