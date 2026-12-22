对，最终应该改成这一句话：

> **让 AI 像一个“会用系统的高级用户”一样，使用 yudao 现有接口和现有界面。**

不是让 AI 直接访问 SQL，不是让 AI 任意调 HTTP，也不是重做一套 AI 平台。

下面这版才是应该交给其他 AI 的任务说明。

---

```md
# 任务：在 yudao-cloud-mini 中实现 AI 使用现有接口和界面的能力

## 目标

在现有 `yudao-cloud-mini` 代码库中实现一个内网可部署的 AI 使用层。

这个 AI 使用层的目标是：

让 AI 使用系统里已经存在的：

1. 后端接口
2. 前端页面
3. 表格查询
4. 表单页面
5. 导出接口
6. 下载任务接口
7. 日志包接口
8. 菜单、字典、配置等后台管理能力

AI 不直接访问数据库，不执行 SQL，不执行 shell，不读写 repo，不做任意 HTTP 请求。

AI 的角色是：

> 帮用户找到正确页面、填好参数、调用已有接口、打开已有界面、创建已有表单、导出已有数据、下载已有文件包。

第一版重点服务两类人：

1. 系统开发者 / 实施开发者
   - 用 AI 更快配置系统、创建菜单、维护字典、查看已有接口、调用已有后台能力
   - 使用 Codex CLI、Claude Code、Cursor、Cherry Studio 等内网 AI 工具
   - 可以使用更多系统管理类接口和页面

2. 高级系统使用者 / 技术支持 / 运维 / 二开人员
   - 用 AI 快速完成原来需要点页面的事情
   - 例如：打开指定页面并做好筛选排序、创建一条复杂记录、导出 table 数据、下载 log bag 包
   - 只能使用自己原本有权限的接口和页面

第一版暂时不做普通页面右下角 AI 助手。
第一版先做远程 MCP Server，让内网 AI 客户端能使用现有接口和界面。
```

---

# 正确产品名

建议叫：

```text
yudao-ai-ui-api-mcp
```

或者更直白：

```text
yudao-ai-operator
```

我更建议：

```text
yudao-ai-operator
```

含义很准确：

> AI 不是数据库管理员，也不是代码执行器，而是系统操作员。

---

# 正确架构

```text
AI Client
  ↓
MCP Server
  ↓
AI Operator Registry
  ↓
权限校验 / 参数校验 / 操作确认 / 审计日志
  ↓
现有 yudao 接口 + 现有 yudao 页面
```

也就是：

```text
AI 说一句话
  ↓
匹配系统已有页面 / 接口
  ↓
生成页面 URL 或接口参数
  ↓
打开页面 / 调用接口 / 创建草稿 / 下载文件
```

---

# 第一版要做的东西

```text
yudao-module-ai-operator
├─ MCP Server
├─ Interface Registry
├─ Page Registry
├─ Form Draft
├─ Table Action
├─ File Task / Logbag Task
├─ Permission Check
├─ Confirm Policy
└─ Audit Log
```

---

# 核心不是“接口工具”，而是“系统操作能力”

把能力分成 5 类：

```text
1. interface_tool
   调用已有后端接口

2. page_tool
   打开已有前端页面，并带 query 参数

3. table_tool
   使用已有列表 / page / export 接口

4. form_tool
   使用已有新增 / 编辑表单页面和提交接口

5. task_tool
   使用已有异步任务 / 文件包 / log bag 下载接口
```

---

# 数据表设计

## 1. AI 接口工具表

用于注册已有后端接口。

```sql
CREATE TABLE ai_operator_interface (
  id BIGINT NOT NULL PRIMARY KEY COMMENT '主键',

  code VARCHAR(128) NOT NULL COMMENT '工具编码，例如 system.menu.create',
  name VARCHAR(128) NOT NULL COMMENT '工具名称',
  description VARCHAR(1024) NULL COMMENT '给 AI 看的描述',

  method VARCHAR(16) NOT NULL COMMENT 'GET/POST/PUT/DELETE',
  path VARCHAR(255) NOT NULL COMMENT '已有接口路径，例如 /admin-api/system/menu/create',

  permission VARCHAR(128) NULL COMMENT '权限标识',
  profile_scope VARCHAR(255) NOT NULL COMMENT 'dev,work',
  risk_level VARCHAR(32) NOT NULL DEFAULT 'low',
  need_confirm BIT NOT NULL DEFAULT b'0',

  input_schema LONGTEXT NULL COMMENT 'JSON Schema',
  output_schema LONGTEXT NULL COMMENT '可选',

  enabled BIT NOT NULL DEFAULT b'1',
  published BIT NOT NULL DEFAULT b'1',

  creator VARCHAR(64) NULL,
  create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updater VARCHAR(64) NULL,
  update_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted BIT NOT NULL DEFAULT b'0',

  UNIQUE KEY uk_code (code)
) COMMENT='AI 可使用的已有接口';
```

