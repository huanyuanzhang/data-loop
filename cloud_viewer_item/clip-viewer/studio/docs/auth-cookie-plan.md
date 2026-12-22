# 方案 D 详细设计：独立态鉴权 —— Cookie 直读 + 静默刷新

> 状态：**待评审**（评审通过前不实施任何代码修改）
> 范围：仅修改 x 项目（`cloud_viewer/` 前端），主应用（adc-portal-admin）**零改动**

## 一、背景与根因

- x 项目以 wujie 子应用嵌入主应用时，鉴权来自主应用下发的 props（`token` / `getAccessToken`），
  `main.tsx` 的 fetch patch 仅在 `isInWujie()` 时注入 `Authorization` 头 —— 见 `src/main.tsx` L26-42。
- 用户从主应用**跳转**（新标签页独立打开）时，`__POWERED_BY_WUJIE__` 不存在，
  fetch patch 不执行，`/admin-api` 请求无 Authorization 头 → 网关返回无权限。

## 二、方案依据（主应用既有机制，已逐一核验源码）

1. 主应用登录时 `setToken()` 会把凭证写入 **`.deepway-inc.com` 父域 Cookie**
   （adc-portal-admin `src/utils/auth.ts` L22-28、L40-60）：
   - `ACCESS_TOKEN`、`REFRESH_TOKEN`：`domain=.deepway-inc.com; path=/; secure; SameSite=Lax`，7 天
   - `TENANT_ID`、`VISIT_TENANT_ID`：同属性（L134-137、L152-158）
   - 非 HttpOnly，JS 可读；源码注释明确："供可视化等同域子应用读取"
2. 主应用自己已在读共享 Cookie（`src/config/axios/service.ts` L239 `document.cookie.match(TENANT_ID)`）。
3. x 项目各环境域名与主应用同父域（主应用 `.env.test` / `.env.prod` 已核实）：
   - 测试：`adc-clip-viewer-test.deepway-inc.com` ↔ `adc-portal-test.deepway-inc.com`
   - 生产：`adc-clip-viewer.deepway-inc.com` ↔ `adc-portal.deepway-inc.com`
   → x 项目页面内 `document.cookie` 可直接读到上述凭证。
4. token 刷新接口为主应用网关既有接口（主应用 `service.ts` L252-293）：
   `POST {VITE_API_BASE}/system/auth/refresh-token?refreshToken=<值>`，
   响应 `CommonResult<{accessToken, refreshToken}>`（code=0/200 成功）。
   x 项目已有 `VITE_API_BASE`（test/prod 各指向对应网关），**无需新增任何地址配置**。

## 三、运行时序

### 场景 1：用户已登录主应用，跳转进入（核心场景）

```
新标签页打开 x 项目（独立态）
  → 启动：读 Cookie ACCESS_TOKEN
  → fetch patch 为 /admin-api 注入 Authorization: Bearer <token>
  → 接口 200，页面正常（体验与嵌入态一致，无跳转、无闪烁）
```

### 场景 2：accessToken 服务端过期（Cookie 存活 ≠ token 有效）

```
/admin-api 请求失败，两种形态均捕获：
  (a) HTTP 401（网关直接返回）
  (b) HTTP 200 且 body.code === 401（业务层返回）
  → 读 Cookie REFRESH_TOKEN
  → POST /system/auth/refresh-token?refreshToken=<值>（并发单例，只刷一次）
  → 成功：
      1) 用新 accessToken 重发失败请求（每个请求至多重试一次）
      2) 回写 .deepway-inc.com Cookie（ACCESS_TOKEN/REFRESH_TOKEN，
         属性与主应用 setSharedCookie 完全一致，保持两端凭证一致）
  → 失败（无效/过期刷新令牌、会话已撤销）：进入场景 3
```

### 场景 3：无凭证 / 刷新失败（用户未登录或会话终结）

```
页面进入"未登录"占位态：
  - 提示文案 + 指向主应用首页的链接（VITE_PORTAL_URL）
  - 不再发起业务请求（避免满屏 401）
  - 用户前往主应用登录后，重新进入本页面即可
```

## 四、x 项目文件级改动清单

### 4.1 新增 `src/micro/portalCookie.ts`

与 `micro/wujie.ts` 同目录同风格，收敛全部主应用凭证交互：

```
getAccessTokenFromCookie(): string      // 解析 ACCESS_TOKEN，decodeURIComponent 还原
getRefreshTokenFromCookie(): string     // 解析 REFRESH_TOKEN
refreshSession(): Promise<string>       // 调 /system/auth/refresh-token；
                                        //   模块级单例 Promise 防并发重复刷新；
                                        //   记录最近失败的 refreshToken，同一刷新令牌不重复尝试
writeSessionCookies(at, rt): void       // 回写父域 Cookie（同主应用属性）
clearSessionCookies(): void             // 会话终结时清除两个 token Cookie
subscribeAuthState(cb): unsubscribe     // 订阅"会话失效"事件，供 UI 兜底
notifyUnauthorized(reason): void        // 广播会话失效
```

要点：
- **不新增自有存储键**（无 localStorage/sessionStorage 写入）→ 多微应用共用父域凭证天然无键名冲突，
  无需 `clip_studio` 前缀。
