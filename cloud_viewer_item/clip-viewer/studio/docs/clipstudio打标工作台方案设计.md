# 标签修改后端设计方案

| 项 | 内容 |
|---|---|
| 所属系统 | Clip Viewer Studio「标签与标注工作台」— 标签 Tab |
| 承载工程 | adc-data-mining |
| 文档版本 | v3.0 |
| 日期 | 2026-11-10 |
| 状态 | 待评审 |
| 验证基准 | 文内表结构、索引、数据分布均经测试库 `adc_test` 只读实测核对 |

---

## 模块一：概述

### 1.1 背景

平台当前具备标签展示能力（「已打标签」摘要）与打标面板展示能力，但缺少标签修改能力。用户发现算法、规则或历史人工产出的标签存在错误（值错误、区间错误、误标、漏标）时，无线上修正通道，只能线下沟通并等待算法重跑，周期长且不可追溯。

### 1.2 目标

1. 建立标签修改闭环：支持 CLIP 级、FRAME 级标签的新增、修改（值与帧区间）、删除三类操作；
2. 修改采用"提交—自确认"两段式：提交后暂存为修改记录，确认后方写入标签结果表并即时生效；
3. 权限管控：接入公司统一权限体系，操作人身份可信，修改行为按权限点授权；
4. 全程审计：每次修改留痕操作人、时间、修改前值、修改后值、生效状态，永久可查。

### 1.3 范围边界

**本期范围内**：
- 标签修改的提交、确认、撤销、查询（后端 4 个接口 + 前端交互）；
- 修改记录表（唯一新建表）；
- 已打标签摘要接口的读合并改造（确认后立即生效）；
- 权限点接入。

**本期范围外**：
- 他人审批流（表结构已预留扩展字段，见模块四 §4.6）；
- 标签定义、标签计划管理（已有独立模块）；
- 数采侧打标过程记录（collection 工程 `dc_tag_record`）的修改。

### 1.4 总体方案概要

```
前端提交修改
   │  权限点校验（mining:tag-modify:create）
   ▼
后端校验 + 抓拍修改前现场（快照）
   │  写入
   ▼
infra_tag_modify_record（新建，修改记录表，状态 = SUBMITTED）
   │  用户确认（权限点 mining:tag-modify:confirm）
   ▼
快照一致性校验（防引擎重跑冲突）
   │  通过则同一事务内：
   ├─ 写入 / 更新 / 删除 infra_tag_result（现有标签结果表）
   │    来源标识 source = MANUAL_MODIFY
   └─ 修改记录状态 → CONFIRMED
   ▼
前端刷新已打标签
   │  摘要接口读合并（模块八）
   ▼
修改结果即时可见
```

涉及对象共三项：一张新建表（`infra_tag_modify_record`）、一张现有表（`infra_tag_result`，只增加写入路径）、一处接口改造（摘要读合并）。

---

## 模块二：现状分析

### 2.1 标签体系数据链路

```
写入方                                    唯一事实来源                  下游消费
─────────────────────────────────────   ──────────────────────      ──────────────
A. 自动打标引擎（TOPIC/AUTOLABEL） ─┐
B. 数采人工打标（DC_MANUAL 等）    ─┼──▶  infra_tag_result（PG） ──▶ 前端摘要接口
C. 规则 / 模型 / 导入             ─┘          │                      数仓统计（T+1）
   （均为"先删后写"，物理删除）                  └─▶ SelectDB 数仓      下游服务
```

结论：`infra_tag_result` 是全公司标签结果的唯一权威存储，前端摘要、数仓统计、下游消费均以其为准。标签修改必须最终落至此表，否则对所有消费方不可见。

### 2.2 infra_tag_result 表结构（实测）

| 项 | 实测结果 |
|---|---|
| 数据量 | 88,703 行（deleted=0）；FRAME 级 84,955 / CLIP 级 3,748；单 clip 最多 11,381 行 |
| 分区 | RANGE (create_time)，已预建至 2031-12，含 default 兜底 |
| 主键 | (create_time, id) |
| 关键索引 | `idx_infra_tag_result_entity_time (entity_id, entity_type, tag_code, create_time DESC, id DESC)` |
| 租户 | 无 tenant_id 列，Mapper 跳过租户拦截 |

与本方案直接相关的列语义：

