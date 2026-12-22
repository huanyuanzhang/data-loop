# 标签修改后端设计方案

| 项 | 内容 |
|---|---|
| 所属系统 | Clip Viewer Studio 标签工作台 — 标签 Tab |
| 承载工程 | adc-data-mining |
| 版本 | v5.1（BOOL 值类型扩展） |
| 日期 | 2026-11-12 |
| 验证基准 | 表结构、索引、数据分布均经测试库 `adc_test` 只读实测核对 |

---

## 模块一：概述

### 1.1 背景与目标

平台有标签展示能力，无标签修改能力。标签错误只能线下沟通、等算法重跑。

目标：
1. 标签修改闭环：支持值修改、区间修改、删除、新增；
2. 两段式提交：修改先进修改记录表，用户确认后写入结果表并即时生效；
3. 权限管控：接入公司统一权限体系；
4. 全程审计：修改前后值、操作人、时间永久留痕。

### 1.2 总体数据流

```
前端提交修改（业务键 + 新值）
   │ 权限：mining:tag-modify:create
   ▼
后端按业务键查结果表 → 抓拍原行快照
   ▼
infra_tag_modify_record（SUBMITTED）          ← 表列存新值，快照存原值
   │ 用户确认（权限：mining:tag-modify:confirm）
   ▼
行锁 + 一致性校验（数据被引擎动过 → 拦截提示）
   │ 通过则同事务：
   ├─ 按业务键删除旧数据
   ├─ 按写回规则插入新数据（source=MANUAL_MODIFY）
   └─ 记录置 CONFIRMED
   ▼
查询全部读自结果表 → 刷新即时可见
```

### 1.3 范围

范围内：修改的提交/确认/撤销/查询（4 接口）、修改记录表（唯一新建表）、标签聚合查询接口重设计、权限点。

范围外：他人审批流（表结构预留）、标签定义管理、数采打标过程记录。

---

## 模块二：现状与问题

### 2.1 标签结果表（实测）

`infra_tag_result` 是全公司标签结果的唯一事实来源。88,703 行；RANGE(create_time) 分区；主键 (create_time, id)；无唯一约束；无租户列。

关键列：`entity_id`（clipNo）、`tag_code / tag_value / value_type`、`start_time / end_time`（引擎链路纳秒、数采人工毫秒混存）、`target_id`（目标标签的逐帧目标标识，格式 `{帧时间戳}_{目标序号}`，不同 target_id 即不同数据）、`source / result_source / source_id`、`tagger_key`。

### 2.2 现有问题

1. **读链路依赖数仓**：摘要接口分组清单来自 SelectDB（T+1），当日修改次日才可见；
2. **无唯一约束**：防重复完全靠写入方"先删后写"（写入判重按业务身份删、重匹配按来源整批删），人工修改必须避开这两类删除的责任边界；
3. **无修改前留痕**：结果表物理删除，改了/删了什么无从追溯。

---

## 模块三：权限设计

### 3.1 认证（复用现有链路，零改造）

宿主平台注入 Bearer token → mining 框架 `TokenAuthenticationFilter` → 用户中心校验 → 解析 LoginUser。操作人身份服务端解析，前端不可伪造。

### 3.2 权限点与角色

| 权限点 | 挂接接口 | 含义 |
|---|---|---|
| `mining:tag-modify:create` | 提交、撤销本人记录 | 发起与撤回自己的修改 |
| `mining:tag-modify:confirm` | 确认生效 | 写入结果表 |
| `mining:tag-modify:query` | 查询修改记录 | 待确认列表与历史 |
| `mining:tag-modify:cancel:any` | 撤销任意记录 | 管理员兜底，默认不配置 |

权限点在宿主系统服务配置并绑定角色，人员调整不改代码不发版。撤销限本人或持 `cancel:any` 的管理员。

---

## 模块四：数据库设计

### 4.1 新建表：infra_tag_modify_record

**语义**：表列存用户修改后的**新值**（确认写回直接取用）；修改前的原行存 `source_snapshot`（确认时定位删除 + 审计溯源）。