---

## 2. AI 页面工具表

用于告诉 AI 系统有哪些页面，以及如何打开。

```sql
CREATE TABLE ai_operator_page (
  id BIGINT NOT NULL PRIMARY KEY COMMENT '主键',

  page_code VARCHAR(128) NOT NULL COMMENT '页面编码，例如 system.menu',
  page_name VARCHAR(128) NOT NULL COMMENT '页面名称',
  description VARCHAR(1024) NULL COMMENT '页面描述',

  route_path VARCHAR(255) NOT NULL COMMENT '前端路由，例如 /system/menu',
  permission VARCHAR(128) NULL COMMENT '访问页面所需权限',

  support_query BIT NOT NULL DEFAULT b'1',
  support_sort BIT NOT NULL DEFAULT b'1',
  support_create BIT NOT NULL DEFAULT b'0',
  support_edit BIT NOT NULL DEFAULT b'0',
  support_export BIT NOT NULL DEFAULT b'0',

  profile_scope VARCHAR(255) NOT NULL COMMENT 'dev,work',
  enabled BIT NOT NULL DEFAULT b'1',
  published BIT NOT NULL DEFAULT b'1',

  creator VARCHAR(64) NULL,
  create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updater VARCHAR(64) NULL,
  update_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted BIT NOT NULL DEFAULT b'0',

  UNIQUE KEY uk_page_code (page_code)
) COMMENT='AI 可打开的现有页面';
```

---

## 3. 页面查询字段表

用于让 AI 知道页面支持哪些筛选和排序。

```sql
CREATE TABLE ai_operator_page_field (
  id BIGINT NOT NULL PRIMARY KEY COMMENT '主键',

  page_code VARCHAR(128) NOT NULL COMMENT '页面编码',
  field VARCHAR(128) NOT NULL COMMENT '字段名',
  label VARCHAR(128) NOT NULL COMMENT '字段名称',
  type VARCHAR(64) NOT NULL COMMENT 'string/number/datetime/enum/user/dept',
  query_name VARCHAR(128) NULL COMMENT 'URL 查询参数名',
  operator VARCHAR(32) NULL COMMENT 'like/eq/between/in',
  enum_source VARCHAR(128) NULL COMMENT '字典编码',
  sortable BIT NOT NULL DEFAULT b'0',

  description VARCHAR(512) NULL,

  creator VARCHAR(64) NULL,
  create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updater VARCHAR(64) NULL,
  update_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted BIT NOT NULL DEFAULT b'0',

  KEY idx_page_code (page_code)
) COMMENT='AI 页面查询字段';
```

---

## 4. AI 表单工具表

用于让 AI 使用已有新增/编辑表单。

```sql
CREATE TABLE ai_operator_form (
  id BIGINT NOT NULL PRIMARY KEY COMMENT '主键',

  form_code VARCHAR(128) NOT NULL COMMENT '表单编码，例如 system.menu.create',
  form_name VARCHAR(128) NOT NULL COMMENT '表单名称',
  description VARCHAR(1024) NULL,

  page_code VARCHAR(128) NULL COMMENT '对应页面',
  create_route VARCHAR(255) NULL COMMENT '新增页面路由',
  edit_route VARCHAR(255) NULL COMMENT '编辑页面路由',

  submit_interface_code VARCHAR(128) NULL COMMENT '提交使用的 interface code',

  permission VARCHAR(128) NULL,
  profile_scope VARCHAR(255) NOT NULL COMMENT 'dev,work',
  risk_level VARCHAR(32) NOT NULL DEFAULT 'medium',
  need_confirm BIT NOT NULL DEFAULT b'1',

  enabled BIT NOT NULL DEFAULT b'1',
  published BIT NOT NULL DEFAULT b'1',

  creator VARCHAR(64) NULL,
  create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updater VARCHAR(64) NULL,
  update_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted BIT NOT NULL DEFAULT b'0',

  UNIQUE KEY uk_form_code (form_code)
) COMMENT='AI 可使用的现有表单';
```