| 列 | 语义 | 要点 |
|---|---|---|
| entity_type | 标签级别 | CLIP / FRAME，同一张表按此字段区分 |
| entity_id | 被打标实体 | 即 clipNo；FRAME 级同样是 clip 号而非帧号 |
| target_id | FRAME 级目标标签的目标 id | 实测存在（如障碍物 1385 的速度标签）；同一帧可存在多个目标各自挂标签 |
| tag_code / tag_value / value_type | 标签身份与值 | value_type 实测仅 ENUM / NUMBER |
| start_time / end_time | 生效时间区间（BIGINT） | 单位无全局约定：引擎链路写纳秒（19 位）、数采人工写毫秒（13 位），同一张表并存 |
| source / result_source | 写入方标识 / 结果来源 | 现有取值：TOPIC 73,743 / AUTOLABEL 14,595 / DC_HISTORY_MANUAL 7 / AI 2 / 空 356 |
| tagger_key | 打标归属 | 引擎写打标器名，人工链路写来源标识 |

两级标签的表达方式：
- CLIP 级：一行 = 一个时间区间（start/end_time 覆盖整段或指定段）；
- FRAME 级：一行 = 一帧（start_time = end_time = 该帧时间戳），可携带 target_id。
- 前端摘要中的"连续帧区间（segments）"非存储字段，由读侧 gaps-and-islands 算法从明细行计算。

### 2.3 读链路与 T+1 问题

摘要接口 `GET /admin-api/mining/clips/tagSummary/byNo` 编排三步：

1. `dm_clip_frame.frame_ids`（jsonb 纳秒数组，实测 299~300 帧/条）→ 帧号与时间戳映射；
2. SelectDB 数仓 `v_tag_code_stat_clip_di` → 标签分组清单（**T+1 延迟**）；
3. `infra_tag_result` → 标签明细。

问题：分组清单由数仓决定。当日确认的修改（新值分组）若尚未进入数仓，摘要接口次日才可显示；被删除的标签当日仍显示。该问题由模块八的读合并方案解决。

### 2.4 写入方行为特征

1. 所有写入方（含自动引擎）均为"先删后写"模式：`TagResultPersistenceWorker.persist()` 按 9 字段业务身份物理删旧行、插新行，同一事务；
2. 引擎重跑调用 `deleteByEntity`：按 `entity_id + source` 整批物理删除，不区分行是否被人工修改；
3. 工程内不存在标签结果的 update / delete 管理接口；现有 `/tag-result/create` 为 @PermitAll 无鉴权（新接口不沿用该状态）。

上述第 2 点产生核心冲突场景：用户提交修改后、确认前，引擎可能重跑该 clip，导致修改所针对的旧行被删除或改写。该场景的处理规则见模块五 §5.4。

---

## 模块三：权限设计

### 3.1 认证（复用现有链路，零改造）

```
浏览器（wujie 嵌入）
   → 宿主平台注入 Authorization: Bearer <token>
   → mining 框架 TokenAuthenticationFilter
   → 用户中心 OAuth2TokenCommonApi.checkAccessToken(token) 远程校验
   → 解析 LoginUser（用户 id / 租户 / 类型）
```

操作人身份取自服务端解析结果（`getLoginUserId()`），前端不可伪造。未携带有效 token 的请求返回 401。

### 3.2 授权（新增三个权限点）

| 权限点 | 挂接接口 | 含义 |
|---|---|---|
| `mining:tag-modify:create` | 提交修改、撤销 | 可发起与撤回修改 |
| `mining:tag-modify:confirm` | 确认生效 | 可将修改写入结果表 |
| `mining:tag-modify:query` | 查询修改记录 | 可查看待确认列表与修改历史 |

接口声明方式与工程现状一致：

```java
@PreAuthorize("@ss.hasPermission('mining:tag-modify:create')")
```

### 3.3 角色配置

- 权限点在宿主系统服务中配置，并绑定角色（如"标签修改员""标签审核员"）；
- 人员增减通过角色绑定调整，不改代码、不发版；
- 未授权用户调用接口返回 403；前端按权限点控制操作入口显隐；
- 建议默认策略：create 与 query 授予同一角色，confirm 独立授予（生效动作收口）。最终以评审结论为准（见模块九评审议题）。

### 3.4 权限矩阵

| 角色 | submit | confirm | cancel | page |
|---|---|---|---|---|
| 标签修改员 | ✅ | — | ✅（仅本人提交） | ✅ |
| 标签审核员 | — | ✅ | — | ✅ |
| 未授权用户 | 403 | 403 | 403 | 403 |

---

## 模块四：数据库设计

### 4.1 新建表：infra_tag_modify_record

mining 库唯一新建物。与 `infra_tag_result` 同库（确认同步为本地事务，无分布式事务）。

