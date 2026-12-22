# 前端独立拆分与 Wujie 微前端集成指南

本文记录 LogSim 前端从后端仓库拆分为独立仓库、接入统一网关，并兼容 Wujie
微前端容器的改造过程。其他 React + Vite 项目可以按相同方式接入。

## 1. 改造目标

改造后的前端需要同时支持两种运行形态：

- 独立访问：显示项目自身的 Logo、侧边栏和完整页面布局。
- 微前端访问：由门户提供全局导航，子应用隐藏自身侧边栏，只渲染业务内容。

同时满足以下部署约束：

- 前端源码拥有独立 Git 仓库和提交历史。
- 开发、测试、生产环境通过各自的环境文件构建。
- 非本地环境通过统一网关访问后端。
- 刷新任意前端路由时，静态服务器能够回退到 `index.html`。

## 2. 从单体仓库拆出前端

假设原前端位于单体仓库的 `frontend/` 目录。推荐使用 `git-filter-repo` 保留相关历史，并把该目录提升为新仓库根目录：

```bash
git clone <source-repository-url> new-frontend
cd new-frontend
git filter-repo --path frontend/ --path-rename frontend/:
git remote remove origin
git remote add origin <frontend-repository-url>
git push -u origin <branch>
```

拆分后至少检查以下内容：

- 源码没有引用 `../backend`、根仓库脚本或根仓库文档。
- Docker、Nginx、环境文件和 README 已移动到前端仓库根目录。
- `node_modules/`、`dist/`、本地覆盖环境文件没有被 Git 跟踪。
- 新仓库不再保留原后端仓库的 `origin`。

本项目保留了原 `frontend/` 的相关提交历史，独立仓库根目录即为 Vite 项目根目录。

## 3. 多环境配置

环境文件建议与 `pipline-frontend` 保持相同分层：

| 文件 | 用途 | 是否提交 |
| --- | --- | --- |
| `.env` | 所有环境的公共默认值 | 是 |
| `.env.local` | 团队约定的本地开发默认值 | 是 |
| `.env.dev` | 开发环境构建 | 是 |
| `.env.test` | 测试环境构建 | 是 |
| `.env.prod` | 生产环境构建 | 是 |
| `.env.*.local` | 个人私有覆盖和密钥 | 否 |

示例：

```dotenv
# .env.local
VITE_API_BASE_URL=/api
VITE_PROXY_TARGET=http://127.0.0.1:7100
VITE_BASE_PATH=/
```

```dotenv
# .env.test
VITE_API_BASE_URL=https://adc-gw-test.deepway-inc.com/<service-prefix>/api
VITE_BASE_PATH=/
```

```dotenv
# .env.prod
VITE_API_BASE_URL=https://adc-gw.deepway-inc.com/<service-prefix>/api
VITE_BASE_PATH=/
```

`VITE_*` 变量会在构建时写入静态产物，不是容器启动时动态读取。修改接口地址后必须重新构建。

对应的 npm scripts：

```json
{
  "scripts": {
    "dev": "vite --mode env.local",
    "build:dev": "tsc -b && vite build --mode dev",
    "build:test": "tsc -b && vite build --mode test",
    "build:prod": "tsc -b && vite build --mode prod"
  }
}
```

Vite 只在接口地址为相对路径时启用本地代理：

```ts
const env = loadEnv(mode, process.cwd());
const apiBaseUrl = env.VITE_API_BASE_URL || '/api';
const proxyTarget = env.VITE_PROXY_TARGET;

server: {
  proxy: proxyTarget && apiBaseUrl.startsWith('/')
    ? {
        [apiBaseUrl]: {
          target: proxyTarget,
          changeOrigin: true,
        },
      }
    : undefined,
}
```

## 4. 统一管理 API 地址

Axios 请求、文件下载和预览链接必须使用同一 API 根地址。只修改 Axios 的
`baseURL`，但继续硬编码 `/api/...` 下载链接，会导致网关环境下部分功能仍然请求前端域名。

```ts
export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';

export function buildApiUrl(path: string) {
  const base = API_BASE_URL.replace(/\/+$/, '');
  const suffix = path.startsWith('/') ? path : `/${path}`;
  return `${base}${suffix}`;
}

export const http = axios.create({
  baseURL: API_BASE_URL,
});
```

下载地址同样通过该函数生成：

```ts
export function buildArtifactDownloadUrl(uri: string) {
  const params = new URLSearchParams({ uri });
  return buildApiUrl(`/artifacts/download?${params.toString()}`);
}
```

## 5. 检测 Wujie 运行环境

子应用同时检测 Wujie 标准标记和宿主显式传入的 `embedded` 属性：

```tsx
const runtime = globalThis as typeof globalThis & {
  __POWERED_BY_WUJIE__?: boolean;
  $wujie?: { props?: { embedded?: boolean } };
};

const embedded = Boolean(
  runtime.__POWERED_BY_WUJIE__ || runtime.$wujie?.props?.embedded,
);
```

