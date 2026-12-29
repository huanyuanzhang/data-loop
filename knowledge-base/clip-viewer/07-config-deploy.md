# 07 — 配置与部署（clip-viewer / cloud_viewer）

> 路径约定见 [AGENT.md](AGENT.md)。敏感值一律占位符（`<APP_KEY>`/`<APP_SECRET>`/`<BOS_AK>`/`<BOS_SK>`/`<ADMIN_TOKEN>`）；仓库实际文件中存在硬编码凭证，见 §2 安全提示。

## 1. 构建配置（`F/vite.config.ts`）

- 插件：`react()`（@vitejs/plugin-react 6，Oxc）+ `babel({ presets: [reactCompilerPreset()] })`（@rolldown/plugin-babel，**React Compiler 已启用**）+ `tailwindcss()`（@tailwindcss/vite 4）。
- alias：`@` → `./src`（vitest.config.ts 复用同款）。
- dev server：host:true、**port 5182**、cors:true（wujie 宿主跨域拉入口页与静态资源）。
- proxy：`/admin-api` → `https://adc-gw-test.deepway-inc.com`（changeOrigin、secure:false）。注释明确：本地 Java 后端校验宿主 token 会因缺 adc-portal 实例 500，故统一走测试网关；**本地目录数据源（/data2/...）测试网关不可见，仅 bos:/ 可用**。曾有 `/admin-api/data/viz → localhost:8080` 本地代理（calibOverride 仅本地后端支持），现已注释保留。
- TypeScript：`F/tsconfig.json` 项目引用（tsconfig.app.json / tsconfig.node.json）；build 先 `tsc -b`。
- 测试：`F/vitest.config.ts` environment=node，include `src/**/*.test.ts`（**仅纯逻辑单测**：store slice/bosGate/GT 几何/插件/externalGt 等 17 个；three/WebGL/DOM 渲染层走手动验收，不引 jsdom）。
- lint：`F/eslint.config.js`（eslint 10 + typescript-eslint 8 + react-hooks 7（含 refs 规则）+ react-refresh）。

## 2. 多环境变量（4 套 mode）

| 变量 | `.env`（dev 默认） | `.env.test` | `.env.prod` | `.env.prod_s` |
|---|---|---|---|---|
| VITE_API_BASE | （空，走 vite 代理） | https://adc-gw-test.deepway-inc.com | https://adc-gw.deepway-inc.com | https://adc-gw-s.deepway-inc.com |
| VITE_BOS_DIRECT_MEMBERS | true | true | true | true |
| VITE_BOS_DIRECT_TOPICS | true | true | true | true |
| VITE_OPEN_API_BASE | https://adc-open-test.deepway.com | 同左 | https://adc-open.deepway.com | https://adc-open-s.deepway-inc.com |
| VITE_OPEN_APP_KEY / SECRET | `<APP_KEY>` / `<APP_SECRET>`（测试凭证） | 同左 | `<APP_KEY_PROD>` / `<APP_SECRET_PROD>` | 沿用 prod |
| VITE_PORTAL_URL | （空=本地关闭独立态门禁） | https://adc-portal-test.deepway-inc.com | https://adc-portal.deepway-inc.com | https://adc-portal-s.deepway-inc.com |

- 构建命令：`build`（默认）/ `build:test` / `build:prod` / `build:prod_s`（`F/package.json` scripts）。
- 开关语义：VITE_BOS_DIRECT_MEMBERS/TOPICS 独立可单独回滚（'true' 且 bos:/ 源才直连；本地源自动走代理降级）。VITE_PORTAL_URL 非空才启用独立态鉴权门禁（STANDALONE_AUTH_REQUIRED，`S/App.tsx` L134）。
- **⚠️ 安全提示**：`.env*` 四个文件均**明文硬编码开放平台 appKey/appSecret**（Vite env 会打进前端 bundle，本质公开）；`F/README.md` 尾部还残留一组测试 appKey/appSecret 注释；Node 后端 ADMIN_API_TOKEN 走环境变量。知识库一律以占位符指代，建议凭证收敛到服务端签名或按公开凭证管理。

## 3. 前端镜像与 nginx

### Dockerfile（`F/Dockerfile`，两阶段）

```
FROM node:20-slim AS build   # npm ci → ARG BUILD_MODE=prod → npx vite build --mode ${BUILD_MODE}
FROM nginx:alpine            # COPY nginx.conf → /etc/nginx/conf.d/default.conf
                             # COPY dist → /usr/share/nginx/html；EXPOSE 80
```

**⚠️ 注意不一致**：`F/nginx.conf` 的 `root /data/web;`（注释「Expected deploy layout: dist -> /data/web/」），而 Dockerfile 把 dist 拷到 `/usr/share/nginx/html`。按现文件直接构建运行，nginx 将在 /data/web 找不到产物——实际部署应有卷挂载/平台覆盖（公司 CI 走 .APP_META 构建产物另行发布），改动时需对齐两者。

### nginx.conf 要点（`F/nginx.conf`）