```sql
CREATE TABLE infra_tag_modify_record (
  id                 BIGSERIAL PRIMARY KEY,

  -- 修改目标身份（与结果表业务身份对齐）
  clip_no            VARCHAR(128) NOT NULL,    -- = infra_tag_result.entity_id
  entity_vin         VARCHAR(64)  NOT NULL,
  entity_type        VARCHAR(16)  NOT NULL,    -- CLIP / FRAME
  target_id          VARCHAR(64),              -- FRAME 级目标标签必填，其余为空
  tag_code           VARCHAR(128) NOT NULL,
  tag_name           VARCHAR(256) NOT NULL,
  value_type         VARCHAR(32)  NOT NULL,    -- ENUM / NUMBER

  -- 修改目标状态（改"成"什么；DELETE 操作为空）
  new_tag_value      VARCHAR(256),
  new_tag_value_num  DOUBLE PRECISION,
  new_start_time     BIGINT,                   -- 统一纳秒（§4.5）
  new_end_time       BIGINT,

  -- 操作与流程
  operation_type     VARCHAR(16)  NOT NULL,    -- CREATE / UPDATE / DELETE
  record_status      VARCHAR(16)  NOT NULL DEFAULT 'SUBMITTED',
                     -- SUBMITTED / CONFIRMED / REJECTED / CANCELLED（状态机见模块五）
  source_identity    JSONB        NOT NULL,    -- 同步定位键（结构见 §4.3）
  source_snapshot    JSONB,                    -- 提交时抓拍的原始行整行序列化；CREATE 操作为 null

  -- 操作人与审计
  operator_id        BIGINT       NOT NULL,    -- 登录态解析所得，前端不可伪造
  operator_name      VARCHAR(64),
  confirm_time       TIMESTAMP,
  remark             VARCHAR(512),             -- 修改原因

  -- 常规列（工程 BaseDO 约定）
  creator            VARCHAR(64)  NOT NULL DEFAULT '',
  create_time        TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updater            VARCHAR(64)  NOT NULL DEFAULT '',
  update_time        TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted            INT          NOT NULL DEFAULT 0
);
COMMENT ON TABLE infra_tag_modify_record IS '标签修改记录（提交-自确认两段式，永久审计留痕）';

CREATE INDEX idx_modify_clip_tag ON infra_tag_modify_record (clip_no, tag_code);
CREATE INDEX idx_modify_status   ON infra_tag_modify_record (record_status, clip_no);
CREATE INDEX idx_modify_operator ON infra_tag_modify_record (operator_id, create_time);
```

### 4.2 字段设计说明

| 设计点 | 说明 |
|---|---|
| 单表承载三类操作 | `operation_type` 区分 CREATE / UPDATE / DELETE。DELETE 行的 new_* 为空；CREATE 行的 source_snapshot 为 null |
| source_identity 与 source_snapshot 分离 | identity 为确认同步时的行定位键（轻量结构化）；snapshot 为原始行整行（冲突校验 + 审计）。两者职责分离，确认流程均需使用 |
| 无 tenant_id | 与 infra_tag_result 实测结构一致，Mapper 跳过租户拦截 |
| 不分区 | 修改记录量级远低于结果表，三索引足够 |
| deleted 仅保留约定 | 业务永不置 1、永不物理删除。记录只追加：确认、拒绝、撤销均只变更 record_status。该表是结果表（物理删除、零审计）之外全系统唯一的修改前留痕 |

### 4.3 source_identity 结构

```json
{
  "entity_type": "CLIP",
  "entity_id":   "clip_E2507_2808_20260731_20260731133129993_20260731133159993",
  "target_id":   null,
  "tag_code":    "tag_environment_weather",
  "tag_value":   "晴天",
  "start_time":  1785475889993000000,
  "end_time":    1785475919993000000,
  "source":      "DC_HISTORY_MANUAL"
}
```

与结果表现有 `deleteByIdentityBatch` 的 9 字段删除口径完全一致，不引入第二套定位口径。

### 4.4 索引设计依据

| 索引 | 支撑查询 |
|---|---|
| idx_modify_clip_tag | 追溯查询：某 clip 某标签的全部修改历史 |
| idx_modify_status | 摘要读合并：某 clip 的全部已确认记录；待确认列表 |
| idx_modify_operator | 审计查询：某操作人的全部操作 |

### 4.5 时间戳规范