保留 `__POWERED_BY_WUJIE__` 可以覆盖标准 Wujie 加载方式；`embedded` 属性则允许宿主明确控制布局，也便于其他容器复用。

## 6. 隐藏子应用侧边栏

不要只用 CSS 强制隐藏侧边栏。直接不渲染侧边栏可以避免菜单事件、焦点和滚动区域继续存在：

```tsx
return (
  <div className={embedded ? 'app-shell app-shell-embedded' : 'app-shell'}>
    {!embedded && (
      <aside className="app-sidebar">
        {/* Logo 和菜单 */}
      </aside>
    )}

    <main className={embedded ? 'app-content app-content-embedded' : 'app-content'}>
      <Outlet />
    </main>
  </div>
);
```

页面挂载时给 `body` 添加状态类，卸载时必须清理：

```tsx
useEffect(() => {
  document.body.classList.toggle('embedded-app', embedded);

  return () => {
    document.body.classList.remove('embedded-app');
  };
}, [embedded]);
```

配套样式：

```css
body.embedded-app {
  min-width: 0;
  background: transparent;
}

.app-shell-embedded {
  min-height: 100%;
  background: transparent;
}

.app-content-embedded {
  min-height: 100vh;
  padding: 16px;
}
```

解除 `body` 的固定最小宽度很重要，否则侧边栏虽然消失，微前端 iframe 或 shadow DOM 内仍可能出现横向滚动条。

## 7. 宿主与子应用约定

宿主加载子应用时建议传入以下属性：

```ts
{
  embedded: true,
  token: '<access-token>'
}
```

约定如下：

- `embedded`：通知子应用使用嵌入式布局。
- `token`：可选；子应用优先从 `$wujie.props.token` 获取登录令牌。
- 子应用入口使用完整独立域名，不依赖宿主提供静态资源目录。
- 子应用构建路径使用 `VITE_BASE_PATH=/`，静态资源从自身域名根路径加载。

如果需要同步路由，宿主还应明确“宿主菜单路径”和“子应用内部路径”的映射，避免把宿主前缀直接交给子应用的 `BrowserRouter`。

## 8. Nginx 与跨域

所有部署都需要 SPA 路由回退：

```nginx
location / {
  try_files $uri $uri/ /index.html;
}
```

如果宿主和子应用使用不同域名，Wujie 会跨域获取入口 HTML、JavaScript 和 CSS。静态资源服务需要返回 CORS 响应头：

```nginx
add_header Access-Control-Allow-Origin * always;
add_header Cross-Origin-Resource-Policy "cross-origin" always;
```

入口 HTML 不应长期缓存，带内容哈希的 `assets/` 可以长期缓存：

```nginx
location = /index.html {
  add_header Cache-Control "private, no-store, no-cache, must-revalidate";
}

location /assets/ {
  expires 1y;
  add_header Cache-Control "public, immutable";
  try_files $uri =404;
}
```

注意：Nginx 子级 `location` 中出现新的 `add_header` 时，不会自动继承父级的全部响应头。跨域部署时要确认 HTML、JS、CSS 的实际响应都带有 CORS 头。API 跨域由统一网关和后端单独配置。

## 9. 验证清单

### 独立运行

- 直接打开子应用域名，Logo 和侧边栏正常显示。
- 刷新二级、三级路由不会返回 Nginx 404。
- 本地 `/api` 请求正确代理到本地后端。

### Wujie 运行

- `__POWERED_BY_WUJIE__ = true` 时不渲染侧边栏。
- `$wujie.props.embedded = true` 时不渲染侧边栏。
- 内容区占满宿主提供的宽度，没有横向滚动条。
- 宿主切换菜单或刷新页面后，子应用路由仍可恢复。
- 入口 HTML、JS 和 CSS 的跨域请求没有 CORS 错误。

### 构建与接口

- `npm run build:dev`、`build:test`、`build:prod` 均通过。
- 检查构建产物，确认包含当前环境的统一网关地址。
- 上传、下载、预览等非 Axios 链接也使用统一 API 根地址。
- `index.html` 不缓存，哈希静态资源可以长期缓存。

## 10. 本项目对应改造

本项目的关键实现位置：

- `src/layout/MainLayout.tsx`：检测 Wujie 并切换布局。
- `src/styles/global.css`：嵌入模式宽度、背景和内容间距。
- `src/api/http.ts`：统一 API 根地址及 URL 构建。
- `.env.dev`、`.env.test`、`.env.prod`：ADC 统一网关配置。
- `vite.config.ts`：多环境加载和本地代理。
- `nginx.conf`：静态站点、缓存和 SPA 回退。

相关提交：

- `8449c3b5`：拆分 LogSim 前端独立仓库。
- `15295ed2`：切换 ADC 统一网关。
- `71fddab4`：适配 Wujie 嵌入式布局。