```sql
CREATE TABLE infra_tag_modify_record (
  id                 BIGSERIAL PRIMARY KEY,

  -- 定位键（业务键）
  clip_no            VARCHAR(128) NOT NULL,    -- = 结果表 entity_id
  tag_code           VARCHAR(128) NOT NULL,
  tag_value          VARCHAR(256),             -- 新值；DELETE 为 NULL
  tag_value_num      DOUBLE PRECISION,         -- NUMBER 类型必填（结果表双写约束）
  value_type         VARCHAR(32)  NOT NULL,    -- ENUM / NUMBER / BOOL（v5.1：BOOL 的 tag_value 存 "true"/"false"）
  start_time         BIGINT,                   -- 新区间起，纳秒，前端必填；DELETE 为 NULL
  end_time           BIGINT,                   -- 新区间止，纳秒，前端必填；DELETE 为 NULL
  target_id          VARCHAR(64),              -- 有 target 的帧级标签必带
  tag_name           VARCHAR(256),             -- 可空，后端按 tag_code 反查回填

  -- 操作与流程
  operation_type     SMALLINT     NOT NULL,    -- 1=CREATE 2=UPDATE 3=DELETE
  record_status      SMALLINT     NOT NULL DEFAULT 1,   -- 1=SUBMITTED 2=CONFIRMED 3=CANCELLED
  identity_hash      VARCHAR(64)  NOT NULL,    -- 业务键指纹（幂等）
  source_snapshot    JSONB,                    -- 原行数组；定位删除+溯源；CREATE 为 NULL

  -- 操作人与审计
  operator_id        BIGINT       NOT NULL,
  operator_name      VARCHAR(64),
  confirm_time       TIMESTAMP,
  remark             VARCHAR(512),

  creator            VARCHAR(64)  NOT NULL DEFAULT '',
  create_time        TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updater            VARCHAR(64)  NOT NULL DEFAULT '',
  update_time        TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted            INT          NOT NULL DEFAULT 0
);
COMMENT ON TABLE infra_tag_modify_record IS '标签修改记录（提交-确认两段式，永久审计留痕）';

CREATE INDEX idx_modify_clip_tag ON infra_tag_modify_record (clip_no, tag_code);
CREATE INDEX idx_modify_status   ON infra_tag_modify_record (clip_no, record_status);
CREATE INDEX idx_modify_operator ON infra_tag_modify_record (operator_id, create_time);

-- 在途幂等一：同一目标同时仅一条待确认修改
CREATE UNIQUE INDEX uk_modify_inflight_hash
ON infra_tag_modify_record (identity_hash)
WHERE record_status = 1 AND deleted = 0;

-- 在途幂等二：不产生重复新标签行
CREATE UNIQUE INDEX uk_modify_inflight_target
ON infra_tag_modify_record
  (clip_no, tag_code, COALESCE(tag_value,''), COALESCE(start_time,0), COALESCE(end_time,0), COALESCE(target_id,''))
WHERE record_status = 1 AND deleted = 0;
```

### 4.2 设计要点

| 点 | 说明 |
|---|---|
| 列=新值，快照=原值 | 确认写回：删旧按快照定位，插新直接取表列 |
| DELETE 时新值三列为 NULL | 删除无"新状态"；三列含 NULL 不参与唯一比较，不被索引误拦 |
| 时间戳统一纳秒 | 提交入参归一化（<纳秒纪元下限视为毫秒 ×10^6）；写回结果表直接使用 |
| identity_hash | 业务键（clip_no + tag_code + tag_value + target_id 列表 + 段区间）的 SHA-256 |
| 不分区、无租户列 | 与结果表约定一致；量级小 |
| deleted 仅保留约定 | 业务永不删，审计只追加 |

---

## 模块五：业务流设计

### 5.1 状态机（三态）

```
提交 ──▶ SUBMITTED ──确认通过──▶ CONFIRMED（终态）
              │
              ├──确认失败（数据已变更）──▶ 保持 SUBMITTED，返回冲突明细
              └──撤销（本人/管理员）──▶ CANCELLED（终态）
```

### 5.2 提交校验清单

| # | 校验 | 失败响应 |
|---|---|---|
| 1 | 登录态与权限点 | 401 / 403 |
| 2 | 参数与枚举合法 | 400 |
| 3 | 区间非空、纳秒归一化、start ≤ end、落在 clip 范围内 | 区间必填或超出范围 |
| 4 | 帧级提交：该 clip 有帧数据且帧时间戳可匹配帧号 | 该 clip 缺少帧数据，暂不支持帧级标签 |
| 5 | 标签定义存在且启用、值格式匹配 | 标签不可用或值格式错误 |
| 6 | UPDATE/DELETE：按业务键查得目标行 | 标签不存在或已被删除 |
| 7 | CREATE：同业务键无现存有效行 | 已存在相同标签 |
| 8 | 双部分唯一索引（同一目标在途 / 相同新值在途） | 已有待确认修改 |

### 5.3 来源标识（确认写回时固定取值）