现状 `infra_tag_result.start_time / end_time` 单位混用（引擎纳秒 / 数采人工毫秒，实测并存）。本方案规定：修改链路全程纳秒——入参归一化后写入 `new_start_time / new_end_time`，同步写入结果表时直接纳秒；快照校验对比前对当前行做同样归一化。归一化规则与现有读侧一致：小于纳秒纪元下限的值视为毫秒，乘 10^6。

### 4.6 审计追溯能力

任一标签的修改历史：

```sql
SELECT operator_name, operation_type, record_status,
       source_snapshot->>'tag_value' AS 修改前值,
       new_tag_value                 AS 修改后值,
       create_time                   AS 提交时间,
       confirm_time                  AS 生效时间
FROM infra_tag_modify_record
WHERE clip_no = :clipNo AND tag_code = :tagCode
ORDER BY create_time;
```

连续修改链示例：

| 记录 | 操作人 | 修改前 | 修改后 | 状态 |
|---|---|---|---|---|
| #1（11-10 10:00） | 张三 | 晴天，帧 10–50 | 雨天 | CONFIRMED |
| #2（11-11 09:00） | 李四 | 雨天，帧 10–50 | 雪天 | SUBMITTED |

结果表被引擎重跑物理清空后，修改历史依然完整。

### 4.7 预留扩展

审批流升级仅需增加 `reviewer_id / review_status` 列，并在 confirm 前置审批节点，表结构无需重构。

---

## 模块五：业务流设计

### 5.1 状态机

```
                 提交（权限点 create）
                       │
                       ▼
                 ┌───────────┐
                 │ SUBMITTED │
                 └─────┬─────┘
        ┌──────────────┼──────────────────┐
        │ 确认且校验通过   │ 确认且校验不通过      │ 本人撤销
        ▼              ▼                  ▼
  ┌───────────┐  ┌───────────┐      ┌───────────┐
  │ CONFIRMED │  │ REJECTED  │      │ CANCELLED │
  └───────────┘  └───────────┘      └───────────┘
     （终态）        （终态）             （终态）
```

状态流转规则：

| 当前状态 | 允许动作 | 目标状态 | 约束 |
|---|---|---|---|
| SUBMITTED | 确认 | CONFIRMED | 需 confirm 权限；快照校验通过 |
| SUBMITTED | 确认 | REJECTED | 快照校验不通过（§5.4），返回冲突明细 |
| SUBMITTED | 撤销 | CANCELLED | 仅提交人本人 |
| 其余状态 | 无 | — | 终态不可变更，不可重复操作 |

### 5.2 三类操作的处理规格

| 操作 | 提交阶段 | 确认阶段（同事务） |
|---|---|---|
| CREATE（新增） | 校验同身份当前无有效行；快照为 null | 插入结果行（source = MANUAL_MODIFY） |
| UPDATE（修改） | 按身份查当前行，不存在则拒绝；抓拍快照 | 按身份删旧行 + 插入新值行 |
| DELETE（删除） | 按身份查当前行，不存在则拒绝；抓拍快照 | 按身份物理删除 |

级别差异：

| 级别 | 行形态 | 附加约束 |
|---|---|---|
| CLIP 级 | 一行 = 时间区间 | 区间不指定时默认整 clip |
| FRAME 级 | 一行 = 一帧（start = end = 帧时间戳） | 帧时间戳必须落在该 clip 的 `dm_clip_frame.frame_ids` 内，越界拒绝；身份必须含 target_id（同一帧多目标各挂标签，缺省会误删其他目标的行） |

### 5.3 提交阶段校验清单

按顺序执行，任一失败即拒绝且不写任何数据：

| # | 校验项 | 失败响应 |
|---|---|---|
| 1 | 登录态与权限点 | 401 / 403 |
| 2 | 参数与枚举合法性（entityType、operationType、valueType） | 400 |
| 3 | FRAME 级：帧时间戳落在该 clip 帧序列内 | 「帧号超出范围」 |
| 4 | 标签定义存在且启用、值格式匹配（复用结果表现有校验器） | 「标签不可用或值格式错误」 |
| 5 | UPDATE / DELETE：目标行存在 | 「标签不存在或已被删除」 |
| 6 | CREATE：同身份无现存有效行 | 「已存在相同标签」 |
| 7 | 幂等：同身份无在途（SUBMITTED）记录 | 「已有待确认修改，请先确认或撤销」 |

### 5.4 确认阶段快照校验规则

提交与确认之间存在时间窗口，期间引擎可能重跑该 clip（按 entity_id + source 整批物理删）。确认时以"确认时刻"的现场为准：