- **wujie 跨域**：全资源 `Access-Control-Allow-Origin *` + `Cross-Origin-Resource-Policy cross-origin`（宿主跨域 fetch 入口 HTML，bundle 的 script/link 带 crossorigin=anonymous）；OPTIONS 预检 204（Allow-Methods GET/POST/OPTIONS/HEAD，Allow-Headers 含 Authorization，Max-Age 1728000）。子 location 自带 add_header 会覆盖 server 级，均已显式补 CORS。
- SPA fallback：`try_files $uri $uri/ /index.html`（HashRouter 下实际只有入口路径）。
- 缓存策略：hash 静态资源长缓存；**入口 HTML no-store**（防版本陈旧）；静态扩展名白名单 location（html|js|mjs|css|…|wasm|json|map）。
- gzip on（comp_level 5，常见文本类型）；`/admin-api/` 反代块**已注释**（生产 API 走 VITE_API_BASE 绝对域名，不经本 nginx）；隐藏文件 deny；50x 错误页。

### 公司 CI（`.APP_META/build.sh`）

nvm use v22.22 → corepack enable → pnpm install（registry `http://nexus.deepway-inc.com/repository/npm-group/`）→ `cd studio/cloud_viewer && pnpm install` → **`pnpm run build:prod_s`**。`.APP_META/build-0.sh` 为平台默认脚本（检测自定义 build.sh 优先执行）。即公司发布默认 prod_s 环境（adc-gw-s 网关）。

## 4. docker-compose（`studio/docker-compose.yml`，本地/私有化编排）

| 服务 | 构建 | 端口 | 关键环境/卷 |
|---|---|---|---|
| frontend | ./cloud_viewer | 80:80 | depends_on backend |
| backend | ./cloud_viewer_backend | （未映射宿主端口，内部 3210） | NODE_ENV=production、PORT=3210、BOS_AK=`<BOS_AK>`、BOS_SK=`<BOS_SK>`、BOS_ENDPOINT=bj.bcebos.com、DOWNLOAD_DIR=/data/downloads、DATA_DIR=/data/point_cloud、CORS_ORIGIN=http://localhost；卷 `/data2/yyl_data/test` 容器内外同路径（本地数据盘直输） |

backend Dockerfile（`studio/cloud_viewer_backend/Dockerfile`）：node:20-slim 两阶段（tsc build → npm ci --omit=dev + dist），EXPOSE 3210，CMD node dist/server.js。

## 5. 遗留 Node 后端配置（`B/config/index.ts`，zod 启动校验失败即退出）

| env | 默认 | 说明 |
|---|---|---|
| PORT | 3210 | |
| BOS_AK / BOS_SK | 可选（`<BOS_AK>`/`<BOS_SK>`） | 未配置服务可启动，BOS 接口报 BosNotConfiguredError（app.ts Proxy 占位） |
| BOS_ENDPOINT | bj.bcebos.com | |
| DOWNLOAD_DIR / DATA_DIR | downloads / ../point_cloud | 下载任务产物 / 本地数据集根 |
| CORS_ORIGIN | http://localhost:5175 | 逗号分隔多来源 |
| DOWNLOAD_CONCURRENCY / BOS_MAX_KEYS | 8 / 1000 | |
| TASK_TTL_MS / TASK_CLEANUP_INTERVAL_MS | 1h / 5min | 内存任务保留 |
| BODY_LIMIT | 1mb | |
| ADMIN_API_BASE | https://adc-gw-test.deepway-inc.com | 标签树代理目标 |
| ADMIN_API_TOKEN | 可选（`<ADMIN_TOKEN>`） | Bearer；未配置标签接口 503 |
| ADMIN_TENANT_ID | 1 | tenant-id / visit-tenant-id 头 |

中间件链（`B/app.ts`）：cors → express.json(limit) → requestId → /api 路由 → /api/files 静态（pcd/json Content-Type 特判）→ notFound → errorHandler；/api/health 在路由前（nginx 单独放行）。日志 pino（`B/utils/logger.ts`）。

## 6. 部署形态与运行态关系

| 形态 | 入口 | 鉴权 | API 走向 |
|---|---|---|---|
| wujie 嵌入（生产主形态） | adc-portal-admin 加载子应用入口（nginx CORS 放行） | 宿主 props token/tenantId；刷新归宿主 | VITE_API_BASE 绝对网关域名 |
| 独立运行（测试/生产子域） | https://<子域>.deepway-inc.com | 父域 Cookie（主应用登录写入）+ 401 静默刷新 + 未登录兜底页（VITE_PORTAL_URL） | 同上 |
| 本地开发 | localhost:5182 | 门禁关闭（VITE_PORTAL_URL 空）；接口鉴权由调用方自理 | vite 代理 → 测试网关（仅 bos:/ 数据源可用） |
| 本地数据盘（遗留） | docker-compose + Node 后端 | 无 | 早期 /api/v2（当前前端已不调用） |

**部署域名约束**：独立态 Cookie 读取要求部署在 `.deepway-inc.com` 子域（portalCookie COOKIE_DOMAIN）；BOS 直连要求桶 CORS 允许部署来源（GET/Range/PUT；DELETE 不放行 → archive/sync 后端代办）。