| 字段 | 取值 |
|---|---|
| source / result_source | MANUAL_MODIFY（新增枚举，与现有写入方责任边界隔离，重匹配清理不误删） |
| source_id | 修改记录 id |
| tagger_key | 操作人用户名 |

---

## 模块六：数据写入规格（核心）

### 6.1 定位规则（统一，不分级别、不带 entity_type）

**业务键 = `clip_no + tag_code + tag_value + target_id + 时间区间`，落在 `[start_time, end_time]` 区间内的行即为目标数据。**

```
查找/删除条件：
  entity_id = ?                                  -- clipNo
  AND tag_code = ?
  AND tag_value = ?                              -- 旧值
  AND start_time >= 段起 AND end_time <= 段止      -- 落在区间内
  AND target_id IN (...)                         -- 有 target 时精确等值；无 target 时不带此条件
```

有 target 与无 target 是两类互不干扰的数据（`target_id` 不同即不同数据，精确等值匹配，同帧其他目标不受影响）。

### 6.2 四步规格：查找 → 快照 → 删除 → 插入

| | 有 target_id（帧级目标标签） | 无 target_id（帧级/CLIP 级） |
|---|---|---|
| ① 查找 | 按 6.1 条件（含 target_id IN） | 按 6.1 条件（不带 target_id） |
| ② 快照 | 查出的整行数组（含每行 target_id、帧时间戳） | 查出的整行数组 |
| ③ 删除 | 同①条件精确删除 | 同①条件删除（可能多行） |
| ④ 插入 | **逐帧写回**：每行继承原行的 target_id 与帧时间戳，只换新值 | **合并写 1 行**：新值 + 新段起止 |

写回行统一带 `source / result_source = MANUAL_MODIFY`、`source_id` = 记录 id、`tagger_key` = 操作人、时间戳纳秒。

### 6.3 确认事务

```
BEGIN;
① SELECT 记录 FOR UPDATE                       -- 并发确认串行化
② 状态 ≠ SUBMITTED → 返回「请勿重复操作」，回滚
③ 按快照业务键重查结果表，与快照比对行数/身份
   不一致 → 回滚，返回冲突明细，记录保持 SUBMITTED
④ DELETE（同定位条件） + INSERT（按 6.2 写回规则）
⑤ 记录置 CONFIRMED
COMMIT;
```

冲突处理：提交与确认之间引擎可能重跑改写数据。不覆盖、不置终态——拦截提示用户刷新后重新确认或撤销（重跑通常意味着模型更新，静默覆盖会以旧认知抹掉新结果）。

### 6.4 幂等与并发

| 场景 | 机制 |
|---|---|
| 同一目标并发提交 | identity_hash 部分唯一索引 |
| 重复新值并发提交 | 新值键部分唯一索引 |
| 同一记录并发确认 | `SELECT FOR UPDATE` 行锁 |
| 确认与引擎重跑并发 | 快照一致性校验拦截 |

---

## 模块七：接口设计

前缀 `/admin-api/mining/tag-modify`，响应 `CommonResult<T>`。

### 7.1 提交修改 `POST /submit`（权限 create）【v5.1：改为批量接口】

**入参为记录数组**（单条即数组长度为 1 的特例）。服务端在**单个数据库事务**内逐条校验并写入：全部成功才提交；**任一条校验失败或幂等冲突 → 整批回滚，无一落库**，响应返回首条失败项的定位信息（数组下标 + 业务键 + 失败原因）。

请求体结构：

```json
{
  "records": [
    { "clipNo": "...", "tagCode": "...", "tagValue": "...", "valueType": "ENUM", "startTime": "1731402588000000000", "endTime": "...", "operationType": 1, "remark": null }
  ]
}
```

`records[]` 单条字段：

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| clipNo | String | 是 | |
| tagCode | String | 是 | |
| tagValue | String | 条件 | CREATE/UPDATE 必填 |
| tagValueNum | Double | 条件 | NUMBER 类型必填 |
| valueType | String | 是 | ENUM / NUMBER / BOOL（v5.1 新增 BOOL；BOOL 的 tagValue 为 `"true"`/`"false"`） |
| startTime / endTime | Long | 条件 | CREATE/UPDATE 必填，纳秒，前端填写（页面已有 clip 起止帧）；前端以字符串形式传输（纳秒超出 JS Number 安全整数上限，防精度丢失），后端按 Long 解析 |
| targetId | String | 条件 | 有 target 的帧级标签必填 |
| operationType | Integer | 是 | 1=CREATE 2=UPDATE 3=DELETE |
| remark | String | 否 | |

响应：成功 → 全部已创建记录列表（含各条 id）；失败 → 错误码 + 首条失败项定位（下标 + 业务键 + 原因）。

