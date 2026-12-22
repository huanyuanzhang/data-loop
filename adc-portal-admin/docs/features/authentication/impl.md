# 认证系统 — 实现细节

## 核心流程

### 密码登录
1. 用户从下拉框选择租户 → 输入账号密码 → `LoginApi.login()` POST `/system/auth/login`
2. 后端返回 `{ accessToken, refreshToken, userId }` → 存入 `localStorage`
3. `permission.ts` beforeEach 检测到 token 变化 → 调用 `userStore.setUserInfoAction()`
4. setUserInfoAction 请求 `/system/auth/get-permission-info` 获取用户信息 + 菜单列表
5. 菜单列表缓存到 `CACHE_KEY.ROLE_ROUTERS` → `permissionStore.generateRoutes()` 生成路由

### OAuth2 登录
1. 用户选择 OAuth2 客户端 → 跳转后端授权页面
2. 授权码回跳到 `/login?code=xxx&client_id=xxx`
3. `Login.vue` 检测到 code 参数 → `LoginApi.socialLogin()` 换取 token

### ihome / 钉钉统一登录
1. 登录页保留本地账号密码登录，并提供两个外部入口：
   - ihome 按钮：直接跳 `https://.../open/login/?appCode=...&poolCode=...&isAutoLogin=1&redirect=<portal-callback>`
   - 钉钉图标：继续先走钉钉 OAuth，再落到统一登录平台 `/open/login`
2. 两类入口都会把门户回调页设置为 `/open-login-callback?redirect=<原目标路由>`
3. ihome 或统一登录平台认证完成后，回跳到当前门户 `open-login-callback?dw-open-token=...&redirect=...`
4. `OpenLoginCallback.vue` 在未登录白名单内运行：
   - 路由守卫优先放行回调页，不使用旧 Token 初始化权限；确认回调令牌存在后，清理旧 Token、当前租户及用户权限缓存，保留统一登录租户偏好
   - 若域名能映射租户，则直接设置 `tenant-id`
   - 否则调用 `/system/tenant/simple-list` 获取租户精简列表，并优先匹配本地记住的统一登录租户；若命中则直接设置 `tenant-id` 并继续登录
   - 若没有命中本地记住的租户，再通过 `el-select` 让用户选择租户；确认后同时写入 `tenant-id` 和统一登录租户偏好缓存
   - 然后调用 `/system/auth/social-login`，请求体为 `type=50`、`code=dw-open-token`、`state=open-login`
   - 社交登录设置 `isToken: false`，不携带旧 `Authorization` / `visit-tenant-id`；业务码 401 直接返回错误，不刷新或重发授权码。业务错误通过 `Error(msg)` 传递给回调页
5. `/system/auth/social-login` 返回当前系统自己的 `{ accessToken, refreshToken }` 后，前端仍使用 `authUtil.setToken()` 写入本地缓存
6. 跳转到原始 `redirect` 路径，由 `permission.ts` 正常完成用户信息加载和动态路由初始化

### 路由守卫细节 (`src/permission.ts`)
```
beforeEach:
  ├─ 统一登录回调? → next()，由回调页建立新会话
  ├─ 有 Token?
  │  ├─ 是 → 访问 /login? → 重定向到 /
  │  │   ├─ dictStore 未初始化? → 加载字典
  │  │   ├─ userStore 未初始化? → setUserInfoAction + generateRoutes
  │  │   └─ 一切就绪 → next()
  │  └─ 否 → 路径在白名单? → next() / 否则 → redirect to /login
```

## 关键文件

| 文件 | 职责 |
|------|------|
| `src/views/Login/Login.vue` | 登录表单页，支持密码/OAuth2/SSO |
| `src/views/Login/SocialLogin.vue` | 社交登录绑定/注册 |
| `src/views/Login/OpenLoginCallback.vue` | 统一登录平台回调页，负责租户选择和二次换 token |
| `src/views/Login/components/LoginForm.vue` | 密码登录表单 + ihome / 钉钉统一登录入口 |
| `src/permission.ts` | 路由守卫（认证 + 字典 + 用户 + 路由初始化） |
| `src/store/modules/user.ts` | userStore：用户信息/Token 管理 |
| `src/config/axios/service.ts` | 请求拦截器（注入 Token）、响应拦截器（401 刷新） |
| `src/utils/auth.ts` | Token 存取（localStorage） |

## 注意事项
- 缺少刷新令牌时直接返回认证错误，不进入“正在刷新”状态，避免后续 401 请求一直排队等待
- 自动刷新由受保护接口的业务码 401 或 HTTP 401 触发，不按固定半小时间隔轮询；登录及 `isToken: false` 请求不参与刷新和重试
- 并发 401 共用一次刷新；校验刷新响应成功且包含完整 token 后，通过 `setToken()` 同步更新 localStorage 和共享 cookie，再重试各请求。刷新失败不重放请求，每个请求最多重试一次
- 刷新请求有超时限制，失败标记只绑定本次 refreshToken，重新登录获得新 refreshToken 后可以正常刷新
- Wujie 基础 props 提供 `getAccessToken()` 和 `refreshAccessToken()`：子应用按请求读取当前 token，并与门户共用刷新 Promise、缓存写入和登录失效提示，避免启动时的 token 快照覆盖续期结果
- 宿主传递 `refreshAccessToken` 使用静态引用，不能通过动态导入请求层传递。请求层依赖路由，路由初始化又调用 `useI18n()`；动态导入会改变分包边界，在当前 top-level-await 构建中产生入口与 service chunk 的循环初始化，导致启动时报 `Kt is not a function`
- 密码登录的加载实例仅在创建后关闭，校验失败或登录失败时保留原始错误
- `isRelogin` 标志位用于防止多个认证失败请求重复弹出重新登录提示；并发刷新通过共享 Promise 合并
- SSO 模式下需要使用 `window.location.href` 跳转，不能用 router.push
- ihome / 钉钉统一登录开始前仍会清空本次登录使用的 `tenant-id`，但会保留单独的统一登录租户偏好缓存，用于回调页自动恢复上次选择
- 主动退出登录后，用户菜单会回到 `/login?redirect=/data/slice`；因为静态 `/index` 首页已删除，不能再继续复用旧的 `/index` 回跳
- 回调地址必须带上 `VITE_BASE_PATH`，例如部署在根路径时应为 `/open-login-callback`，否则统一登录平台回跳后会直接 404

## 2026-10-28 构建启动故障验证

- 修复前：本地打开压缩构建的 `/login`，复现 `service-CJZ-aYlm.js:13:84993` 的 `Kt is not a function`；该调用对应 `src/router/modules/remaining.ts` 顶层的 `useI18n()`，与生产报告的位置吻合。
- 修复后：重新执行生产环境构建，并通过本地预览在 Chrome 打开 `/login`，页面标题为“数据闭环 - 登录”，登录表单可见，浏览器 `pageerror` 为零；ESLint 与差异检查通过。
- 此记录是本地生产产物的启动检查，未验证线上部署、真实登录和 token 到期续期，不能替代云端验收。
