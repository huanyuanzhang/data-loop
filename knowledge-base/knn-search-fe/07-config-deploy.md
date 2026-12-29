# 07 — 配置与部署（knn-search-fe）

> 路径约定见 [AGENT.md](AGENT.md)。行号为勘探快照。敏感值一律占位符（本仓快照中未发现真实密钥）。

## 1. Vite 配置（`vite.config.ts`，30 行）

`defineConfig` 从 **`vitest/config`** 导入（构建与测试配置合一）；`loadEnv(mode, process.cwd(), '')` 读取全部前缀环境变量。

| 配置项 | 值 | 说明 |
|---|---|---|
| `base` | `env.VITE_APP_BASE \|\| '/'`（L10） | 嵌入门户的静态资源基础路径（候选 A 路径式 / 候选 B 网关地址，由 env 定档不写死） |
| `plugins` | `[react()]`（L11） | @vitejs/plugin-react |
| `server.host` | `'0.0.0.0'`（L13） | 局域网可访问 |
| `server.port` | `5290`（L14） | 开发端口 |
| `server.proxy['/api']` | `target: env.VITE_DEV_PROXY_TARGET \|\| 'http://127.0.0.1:18090'`，changeOrigin:true，secure:false（L15-21） | 本地联调免跨域 |
| `test` | environment:'jsdom'，globals:true，setupFiles:'./src/test/setup.ts'，css:true（L23-28） | Vitest 配置 |

## 2. 环境变量清单（代码实际读取 + README）

| 变量 | 读取点 | 作用 | 缺省行为 |
|---|---|---|---|
| `VITE_APP_BASE` | `vite.config.ts` L10 | 构建期 base / 部署前缀 | `'/'` |
| `VITE_DEV_PROXY_TARGET` | `vite.config.ts` L17 | 开发代理后端地址 | `http://127.0.0.1:18090` |
| `VITE_API_BASE_URL` | `S/runtime.ts` L51 | 独立态接口基址 | `'/api'` |
| `VITE_EMBED_API_BASE` | `S/runtime.ts` L40-49 | **嵌入态接口绝对基址（须含 `/api` 段）** | 回落 wujie origin+/api 并 console.error（大概率 404） |
| `VITE_EMBED_BASENAME` | `S/runtime.ts` L60-61 | 嵌入态路由 basename 纠偏 | 按 iframe pathname 剥 innerPath 自适应 |
| `import.meta.env.BASE_URL` | `C/BrandLogo.tsx` L3 | logo 路径感知 base | Vite 内置 |

- 全部为**构建期注入**（Vite 静态替换），DO 前端构建机流水线负责注入；运行期不可改。
- `README.md` L32 提及 `.env.example`，当前快照**不存在**；本地开发可不建 env 文件（全有缺省值）。
- 示例（占位符）：`VITE_EMBED_API_BASE=https://<网关域名>/api`、`VITE_APP_BASE=/<部署前缀>/`。

## 3. TypeScript 配置

- `tsconfig.json`：project references → `tsconfig.app.json`（src）+ `tsconfig.node.json`（vite.config.ts）。
- `tsconfig.app.json`：target ES2022、strict、jsx react-jsx、moduleResolution Bundler、noEmit、types `[vite/client, vitest/globals, @testing-library/jest-dom]`。
- `tsconfig.node.json`：ES2023 lib、allowImportingTsExtensions、strict。
- `npm run build` = `tsc -b && vite build`：**类型检查不过则构建失败**。

## 4. nginx 生产托管（`nginx.conf`，64 行）

注释声明：被主 nginx.conf 的 `http {}` include（nginx:static-v3 镜像）；部署布局 dist → `/data/web/`；参照 adc-portal-admin/nginx.conf 公司先例。

