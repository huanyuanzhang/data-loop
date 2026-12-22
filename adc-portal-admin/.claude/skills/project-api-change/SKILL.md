# project-api-change

## Purpose

处理 API 层的变更：新增 API 模块、修改 API 函数、同步 Apifox 契约。本 skill 包含本项目 API 层的实际代码模式。

## Project API Profile

- **请求层**: `src/config/axios/` — Axios 实例 + 拦截器
- **API 模块**: `src/api/<domain>/<entity>/index.ts`
- **认证**: Token 由 `service.ts` 请求拦截器自动注入 `Authorization: Bearer <token>` 头，API 文件无需处理
- **Base URL**: `import.meta.env.VITE_BASE_URL + import.meta.env.VITE_API_URL`（在 `config/axios/config.ts` 中配置）
- **Api 总数**: 41 个 API 模块，分布在 `login/`、`system/`、`infra/` 三个域

## API 目录结构

```
src/api/
├── login/                     # 认证（独立域）
│   ├── index.ts               # 登录/登出/注册/验证码
│   ├── types.ts               # 认证类型
│   └── oauth2/index.ts
├── system/                    # 系统管理域
│   ├── user/index.ts          # 用户 CRUD
│   ├── user/profile.ts        # 用户个人资料
│   ├── user/socialUser.ts     # 社交用户
│   ├── role/index.ts          # 角色 CRUD
│   ├── dept/index.ts          # 部门 CRUD
│   ├── menu/index.ts          # 菜单 CRUD
│   ├── notice/index.ts        # 公告 CRUD
│   ├── dict/dict.type.ts      # 字典类型
│   ├── dict/dict.data.ts      # 字典数据
│   ├── tenant/index.ts        # 租户 CRUD
│   ├── oauth2/client.ts       # OAuth2 客户端
│   ├── oauth2/token.ts        # OAuth2 Token
│   ├── mail/account/index.ts  # 邮件账号
│   ├── mail/log/index.ts
│   ├── mail/template/index.ts
│   ├── sms/smsChannel/index.ts
│   ├── sms/smsLog/index.ts
│   ├── sms/smsTemplate/index.ts
│   ├── social/client/index.ts
│   ├── social/user/index.ts
│   ├── notify/message/index.ts
│   ├── notify/template/index.ts
│   ├── permission/index.ts
│   ├── post/index.ts
│   ├── area/index.ts
│   ├── loginLog/index.ts
│   ├── operatelog/index.ts
│   └── tenantPackage/index.ts
└── infra/                     # 基础设施域
    ├── config/index.ts
    ├── file/index.ts
    ├── fileConfig/index.ts
    ├── job/index.ts
    ├── jobLog/index.ts
    ├── redis/index.ts
    ├── codegen/index.ts
    ├── apiAccessLog/index.ts
    ├── apiErrorLog/index.ts
    ├── dataSourceConfig/index.ts
    └── demo/demo01/index.ts   # 演示（命名空间对象模式）
```

## 标准 CRUD 函数签名

### 每种操作的签名模板

```typescript
import request from '@/config/axios'

// 1. 分页查询 — 返回 PageResult<XxxVO>
export const getXxxPage = (params: PageParam) => {
  return request.get({ url: '/<domain>/<entity>/page', params })
}

// 2. 查询详情 — 返回单个 XxxVO
export const getXxx = (id: number) => {
  return request.get({ url: '/<domain>/<entity>/get?id=' + id })
}

// 3. 新增
export const createXxx = (data: XxxVO) => {
  return request.post({ url: '/<domain>/<entity>/create', data })
}

// 4. 修改
export const updateXxx = (data: XxxVO) => {
  return request.put({ url: '/<domain>/<entity>/update', data })
}

// 5. 删除（单个）
export const deleteXxx = (id: number) => {
  return request.delete({ url: '/<domain>/<entity>/delete?id=' + id })
}

// 6. 批量删除
export const deleteXxxList = (ids: number[]) => {
  return request.delete({ url: '/<domain>/<entity>/delete-list', params: { ids: ids.join(',') } })
}

// 7. Excel 导出（可选）
export const exportXxx = (params: any) => {
  return request.download({ url: '/<domain>/<entity>/export-excel', params })
}

// 8. 精简列表（用于下拉框，可选）
export const getSimpleXxxList = async (): Promise<XxxVO[]> => {
  return await request.get({ url: '/<domain>/<entity>/simple-list' })
}
```