---

## 5. 表单字段表

```sql
CREATE TABLE ai_operator_form_field (
  id BIGINT NOT NULL PRIMARY KEY COMMENT '主键',

  form_code VARCHAR(128) NOT NULL,
  field VARCHAR(128) NOT NULL,
  label VARCHAR(128) NOT NULL,
  type VARCHAR(64) NOT NULL COMMENT 'string/number/datetime/enum/tree/user/dept',
  required BIT NOT NULL DEFAULT b'0',
  enum_source VARCHAR(128) NULL,
  relation_source VARCHAR(128) NULL COMMENT '例如 system.menu.tree',
  default_value VARCHAR(512) NULL,
  description VARCHAR(512) NULL,

  creator VARCHAR(64) NULL,
  create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updater VARCHAR(64) NULL,
  update_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted BIT NOT NULL DEFAULT b'0',

  KEY idx_form_code (form_code)
) COMMENT='AI 表单字段';
```

---

## 6. 表单草稿表

AI 可以先创建草稿，再打开已有页面预填。

```sql
CREATE TABLE ai_operator_form_draft (
  id BIGINT NOT NULL PRIMARY KEY COMMENT '主键',

  form_code VARCHAR(128) NOT NULL,
  page_code VARCHAR(128) NULL,
  user_id BIGINT NULL,
  tenant_id BIGINT NULL,

  draft_data LONGTEXT NOT NULL COMMENT '草稿 JSON',
  source_prompt TEXT NULL,

  status VARCHAR(32) NOT NULL DEFAULT 'created',
  expire_time DATETIME NULL,

  create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  update_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  KEY idx_form_code (form_code),
  KEY idx_user_id (user_id)
) COMMENT='AI 表单草稿';
```

---

## 7. AI MCP Token 表

```sql
CREATE TABLE ai_operator_token (
  id BIGINT NOT NULL PRIMARY KEY COMMENT '主键',

  name VARCHAR(128) NOT NULL,
  token VARCHAR(255) NOT NULL,
  profile VARCHAR(32) NOT NULL COMMENT 'dev/work',
  user_id BIGINT NULL,
  tenant_id BIGINT NULL,

  enabled BIT NOT NULL DEFAULT b'1',
  expire_time DATETIME NULL,

  creator VARCHAR(64) NULL,
  create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updater VARCHAR(64) NULL,
  update_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted BIT NOT NULL DEFAULT b'0',

  UNIQUE KEY uk_token (token)
) COMMENT='AI Operator Token';
```

---

## 8. 审计日志表

```sql
CREATE TABLE ai_operator_call_log (
  id BIGINT NOT NULL PRIMARY KEY COMMENT '主键',

  profile VARCHAR(32) NOT NULL COMMENT 'dev/work',
  user_id BIGINT NULL,
  tenant_id BIGINT NULL,
  token_id BIGINT NULL,

  tool_type VARCHAR(64) NOT NULL COMMENT 'interface/page/form/table/task',
  tool_code VARCHAR(128) NOT NULL,

  request_data LONGTEXT NULL,
  response_data LONGTEXT NULL,

  success BIT NOT NULL DEFAULT b'0',
  error_msg TEXT NULL,

  risk_level VARCHAR(32) NULL,
  need_confirm BIT NOT NULL DEFAULT b'0',
  confirmed BIT NOT NULL DEFAULT b'0',

  duration_ms BIGINT NULL,
  create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

  KEY idx_tool_code (tool_code),
  KEY idx_user_id (user_id),
  KEY idx_create_time (create_time)
) COMMENT='AI Operator 调用日志';
```

---

# MCP 工具设计

第一版 MCP 不需要把每个接口都变成一个复杂 Controller。

MCP 对外可以提供这些通用工具：

```text
interface.call
page.open
table.query
table.export
form.schema.get
form.draft.create
form.submit
task.create
task.status
task.download
```

但是注意：