| 操作 | 校验内容 | 不通过的语义 |
|---|---|---|
| UPDATE / DELETE | 按 identity 查得的当前行存在，且 tag_value / start_time / end_time / tag_name 与 source_snapshot 一致 | 「该标签已被自动流程更新或删除，请刷新后重新提交」 |
| CREATE | 同身份当前仍无有效行 | 「已存在相同标签（自动流程新增），请刷新确认」 |

校验不通过时：记录置 REJECTED（保留完整留痕），响应携带冲突明细（变更字段）。选择拒绝而非覆盖的理由：引擎重跑通常意味着模型或规则更新，静默覆盖会以旧认知抹掉新结果且不可察觉。

### 5.5 来源标识与引擎重跑免疫

确认同步写入结果表时的固定取值：

| 字段 | 取值 | 作用 |
|---|---|---|
| source | MANUAL_MODIFY | 引擎 deleteByEntity 按 entity_id + source 删除，只删自身来源的行，人工修改行不被误删 |
| result_source | MANUAL_MODIFY | 新增枚举（现有取值无冲突，已实测），加入写入校验白名单 |
| source_id | 修改记录 id | 可反查触发本次写入的修改记录 |
| tagger_key | 操作人用户名 | 打标归属 |

### 5.6 并发控制

| 场景 | 机制 |
|---|---|
| 同一标签并发提交 | 提交幂等校验（同身份仅 1 条 SUBMITTED） |
| 同一记录并发确认 | 确认前二次状态检查 + 数据库行锁（UPDATE ... WHERE record_status='SUBMITTED'，影响行数 0 即失败） |
| 确认与引擎重跑并发 | 快照校验（§5.4），不引入分布式锁 |

---

## 模块六：数据流设计

### 6.1 端到端时序规格

以真实数据示例贯穿：张三修改 `clip_E2507_2808_20260731_20260731133129993_20260731133159993` 的 CLIP 级标签「天气」，由"晴天"改为"雨天"。

#### T0 初始状态

`infra_tag_result`（实测行）：

| id | entity_type | entity_id | tag_code | tag_value | start_time | end_time | source | result_source |
|---|---|---|---|---|---|---|---|---|
| 11282 | CLIP | clip_E2507_2808_…59993 | tag_environment_weather | 晴天 | 1785475889993 | 1785475919993 | DC_HISTORY_MANUAL | DC_HISTORY_MANUAL |

`infra_tag_modify_record`：无该 clip 记录。前端「已打标签」显示"天气 = 晴天"。

#### T1 提交修改

```
POST /admin-api/mining/tag-modify/submit
{
  "clipNo": "clip_E2507_2808_20260731_20260731133129993_20260731133159993",
  "entityVin": "E2507_2808",
  "entityType": "CLIP",
  "tagCode": "tag_environment_weather",
  "tagName": "天气",
  "valueType": "ENUM",
  "operationType": "UPDATE",
  "newTagValue": "雨天",
  "remark": "视频复核确认当时有降雨"
}
```

执行序列（对应模块五 §5.3 校验清单）：

```sql
-- ① 按身份查当前行（命中 idx_infra_tag_result_entity_time）
SELECT * FROM infra_tag_result
WHERE deleted = 0
  AND entity_id   = 'clip_E2507_2808_20260731_20260731133129993_20260731133159993'
  AND entity_type = 'CLIP'
  AND tag_code    = 'tag_environment_weather'
  AND tag_value   = '晴天'
  AND source      = 'DC_HISTORY_MANUAL';

-- ② 幂等校验
SELECT count(*) FROM infra_tag_modify_record
WHERE clip_no = :clipNo AND tag_code = 'tag_environment_weather'
  AND record_status = 'SUBMITTED' AND deleted = 0;

-- ③ 写入修改记录（此刻结果表无任何变化）
INSERT INTO infra_tag_modify_record (
  clip_no, entity_vin, entity_type, tag_code, tag_name, value_type,
  new_tag_value, new_start_time, new_end_time,
  operation_type, record_status, source_identity, source_snapshot,
  operator_id, operator_name, remark, creator, updater
) VALUES (
  'clip_E2507_2808_20260731_20260731133129993_20260731133159993', 'E2507_2808', 'CLIP',
  'tag_environment_weather', '天气', 'ENUM',
  '雨天', 1785475889993000000, 1785475919993000000,
  'UPDATE', 'SUBMITTED', '{"entity_type":"CLIP", …}', '{原始行整行 JSON}',
  1024, '张三', '视频复核确认当时有降雨', '1024', '1024'
);
```

T1 结束后的表状态：