### 实际参考文件

- 最标准 CRUD: `src/api/system/notice/index.ts`（7 个函数：page/get/create/update/delete/deleteList/push）
- 含导出: `src/api/system/role/index.ts`（含 exportRole + getSimpleRoleList）
- 完整 CRUD + 批量操作: `src/api/system/user/index.ts`（含 import/export/resetPwd/updateStatus）
- 命名空间对象模式: `src/api/infra/demo/demo01/index.ts`（`Demo01ContactApi = { ... }`）

## URL 构建规则

遵循 `/{domain}/{entity}/{action}` 模式：

| 操作 | HTTP 方法 | URL 模板 | 参数传递方式 |
|---|---|---|---|
| 分页列表 | GET | `/{domain}/{entity}/page` | `params` 对象 |
| 详情 | GET | `/{domain}/{entity}/get?id=` + id | 字符串拼接 |
| 新增 | POST | `/{domain}/{entity}/create` | `data` 对象 |
| 修改 | PUT | `/{domain}/{entity}/update` | `data` 对象 |
| 删除 | DELETE | `/{domain}/{entity}/delete?id=` + id | 字符串拼接 |
| 批量删除 | DELETE | `/{domain}/{entity}/delete-list` | `params: { ids: ids.join(',') }` |
| 导出 | GET(blob) | `/{domain}/{entity}/export-excel` | `params` 对象 |
| 精简列表 | GET | `/{domain}/{entity}/simple-list` | 无参数 |
| 自定义操作 | POST | `/{domain}/{entity}/{action}` | `data` 或 `params` |

### 参数传递的 4 种模式

1. **params 对象**（多参数 GET 请求）:
   ```typescript
   request.get({ url: '/system/user/page', params })  // params 展开为 ?key1=val1&key2=val2
   ```

2. **字符串拼接**（单 ID 参数）:
   ```typescript
   request.get({ url: '/system/role/get?id=' + id })
   ```

3. **模板字符串**（批量删除，数组 join）:
   ```typescript
   request.delete({ url: `/infra/demo01-contact/delete-list?ids=${ids.join(',')}` })
   ```

4. **qs 序列化**（复杂数组参数，极少用）:
   ```typescript
   import qs from 'qs'
   request.put({ url: '/system/notify-message/update-read?' + qs.stringify({ ids }, { indices: false }) })
   ```

## TypeScript 类型定义

### 内联接口（主要模式，占 95%）

```typescript
export interface NoticeVO {
  id: number | undefined
  title: string
  type: number
  content: string
  status: number
  remark: string
  creator: string
  createTime: Date
}
```

- 命名规范: `<Entity>VO`（Value Object）
- 在 API 文件的顶部定义，函数定义之前
- `id` 字段使用 `number | undefined`（因为创建时没有 id）
- 日期字段使用 `Date` 类型

### 独立 types.ts（少数情况）

仅在以下场景使用:
- `src/api/login/types.ts` — 认证有多个类型（`UserLoginVO`、`TokenType`、`UserVO`、`RegisterVO`）
- `src/api/infra/redis/types.ts` — Redis 监控有多个类型

### 全局类型

- `PageParam`: `{ pageSize?: number, pageNo?: number }`（定义在 `types/global.d.ts`）
- `PageResult<T>`: `{ list: T, total: number }`（定义在 `types/global.d.ts`）

### 请求 VO 扩展

部分模块定义了专门的请求参数 VO:
```typescript
export interface TenantPageReqVO extends PageParam {
  name?: string
  contactName?: string
  status?: number
}
```

## request 对象方法