> `interface.call` 不是任意接口调用。
> 它只能调用 `ai_operator_interface` 中已经注册的接口。
> method 和 path 必须来自数据库注册记录，不能由 AI 或用户传入。

---

# MCP tools/list 返回什么

可以返回两种方式，建议第一版用“通用工具 + 资源列表”。

## 方式 A：返回通用工具

```text
interface.call
page.open
table.query
table.export
form.schema.get
form.draft.create
form.submit
task.create
task.status
task.download
```

优点：工具数量少。

缺点：AI 需要先知道有哪些 interface/page/form。

所以还需要：

```text
interface.list
page.list
form.list
task.type.list
```

---

## 方式 B：每个已注册接口都返回一个 MCP tool

例如：

```text
system.menu.create
system.dict.type.create
logbag.create
job.log.export
```

优点：AI 更容易理解。
缺点：工具数量可能多。

我建议第一版采用 **方式 B 为主，方式 A 为辅**：

```text
具体工具：
system.menu.create
system.dict.type.create
logbag.create
job.log.export

通用工具：
page.open
form.draft.create
interface.list
page.list
form.list
```

---

# 第一批要注册的现有接口和页面

## 开发者 / 实施用户可用

```text
system.menu.list
system.menu.create
system.menu.update

system.dict.type.page
system.dict.type.create
system.dict.data.page
system.dict.data.create

infra.config.page
infra.config.update

system.role.page
system.permission.assignRoleMenu
```

这些都要映射到 yudao 已有 `/admin-api/...` 接口。

---

## 高级使用者可用

先注册这些通用能力：

```text
page.open
table.query
table.export
form.draft.create
form.submit
task.create
task.status
task.download
logbag.create
logbag.status
logbag.download
```

其中具体业务接口可以先做适配：

```text
job.log.page
job.log.export
operation.log.page
operation.log.export
login.log.page
login.log.export
logbag.create
logbag.status
logbag.download
```

---

# AI 使用界面的方式

AI 不直接操作 DOM。
AI 通过页面 registry 生成 URL。

例如：

用户说：

```text
打开最近 7 天失败的任务日志，按时间倒序
```

AI 调用：

```text
page.open
```

参数：

```json
{
  "pageCode": "infra.jobLog",
  "query": {
    "status": "failed",
    "beginTime": "2026-06-15 00:00:00",
    "endTime": "2026-06-22 23:59:59",
    "sort": "createTime_desc"
  }
}
```

返回：

```json
{
  "url": "/infra/job-log?status=failed&beginTime=2026-06-15%2000%3A00%3A00&endTime=2026-06-22%2023%3A59%3A59&sort=createTime_desc"
}
```

---

# AI 使用表单的方式

AI 不模拟浏览器填表。
AI 创建表单草稿，然后打开已有页面预填。

用户说：

```text
创建一个日志包任务，设备 A123，最近三天，包含 crash 和 error 日志
```

AI 调用：

```text
form.draft.create
```

参数：

```json
{
  "formCode": "logbag.create",
  "data": {
    "deviceNo": "A123",
    "beginTime": "2026-06-19 00:00:00",
    "endTime": "2026-06-22 23:59:59",
    "logTypes": ["crash", "error"]
  },
  "sourcePrompt": "创建一个日志包任务，设备 A123，最近三天，包含 crash 和 error 日志"
}
```

返回：

```json
{
  "draftId": 123,
  "url": "/logbag/create?aiPrefillId=123"
}
```

前端已有表单页面只需要后续支持：

```text
如果 URL 有 aiPrefillId，则读取 /admin-api/ai/operator/form-draft/get?id=123 并填充 formData。
```

第一版 MCP 先生成草稿和 URL，前端预填可在后续接。

---

# AI 调用接口的方式

AI 只能调用已注册接口。

例如 `system.menu.create`：

注册表：

```text
code: system.menu.create
method: POST
path: /admin-api/system/menu/create
permission: system:menu:create
need_confirm: true
profile_scope: dev
```

AI 调用 MCP tool：

```json
{
  "name": "system.menu.create",
  "arguments": {
    "name": "客户标签",
    "parentId": 100,
    "path": "customer-tag",
    "component": "crm/customer-tag/index",
    "permission": "crm:customer-tag:query",
    "confirmed": true
  }
}
```