- Cookie 读写属性与主应用 `getCookieAttributes` / `setSharedCookie` 逐字段对齐
  （本地开发时 domain 不带 `.deepway-inc.com`，与主应用同样处理）。
- 刷新请求用原生 `fetch` 直发 `VITE_API_BASE`，绕过 patch（避免被 patch 的 401 逻辑递归捕获）。

### 4.2 修改 `src/main.tsx`（fetch patch 扩展）

现状（L26-42）：仅 `isInWujie()` 时 patch，仅注入头，不处理响应。

改为（对嵌入态行为保持不变）：

```
patch 对所有运行模式生效：
  1) 请求侧：/admin-api 请求若无 Authorization →
       嵌入态：getHostToken()（原逻辑）
       独立态：getAccessTokenFromCookie()
  2) 响应侧（仅独立态）：
       HTTP 401 或（content-type 为 json 且 body.code === 401）→
       refreshSession() → 成功则重放请求（限一次）；失败 → notifyUnauthorized()
     嵌入态响应侧不动（刷新由宿主 props.refreshAccessToken 负责）。
```

细节：
- 检测 `body.code` 时用 `resp.clone().json()`，不破坏原响应流。
- 重放请求需重建 `init`（GET/HEAD 无 body；其余复用原 body）。
- 刷新成功后的并发重试：等待中的请求全部用新 token 重放。

### 4.3 修改 `src/App.tsx`（未登录兜底）

```
独立态 && 无任何凭证（启动时）→ 直接渲染未登录占位页，不挂载 ViewerPage
订阅 authState → 会话失效时切换为占位页
嵌入态：完全不参与，行为不变
```

占位页为内联轻量组件（无路由）：文案 + `<a href={VITE_PORTAL_URL}>`。

### 4.4 环境变量（3 个文件各加一行）

| 文件 | 新增 |
|---|---|
| `.env`（本地） | `VITE_PORTAL_URL=`（留空：本地独立态不兜底跳转，仅提示） |
| `.env.test` | `VITE_PORTAL_URL=https://adc-portal-test.deepway-inc.com` |
| `.env.prod` | `VITE_PORTAL_URL=https://adc-portal.deepway-inc.com` |

（仅用于未登录占位页链接；`VITE_API_BASE` 已覆盖刷新接口，无其他新增配置。）

## 五、边界情况汇总

| 场景 | 行为 |
|---|---|
| 嵌入态（wujie） | 完全不变：宿主 token + 宿主刷新，响应侧新逻辑不生效 |
| 独立态已登录 | 读 Cookie 注入，无感知 |
| 独立态 token 过期 | 静默刷新 + 自动重试，用户无感 |
| 独立态从未登录 | 占位页 + 主应用链接，不发业务请求 |
| 刷新失败（会话撤销） | 清 token Cookie + 占位页 |
| 并发 401 | 单例刷新，等待者共用结果 |
| 新 token 仍 401 | 每请求至多重试一次，随后判定会话失效 |
| 本地开发（localhost） | 读不到父域 Cookie → 独立态维持现状（无鉴权），嵌入态不变 |

## 六、已知限制（如实说明）

1. **本地开发独立态无法鉴权**：`localhost` 不在 `.deepway-inc.com` 下，读不到父域 Cookie。
   本地验证独立态鉴权需部署到测试环境域名。
2. **未登录用户不会被自动带到登录页**：只展示占位页 + 链接。如需"自动跳登录并回跳"，
   需主应用改造 `/login` 支持外部绝对地址回跳 —— 属二期增强，不阻塞本方案。
3. **安全基线不变**：Cookie 为 `SameSite=Lax` 非 HttpOnly 是主应用既有设计
   （可视化子应用同模式运行中），本方案不新增凭证暴露面；凭证不经 URL、不留自有存储。
4. **刷新接口跨源调用**：独立态页面直接 `fetch` 网关 `VITE_API_BASE`（如
   `https://adc-gw-test.deepway-inc.com`），与现有生产调用路径一致，网关已对本站开放。

## 七、验证计划

1. `npm run build:test` 部署测试环境（或本地以测试网关验证嵌入态回归）。
2. 嵌入态回归：主应用内嵌打开 → 与现行为一致。
3. 独立态首进：登录主应用后，同浏览器无痕以外窗口直接打开
   `https://adc-clip-viewer-test.deepway-inc.com/?src=...` → 接口 200，无跳转闪烁。
4. 过期刷新：等待 accessToken 服务端过期（或后端临时缩短有效期）→ 静默刷新成功，请求自动重试。
5. 未登录：无痕窗口直接打开 → 占位页 + 链接；登录主应用后回来刷新 → 正常。
6. 并发：首屏多接口同时 401 → 只发生一次刷新请求。

## 八、改动影响面小结

- 新增：`src/micro/portalCookie.ts`
- 修改：`src/main.tsx`（fetch patch）、`src/App.tsx`（兜底占位）、
  `.env` / `.env.test` / `.env.prod`（各 +1 行 `VITE_PORTAL_URL`）
- 主应用：零改动。其他微应用接入方式 = 复制 `portalCookie.ts` + 同款 fetch 注入。