| 表 | 状态 |
|---|---|
| infra_tag_modify_record | 新增 1 行：id=1，record_status=SUBMITTED，new_tag_value=雨天，operator=张三 |
| infra_tag_result | 无变化（仍为晴天） |
| 前端「已打标签」 | 无变化（未确认不生效） |

#### T2 待确认期间

无数据变化。该期间允许撤销（置 CANCELLED）；引擎可能重跑该 clip（进入 §5.4 冲突场景）。

#### T3 确认生效

```
POST /admin-api/mining/tag-modify/confirm?id=1
```

```sql
-- ① 取记录并校验状态
SELECT * FROM infra_tag_modify_record WHERE id = 1;   -- record_status 必须为 SUBMITTED

-- ② 快照校验：按 identity 重查当前行并与 source_snapshot 比对
SELECT tag_value, start_time, end_time, tag_name FROM infra_tag_result
WHERE deleted = 0
  AND entity_id = 'clip_E2507_2808_20260731_20260731133129993_20260731133159993'
  AND entity_type = 'CLIP'
  AND tag_code = 'tag_environment_weather' AND tag_value = '晴天'
  AND source = 'DC_HISTORY_MANUAL'
  AND start_time = 1785475889993000000 AND end_time = 1785475919993000000;
```

校验通过后，同一事务执行：

```sql
BEGIN;
-- ① 删除旧行（按完整业务身份，精准删除）
DELETE FROM infra_tag_result
WHERE entity_id  = 'clip_E2507_2808_20260731_20260731133129993_20260731133159993'
  AND entity_type = 'CLIP'
  AND tag_code   = 'tag_environment_weather' AND tag_value = '晴天'
  AND source     = 'DC_HISTORY_MANUAL'
  AND start_time = 1785475889993000000 AND end_time = 1785475919993000000;

-- ② 插入新行（来源标识见模块五 §5.5；create_time=now() 自动落当月分区）
INSERT INTO infra_tag_result (
  id, entity_type, entity_id, entity_vin, target_id,
  tag_code, tag_name, value_type, tag_value,
  start_time, end_time,
  source, source_id, result_source, tagger_key,
  tag_tree_version, status, creator, updater
) VALUES (
  nextval('infra_tag_result_seq'),
  'CLIP', 'clip_E2507_2808_20260731_20260731133129993_20260731133159993', 'E2507_2808', NULL,
  'tag_environment_weather', '天气', 'ENUM', '雨天',
  1785475889993000000, 1785475919993000000,
  'MANUAL_MODIFY', '1', 'MANUAL_MODIFY', '张三',
  'v1.0.24', 1, '1024', '1024'
);

-- ③ 记录置 CONFIRMED
UPDATE infra_tag_modify_record
SET record_status = 'CONFIRMED', confirm_time = now(), updater = '1024'
WHERE id = 1 AND record_status = 'SUBMITTED';
COMMIT;
```

T3 结束后的表状态：

| 表 | 状态 |
|---|---|
| infra_tag_result | 晴天行已删除；新增雨天行（source=MANUAL_MODIFY，tagger_key=张三，source_id=1） |
| infra_tag_modify_record | id=1 状态 CONFIRMED，confirm_time 已写入 |

#### T4 读取生效

摘要接口执行读合并（规格见模块八），前端「已打标签」即时显示"天气 = 雨天"。

### 6.2 冲突场景数据流

T1（10:00）提交 → 11:00 引擎重跑该 clip（旧行被整批物理删除，写入新算结果）→ T3（12:00）确认。

T3 第 ② 步按身份查"晴天"行：不存在。处理：

```sql
UPDATE infra_tag_modify_record
SET record_status = 'REJECTED', updater = '1024' WHERE id = 1;
```

响应返回冲突明细，前端提示重新提交。结果表不受影响（维持引擎重跑后的新结果）。

---

## 模块七：接口设计

统一约定：前缀 `/admin-api/mining/tag-modify`；响应为 `CommonResult<T>`（code=0 成功）；均需登录态。

### 7.1 提交修改

| 项 | 内容 |
|---|---|
| 路径 | `POST /submit` |
| 权限点 | `mining:tag-modify:create` |

请求体：

