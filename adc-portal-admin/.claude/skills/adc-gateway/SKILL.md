---
name: adc-gateway
description: >-
  ADC 公共 API 网关 — 基于 OpenAPI Spec 的通用后端接口发现与调用。
  当用户提到"调后端接口"、"查 API"、"调用接口"、"后端有什么接口"、"查一下有没有XXX接口"、"调一下XXX接口"时，必须触发此 skill。
  此 skill 也适用于用户想操作某个后端资源（部门/用户/角色/租户/配置/日志/文件等）但还没有对应领域专用 skill 的情况。
  即使描述得比较模糊（比如"帮我查下有哪些配置"、"能不能改一下那个参数"、"给我看看系统日志"），也应该触发此 skill 主动探查可用接口。
compatibility:
  - curl (Windows Git Bash / Linux / macOS 内置)
  - node (用于 JSON 处理和 OpenAPI Spec 搜索)
  - 可访问的后端 API 地址（默认测试环境: https://adc-gw-test.deepway-inc.com）
  - API Token（见 Token 获取方式）
source_paths:
  - .claude/skills/adc-gateway/SKILL.md
  - .claude/skills/adc-gateway/scripts/gateway.sh
  - .claude/skills/adc-gateway/scripts/openapi-search.sh
  - .claude/skills/adc-gateway/references/api-groups.md
  - .claude/skills/adc-gateway/openapi-spec.json
---

# adc-gateway

## Purpose

ADC 公共 API 网关 skill。提供通用的后端接口发现和调用能力，是其他领域专用 skill（`dict-management`、`menu-management` 等）的底层基础。

核心能力：
1. **接口发现** — 从缓存的 OpenAPI Spec 中搜索可用接口
2. **通用调用** — 通过 curl 调用任意后端 API
3. **领域导航** — 列出所有 API 资源分组，快速定位

## Architecture

```
adc-gateway (通用网关)
  ├── 接口发现: openapi-search.sh → 从 openapi-spec.json 搜索
  ├── 通用调用: gateway.sh → curl 封装
  └── 领域导航: references/api-groups.md → 分组索引
      │
      ├── dict-management (字典专用 skill)
      ├── menu-management (菜单专用 skill)
      └── 未来可扩展: user-management, role-management, tenant-management...
```

## API 资源全景

所有接口都在 `/admin-api` 前缀下，分两大模块：

| 模块 | 路径前缀 | 接口数 | 包含资源 |
|---|---|---|---|
| **system** | `/admin-api/system/` | 207 | 用户、角色、菜单、部门、岗位、字典、租户、认证、权限、日志、通知、短信、邮件、OAuth2… |
| **infra** | `/admin-api/infra/` | 99 | 参数配置、文件存储、代码生成器、数据源、Redis 监控、API 日志、示例 CRUD… |

另有 RPC 内部接口（`/rpc-api/`）和 App 公开接口（`/app-api/`），详见 `references/api-groups.md`。

## AI 交互指引

当你判定用户的需求涉及后端 API 操作时，按以下流程操作：

### 1. 前置确认

先检查 `API_BASE` 和 `TOKEN` 是否已设置：

```bash
echo "API_BASE=${API_BASE:-未设置}"
echo "TOKEN=${TOKEN:+已设置 (${#TOKEN} 字符)}"
```

如未设置，引导用户获取 Token（见底部 Token 获取方式）。

### 2. 接口探查

用户描述需求后，先用 `openapi-search.sh` 搜索相关接口：

```bash
cd .claude/skills/adc-gateway
bash scripts/openapi-search.sh "<关键词>"
```

关键词可以是：
- 资源名：`user`、`role`、`dept`、`tenant`、`config`
- 中文描述：`用户`、`角色`、`部门`、`配置`
- 路径片段：`/system/user`、`/infra/config`

### 3. 操作前探查

- **查询类操作**：直接执行，用 `gateway.sh GET` 调用，格式化展示结果
- **新增/修改操作**：先从搜索结果中找到对应接口，展示接口参数给用户确认，再执行
- **删除操作**：必须先展示目标信息，获得用户明确同意后再执行
- **批量操作**：让用户确认数量和内容

### 4. 调用接口

```bash
cd .claude/skills/adc-gateway

# GET 请求
bash scripts/gateway.sh GET "/system/user/page?pageNo=1&pageSize=10"

# POST 请求
bash scripts/gateway.sh POST "/system/user/create" '{"username":"test","nickname":"测试","password":"123456"}'

# PUT 请求
bash scripts/gateway.sh PUT "/system/user/update" '{"id":1,"nickname":"新昵称"}'

# DELETE 请求
bash scripts/gateway.sh DELETE "/system/user/delete?id=1"
```

### 5. 结果展示