| 块 | 行 | 要点 |
|---|---|---|
| CORS map | L7-12 | `$micro_frontend_allow_origin`：放行 `localhost(:port)`、`127.0.0.1(:port)`、`*.deepway-inc.com(:port)`（含裸域）；其余空串（nginx 自动跳过该头） |
| server | L14-16 | listen 80（backlog/reuseport/fastopen 等调优）、default_server |
| root/index | L18-19 | `/data/web`，index.html |
| gzip | L21-29 | 1k 起、comp_level 5、常见文本/JS/JSON 类型 |
| `location /` | L31-38 | html 文件 `Cache-Control: private,no-store,no-cache,must-revalidate,proxy-revalidate`（入口永不缓存）；**`try_files $uri $uri/ /index.html`** React Router history 兜底 |
| `location ~* \.(js\|mjs)$` | L40-46 | wujie 跨域脚本三头：`Cross-Origin-Resource-Policy: cross-origin` + `Access-Control-Allow-Origin: $map` + `Vary: Origin`（always）；try_files =404 |
| 50x | L48-51 | error_page → /usr/share/nginx/html/50x.html |
| robots.txt | L53-57 | allow all、关日志 |
| 点文件 | L59-63 | `location ~ /\.` deny all |

**注意**：本 conf 只做静态托管，**不含 `/api` 反向代理**——生产接口转发由部署侧网关/门户承担（独立态配 `VITE_API_BASE_URL` 绝对地址，嵌入态配 `VITE_EMBED_API_BASE`）。静态资源（js/css/图）无显式长缓存头，依赖 Vite 内容哈希文件名 + 入口 no-store 组合。

## 5. 构建与部署链路（DO）

```mermaid
graph LR
    GIT[仓库 knn-search-fe] --> DO[DO 前端构建机<br/>nvm Node>=20.19 + nexus registry]
    DO -->|npm install / npm run build<br/>注入 VITE_APP_BASE / VITE_EMBED_API_BASE / VITE_EMBED_BASENAME| DIST[dist/]
    DIST --> IMG[nginx:static-v3 镜像<br/>dist → /data/web<br/>include nginx.conf]
    IMG --> RUN[独立访问 或 wujie 门户嵌入]
    BE[后端 knn-search 独立 DO 应用<br/>Spring Boot :18090] -.->|/api 网关转发| RUN
```

- 拆分背景（`README.md` L5）：公司 DO 的 Java 构建机没有 Node 且不给装 → 前端独立 DO 应用，前后端各自构建部署。
- `README.md` L10 提及 `.APP_META/build.sh` 与 `my-docs/01-前后端拆分与DO部署.md`（个人台账不入库），当前快照均不存在；部署细节以 README + nginx.conf 为准。
- 嵌入态部署前缀两候选（README L38）：A 路径式 / B 网关完整地址，**由 VITE_APP_BASE 定档**，代码不写死；basename 自适应逻辑见 `S/runtime.ts` resolveBasename。

## 6. 多环境形态

| 形态 | 接口基址 | 路由 basename | 鉴权 | 侧栏 |
|---|---|---|---|---|
| 本地开发（npm run dev） | `/api` → Vite 代理 18090 | `''` | 无 | 显示 |
| 生产独立部署 | `VITE_API_BASE_URL` 或 `/api`（需网关） | `''` | 无（后端本地直连语义） | 显示 |
| 生产 wujie 嵌入 | `VITE_EMBED_API_BASE`（构建期注入） | 自适应剥 innerPath / `VITE_EMBED_BASENAME` | Bearer + 401 单飞刷新 | 隐藏 |

无 `.env.development/.env.production` 文件、无 mode 分支逻辑——环境差异全部经环境变量与运行时 wujie 判定收敛。

## 7. 安全注意

- 仓库快照无真实密钥；配置页表单 placeholder 均为示例文案。密钥（数据源 password / 模型 apiKey / 存储 secretKey）由后端加密落库、不回传（见 03 文档 §3）。
- nginx CORS 白名单含 `localhost`/`127.0.0.1` 任意端口——为本地联调 wujie 嵌入保留，生产如需收紧可删 map 前两行（`nginx.conf` L9-10）。
- 点文件 deny all 已配置；html no-store 防入口缓存投毒。