| 字段 | 类型 | 必填 | 校验规则 |
|---|---|---|---|
| clipNo | String | 是 | 非空，须为平台已知 clip |
| entityVin | String | 是 | 非空 |
| entityType | String | 是 | 枚举：CLIP / FRAME |
| targetId | String | 条件 | FRAME 级目标标签必填 |
| tagCode | String | 是 | 标签定义存在且启用 |
| tagName | String | 是 | 与定义一致 |
| valueType | String | 是 | 枚举：ENUM / NUMBER |
| operationType | String | 是 | 枚举：CREATE / UPDATE / DELETE |
| newTagValue | String | 条件 | CREATE / UPDATE 必填；格式匹配 valueType |
| newTagValueNum | Double | 条件 | NUMBER 类型时使用 |
| newStartTime / newEndTime | Long | 条件 | 纳秒；FRAME 级须落在帧序列内；start ≤ end |
| remark | String | 否 | 建议 DELETE 操作必填（评审议题） |

响应：修改记录详情（id、状态、提交时间）。

### 7.2 确认生效

| 项 | 内容 |
|---|---|
| 路径 | `POST /confirm?id={recordId}` |
| 权限点 | `mining:tag-modify:confirm` |

处理规则：状态须为 SUBMITTED；快照校验（模块五 §5.4）；通过则同事务同步结果表并置 CONFIRMED；不通过置 REJECTED。

响应：成功，或冲突明细（变更字段、当前值、快照值）。

### 7.3 撤销

| 项 | 内容 |
|---|---|
| 路径 | `POST /cancel?id={recordId}` |
| 权限点 | `mining:tag-modify:create` |

处理规则：仅提交人本人、仅 SUBMITTED 状态；置 CANCELLED。

### 7.4 分页查询

| 项 | 内容 |
|---|---|
| 路径 | `GET /page?clipNo=&recordStatus=&operationType=&pageNo=&pageSize=` |
| 权限点 | `mining:tag-modify:query` |

用途：待确认列表（recordStatus=SUBMITTED）与修改历史（全量）共用。排序：create_time DESC。

### 7.5 错误码表

| 场景 | HTTP | 业务 code | 提示文案 |
|---|---|---|---|
| 未登录 | 401 | 401 | 账号未登录 |
| 无权限点 | 403 | 403 | 无操作权限 |
| 参数非法 / 枚举非法 | 200 | 400 | 具体字段提示 |
| 帧时间戳越界 | 200 | 1_001_001_001 | 帧号超出该 clip 范围 |
| 标签定义不可用 | 200 | 1_001_001_002 | 标签不存在或未启用 |
| 目标行不存在（UPDATE/DELETE） | 200 | 1_001_001_003 | 标签不存在或已被删除，请刷新后重试 |
| 同身份已存在有效行（CREATE） | 200 | 1_001_001_004 | 已存在相同标签 |
| 存在在途修改（幂等） | 200 | 1_001_001_005 | 已有待确认修改，请先确认或撤销 |
| 记录状态不允许该操作 | 200 | 1_001_001_006 | 该记录已确认/已撤销/已拒绝 |
| 快照校验失败 | 200 | 1_001_001_007 | 数据已被自动流程更新，请刷新后重新提交（附冲突明细） |
| 非本人撤销 | 200 | 1_001_001_008 | 仅提交人可撤销 |

> 业务 code 具体号段以工程错误码规范分配为准。

---

## 模块八：读合并设计（摘要接口改造）

### 8.1 问题定义

摘要接口的标签分组清单来自数仓（T+1）。当日确认的修改无法即时反映：新值分组未进数仓不显示，删除的标签仍显示。

### 8.2 算法规格

改造点：`ClipTagSummaryServiceImpl.getTagSummary` 返回前追加合并步骤。

```
输入：
  G — 数仓分组清单（tag_code, tag_value, level）
  S — 结果表明细段（实时）
  M — 该 clip 全部 CONFIRMED 修改记录（新增一次查询，命中 idx_modify_status）

处理：
1. 将 M 按 confirm_time 升序折叠，得出每个 (tag_code, tag_value, entity_type)
   组合的净效果：
   - CREATE 记录            → 该组合「应存在」
   - DELETE 记录            → 该组合「应移除」
   - UPDATE 记录            → 旧组合「应移除」，新组合「应存在」
2. 修正分组清单 G：
   - 剔除「应移除」且无其余有效行支撑的组合；
   - 补入「应存在」但 G 中缺失的组合；
   - 补入组合的元信息（tagName / tagPath / categoryNamePath）经
     TagCategoryPathResolver 解析，与现状同源。
3. 明细段：确认写入后结果表明细天然实时，无需额外处理；
   仅当分组被整体剔除时同步隐藏其明细段。
4. 次日数仓更新后该组合进入 G，按 (tag_code + tag_value + level)
   去重合并，不重复显示。

输出：修正后的分组清单 + 明细段 → 响应。
```

### 8.3 性能评估