- 成功：提取关键信息展示（如 ID、名称、状态），用表格展示列表数据
- 失败：展示错误信息，给出常见原因和解决建议

### 6. 错误恢复

| 错误场景 | 建议处理 |
|---|---|
| Token 过期（401） | 提示用户重新获取 Token |
| 权限不足（403） | 提示需要对应权限标识 |
| 资源不存在（404） | 检查 ID 是否正确，或资源是否已被删除 |
| 参数校验失败（400） | 展示后端返回的具体校验错误信息 |
| curl 未安装 | 提示安装 curl 或使用 Git Bash |
| OpenAPI Spec 过期 | 运行 `curl -s "${API_BASE}/system/v3/api-docs" -o openapi-spec.json` 更新 |

## 文件导航

| 文件 | 内容 |
|---|---|
| `SKILL.md` | **当前文件** — 概述、架构、AI 交互指引 |
| `scripts/gateway.sh` | **通用 API 调用脚本** — 封装 curl，自动处理认证和 JSON 格式化 |
| `scripts/openapi-search.sh` | **接口搜索脚本** — 从缓存 spec 中按关键词搜索接口 |
| `references/api-groups.md` | **API 分组索引** — 所有资源分组的完整列表 |
| `openapi-spec.json` | **缓存的 OpenAPI Spec** — 从网关拉取的完整接口定义 |

## Quick Start

### 1. 设置环境变量

```bash
export API_BASE="https://adc-gw-test.deepway-inc.com/admin-api"
export TOKEN="eyJ0eXAiOiJKV1Qi..."
```

### 2. 搜索接口

```bash
cd .claude/skills/adc-gateway
bash scripts/openapi-search.sh "用户"
```

### 3. 调用接口

```bash
# 查询用户列表
bash scripts/gateway.sh GET "/system/user/page?pageNo=1&pageSize=10"

# 查询单个用户
bash scripts/gateway.sh GET "/system/user/get?id=1"

# 创建用户
bash scripts/gateway.sh POST "/system/user/create" '{"username":"zhangsan","nickname":"张三","password":"123456","email":"zhangsan@test.com","mobile":"13800138000","deptId":1,"postIds":[1],"sex":1,"status":0}'

# 修改用户
bash scripts/gateway.sh PUT "/system/user/update" '{"id":1,"nickname":"张三丰"}'

# 删除用户
bash scripts/gateway.sh DELETE "/system/user/delete?id=1"
```

### 4. 更新 OpenAPI Spec

```bash
curl -s "${API_BASE}/system/v3/api-docs" -o .claude/skills/adc-gateway/openapi-spec.json
echo "✅ Spec 已更新"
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
  node -e "process.stdin.on('data',d=>{const j=JSON.parse(d);console.log(j.data?.accessToken||'')})" > /tmp/token.txt

export TOKEN=$(cat /tmp/token.txt)
```

### 方式三：使用 menu-management 的 Playwright 登录

如果已配置 `menu-management` skill，可以用它获取 Token：

```bash
cd .claude/skills/menu-management
npx tsx menu-cli.ts --action list --token-only 2>/dev/null
```

## API Base URL

- 测试环境: `https://adc-gw-test.deepway-inc.com/admin-api`
- 所有路径均以 `/admin-api` 为前缀，`gateway.sh` 会自动拼接

## 环境变量

| 变量 | 说明 | 默认值 |
|---|---|---|
| `API_BASE` | 后端 API 基础地址 | `https://adc-gw-test.deepway-inc.com/admin-api` |
| `TOKEN` | Bearer Token | 必填，无默认值 |
| `CONTENT_TYPE` | 请求 Content-Type | `application/json` |

## 与领域专用 Skill 的关系

`adc-gateway` 是通用基础层，其他领域 skill 在其之上构建：

- **已有领域 skill**：`dict-management`（字典）、`menu-management`（菜单）— 这些 skill 封装了特定领域的业务逻辑，优先使用它们
- **无领域 skill 时**：直接用 `adc-gateway` 的 `openapi-search.sh` 发现接口 + `gateway.sh` 调用
- **新建领域 skill**：如果某个资源操作频繁，应从 `adc-gateway` 的模式中提炼出专用 skill

## Loaded Rules

- `quality-gates-rules`

## Verification

- [ ] `openapi-search.sh "user"` 能搜索到用户相关接口
- [ ] `openapi-search.sh "用户"` 能搜索到中文匹配的接口
- [ ] `gateway.sh GET "/system/user/page?pageNo=1&pageSize=10"` 能正确返回用户列表
- [ ] `gateway.sh GET "/system/user/get?id=1"` 能正确返回单个用户
- [ ] 设置无效 TOKEN 时能正确提示 401 错误
- [ ] `openapi-spec.json` 可被 `openapi-search.sh` 正确解析
- [ ] `references/api-groups.md` 中的分组与 spec 一致