> 批量化背景：打标工作台的「保存草稿」一次提交当前全部草稿，前端不做逐条循环提交（循环无法保证整批回滚）；单条提交场景同样走本接口（数组长度 1）。

### 7.2 确认 `POST /confirm?id=`（权限 confirm）

行锁 + 快照校验（§6.3）。成功返回生效结果；失败返回冲突明细（记录保持待确认）。

### 7.3 撤销 `POST /cancel?id=`（权限 create；任意撤销需 cancel:any）

仅本人（或管理员）、仅 SUBMITTED，置 CANCELLED。

### 7.4 分页查询 `GET /page?clipNo=&recordStatus=&operationType=`（权限 query）

待确认列表（status=1）与修改历史共用，按创建时间倒序。

### 7.5 错误码

| 场景 | 提示 |
|---|---|
| 区间必填/超范围 | 请检查帧区间填写 |
| clip 缺少帧数据 | 暂不支持帧级标签 |
| 标签不存在或已被删除 | 请刷新后重试 |
| 已存在相同标签 | — |
| 已有待确认修改 | 请先确认或撤销 |
| 确认时数据已变更 | 数据已被自动流程更新，请刷新后重新确认或撤销 |
| 非本人撤销 | 仅提交人可撤销 |

---

## 模块八：读链路设计

### 8.1 查询原则

**标签查询全部来自 `infra_tag_result`**，不依赖数仓，无 T+1 延迟。确认写入结果表后刷新即时可见；未确认（SUBMITTED）的修改不在结果表中、不展示，待确认列表由 §7.4 独立提供。

### 8.2 聚合查询接口（重设计）

替换现有基于数仓分组的摘要查询。按业务键聚合：

```
聚合维度：clip_no + tag_code + tag_value + target_id
返回：聚合键 + 合并后的段起止时间（连续帧/连续区间的合并为展示层逻辑，不影响数据操作）
```

返回数据只含业务键，不含结果表行 id——前端编辑提交时回传的就是这些业务键（§7.1），后端据此定位（§6.1）。

### 8.3 保留的既有规则

时间戳量级归一化（读侧毫秒→纳秒）；段数上限截断；查询熔断守卫。

---

## 模块九：实施与风险

### 9.1 实施步骤

| 阶段 | 事项 |
|---|---|
| 一：后端 | 建表 → 来源枚举新增 MANUAL_MODIFY → DO/Mapper → Service（定位/删除/写回）→ Controller（4 接口 + @PreAuthorize）→ 聚合查询接口重设计；**value_type 需支持 ENUM/NUMBER/BOOL 三值（v5.1）：枚举、入参校验、写回/撤销分支、`/page` 响应均需覆盖 BOOL** |
| 二：权限 | 权限点创建与角色绑定（上线前置项，先配置后发版） |
| 三：前端 | 「已打标签」行级编辑（改值/改区间/删除）、待确认列表、修改历史 |

回滚：前端入口可下线；已生效行按 `source='MANUAL_MODIFY'` 一键甄别，必要时按修改记录重放。

### 9.2 风险与对策

| 风险 | 对策 |
|---|---|
| 引擎重跑后新结果与人工修改行并存 | 可感知（摘要双分组）；`source=MANUAL_MODIFY` 可甄别；重跑低频 |
| 长期不确认 | 拦截时返回冲突明细，待确认列表展示时长 |
| 权限点未配置即上线 | 上线检查单：配置完成后方可发版 |
| 时间戳单位混存 | 提交归一化为纳秒，快照比对前同样归一 |

### 9.3 评审议题

1. `confirm` 权限是否独立于 `create`（生效收口指定角色）；
2. DELETE 是否强制填原因；
3. 存量 `/tag-result/create` 接口无鉴权是否一并整改；
4. 并存双分组是否升级为重匹配联动失效。

---

## 附录：实测佐证

| 项 | 结果 |
|---|---|
| 表规模 | 88,703 行；主键 (create_time, id)；无唯一约束；分区预建至 2031 |
| target_id 结构 | `{帧时间戳}_{目标序号}`，完整串每帧不同；单帧最多挂 16 个目标；不同 target_id 即不同数据（等值定位无歧义） |
| 时间戳 | 引擎链路纳秒、数采人工毫秒混存 |
| 多值并存 | 同标签多行多值为常态（区间切分形态），故幂等约束按目标级而非标签级 |
| 删除机制 | 写入判重按业务身份删；重匹配按 entity+source 整批删——本方案以独立来源标识隔离责任边界 |
