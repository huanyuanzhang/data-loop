---
name: dict-management
description: >-
  数据字典管理 — 通过 curl 直接操作后端 API 完成字典类型和字典数据的增删改查。
  当用户提到"字典"、"字典类型"、"字典数据"、"字典项"、"数据字典"、"给XXX加点数据"、"这个状态有哪些值"、"查一下字典"时，必须触发此 skill。
  此 skill 也适用于用户想批量操作字典（如导入导出）、修复字典配置错误、或查询当前系统中有哪些可选字典值。
  即使描述得比较模糊（比如"加个枚举"、"系统状态在哪配置"、"给性别加个选项"），也应该触发此 skill 主动询问是否在说字典管理。
compatibility:
  - curl (Windows Git Bash / Linux / macOS 内置)
  - python3 (用于 JSON 格式化输出)
  - 可访问的后端 API 地址（默认测试环境: https://adc-gw-test.deepway-inc.com）
  - API Token（见 Token 获取方式）
source_paths:
  - .claude/skills/dict-management/SKILL.md
  - .claude/skills/dict-management/scripts/dict-type.sh
  - .claude/skills/dict-management/scripts/dict-data.sh
  - .claude/skills/dict-management/references/dict-type.md
  - .claude/skills/dict-management/references/dict-data.md
  - .claude/skills/dict-management/references/api-ref.md
  - src/api/system/dict/dict.type.ts
  - src/api/system/dict/dict.data.ts
---

# dict-management

## Purpose

字典管理 CLI 操作。通过 curl 直接调用后端字典 API，完成**字典类型（dict-type）**和**字典数据（dict-data）**的增删改查，无需打开前端字典管理页面。

## Concepts

字典管理分为两个层级：

- **字典类型（Dict Type）** — 字典的分类定义，如 `system_user_sex`（用户性别）、`common_status`（通用状态）
- **字典数据（Dict Data）** — 字典类型下的具体键值对，如 `1=男`、`2=女`、`0=开启`、`1=禁用`

```
字典类型          ─── 字典数据 ───
system_user_sex         1 → 男
                        2 → 女
                        3 → 未知
common_status           0 → 开启
                        1 → 禁用
```

## AI 交互指引

当你判定用户的需求涉及字典管理时，按以下流程操作：

### 1. 前置确认

先检查 `API_BASE` 和 `TOKEN` 是否已设置。如未设置，先引导用户获取 Token（见底部 Token 获取方式）。

### 2. 操作前探查

- **查询类操作**：直接执行，格式化展示结果（用表格展示更好）
- **新增/修改操作**：先让用户确认字段内容后再执行
- **删除操作**：必须先展示目标信息确认，获得用户明确同意后再执行
- **批量操作**：让用户确认数量和内容

### 3. 结果展示

- 成功：展示关键结果（如新增的 ID、修改后的值），用表格展示列表数据
- 失败：展示错误信息，并给出常见原因和解决建议

### 4. 错误恢复

| 错误场景 | 建议处理 |
|---|---|
| Token 过期（401） | 提示用户重新获取 Token |
| 权限不足（403） | 提示需要对应权限标识 |
| 字典已存在（400） | 提示 type 重复，建议用不同标识 |
| curl 未安装 | 提示安装 curl 或使用 Git Bash |

## 文件导航

| 文件 | 内容 |
|---|---|
| `SKILL.md` | **当前文件** — 概述、概念、AI 交互指引 |
| `scripts/dict-type.sh` | **字典类型 CRUD 脚本** — page / simple-list / get / create / update / delete / delete-list / export |
| `scripts/dict-data.sh` | **字典数据 CRUD 脚本** — page / type / get / create / update / delete / delete-list / export |
| `references/dict-type.md` | 字典类型详细操作说明 |
| `references/dict-data.md` | 字典数据详细操作说明 |
| `references/api-ref.md` | 完整 API 接口参考（URL、参数、响应结构、错误码） |

## Quick Start

以下所有操作需要先设置两个环境变量：

```bash
# 设置 API 地址（按实际环境修改）
export API_BASE="https://adc-gw-test.deepway-inc.com/admin-api"

# 设置 Token（先获取登录 Token）
export TOKEN="eyJ0eXAiOiJKV1Qi..."
```

### 字典类型操作

```bash
# 切换到 skill 目录（后续命令在此目录下执行）
cd .claude/skills/dict-management

# 分页查询（第1页，每页10条）
bash scripts/dict-type.sh page

# 按状态筛选（0=开启）
bash scripts/dict-type.sh page '{"status": 0}'

# 精简列表（所有类型，不分页）
bash scripts/dict-type.sh simple-list

# 查询详情
bash scripts/dict-type.sh get 1

# 新增
bash scripts/dict-type.sh create '{"name":"用户性别","type":"user_sex","status":0,"remark":"性别字典"}'

# 修改（type 创建后不可修改，但请求体中仍需带上）
bash scripts/dict-type.sh update '{"id":1,"name":"用户性别","type":"user_sex","status":0,"remark":"更新备注"}'

# 删除
bash scripts/dict-type.sh delete 1

# 批量删除
bash scripts/dict-type.sh delete-list '{"ids": "1,2,3"}'

# 导出 Excel
bash scripts/dict-type.sh export
```

### 字典数据操作

```bash
cd .claude/skills/dict-management

# 分页查询
bash scripts/dict-data.sh page

# 按字典类型查询
bash scripts/dict-data.sh page '{"dictType": "system_user_sex"}'

# 按类型查询所有数据（不分页，供下拉使用）
bash scripts/dict-data.sh type system_user_sex

# 查询详情
bash scripts/dict-data.sh get 1

# 新增
bash scripts/dict-data.sh create '{"label":"男","value":"1","dictType":"system_user_sex","sort":1,"status":0,"colorType":"primary"}'

# 修改
bash scripts/dict-data.sh update '{"id":1,"label":"男","value":"1","dictType":"system_user_sex","sort":2,"status":0,"colorType":"primary"}'

# 删除
bash scripts/dict-data.sh delete 1

# 批量删除
bash scripts/dict-data.sh delete-list '{"ids": "1,2,3"}'

# 导出（可选按类型）
bash scripts/dict-data.sh export system_user_sex
```

### 查看 API 参考

```bash
cat .claude/skills/dict-management/references/api-ref.md
```

## Token 获取方式

### 方式一：从浏览器 localStorage 获取

```
浏览器 DevTools → Application → Local Storage → key: Admin-Token
```

```bash
export TOKEN="从浏览器获取的token字符串"
```

### 方式二：通过登录接口获取

```bash
export API_BASE="https://adc-gw-test.deepway-inc.com/admin-api"

curl -s "${API_BASE}/system/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"admin123","captchaVerification":"","tenantId":1}' | \
  python3 -c "import sys,json;d=json.load(sys.stdin);print(d.get('data',{}).get('accessToken',''))" > /tmp/token.txt

export TOKEN=$(cat /tmp/token.txt)
```

## API Base URL

- 测试环境: `https://adc-gw-test.deepway-inc.com/admin-api`
- 所有 URL 均以 `/admin-api` 为前缀

## 环境变量

| 变量 | 说明 | 默认值 |
|---|---|---|
| `API_BASE` | 后端 API 基础地址 | `https://adc-gw-test.deepway-inc.com/admin-api` |
| `TOKEN` | Bearer Token | 必填，无默认值 |
| `CONTENT_TYPE` | 请求 Content-Type | `application/json` |