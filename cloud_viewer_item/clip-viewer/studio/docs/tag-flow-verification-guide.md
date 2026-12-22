# ClipStudio 打标流程全景梳理 · 分场景预期结果验证指南

> 用途：一份可直接照着执行的**打标流程说明书 + 测试矩阵**。
> 口径：全部结论以当前代码实测为准（前端 `studio/cloud_viewer/src`，后端 `/Users/deepway/workshop/gitcode/adc-data-mining`，分支 `zhy/clipstudio_main`）。
> 关联文档：[同键多值反馈丢失修复设计](./tag-feedback-multivalue-fix-design.md)、[V2 建表脚本](./tag_modify_record_v2.sql)、[打标工作台方案设计](./clipstudio打标工作台方案设计.md)。
> 阅读顺序建议：§0 速览 → §1 概念 → §2 流程 → §3 裁决规则 → §4 测试矩阵（执行主体）→ §7 风险清单。

---

## 0. 一页速览

**打标是「提交—确认」两段式，当前只实现了第一段。**

| 阶段 | 状态 | 说明 |
|------|------|------|
| ① 产生草稿 | ✅ 已实现 | 纯前端内存，不落库、不调接口 |
| ② 批量提交落库 | ✅ 已实现 | `POST /tag-modify/submit`，单事务整批回滚，记录状态=1 待确认 |
| ③ 确认生效（写回结果表） | ❌ **未实现** | 无端点、无 Service 方法；`source_snapshot`/`confirm_time` 零写入 |
| ④ 撤销 | ❌ **未实现** | 状态 3 只有枚举与 DDL 定义，无产生路径 |

⇒ **当前所有打标操作都不会改变 `infra_tag_result`（结果表）**，只会往 `infra_tag_modify_record`（记录表）追加/废弃记录。「已打标签」表格看到的值永远是结果表原值，「已修改/已删除」是前端根据草稿 + 在途记录**派生的视觉状态**。

**三个入口（右栏「标签」Tab 的三个子页签）**

