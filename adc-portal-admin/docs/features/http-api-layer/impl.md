# HTTP API 层 — 实现细节

## Axios 实例创建

`src/config/axios/service.ts`:
```typescript
const service = axios.create({
  baseURL: import.meta.env.VITE_BASE_URL,
  timeout: 30000,
  headers: { 'Content-Type': 'application/json;charset=utf-8' }
})
```

## 请求拦截器

```typescript
service.interceptors.request.use(config => {
  const token = getToken()
  if (token) config.headers.Authorization = `Bearer ${token}`
  // 记录请求时间戳，用于响应拦截器计算耗时
  config.headers.requestTimestamp = Date.now()
  return config
})
```

## Token 刷新流程

响应拦截器检测 401 时：
1. 调用 refreshToken API
2. 新 Token 存入 storage
3. 重放被拒绝的请求
4. 刷新失败 → 清除 Token → 跳转登录页

## API 模块结构

每个 API 模块（如 `src/api/system/user/index.ts`）按 CRUD 组织：
```typescript
export const getUserPage = (params) => request.get({ url: '/system/user/page', params })
export const createUser = (data) => request.post({ url: '/system/user/create', data })
export const updateUser = (data) => request.put({ url: '/system/user/update', data })
export const deleteUser = (id) => request.delete({ url: '/system/user/delete', params: { id } })
```

API 路径前缀由后端网关统一管理（通过 VITE_BASE_URL 配置）。