新增查询为单次带索引查询（`clip_no + record_status`）；修改记录表预期量级千行；对现状摘要接口无结构性改动。

---

## 模块九：实施计划与风险

### 9.1 实施步骤

**阶段一：adc-data-mining 后端**

| # | 事项 | 位置 |
|---|---|---|
| 1 | 建表（测试库 → 生产） | 模块四 DDL |
| 2 | 来源枚举新增 MANUAL_MODIFY | `adc-data-mining-api/.../enums/TagResultSourceEnum.java` |
| 3 | 记录表 DO + Mapper | `dal/dataobject/tagging/TagModifyRecordDO`、`dal/mysql/tagging/TagModifyRecordMapper` |
| 4 | Service | `service/TagModifyService` + `service/impl/TagModifyServiceImpl`（写结果表复用 `service/support/TagResultPersistenceWorker`） |
| 5 | Controller | `controller/admin/tagging/TagModifyController`（4 接口 + @PreAuthorize） |
| 6 | 摘要读合并 | `service/impl/ClipTagSummaryServiceImpl.getTagSummary` |
| 7 | 测试 | 幂等、冲突拒绝路径、事务原子性、毫秒/纳秒归一、FRAME 级 target_id 精准删除 |

**阶段二：权限配置（上线前置项，先配置后发版）**

| # | 事项 |
|---|---|
| 8 | 宿主系统服务创建 3 个权限点，建立角色并绑定人员 |

**阶段三：前端（标签 Tab）**

| # | 事项 |
|---|---|
| 9 | 「已打标签」行级操作（改值 / 改区间 / 删除）、待确认列表（确认 / 撤销）、修改历史、无权限入口置灰 |

**回滚策略**：前端入口可开关下线；后端接口独立无侵入；已生效行可按 `source='MANUAL_MODIFY'` 一键甄别，必要时按修改记录重放。

### 9.2 风险与对策

| # | 风险 | 对策 |
|---|---|---|
| 1 | 未来引擎改为全量清空式删除（不按 source 过滤），人工修改行被误删 | 修改记录永久留痕，可按记录重放恢复；在引擎侧评审中固化按 source 删除的约定 |
| 2 | 读合并与次日数仓分组重复 | 按 (tag_code + tag_value + level) 去重合并 |
| 3 | 提交后长期不确认，确认时高概率被拒 | 拒绝时返回冲突明细；待确认列表展示提交时长 |
| 4 | 同一标签并发提交多条修改 | 提交幂等校验（同身份仅 1 条 SUBMITTED） |
| 5 | 绕过前端直调接口越权 | 权限点在服务端校验，前端置灰仅为体验 |
| 6 | 权限点未配置即上线导致全员 403 | 上线检查单：权限配置完成后方可发版 |
| 7 | 存量 /tag-result/create 接口 @PermitAll 无鉴权 | 建议一并整改（评审议题） |

### 9.3 评审议题

1. `confirm` 权限是否独立于 `create`（生效动作收口至指定角色）；
2. DELETE 操作是否强制填写修改原因；
3. 存量 `/tag-result/create` 接口鉴权缺失是否一并整改；
4. 后续迭代规划：审批流、批量确认。

---

## 附录：实测数据佐证

| 项 | 实测结果（测试库只读核对） |
|---|---|
| 表规模 | infra_tag_result 88,703 行；FRAME 84,955 / CLIP 3,748；25 列；单 clip 峰值 11,381 行 |
| 分区与索引 | RANGE(create_time) 预建至 2031-12；主键 (create_time, id)；`idx_infra_tag_result_entity_time` 覆盖本方案全部定位查询 |
| result_source 分布 | TOPIC 73,743 / AUTOLABEL 14,595 / DC_HISTORY_MANUAL 7 / AI 2 / 空 356（MANUAL_MODIFY 无冲突） |
| 时间戳 | TOPIC / AUTOLABEL / AI 恒 19 位纳秒；DC_HISTORY_MANUAL 13 位毫秒；读侧 normalizeTimestampsToNanos 按位数归一 |
| 帧序列 | dm_clip_frame.frame_ids 为 jsonb 纳秒数组，299~300 帧/条 |
| 其他 | value_type 仅 ENUM / NUMBER；status 恒 1；无 tenant_id 列 |
| 关键类 | TagResultPersistenceWorker（先删后写）、TagResultServiceImpl（写入校验）、TagResultSourceEnum（来源枚举）、ClipTagSummaryServiceImpl（摘要，读合并改造点）、ClipDetailController（/tagSummary/byNo） |