MCP Server 做：

```text
1. 查 ai_operator_interface
2. 确认这个 tool 存在
3. 检查 profile
4. 检查用户权限
5. 检查 need_confirm
6. 调用 /admin-api/system/menu/create
7. 记录日志
```

---

# 禁止项

必须写进代码和 Skill：

```text
禁止 SQL
禁止 DB
禁止 shell
禁止 repo
禁止任意 HTTP
禁止用户传 method/path
禁止 call_any_api
禁止绕过 yudao 权限
```

具体禁止工具名：

```text
sql.*
db.*
shell.*
repo.*
http.request
api.call
api.call_any
browser.click
browser.dom
```

---

# 给其他 AI 的执行计划

```md
## Phase 1：建立 ai-operator 模块

新增后端模块：

- yudao-module-ai-operator

新增表：

- ai_operator_interface
- ai_operator_page
- ai_operator_page_field
- ai_operator_form
- ai_operator_form_field
- ai_operator_form_draft
- ai_operator_token
- ai_operator_call_log

实现 DO / Mapper / Service。

## Phase 2：实现 Interface Registry

实现：

- 接口工具注册
- 接口工具列表
- 接口工具启用 / 禁用
- 接口工具发布 / 下架
- input_schema 管理
- profile_scope 管理

## Phase 3：实现 Page Registry

实现：

- 页面注册
- 页面查询字段注册
- page.open 工具
- 根据 pageCode + query 生成 URL
- 检查页面权限

## Phase 4：实现 Form Registry 和 Draft

实现：

- 表单注册
- 表单字段注册
- form.schema.get
- form.draft.create
- form.submit
- form.draft.get API

## Phase 5：实现 MCP Server

实现 endpoint：

- POST /admin-api/ai/mcp/dev
- POST /admin-api/ai/mcp/work

支持：

- initialize
- tools/list
- tools/call

tools/list 从 registry 动态生成。
tools/call 只能调用已注册 interface/page/form/task 工具。

## Phase 6：实现权限和审计

实现：

- token 解析
- dev/work profile
- permission 校验
- need_confirm 校验
- 禁止项校验
- ai_operator_call_log

## Phase 7：注册第一批现有接口和页面

注册：

- 菜单管理
- 字典管理
- 参数配置
- 角色权限
- 操作日志
- 登录日志
- 任务日志
- logbag 相关接口，如果代码库中存在
- page.open 支持对应页面

## Phase 8：添加 Skills 和部署文件

新增：

- .agents/skills/yudao-ai-operator/SKILL.md
- .agents/skills/yudao-interface-register/SKILL.md
- deploy/ai-operator/README.md
- deploy/ai-operator/mcp-dev-config-example.json
- deploy/ai-operator/mcp-work-config-example.json
```

---

# 验收标准

```md
1. MCP 不暴露 SQL。
2. MCP 不暴露 DB。
3. MCP 不暴露 shell。
4. MCP 不暴露 repo。
5. MCP 不允许任意 HTTP。
6. 所有 MCP tool 都来自 ai_operator_interface / ai_operator_page / ai_operator_form / ai_operator_task 注册。
7. tools/list 会根据 dev/work profile 过滤。
8. work 用户不能看到 dev-only 工具。
9. work 用户不能调用 dev-only 工具。
10. AI 不能传 method/path，只能传已注册工具的参数。
11. page.open 可以返回已有页面 URL。
12. form.draft.create 可以创建表单草稿并返回 aiPrefillId URL。
13. interface tool 可以调用已有 yudao admin-api。
14. 调用时复用 yudao 原有权限、租户、数据权限。
15. 所有调用都写 ai_operator_call_log。
16. 第一批菜单、字典、参数、日志、logbag 相关能力可以通过 MCP tools/list 看到。
```

---

# 最终一句话

```md
这个项目的目标是：

让 AI 使用 yudao 的现有接口和现有界面。

AI 不访问数据库。
AI 不执行 SQL。
AI 不操作 DOM。
AI 不调用任意 HTTP。

AI 只做三件事：

1. 根据用户意图找到已有页面或已有接口。
2. 帮用户生成参数、筛选条件、表单草稿或页面 URL。
3. 通过已注册、已授权、已审计的方式调用 yudao 现有能力。
```