| 子页签 | 能做什么 | 产物 |
|--------|----------|------|
| 打标面板 | 选计划 → 点标签值 chip 起帧/止帧 | **新增**草稿（op=1） |
| 已打标签 | 看结果表摘要 → 对某行「反馈」改值/删除 | **修改**（op=2）/**删除**（op=3）草稿 |
| 打标记录 | 看草稿 + 已保存记录 → 删草稿 → **保存草稿** | 批量入库 |

**五条铁律（记住这五条，绝大多数预期结果都能推出来）**

1. **草稿只存内存**：刷新页面、切换 clip 即丢；只有点「保存草稿」才入库。
2. **整批原子**：一批里任何一条校验失败 → 整批回滚，**草稿全部保留**，一条都不落库。
3. **最新优先**：同一身份的在途记录，被更晚的提交**整条废弃**（状态 4），不是区间裁剪；废弃时写入覆盖人 `updater/updaterName`。
4. **反馈身份 = 键 + 旧值**：键 = `clipNo + tagCode + targetId + 区间`；多选 ENUM 的不同值互不干扰、可并存。
5. **CREATE 与 UPDATE/DELETE 裁决互不互通**：新增只废弃在途新增，修改/删除只废弃在途修改/删除。

---

## 1. 概念、身份键与状态机

### 1.1 术语表

| 术语 | 构成 | 用在哪 |
|------|------|--------|
| **目标键** targetKey | `clipNo + tagCode + targetId`（**不含值**） | CREATE 批内分组、CREATE 在途裁决、咨询锁键 |
| **废弃键** supersedeKey | 目标键 `+ startTime + endTime + tagValueOld`（**区间全等**） | UPDATE/DELETE 批内裁决 + 在途裁决 |
| **反馈身份** | 键 + `tagValueOld`（原始行定位键） | 业务语义上的「同一条反馈」 |
| **摘要组键** groupKey | `tagCode｜level｜targetId｜tagValue｜resultSource` | 前端草稿整组覆盖/整组删除、行状态派生 |
| **身份指纹** identity_hash | `operationType + clipNo + tagCode + targetId + start + end + tagValueOld + tagValue` 的 SHA-256 | 在途幂等唯一索引 `uk_modify_inflight_hash` |
| **在途** inflight | `record_status = 1 AND deleted = 0` | 所有裁决只看在途记录 |

> 关键区别：**CREATE 用「区间重叠」判冲突（不含值，异值也算冲突）；UPDATE/DELETE 用「区间全等 + 旧值」判冲突。**

### 1.2 操作类型与值类型

| operationType | 含义 | tagValue（新值） | tagValueOld（旧值） | 区间含义 |
|---------------|------|------------------|---------------------|----------|
| 1 CREATE | 新增 | 必填 | **恒 NULL**（入参被忽略） | 新区间 |
| 2 UPDATE | 修改值 | 必填 | **必填** | 新区间（当前=原区间） |
| 3 DELETE | 删除标签 | **恒 NULL**（入参被忽略） | **必填** | 被删目标的**原区间** |

| valueType | 人工打标 | 摘要 tagValue | 反馈能力 |
|-----------|----------|---------------|----------|
| ENUM | ✅ 新增/修改/删除 | 有值，**每个值独立成组** | 改值 + 删除 |
| NUMBER | ✅ 新增/修改/删除 | **null（值折叠）** | 仅删除（旧值归一 `''`） |
| BOOL | ✅（`true`/`false`，大小写不敏感） | **null（值折叠）** | 仅删除（旧值归一 `''`） |
| JSON | ❌ 新增/修改被拒；**删除可落库** | null | 仅删除（旧值 `''`） |
| STRING | ❌ 不支持人工打标 | — | — |

### 1.3 记录状态机

```mermaid
stateDiagram-v2
    [*] --> 草稿: 面板止帧 / 摘要反馈
    草稿 --> [*]: 删除草稿 / 切clip / 刷新页面
    草稿 --> 待确认1: 保存草稿（submit 成功）
    待确认1 --> 已废弃4: 被同身份更晚提交覆盖
    待确认1 --> 已生效2: confirm（未实现）
    待确认1 --> 已撤销3: cancel（未实现）
    已废弃4 --> [*]: 永久审计留痕，不再参与裁决
```

| status | 文案 | 产生路径 | 是否参与裁决 | 前端可见处 |
|--------|------|----------|--------------|------------|
| 1 | 待确认 | submit 落库 | ✅ | 打标记录、已打标签状态重建 |
| 2 | 已生效 | **无（未实现）** | ❌ | 打标记录（筛选可见） |
| 3 | 已撤销 | **无（未实现）** | ❌ | 打标记录（筛选可见） |
| 4 | 已废弃 | 被更晚提交覆盖 | ❌ | 打标记录 +「覆盖人：X」 |

### 1.4 前端打标任务状态机（仅面板新增路径）

```mermaid
stateDiagram-v2
    [*] --> running: 点击 chip（起帧=当前帧）
    running --> completed: 再次点击同 chip（止帧，起>止自动交换）
    completed --> 草稿op1: 立即转草稿（面板不再展示任务条）
    running --> [*]: 返回/切计划/切clip 确认丢弃
    completed --> [*]: 完成后再次点击同 chip = 永远开新段
```

- 任务键 `chipKey = tagCode::tagValue`，**同键同时至多一个进行中任务**，不同键可并行。
- chip 三态文案（[GroupCard.tsx](file:///Users/deepway/workshop/gitcode/cloud_viewer_item/clip-viewer/studio/cloud_viewer/src/pages/ViewerPage/components/workbench/components/GroupCard.tsx#L42-L48)）：
  - 无任务：`点击开始打标`
  - running：高亮 `tagging` 样式 + `打标中，再次点击止帧`
  - completed：`已打标，再次点击开始新段`
- ⚠️ `cancelTask`（取消单个进行中任务）**已实现但无 UI 入口**，全仓无调用方 → 进行中任务只能通过「再次点击止帧」或「返回/切计划/切 clip 丢弃」结束。

---

## 2. 端到端流程

### 2.1 总览

```mermaid
flowchart TD
    subgraph FE[前端 · 内存]
      P[打标面板<br/>计划列表→标签chip] -->|起帧/止帧| T[打标任务]
      T -->|止帧完成| D[草稿池 useTagDrafts<br/>op1 新增]
      S[已打标签<br/>摘要表格] -->|反馈:改值/删除| D2[草稿池<br/>op2/op3 按组键整组覆盖]
      D --> R[打标记录<br/>草稿+已保存混合列表]
      D2 --> R
      R -->|删除草稿| D
      R -->|保存草稿| API
    end
    subgraph BE[后端 · 单事务]
      API[POST /tag-modify/submit] --> V[1 逐条校验归一]
      V --> B[2 批内裁决]
      B --> C[3 结果表查重]
      C --> L[4 咨询锁+在途最新优先]
      L --> H[5 指纹兜底查重]
      H --> W[6 先废弃 再插入]
    end
    W --> DB[(infra_tag_modify_record<br/>status=1 新增 / status=4 废弃)]
    DB -->|GET /tag-modify/page| R
    DB -->|recordStatus=1 且 op2/3| S
    RT[(infra_tag_result<br/>结果表 · 只读)] -->|GET /clips/tagSummary| S
    W -.->|❌ 不写回| RT
```

### 2.2 路径 A：打标面板新增（op=1）

| 步 | 动作 | 系统行为 | 接口 |
|----|------|----------|------|
| A1 | 进入「标签」Tab | 会话内首次拉取已发布标签树（反馈下拉用） | `GET /mining/tag-tree/published` |
| A2 | 进入「打标面板」 | 懒加载进行中计划列表（`planStatus=2`，每页 20，已访问页缓存） | `GET /collection/tagging/plan/page` |
| A3 | 点击计划卡片 | 有进行中任务 → 弹确认；否则清任务、拉详情（按计划内存缓存） | `GET /collection/tagging/plan/detail/{id}` |
| A4 | 详情渲染 | items 按 `(categoryCode, tagCode)` 拆折叠卡片，chips 按 `sortOrder` 升序 | — |
| A5 | 点击 chip（起帧） | 新建 running 任务，起帧=当前帧（1-based） | **无** |
| A6 | 再次点击同 chip（止帧） | 任务 completed，`[起,止]` 自动 min/max 交换 | **无** |
| A7 | 止帧完成 | 帧号 → 纳秒时间戳；生成 op=1 草稿（`oldValue` 无、`groupKey` 无）；toast「打标完成，已加入草稿：名·值（F起 ~ F止）」 | **无** |
| A8 | 去「打标记录」 | 草稿行显示，角标 +1 | — |

**异常分支**：`clipNo` 为空 → toast「当前 clip 无编号，无法生成打标草稿」（任务仍 completed，无草稿）；帧时间戳缺失 → toast「打标完成但帧时间戳缺失，未生成草稿」。

### 2.3 路径 B：已打标签反馈（op=2 / op=3）

| 步 | 动作 | 系统行为 |
|----|------|----------|
| B1 | 首次进入「已打标签」（每个 clip 一次） | 自动拉摘要 + 标签树 + 在途记录（`recordStatus=1`，前 100 条，前端再过滤 op2/3） |
| B2 | 点「刷新」 | 重拉摘要 + 标签树 + 在途；成功不弹 toast；`truncated=true` 弹「结果被截断，非全量」 |
| B3 | 表格渲染 | 每个摘要 group 一行；行状态 = **草稿优先 → 在途记录匹配 → 无反馈** |
| B4 | 点「反馈」/「修改反馈」 | 展开表单并**重置**：`value=''`（默认选中「清空标签（删除）」）、`note=''`；同一时刻仅一行展开 |
| B5 | 选新值 + 填原因（选填，≤1000 字） | 下拉选项 = 标签树该标签可选值 **排除当前展示值**；标签树拉取失败 → 只有「删除」一项 |
| B6 | 点「确定」 | `removeDraftGroup(groupKey)` 先清同组旧草稿 → 逐 `segment` 各加一条草稿（op2/op3），携带 `targetId`、`oldValue=group.tagValue ?? ''`、`groupKey`、`remark` |
| B7 | 特例：新值 == 当前值 | **仅清空该组草稿**（= 撤销反馈），不产新草稿、无 toast |
| B8 | 特例：`segments` 为空 | 反馈按钮**禁用**（title「该标签无区间信息，无法反馈」） |

**行状态派生规则**（[TagSummaryList.tsx](file:///Users/deepway/workshop/gitcode/cloud_viewer_item/clip-viewer/studio/cloud_viewer/src/pages/ViewerPage/components/workbench/TagSummaryList.tsx#L156-L195)）：

```
有同组草稿 — op3 → 已删除（行置灰）
           — op2 → 已修改（chip 显示新值）
无草稿 → 遍历在途记录，匹配 tagCode + targetId + tagValueOld==group.tagValue + 区间 ts 全等
           — op3 → 已删除
           — op2 → 已修改（显示记录新值）
都不命中 → 无反馈
```

### 2.4 路径 C：草稿管理（打标记录）

- 混合单列表：**草稿行**（操作人恒「我」，状态「草稿」橙色，可删除）+ **已保存行**（`/page` 第 1 页 20 条、**全状态**，只读，操作列「—」），按 `createTime` 倒序。
- 删除草稿：带 `groupKey`（反馈草稿）→ **整组删除** + toast「已删除反馈草稿组」；无 `groupKey`（面板草稿）→ **单条删除**。
- 草稿**不可编辑**，只能删除后重新产生。
- 「保存草稿（N）」按钮仅在 N>0 时出现；`saving` 期间禁用并显示「保存中…」。
- 帧号展示：纳秒 ts 经当前 clip 帧索引反查 1-based 帧号；反查不到 → 降级 `HH:mm:ss.SSS`。

### 2.5 路径 D：保存草稿 → 后端六步裁决

```mermaid
flowchart LR
    S0[saveAll<br/>映射 records<br/>含 tagValueOld] --> S1
    S1[① 逐条校验归一<br/>30136/30135/30139] --> S2
    S2[② 批内裁决<br/>CREATE 合并/覆盖<br/>op2/3 同废弃键留最后] --> S3
    S3[③ 结果表查重<br/>新值 30137<br/>旧值原行 30141] --> S4
    S4[④ 目标键升序加咨询锁<br/>在途最新优先<br/>收集废弃+待插入] --> S5
    S5[⑤ 指纹兜底查重<br/>30136 批内重复] --> S6
    S6[⑥ 先 UPDATE 废弃<br/>再 INSERT 新记录] --> OK[响应:仅本次新落库记录]
```

| 步 | 做什么 | 失败后果 |
|----|--------|----------|
| ① | 条数 ≤500；登录态解析操作人（前端不可伪造）；标签定义存在+启用+目录链启用；valueType 与定义一致；值格式；**旧值必填与归一**；时间纳秒归一+起≤止；回填 tagName；算指纹 | 抛错 → **整批回滚** |
| ② | CREATE 按目标键分组、按数组顺序：同值重叠→并集合并（链式复查）、异值重叠→后者覆盖前者（**被覆盖项不落库、无审计**）、不相交→多条并存；op2/3 按废弃键从后往前扫，**同键只留数组最后一条**（跨 op 互废） | 静默归并（不报错） |
| ③ | CREATE/UPDATE 按**新值**查结果表，区间全等已存在 → 30137；UPDATE/DELETE 旧值非空白时按**旧值**查，区间全等**必须存在** → 否则 30141；旧值空白（valueless）跳过 | 整批回滚 |
| ④ | 目标键去重**升序**加事务级咨询锁（防死锁）；CREATE 查在途 CREATE（区间重叠即废）；op2/3 查在途 op2/3（废弃键全等即废）；废弃写 `status=4 + updater + updaterName + updateTime` | — |
| ⑤ | 待插入列表指纹去重兜底 | 30136「批内存在重复记录」 |
| ⑥ | **先废弃、再插入**（顺序不可反，否则撞部分唯一索引）；废弃列表按 id 去重 | DB 唯一索引违例 → 整批回滚 |

**响应**：只返回本次**新落库**的记录（含 `tagValueOld`、`updaterName`）；被废弃的旧记录不在响应里，需 `/page?recordStatus=4` 查。

### 2.6 路径 E：入库后的展示与状态重建

| 触发 | 行为 |
|------|------|
| 保存成功 | toast「已保存 N 条」→ 移除本次已保存草稿 → 重拉已保存列表（第 1 页）→ **重拉在途记录** |
| 已打标签行状态 | 无需刷新摘要即重建（靠在途记录匹配）；刷新摘要后状态依旧保持 |
| 打标记录行 | op2 显示「旧 → 新」、op3 显示「旧 → 已删除」；废弃行显示「已废弃」+ 小字「覆盖人：X」 |
| 在途被废弃后 | 该行在途匹配失效 → 刷新后回到「无反馈」（除非有新在途记录顶上） |

---

## 3. 后端裁决规则速查表

### 3.1 批内 CREATE（同目标键，按数组顺序）

| 情形 | 结果 |
|------|------|
| 同值 + 区间重叠（含共端点） | 合并为**并集**（min 起、max 止），重算指纹，链式复查其余存活者 |
| 异值 + 区间重叠 | **后者覆盖前者**，前者整条移出（不落库、无废弃审计） |
| 区间不相交 | 多条并存 |
| 不同 targetId / 不同 tagCode | 各自独立分组，互不影响 |

> 存活列表恒两两区间不相交。`targetId` 空串与 null 归一为「无目标」，视为同键。

### 3.2 批内 UPDATE/DELETE

| 情形 | 结果 |
|------|------|
| 废弃键全等（键+区间+旧值） | **只留数组最后一条**，op2⇄op3 跨类型互废 |
| 同键不同旧值 | 都存活（多值并存的核心） |
| 同旧值不同区间 | 都存活（区间必须**全等**才冲突） |
| 与 CREATE 同批 | 互不裁决 |

### 3.3 结果表查重分流

| 操作 | 按新值查（区间全等） | 按旧值查（区间全等） |
|------|----------------------|----------------------|
| CREATE | 存在 → **30137** | 不查 |
| UPDATE | 存在 → **30137** | 旧值非空白：不存在 → **30141** |
| DELETE | 不查 | 旧值非空白：不存在 → **30141**；旧值空白 → **跳过** |

- 查询条件：`entity_id=clipNo + tag_code + status=VALID + deleted=0`，值 null→IS NULL，targetId null→(IS NULL OR ='')，**不限来源**。
- 结果表时间毫秒/纳秒混存，以 `1e15` 为界归一为纳秒后比较。

### 3.4 在途「最新优先」

| 新提交 | 查什么在途 | 冲突判定 | 动作 |
|--------|-----------|----------|------|
| CREATE | 同目标键的 **op=1** | 区间**重叠**（含共端点） | 整条置 4 + 覆盖人 |
| UPDATE/DELETE | 同废弃键的 **op IN (2,3)** | 区间**全等** + 旧值相等 | 全部置 4 + 覆盖人 |

- 两类**互不互通**：CREATE 不动在途 op2/3，op2/3 不动在途 CREATE。
- 只认提交先后，与值内容无关（CREATE 异值也废）。
- `status=2/3/4` 的记录不参与裁决。
- 同批多条命中同一在途记录 → 按 id 去重，只 update 一次。

### 3.5 唯一索引（V2，部分索引谓词 `record_status=1 AND deleted=0`）

| 索引 | 键 | 谓词 |
|------|----|------|
| `uk_modify_inflight_hash` | `identity_hash` | 全部 op |
| `uk_modify_inflight_create` | clip+tag+target+start+end+**tag_value** | `op=1` |
| `uk_modify_inflight_modify` | clip+tag+target+start+end+**tag_value_old** | `op IN (2,3)` |

CHECK：`op=1 → tag_value_old IS NULL`；`op IN (2,3) → tag_value_old IS NOT NULL`。
（V1 的 `uk_modify_inflight_target` 已删除，编号 30138 永久退役不复用。）

---

## 4. 分场景预期结果测试矩阵

> 图例：**P0** = 阻断/核心语义，必测；**P1** = 重要分支；**P2** = 边界/体验。
> 「预期」列中：`UI` = 前端可见结果，`API` = 接口响应/错误码，`DB` = 记录表落库结果。
> 通用前置：测试库已执行 V2 脚本；后端已部署本次改动；前端已构建本次改动；已登录（有昵称）。
> 通用夹具：clip `C`；多选 ENUM 标签 `tag_road_marking`（可选项含 v1…v8），结果表在区间 `[t1,t2]` 有 v1…v6 共 6 行；单值 ENUM 标签 `tag_single`；NUMBER 标签 `tag_num`；BOOL 标签 `tag_bool`。

### A. 打标面板 · 新增草稿

| 编号 | 场景 | 操作 | 预期结果 | P |
|------|------|------|----------|---|
| A01 | 起帧 | 在 F10 点击 chip「v1」 | UI：chip 高亮「打标中」；**无草稿、无网络请求** | P0 |
| A02 | 止帧（正常） | 移动到 F20 再点同 chip | UI：toast「打标完成，已加入草稿：…（F10 ~ F20）」；打标记录 +1 条 op1 草稿，角标=1；chip title 变「已打标，再次点击开始新段」 | P0 |
| A03 | 止帧早于起帧 | F20 起帧 → F10 止帧 | UI：草稿区间自动交换为 F10~F20（start≤end） | P1 |
| A04 | 单帧打标 | F10 起帧 → F10 止帧 | UI：草稿 F10~F10；API：`startTime==endTime` 合法落库 | P1 |
| A05 | 同 chip 多段 | 完成 v1[F10,F20] 后再点 v1，F30 起 F40 止 | UI：**2 条独立草稿**（只增不删） | P0 |
| A06 | 多 chip 并行 | v1 起帧后不点止帧，改点 v2 起帧 | UI：两个 running 任务并存，两个 chip 同时高亮 | P1 |
| A07 | 同 chip 进行中再点 | v1 running 时再点 v1 | UI：**止帧完成**（不是取消、不是新开） | P0 |
| A08 | 取消进行中任务 | 寻找「取消」入口 | UI：**无取消入口**（`cancelTask` 未接入）；只能止帧或丢弃 | P2 |
| A09 | 无 clipNo | 路径输入为空时止帧 | UI：toast「当前 clip 无编号，无法生成打标草稿」；无草稿 | P1 |
| A10 | 帧时间戳缺失 | 帧索引未加载时止帧 | UI：toast「打标完成但帧时间戳缺失，未生成草稿」；无草稿 | P2 |
| A11 | 返回拦截 | 有 running 任务时点「返回」 | UI：弹「存在进行中的打标任务」，列出「名·值 / 起帧 F10（进行中）」；**确认**→任务清空、回列表、**草稿保留**；**取消**→停留原页 | P0 |
| A12 | 切计划拦截 | 有 running 任务时点另一计划 | UI：同上，描述含「即将切换到计划「X」」；确认后进入新计划 | P0 |
| A13 | 无任务返回 | 无 running（有已完成任务/草稿）时返回 | UI：**不弹确认**，直接返回；已完成任务清空，草稿保留 | P1 |
| A14 | 面板刷新 | 有 running 任务时点面板「刷新」 | UI：**不弹确认、任务与草稿均保留**；详情缓存清空、计划列表回第 1 页并重拉 | P1 |
| A15 | 计划分页 | 翻到第 2 页再回第 1 页 | API：第 1 页**零请求**（已访问页缓存）；每页固定 20 | P2 |
| A16 | 详情失败重试 | 详情接口失败 | UI：「标签加载失败：…」+「重试」；点重试重新请求；不自动重试 | P2 |
| A17 | 切 clip 拦截 | 有任务或草稿时切换 clip | UI：弹「存在进行中的打标任务或未保存草稿」，列出任务 + 「F起 ~ F止（未保存草稿）」；确认→任务与草稿全清并切换；取消→不切换 | P0 |
| A18 | 计划详情缓存 | 进入计划 X → 返回 → 再进 X | API：第二次**零请求**（内存缓存）；点面板刷新后再进 → 重新请求 | P2 |

### B. 已打标签 · 反馈草稿

| 编号 | 场景 | 操作 | 预期结果 | P |
|------|------|------|----------|---|
| B01 | 首次自动拉取 | 首次点「已打标签」 | API：摘要 + 标签树 + 在途（`recordStatus=1&pageNo=1&pageSize=100`）各一次；同一 clip 再进不自动重拉 | P1 |
| B02 | 刷新 | 点「刷新」 | API：三个请求重发；UI：成功**不弹 toast**，按钮 loading；失败弹 6s 错误 toast 且**保留旧表格数据** | P1 |
| B03 | 无 clipNo | 路径输入为空 | UI：刷新按钮禁用，title「当前 clip 无编号，无法刷新」 | P2 |
| B04 | 多值拆行 | 查看 `tag_road_marking` | UI：**6 行**（v1…v6 各一行），每行独立反馈按钮 | P0 |
| B05 | 改值反馈 | 对 v3 行反馈 → 选 v7 → 填原因 → 确定 | UI：toast「已加入反馈草稿：名 → v7」；v3 行变「已修改」且 chip 显示 v7；按钮变「修改反馈」；打标记录出现 op2 草稿「v3 → v7」 | P0 |
| B06 | 删除反馈 | 对 v2 行反馈 → 保持默认「清空标签（删除）」→ 确定 | UI：toast「… → 删除」；v2 行「已删除」+ 置灰；草稿 op3「v2 → 已删除」 | P0 |
| B07 | 表单默认值 | 打开反馈表单直接点确定 | UI：**默认即删除**（`value=''`）→ 产生 op3 草稿（易误操作，需重点确认是否符合产品预期） | P0 |
| B08 | 多区间组 | 对含 3 个 segment 的组反馈改值 | UI：产生 **3 条** op2 草稿（每区间一条），组键相同；记录列表 3 行 | P0 |
| B09 | 整组覆盖 | 对 v3 先反馈 v7，再反馈 v8 | UI：v7 草稿**消失**，只剩 v8 草稿（不是 2 条并存） | P0 |
| B10 | 撤销反馈 | v3 已反馈 v7（displayValue=v7）→ 修改反馈 → 选回 v3 | UI：该组草稿**全部清空**，行回到「无反馈」，**无 toast** | P0 |
| B11 | 跨值不干扰 | 先对 v2 反馈删除，再对 v3 反馈改 v7 | UI：**v2 删除草稿仍在**（组键含值），两条草稿并存 | P0 |
| B12 | 无区间行 | 找 `segments=[]` 的行 | UI：反馈按钮禁用 + title「该标签无区间信息，无法反馈」 | P1 |
| B13 | 标签树失败 | 模拟标签树接口失败 | UI：toast「标签树拉取失败…（反馈仅可删除标签）」；下拉只有「清空标签（删除）」 | P1 |
| B14 | 下拉排除当前值 | 打开 v3 行反馈表单 | UI：选项中**不含 v3**（当前展示值），含 v1/v2/v4… | P1 |
| B15 | 原因长度 | 输入 >1000 字 | UI：截断至 1000；提交时 trim；空 → 不传 remark | P2 |
| B16 | 三筛选 | 分别选级别/来源/状态 | UI：计数变「N / 总数 条」；状态筛选按**派生状态**（无反馈/已修改/已删除）过滤 | P1 |
| B17 | 帧跳转与详情 | 点「F12–F611」/「详情」 | UI：跳到 F12 + toast「已跳转到 F12」；详情弹帧时间弹窗，关闭后焦点还原 | P2 |
| B18 | 刷新收起表单 | 展开反馈表单时点刷新 | UI：表单与弹窗自动收起（数据对象变化触发） | P2 |
| B19 | 截断提示 | 摘要 `truncated=true` | UI：头部「结果被截断，非全量」+ info toast | P2 |
| B20 | level 为 null | 统计表有分组但明细无段的行 + 选「Clip级/帧级」筛选 | ⚠️ **风险**：`g.level.toLowerCase()` 对 null 抛 TypeError（见 §7 R3） | P1 |

### C. 草稿管理

| 编号 | 场景 | 操作 | 预期结果 | P |
|------|------|------|----------|---|
| C01 | 混合列表 | 有草稿 + 有已保存记录 | UI：草稿与已保存**按时间倒序混排**；草稿操作人「我」、状态「草稿」；已保存行只读「—」 | P1 |
| C02 | 角标 | 产生 100+ 条草稿 | UI：子页签角标显示「99+」 | P2 |
| C03 | 删面板草稿 | 点 op1 草稿行「删除」 | UI：**仅该条**消失，角标 -1 | P0 |
| C04 | 删反馈草稿组 | 点 op2 草稿行「删除」（该组 3 条） | UI：**3 条全消失** + toast「已删除反馈草稿组」；title 提示「将一并删除同组全部草稿」 | P0 |
| C05 | 删组不影响他值 | 删 v3 组草稿 | UI：v2 组草稿保留 | P0 |
| C06 | 草稿不可编辑 | 尝试修改草稿值 | UI：无编辑入口，只能删除重做 | P2 |
| C07 | 保存按钮态 | 草稿数 0 / >0 / 保存中 | UI：0 时**不显示**按钮；>0 显示「保存草稿（N）」；保存中禁用 +「保存中…」 | P1 |
| C08 | 记录筛选 | 状态选「已废弃」、操作选「删除」 | UI：仅显示对应行；草稿行状态恒「草稿」 | P1 |
| C09 | 帧号反查失败 | 记录的 ts 不在当前帧索引中 | UI：降级显示 `HH:mm:ss.SSS`（起 ~ 止），无帧号链接 | P2 |
| C10 | 切 clip 清草稿 | 有草稿时切 clip（确认或兜底） | UI：**全部草稿清空**（含其他 clip 的），任务清空 | P0 |
| C11 | 页面刷新 | F5 | UI：草稿与任务**全丢**（仅内存）；已保存记录仍在 | P0 |

### D. 保存提交与整批回滚

| 编号 | 场景 | 操作 | 预期结果 | P |
|------|------|------|----------|---|
| D01 | 正常保存 | N 条合法草稿 → 保存 | API：`code=0`，返回 N 条 `recordStatus=1`；UI：toast「已保存 N 条」，草稿清空，已保存列表刷新，已打标签状态重建 | P0 |
| D02 | 整批回滚 | 批中混入 1 条非法（如 ENUM 新值不在可选项） | API：**30136**，`data` 无落库；DB：**0 条新增、0 条废弃**；UI：toast「保存失败：第 X 条记录（…）校验失败：…（草稿已保留，未入库）」，**草稿全部保留** | P0 |
| D03 | 请求体映射 | 抓包核对 submit body | API：op2/3 含 `tagValueOld`；op1 **不含** `tagValueOld`（undefined 被 JSON 省略）；时间为**纳秒字符串**；`targetId` 反馈草稿携带 | P0 |
| D04 | 防重复提交 | 保存中连点按钮 | UI：按钮禁用，**只发一次请求** | P1 |
| D05 | 空保存 | 无草稿时调 saveAll | 返回 0，无 toast、无刷新（按钮本身不显示） | P2 |
| D06 | 网络异常 | 断网/超时保存 | UI：同 D02 的失败 toast，草稿保留 | P1 |
| D07 | 条数上限 | 构造 501 条 | API：**30135**「单次提交记录数不能超过 500 条」 | P1 |
| D08 | 保存后状态重建 | 保存成功后**不刷新摘要** | UI：已打标签对应行立即变「已修改/已删除」（在途记录重拉生效） | P0 |
| D09 | 部分成功不存在 | 批中 1 条撞 30137 | API：整批拒绝；DB：其余合法条**也不落库** | P0 |
| D10 | 保存中切 clip | 请求在途时切换 clip | ⚠️ 边界：请求已发出 → 记录仍按**旧 clip** 落库；前端草稿已清、toast/刷新按新 clip（需实测确认，见 §7 R6） | P2 |

### E. 批内裁决（接口级，可用 curl 构造）

| 编号 | 场景 | 提交内容（同批） | 预期结果 | P |
|------|------|------------------|----------|---|
| E01 | 同值重叠合并 | op1 v1[1,5] + op1 v1[3,9] | DB：**1 条** v1[1,9]，指纹按合并后区间重算 | P0 |
| E02 | 链式合并 | op1 v1[1,3] + v1[5,7] + v1[2,6] | DB：**1 条** v1[1,7] | P1 |
| E03 | 异值覆盖 | op1 v1[1,5] + op1 v2[3,9] | DB：**1 条** v2[3,9]；v1 **不落库且无废弃记录** | P0 |
| E04 | 不相交并存 | op1 v1[1,5] + op1 v1[7,9] | DB：**2 条**，均 status=1 | P0 |
| E05 | 共端点算重叠 | op1 v1[1,5] + op1 v1[5,9] | DB：1 条 v1[1,9]（同值）；若异值则后者覆盖 | P1 |
| E06 | 数组顺序决定胜负 | op1 v7[1,5] + op1 v8[1,5]（交换顺序再测） | DB：始终**数组最后一条**存活 | P0 |
| E07 | targetId 隔离 | op1 v1[1,5] target=A + op1 v2[1,5] target=B | DB：**2 条**并存 | P0 |
| E08 | targetId 归一 | target=`""` 与 target 不传 | DB：视为**同键**，按 E01/E03 裁决 | P1 |
| E09 | 同废弃键留最后 | op2 old=v3 new=v7 + op3 old=v3（同区间） | DB：**1 条 op3**（跨类型互废，留数组最后） | P0 |
| E10 | 不同旧值并存 | op3 old=v2 + op2 old=v3 new=v7（同区间） | DB：**2 条** status=1 | P0 |
| E11 | 同旧值不同区间 | op2 old=v3[t1,t2] + op2 old=v3[t3,t4] | DB：**2 条**并存（区间需全等才冲突） | P0 |
| E12 | CREATE 与 op2/3 混合 | op1 v1[1,5] + op2 old=v3 new=v7[t1,t2] | DB：互不裁决，各自落库 | P0 |
| E13 | 指纹兜底 | 构造两条完全相同 op2/3 | 正常路径已被 E09 归并；若绕过 → **30136**「批内存在重复记录」（下标显示 `-`） | P2 |
| E14 | 不同 tagCode | op1 tagA v1[1,5] + op1 tagB v1[1,5] | DB：2 条并存 | P1 |

### F. 在途「最新优先」（跨批次）

| 编号 | 场景 | 操作 | 预期结果 | P |
|------|------|------|----------|---|
| F01 | CREATE 覆盖在途 CREATE | 先提交 v1[1,5]，再提交 v1[3,9] | DB：旧记录 **status=4** + `updater/updaterName`=第二次操作人 + `updateTime` 更新；新记录 status=1 | P0 |
| F02 | CREATE 异值也覆盖 | 先 v1[1,5]，再 v2[3,9] | DB：v1 记录置 4（**异值同样废弃**） | P0 |
| F03 | CREATE 不相交并存 | 先 v1[1,5]，再 v1[7,9] | DB：两条均 status=1 | P0 |
| F04 | CREATE 不动 op2/3 | 有在途 op2 old=v3，再提交 op1 同键重叠 | DB：op2 记录**仍 status=1** | P0 |
| F05 | op2/3 不动 CREATE | 有在途 op1，再提交 op2 同键 | DB：op1 记录**仍 status=1** | P0 |
| F06 | 同旧值跨批覆盖 | 先 op2 old=v3→v7，再 op2 old=v3→v8 | DB：v3→v7 置 4 + 覆盖人；v3→v8 status=1 | P0 |
| F07 | 改⇄删互废 | 先 op2 old=v3→v7，再 op3 old=v3 | DB：op2 置 4，op3 status=1 | P0 |
| F08 | 不同旧值不互废 | 有在途 op3 old=v2，再提交 op2 old=v3 | DB：v2 记录**不受影响** | P0 |
| F09 | 区间不全等不废 | 有在途 op2 old=v3[t1,t2]，再提交 old=v3[t1,t2'] | DB：两条并存 | P1 |
| F10 | 非在途不参与 | 手动把某记录置 status=2/3/4 后提交同身份 | DB：该记录**不被再次废弃**，新记录正常落库 | P1 |
| F11 | 同批多命中去重 | 同批两条不相交 CREATE 均覆盖同一在途长区间记录 | DB：该在途记录只被 update 一次（日志「废弃在途 1 条」） | P1 |
| F12 | 响应不含废弃记录 | F01 后看 submit 响应 | API：只返回新记录；废弃记录需 `/page?recordStatus=4` 查 | P1 |
| F13 | updaterName 初值 | 首次提交后查记录 | DB/API：`updaterName` = 提交人昵称（与 `operatorName` 同） | P1 |
| F14 | 并发同键 | 两用户同时提交同键 CREATE | DB：咨询锁串行化，**后提交者废弃前者**，无唯一索引报错 | P0 |
| F15 | 并发多键防死锁 | 两批各含键 A、B 但顺序相反 | DB：按键**升序**加锁，无死锁，均成功 | P1 |
| F16 | 事务原子性 | 构造第 6 步插入失败（如指纹撞索引） | DB：第 6 步已执行的废弃 UPDATE **一并回滚**，原记录仍 status=1 | P0 |

### G. 校验拒绝与错误码

| 编号 | 输入 | 预期 | P |
|------|------|------|---|
| G01 | `operationType=4` | **30136**「操作类型不合法，仅支持 1新增/2修改/3删除」 | P1 |
| G02 | tagCode 不存在 / 定义停用 | **30136**「标签不存在或未启用」 | P0 |
| G03 | 标签所在目录（或祖先目录）停用 | **30136**「标签所在目录未启用」 | P1 |
| G04 | 目录链断裂 | **30136**「标签目录链路不完整」 | P2 |
| G05 | `valueType` 与定义不一致 | **30136**「值类型与标签定义不一致（定义为 X）」 | P0 |
| G06 | op1/op2 `tagValue` 空或空白 | **30136**「新增/修改必须填写标签值」 | P0 |
| G07 | NUMBER 新值非数值 | **30136**「NUMBER 标签的值必须是数值」 | P1 |
| G08 | NUMBER 新值超定义 min/max | **30136**「标签值超出定义允许的范围」 | P1 |
| G09 | BOOL 新值 `yes` | **30136**「BOOL 标签的值必须是 true 或 false」；`TRUE`/`False` **合法** | P1 |
| G10 | ENUM 新值不在可选项 | **30136**「标签值不在定义的可选项中」 | P0 |
| G11 | STRING/JSON 类型 op1/op2 | **30136**「标签定义的值类型不支持人工打标（仅支持 ENUM/NUMBER/BOOL）」 | P1 |
| G12 | op2/op3 **不传** `tagValueOld` | **30136**「修改/删除必须携带旧值 tagValueOld」（旧前端在此被拒） | P0 |
| G13 | ENUM 旧值空白 | **30136**「修改/删除的旧值不能为空白」 | P0 |
| G14 | NUMBER 旧值非数值 | **30136**「NUMBER 标签的旧值必须是数值」 | P1 |
| G15 | 旧值已不在当前可选项（历史值） | **通过**（旧值不校验可选项） | P0 |
| G16 | 时间缺失 / 非数字 / ≤0 | **30136**「起始时间必填 / 格式非法 / 必须是正数」 | P1 |
| G17 | 起 > 止 | **30136**「区间起始时间不能晚于结束时间」 | P0 |
| G18 | 传毫秒时间戳（<1e15） | **通过**，×10^6 归一为纳秒落库 | P0 |
| G19 | op1 携带 `tagValueOld` | **忽略**，DB `tag_value_old=NULL` | P1 |
| G20 | op3 携带 `tagValue` | **忽略**，DB `tag_value=NULL`、`tag_value_num=NULL` | P1 |
| G21 | 未登录 / token 失效 | **30139**「未能解析登录用户，请重新登录后再试」 | P0 |
| G22 | `records=[]` | Bean Validation `@NotEmpty` → **400** 参数校验失败 | P1 |
| G23 | CREATE/UPDATE 新值同区间已存在 | **30137**「数据已经存在：clip=…, 标签=…, 值=…」（op2/3 描述含「旧值=…」） | P0 |
| G24 | UPDATE/DELETE 旧值原行不存在（伪造 old=v9） | **30141**「原标签记录不存在或已变更：…」 | P0 |
| G25 | UPDATE 新值 == 旧值（v3→v3） | **30137**（原行即新值行，区间全等） | P0 |
| G26 | 旧值原行区间被改过（ts 不一致） | **30141**（区间必须全等） | P1 |
| G27 | valueless 删除旧值 `''` | **跳过存在性检查**，正常落库 | P0 |
| G28 | `/page?recordStatus=9` | **30140**「recordStatus 仅支持 1/2/3/4」 | P2 |
| G29 | `/page?operationType=9` | **30140**「operationType 仅支持 1/2/3」 | P2 |
| G30 | `/page` 缺 clipNo | **400**（`@NotBlank`） | P2 |
| G31 | 错误定位信息 | 30136 文案含**1-based 下标** + clip/标签/值；30137/30141 含 target 与区间 | P1 |
| G32 | `remark` 长度 513~1000 字 | ⚠️ 前端允许 1000 字、后端无长度校验、DB 列宽 **VARCHAR(512)** → 插入报错、**整批回滚**（非 30136，而是系统异常）；见 §7 R14 | P1 |

### H. 多值并存专项（核心修复回归，6 值时序）

| 编号 | 步骤 | 预期结果 | P |
|------|------|----------|---|
| H01 | 摘要拉取 | UI：`tag_road_marking` **6 行**（v1…v6），互不合并 | P0 |
| H02 | 对 v2 反馈删除 + 对 v3 反馈改 v7 → 一次保存 | API：2 条 status=1；DB：`op3 old=v2 new=NULL` 与 `op2 old=v3 new=v7` **并存** | P0 |
| H03 | 再对 v3 反馈改 v8 → 保存 | DB：`v3→v7` **status=4** + `updater_name`=本次操作人；`v3→v8` status=1；**v2 删除记录不受影响** | P0 |
| H04 | 尝试把 v3 改成 v4（v4 同区间已存在） | API：**30137 整批回滚**；DB：同批其他条也不落库 | P0 |
| H05 | 伪造 `tagValueOld=v9` | API：**30141** | P0 |
| H06 | 6 值全部反馈删除 → 一次保存 | DB：**6 条 op3** 并存（旧值各不同），无互废 | P0 |
| H07 | 对 v2 先改 v7 再改删除（同批草稿覆盖后只剩 op3） | UI：只剩 1 条 op3 草稿；DB：1 条 | P1 |
| H08 | H03 后刷新摘要 + 看两个列表 | UI：已打标签 v2 行「已删除」、v3 行「已修改(v8)」、其余 4 行「无反馈」；打标记录 `v3→v7` 行「已废弃」+「覆盖人：X」+「v3 → v7」 | P0 |
| H09 | 修复前对照（可选，旧版本） | 旧行为：H02 只落 1 条（另一条静默丢失）→ 用于确认修复生效 | P2 |

### I. 值类型与约束边界

| 编号 | 场景 | 预期结果 | P |
|------|------|----------|---|
| I01 | NUMBER 摘要行 | UI：`tagValue=null` → chip 显示 tagName；下拉通常仅「删除」 | P1 |
| I02 | NUMBER 删除（old=`''`） | DB：`tag_value_old=''`、`tag_value_num_old=NULL`、`tag_value=NULL`；status=1 | P0 |
| I03 | BOOL 删除（old=`''`） | 同 I02 | P1 |
| I04 | JSON 删除（old=`''`） | DB：正常落库（DELETE 不走值格式校验） | P2 |
| I05 | JSON 新增/修改 | **30136**（不支持人工打标） | P2 |
| I06 | NUMBER 修改（接口构造，old=`"80.5"` new=`"90"`） | 校验数值 + 原行存在性；DB：`tag_value_num_old=80.5`、`tag_value_num=90` | P1 |
| I07 | valueless 同键同区间连续两次删除 | DB：后提交废弃前者（退化为**键+区间**粒度，与修复前一致，无回归） | P1 |
| I08 | ENUM 多选同键多值 | DB：按**旧值**粒度并存（修复后行为） | P0 |
| I09 | 直接 SQL 插入 op1 带旧值 / op2 旧值 NULL | DB：**CHECK 约束拒绝** | P1 |
| I10 | 直接 SQL 插入同身份两条 status=1 | DB：**部分唯一索引拒绝**（`uk_modify_inflight_modify` / `_create` / `_hash`） | P1 |
| I11 | 结果表毫秒行 + 提交纳秒区间 | 归一后比较一致 → 查重/存在性判断正确 | P0 |

### J. 打标记录列表展示

| 编号 | 场景 | 预期结果 | P |
|------|------|----------|---|
| J01 | op1 行 | UI：chip 显示标签值（无「旧 →」） | P1 |
| J02 | op2 草稿行 | UI：「v3 → v7」 | P0 |
| J03 | op3 草稿行 | UI：「v2 → 已删除」 | P0 |
| J04 | **已保存** op2/op3 行 | UI：旧值来自 `tagValueOld`，正确显示「旧 → 新」（修复前恒「—」） | P0 |
| J05 | 已废弃行 | UI：「已废弃」+ 小字「覆盖人：{updaterName}」+ title「该记录已被同目标更晚的提交覆盖」 | P0 |
| J06 | 待确认/已生效/已撤销 | UI：文案正确；已生效行有高亮样式（当前无产生路径） | P2 |
| J07 | 操作人列 | UI：草稿「我」；已保存 `operatorName`（登录昵称） | P1 |
| J08 | 帧·时间列 | UI：帧号链接 + 「起 HH:mm:ss.SSS」「止 …」小字；单帧段只显示一个帧号 | P2 |
| J09 | 分页边界 | 已保存 >20 条 | UI：**只显示第 1 页 20 条**，无翻页入口（第 21 条不可见，见 §7 R5） | P1 |
| J10 | 刷新 | 点记录区「刷新」 | API：重拉第 1 页 20 条（全状态） | P1 |

### K. 摘要与视觉状态重建

| 编号 | 场景 | 预期结果 | P |
|------|------|----------|---|
| K01 | 摘要数据源 | 摘要读结果表 + 数仓分组视图，**不读记录表** → 摘要值永远是原值，不会因提交而变 | P0 |
| K02 | 在途匹配键 | 匹配 = `tagCode + targetId + tagValueOld==group.tagValue + 区间 ts 全等`（**不比来源/级别**） | P0 |
| K03 | 保存后即时重建 | 不刷新摘要，行状态即变（D08） | P0 |
| K04 | 刷新后保持 | 刷新摘要 → 在途重拉 → 状态保持 | P0 |
| K05 | 废弃后回退 | 在途记录被覆盖置 4 → 刷新后该行回到「无反馈」（或被新记录顶替） | P0 |
| K06 | op1 不影响摘要 | 新增记录入库后，摘要行状态**不变**（在途只取 op2/3） | P1 |
| K07 | 在途 100 条上限 | 在途 op2/3 >100 条 | UI：超出部分行状态**不重建**（见 §7 R5） | P1 |
| K08 | 新打标可见性 | 面板新增并保存后刷新摘要 | ⚠️ 分组清单来自数仓视图 `v_tag_code_stat_clip_di`，**可能存在同步延迟** → 新标签不一定立即出现（需实测确认延迟口径） | P0 |
| K09 | 帧号对齐 | `frameCount=0` 或 ts 不在帧索引 | UI：记录列表降级时间显示；摘要帧号仍按后端对齐帧数组 | P2 |
| K10 | 切 clip 清数据 | 切换 clip | UI：摘要、在途、已保存记录**全部清空**，避免串数据 | P0 |
| K11 | 摘要失败保留旧数据 | 刷新时接口失败 | UI：toast 报错，表格仍显示上一次数据 | P2 |

### L. 并发、竞态与生命周期

| 编号 | 场景 | 预期结果 | P |
|------|------|----------|---|
| L01 | 快速切 clip | 连续切换 | 旧请求被 AbortController 中断 + seq 校验，**只有最后一次结果回写** | P1 |
| L02 | 连续刷新摘要 | 连点刷新 | 仅最后一次生效，loading 态正确收敛 | P1 |
| L03 | 咨询锁同事务 | 并发提交 | 锁与查写在同一事务，串行化生效（F14） | P0 |
| L04 | 先废后插顺序 | 同身份覆盖 | 无唯一索引违例（顺序反了会 500） | P0 |
| L05 | 双击保存 | 快速连点 | 只发一次请求（D04） | P1 |
| L06 | 卸载守卫 | 离开 ViewerPage | `onRegisterTagGuard(null)`，切 clip 不再误弹打标确认 | P2 |
| L07 | 嵌入态鉴权 | wujie 嵌入 | Authorization 由宿主注入，submit 能解析操作人（否则 30139） | P0 |
| L08 | 权限点 | 无 `mining:tag-modify:*` 权限的用户 | ⚠️ 当前 Controller **未挂 @PreAuthorize** → 任何登录用户均可提交/查询（见 §7 R4） | P1 |

---

## 5. 接口契约速查

### 5.1 `POST /admin-api/mining/tag-modify/submit`

请求体 `{ "records": [ … ] }`，单条字段：

| 字段 | 必填 | 说明 |
|------|------|------|
| clipNo | ✅ | `@NotBlank` |
| tagCode | ✅ | `@NotBlank`，定义须存在+启用+目录链启用 |
| valueType | ✅ | 须与定义一致 |
| operationType | ✅ | 1/2/3 |
| tagValue | op1/2 必填 | op3 忽略 |
| **tagValueOld** | **op2/3 必填** | op1 忽略；ENUM 非空白；NUMBER/BOOL/JSON 可 `''` |
| startTime / endTime | ✅ | 纳秒字符串（毫秒自动归一），起≤止，三种操作都要带 |
| targetId | 帧级建议带 | 空白归一为「无目标」 |
| remark | 选填 | ≤512（DB 列宽） |

响应：`CommonResult<TagModifyRecordRespVO[]>`，**仅本次新落库记录**，行含 `id/clipNo/tagCode/tagName/tagValue/tagValueOld/valueType/startTime/endTime/targetId/operationType/recordStatus/operatorName/updaterName/remark/createTime`。

### 5.2 `GET /admin-api/mining/tag-modify/page`

参数：`clipNo`（必填）、`recordStatus`（1/2/3/4）、`operationType`（1/2/3）、`pageNo`、`pageSize`。
排序：`create_time DESC, id DESC`。响应行字段同上。

### 5.3 错误码

| 码 | 文案 | 触发 |
|----|------|------|
| 30135 | 单次提交记录数不能超过 {} 条 | >500 |
| 30136 | 第 {} 条记录（{}）校验失败：{} | 所有单条校验失败 + 批内指纹重复 |
| 30137 | 数据已经存在：{} | CREATE/UPDATE 新值同区间已存在 |
| 30138 | — | **已退役，永久不复用** |
| 30139 | 未能解析登录用户，请重新登录后再试 | 无登录态 |
| 30140 | 查询参数非法：{} | page 的 status/op 非法 |
| **30141** | 原标签记录不存在或已变更：{} | UPDATE/DELETE 旧值原行不存在 |

### 5.4 curl 冒烟样例（替换 token / clipNo / 真实 ts）

```bash
# 多值并存：删 v2 + 改 v3→v7（同批）
curl -X POST "$GW/admin-api/mining/tag-modify/submit" \
  -H 'Content-Type: application/json' -H "Authorization: Bearer $TOKEN" \
  -d '{"records":[
    {"clipNo":"C","tagCode":"tag_road_marking","valueType":"ENUM","operationType":3,
     "tagValue":"","tagValueOld":"v2","startTime":"1789450034487306000","endTime":"1789450094187306000"},
    {"clipNo":"C","tagCode":"tag_road_marking","valueType":"ENUM","operationType":2,
     "tagValue":"v7","tagValueOld":"v3","startTime":"1789450034487306000","endTime":"1789450094187306000"}
  ]}'

# 同旧值再改 v3→v8（应废弃上一条）
curl -X POST "$GW/admin-api/mining/tag-modify/submit" \
  -H 'Content-Type: application/json' -H "Authorization: Bearer $TOKEN" \
  -d '{"records":[{"clipNo":"C","tagCode":"tag_road_marking","valueType":"ENUM","operationType":2,
       "tagValue":"v8","tagValueOld":"v3","startTime":"1789450034487306000","endTime":"1789450094187306000"}]}'

# 查在途 / 查废弃
curl "$GW/admin-api/mining/tag-modify/page?clipNo=C&recordStatus=1&pageNo=1&pageSize=100" -H "Authorization: Bearer $TOKEN"
curl "$GW/admin-api/mining/tag-modify/page?clipNo=C&recordStatus=4&pageNo=1&pageSize=20"  -H "Authorization: Bearer $TOKEN"
```

---

## 6. 数据库核对 SQL

```sql
-- 6.1 结构核对（V2 是否生效）
SELECT column_name FROM information_schema.columns
 WHERE table_name='infra_tag_modify_record'
   AND column_name IN ('tag_value_old','tag_value_num_old','updater_name');   -- 应 3 行

SELECT indexname FROM pg_indexes WHERE tablename='infra_tag_modify_record';
-- 应含 uk_modify_inflight_hash / uk_modify_inflight_create / uk_modify_inflight_modify
-- 不应含 uk_modify_inflight_target

-- 6.2 多值并存（H02/H06）：同键同区间不同旧值应多条 status=1
SELECT id, operation_type, tag_value_old, tag_value, record_status, operator_name, updater_name
  FROM infra_tag_modify_record
 WHERE clip_no='C' AND tag_code='tag_road_marking' AND deleted=0
 ORDER BY id DESC;

-- 6.3 在途唯一性（每个身份至多 1 条 status=1）
SELECT identity_hash, count(*) FROM infra_tag_modify_record
 WHERE record_status=1 AND deleted=0 GROUP BY identity_hash HAVING count(*)>1;   -- 应 0 行

SELECT clip_no, tag_code, coalesce(target_id,''), start_time, end_time, coalesce(tag_value_old,''), count(*)
  FROM infra_tag_modify_record
 WHERE record_status=1 AND deleted=0 AND operation_type IN (2,3)
 GROUP BY 1,2,3,4,5,6 HAVING count(*)>1;                                          -- 应 0 行

-- 6.4 值-only 语义（CHECK 是否被绕过）
SELECT count(*) FROM infra_tag_modify_record
 WHERE deleted=0 AND ((operation_type=1 AND tag_value_old IS NOT NULL)
                   OR (operation_type IN (2,3) AND tag_value_old IS NULL));        -- 应 0

-- 6.5 覆盖审计（F01/F06/H03）
SELECT id, operation_type, tag_value_old, tag_value, record_status,
       operator_name, updater_name, update_time
  FROM infra_tag_modify_record
 WHERE clip_no='C' AND record_status=4 AND deleted=0 ORDER BY update_time DESC;
-- updater_name 应为「覆盖者」而非原提交人

-- 6.6 结果表未被改动（confirm 未实现）
SELECT count(*) FROM infra_tag_result WHERE entity_id='C';  -- 提交前后应一致
```

---

## 7. 已知边界与风险清单

> R1/R2 是本次梳理**新发现的前后端契约不一致**，会直接影响「已打标签」链路能否跑通，建议优先确认。
> **R15 是实测暴露的 P0 阻断缺陷，已于 2026-11-23 修复并经用户 UI 验证**（详见 §8.3）；修复前 D/E/F/H/I 组全部无法执行。

| 编号 | 级别 | 事实（代码证据） | 影响 | 建议 |
|------|------|------------------|------|------|
| **R1** | **P0 待确认** | 前端摘要请求 `GET /mining/clips/tagSummary/**byFullGroupKey**`（[clipTagSummaryApi.ts#L93](file:///Users/deepway/workshop/gitcode/cloud_viewer_item/clip-viewer/studio/cloud_viewer/src/services/clipTagSummaryApi.ts#L93)）；后端仓库**全仓无该路径**，只有 `/tagSummary/byNo` 与 `/tagSummary/frames`（[ClipDetailController.java#L44](file:///Users/deepway/workshop/gitcode/adc-data-mining/adc-data-mining-server/src/main/java/com/deepway/adc/datamini/controller/admin/ClipDetailController.java#L44)）；vite 代理无 rewrite | 若测试网关部署的就是该分支 → 「已打标签」刷新必然失败，**整条反馈链路不可用**（B/K 组用例全部阻断） | 先确认网关实际部署版本；若确为不一致，需统一路径（改前端或后端补端点） |
| **R2** | **P0** | 后端摘要 `TagGroupVO` **无 targetId 字段**（[ClipTagSummaryRespVO.java#L41-L72](file:///Users/deepway/workshop/gitcode/adc-data-mining/adc-data-mining-server/src/main/java/com/deepway/adc/datamini/controller/vo/clip/ClipTagSummaryRespVO.java#L41-L72)），SQL 用 DISTINCT 折叠多 target；前端 `group.targetId` 恒 undefined | 帧级**目标维度**标签：① 摘要无法区分不同 target；② 反馈草稿 targetId 为空 → 后端按「无目标」查原行，而结果行带 target_id → **30141 拒绝** | 摘要补 targetId 维度（设计文档 §10 已列为非目标，需单独排期） |
| **R3** | P1 | 摘要 `level` 可能为 null（统计表有分组但明细无段）；前端筛选用 `r.group.level.toLowerCase()`（[TagSummaryList.tsx#L210-L211](file:///Users/deepway/workshop/gitcode/cloud_viewer_item/clip-viewer/studio/cloud_viewer/src/pages/ViewerPage/components/workbench/TagSummaryList.tsx#L210-L211)） | 选「Clip级/帧级」筛选时，含 null level 的 clip 可能抛 TypeError 导致表格崩溃 | 加空值兜底（`g.level?.toLowerCase()`）；B20 用例验证 |
| **R4** | P1 | `TagModifyRecordController` **无 @PreAuthorize**，仅 TODO 注释（权限点 `mining:tag-modify:create/query` 未挂接） | 任何登录用户可提交/查询任意 clip 的打标记录 | 上线前挂权限点 |
| **R5** | P1 | 已保存列表固定第 1 页 20 条、无翻页 UI；在途记录固定前 100 条 | 记录 >20 条时后面的看不到；在途 >100 条时部分行状态不重建 | 明确产品口径或补翻页/提高上限 |
| **R6** | P2 | `saveAll` 请求发出后切 clip：草稿被清，但请求仍按旧 clip 落库 | 用户以为丢弃了，实际已入库 | L/D10 用例实测；必要时切 clip 前 abort 保存请求 |
| **R7** | P0（已知） | **confirm/撤销未实现**：无端点、无 Service 方法，`source_snapshot`/`confirm_time` 零写入 | 记录永远停在 status=1/4，**结果表永不改变**；状态 2/3 无产生路径 | 属下一阶段；测试时不要期待「已生效」 |
| **R8** | P1（已知） | **valueless 折叠**：NUMBER/BOOL/JSON 摘要无值，反馈仅可删除、旧值 `''` | 裁决退化为「键+区间」粒度，同键同区间无法按值区分 | 与修复前一致，无回归；I02/I07 验证 |
| **R9** | P1（已知） | 摘要分组清单来自数仓视图 `v_tag_code_stat_clip_di`（非 PG 结果表），且「明细有段但清单无分组时丢弃该段」 | 新打标/新值可能因**数仓同步延迟**不出现在摘要 | K08 实测延迟口径 |
| **R10** | P2 | 反馈表单默认值 `''` = 删除 | 打开表单直接点确定即产生删除草稿，易误操作 | B07 确认是否符合产品预期 |
| **R11** | P2 | `cancelTask` 已实现但无 UI 入口 | 进行中任务无法单独取消 | A08；按需补入口 |
| **R12** | P2 | 批内 CREATE 异值覆盖**无审计**（被覆盖项直接不落库） | 用户同批打了两段异值重叠，前一段静默消失 | E03 确认口径；必要时前端提示 |
| **R13** | P2 | `selectInflightByBusinessKey` 全仓无调用方 | 死代码 | 保留不动（设计文档已记录） |
| **R14** | **P1** | 反馈原因前端 `maxLength=1000`（[TagSummaryList.tsx#L572](file:///Users/deepway/workshop/gitcode/cloud_viewer_item/clip-viewer/studio/cloud_viewer/src/pages/ViewerPage/components/workbench/TagSummaryList.tsx#L572)），后端无长度校验，DB `remark VARCHAR(512)` | 填 513~1000 字 → 落库时 DB 报错、**整批回滚**，用户看到的是「系统异常」而非友好提示 | 三处对齐（建议前端限 512 或后端加校验/扩列）；G32 验证 |
| **R15** | **P0 阻断 · ✅ 已修复** | [TagModifyRecordMapper.java](file:///Users/deepway/workshop/gitcode/adc-data-mining/adc-data-mining-server/src/main/java/com/deepway/adc/datamini/dal/mapper/tag/TagModifyRecordMapper.java) 的 `lockTargetKey` 原声明 **`void`** 接收 `@Select` 结果：PG `pg_advisory_xact_lock` 返回 **void 类型**、pgjdbc 读出来是**空串 String**，MyBatis 把 `void` 当 resultType 去实例化 → `ExecutorException: No constructor found in void matching [java.lang.String]` | 异常发生在六步裁决**第 4 步「目标键升序加咨询锁」（insert 之前）**，且**非 ServiceException** → 走全局兜底 → **任何 submit 一律返回 `{"code":500,"msg":"系统异常"}`、记录表 0 行**；D/E/F/H/I 组用例全部阻断 | 已改 `void` → **`String`**（返回值无业务含义，[Repository#L126-L128](file:///Users/deepway/workshop/gitcode/adc-data-mining/adc-data-mining-server/src/main/java/com/deepway/adc/datamini/repository/tag/TagModifyRecordRepository.java#L126-L128) 是 void 包装忽略返回值，无需改）；后端 commit **`011ff05`**，重新打包重启后**用户 UI 验证通过**。备选 `Integer` + `SELECT 1 FROM (SELECT pg_advisory_xact_lock(...)) s` 可行；**`Long` 不可行**（`PSQLException: 不良的类型值 long`）。缺陷由 `88e2e8b` 引入，**非** `b93c853` 多值修复的回归。**通用规则：MyBatis `@Select` 方法永远不要声明 `void`，PG 返回 void 的函数一律用 `String` 接** |

---

## 8. 建议执行顺序与结果记录

### 8.1 三轮推进

| 轮次 | 范围 | 目的 |
|------|------|------|
| **第 0 轮 · 通路冒烟** | R1 确认 → B01/B02 → A02 → D01 → J04 | 先确认「已打标签」链路能跑通，否则后续反馈类用例全部阻断 |
| **第 1 轮 · 核心语义（P0）** | H01–H08、E01/E03/E04/E06/E07/E09/E10/E11/E12、F01–F08/F14/F16、G02/G05/G06/G10/G12/G13/G17/G18/G21/G23/G24/G25/G27、D01–D03/D08/D09、B04–B11、C03–C05/C10/C11、I02/I08/I11、K01–K05/K08/K10 | 验证多值修复 + 最新优先 + 整批原子 + 校验拒绝 |
| **第 2 轮 · 分支与边界（P1/P2）** | A/B/C/D/E/F/G/I/J/K/L 剩余项 + §6 全部 SQL 核对 | 覆盖体验、边界、并发、审计 |

### 8.2 结果记录模板

| 用例 | 执行时间 | 环境/版本（前端 commit / 后端 commit / DB 脚本） | 实际结果 | 结论(PASS/FAIL/BLOCKED) | 缺陷单 |
|------|----------|-----------------------------------------------|----------|-------------------------|--------|
| H02 | | | | | |
| … | | | | | |

### 8.3 已完成的验证（本次修复实施时）

- ✅ 后端 `mvn compile` 通过；前端 `tsc` + `vite build` 通过
- ✅ 测试库执行 V2 脚本（删表重建），结构核对通过（3 新列 / CHECK / 3 个在途唯一索引 / 旧索引已删）
- ✅ V1 脚本未改动
- ✅ DB 索引与 CHECK 语义直测 6/6 PASS
- ✅ **R15 修复（2026-11-23）**：`lockTargetKey` `void` → `String`（后端 commit `011ff05`）；`mvn -pl adc-data-mining-server package -DskipTests` 重新打包 + 重启（dev profile，端口 8080）；MyBatis 3.5.19 / MyBatis-Plus 3.5.16 双重实证复现原缺陷，修复后真实 Mapper 调用成功
- ✅ **submit 冒烟通过（等价 D01）**：用户本地 UI 点「保存草稿」成功落库，2026-11-23 用户确认「我验证过了，刚才的问题已经解决了」
- ⏳ **其余接口用例（§4 E/F/G/H/I 组）与前端手工用例（A/B/C/D/J/K/L 组）尚未执行** —— 需运行中的后端 + 登录态，本指南即为其执行清单
  - **R15 修复后，D/E/F/H/I 组的阻断已解除**，可按 §8.1 第 1 轮推进（H 组多值并存是本次修复的回归重点）
  - **R1 未确认前，B/K 组（已打标签链路）仍可能整体阻断**，故第 0 轮必须先确认网关部署版本
- 📌 跨对话接续请先读 [会话交接状态快照](./tag-flow-status-handoff.md)（已完成事项 / 运行环境 / 待办决策点 / 协作红线）