所有方法来自 `src/config/axios/index.ts`:

| 方法 | HTTP | 用途 | 返回值 |
|---|---|---|---|
| `request.get(option)` | GET | 查询 | `Promise<AxiosResponse.data>` |
| `request.post(option)` | POST | 创建/操作 | `Promise<AxiosResponse.data>` |
| `request.put(option)` | PUT | 更新 | `Promise<AxiosResponse.data>` |
| `request.delete(option)` | DELETE | 删除 | `Promise<AxiosResponse.data>` |
| `request.download(option)` | GET(blob) | 文件下载 | `Promise<Blob>` |
| `request.upload(option)` | POST(multipart) | 文件上传 | `Promise<AxiosResponse.data>` |
| `request.postOriginal(option)` | POST | 返回完整响应 | `Promise<AxiosResponse>` |

### option 对象属性

```typescript
{
  url: string          // 必填，相对路径
  data?: any           // POST/PUT body
  params?: any         // GET/DELETE query params
  headers?: object     // 自定义 header（极少用，login 中用于 isEncrypt: false）
  responseType?: 'blob' // 下载时使用
}
```

## 认证机制

- **Token 存储**: Cookie 中（`getAccessToken()` 读取）
- **Token 注入**: `src/config/axios/service.ts` 的请求拦截器自动添加 `Authorization: Bearer <token>`
- **Token 刷新**: 响应拦截器自动处理 401 → 刷新 Token → 重试请求
- **白名单路径**: `['/login', '/refresh-token']` 不注入 Token
- **API 文件无需处理认证**: 所有 API 函数只管调用 `request.xxx()`，认证由拦截器透明处理

## 新增 API 模块 Checklist

1. [ ] 创建 `src/api/<domain>/<entity>/index.ts`
2. [ ] 文件顶部定义 `export interface XxxVO`（字段对应后端 DTO）
3. [ ] 实现标准 CRUD 函数（按后端实际提供的接口，不写 dead code）
4. [ ] 函数命名: `getXxxPage`, `getXxx`, `createXxx`, `updateXxx`, `deleteXxx`, `deleteXxxList`
5. [ ] URL 路径: `/{domain}/{entity}/{action}`
6. [ ] 分页查询使用 `(params: PageParam)` 签名
7. [ ] 单 ID 查询使用 `'?id=' + id` 字符串拼接
8. [ ] 批量删除使用 `params: { ids: ids.join(',') }` 逗号分隔
9. [ ] 如果后端有 Excel 导出接口，添加 `exportXxx` 使用 `request.download()`
10. [ ] 如果后端有精简列表接口，添加 `getSimpleXxxList` 使用 `Promise<XxxVO[]>`
11. [ ] 在 Apifox 中同步/确认 API 契约

## Steps

1. 确保 `docs/90-tasks/<task-name>/plan.md` 和 `process.md` 存在，并在 `docs/90-tasks/index.md` 中链接
2. 加载 `apifox-cli` 确认/更新 API 契约
3. 按本 skill 中的标准模式创建/修改 `src/api/<domain>/<entity>/index.ts`
4. 如果改动涉及数据持久化，加载 `project-database-change`
5. 在 `docs/90-tasks/<task-name>/process.md` 中记录契约决策和验证结果
6. 运行 `pnpm build:dev` 验证编译
7. 同步最终契约到 Apifox

## Loaded Rules

- `api-contract-rules`
- `apifox-rules`
- `documentation-rules`

## Verification

- [ ] API 文件遵循了 `src/api/system/notice/index.ts` 的标准模式
- [ ] 函数签名符合项目规范（PageParam、字符串拼接、ids.join 等）
- [ ] 类型定义内联在 API 文件中
- [ ] URL 路径符合 `/{domain}/{entity}/{action}` 约定
- [ ] 没有在 API 文件中写业务逻辑
- [ ] 没有手动处理认证（拦截器自动完成）
- [ ] Apifox 契约与实现一致
- [ ] `pnpm build:dev` 编译通过
- [ ] Task 文档已更新