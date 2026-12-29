# 07 — 配置与部署（logsim-platform-frontend）

> 路径约定见 [AGENT.md](AGENT.md)。

## 1. vite.config.ts（函数式配置）

`vite.config.ts` 导出 `({mode}) => UserConfig`，`loadEnv(mode, process.cwd())` 读取环境：

| 配置 | 取值 | 说明 |
|---|---|---|
| base | `VITE_BASE_PATH` \|\| `/` | 路由 basename 同源（router.tsx 取 import.meta.env.BASE_URL） |
| plugins | `[react()]` | @vitejs/plugin-react |
| server.host | `0.0.0.0` | 局域网可访问 |
| server.port | `Number(VITE_PORT)` \|\| 5180 | strictPort: true（占用即失败） |
| server.open | `VITE_OPEN === 'true'` | 默认 false |
| server.proxy | 条件生成（见 06 文档 §5） | 仅相对 base + 有 target 时；无 rewrite |
| build.outDir | `VITE_OUT_DIR` \|\| `dist` | |
| build.sourcemap | `VITE_SOURCEMAP === 'true'` ? `'inline'` : false | 各环境均 false |

## 2. 多环境文件（构建时烘焙）

加载优先级（Vite 约定）：`.env.[mode].local` > `.env.[mode]` > `.env.local` > `.env`。本仓库 `.env.local` 是**团队约定提交**的本地默认值（docs §3），个人覆盖用 `.env.*.local`（gitignore）。

| 文件 | 关键值 | 用途 |
|---|---|---|
| `.env` | VITE_APP_TITLE=LogSim Platform；VITE_PORT=5180；VITE_API_BASE_URL=/logsim；VITE_PROXY_TARGET=http://127.0.0.1:7100；VITE_ADC_API_BASE_URL=/admin-api；VITE_ADC_PROXY_TARGET=测试网关；VITE_BASE_PATH=/；VITE_OUT_DIR=dist；VITE_SOURCEMAP=false；VITE_PIPELINE_UI_BASE_URL / VITE_PIPELINE_DESIGNER_PATH=/designer / VITE_SIM_VIZ_PIPELINE_ID（viz-convert-result 流水线 id） | 公共默认 |
| `.env.local` | NODE_ENV=development；VITE_DEV=true；其余同 .env | `npm run dev`（--mode env.local） |
| `.env.dev` | VITE_DEV=true；VITE_API_BASE_URL=`https://adc-gw-test.deepway-inc.com/logsim`；VITE_ADC_API_BASE_URL=`https://adc-gw-test.deepway-inc.com/admin-api` | build:dev（测试网关） |
| `.env.test` | VITE_DEV=false；同 dev 的测试网关绝对地址 | build:test / dev:test |
| `.env.prod` | VITE_DEV=false；VITE_API_BASE_URL=`https://adc-gw.deepway-inc.com/logsim`；VITE_ADC_API_BASE_URL=`https://adc-gw.deepway-inc.com/admin-api` | build:prod（生产网关） |

可选变量（`S/vite-env.d.ts` 声明，env 文件未全部给出）：

| 变量 | 消费点 | 缺省行为 |
|---|---|---|
| VITE_ADC_TENANT_ID | `A/adc/http.ts` resolveTenantId | 回落 localStorage `tenant-id`，再无则不发租户头 |
| VITE_PORTAL_BASE_URL | `U/portalLinks.ts` | 独立运行时无法跳主应用，页面提示「未配置主应用地址」 |
| VITE_PIPELINE_UI_BASE_URL / VITE_PIPELINE_DESIGNER_PATH | `U/pipelineLinks.ts` | 默认 https://adc-pipline-frontend.deepway-inc.com + /designer |
| VITE_SIM_VIZ_PIPELINE_ID | `U/pipelineLinks.ts` SIM_VIZ_PIPELINE_ID | 代码内置默认 UUID（viz-convert-result） |
| VITE_DEV | 构建标记 | — |

**注意**：
- `npm run dev` 的 mode 名为 `env.local`（非标准 `local`），实际生效的是 Vite 全模式加载的 `.env` + `.env.local`（README 环境表一致）。
- `VITE_*` 在 build 时写入静态产物，**不是容器启动时动态读取**；改 API 地址必须改 env 后重新构建（docs §3）。
- 仓库无 JDBC/密钥类敏感值；评测服务器 SSH 密码由后端恒掩码 `******`（`A/evalServer.ts` EvalServer.sshPassword 注释），前端不持有明文。

## 3. TypeScript 配置

- `tsconfig.json`：references 拆分 app + node。
- `tsconfig.app.json`：target ES2022、module ESNext、moduleResolution bundler、jsx react-jsx、**strict + noUnusedLocals + noUnusedParameters**、noEmit、include src。
- `tsconfig.node.json`：vite.config.ts 专用。
- 构建命令 `tsc -b && vite build`：类型错误即构建失败。

## 4. nginx.conf（独立部署）

部署布局：`dist/ → /data/web/`，nginx.conf 作 server 配置（与 pipline-frontend 一致，README）。

| location | 行为 |
|---|---|
| `/` | `try_files $uri $uri/ /index.html`（SPA 路由回退）；CORS `Access-Control-Allow-Origin *` + `Cross-Origin-Resource-Policy cross-origin`（Wujie 跨域取资源） |
| `/assets/` | expires 1y + `Cache-Control public, immutable`（内容哈希文件名）；同样 CORS 头；try_files =404 |
| `= /index.html` | `Cache-Control private, no-store, no-cache, must-revalidate`（入口不缓存）+ CORS 头 |
| `= /nginx-health` | 200 "ok"，access_log off |
| `~ /\.` | deny all（隐藏文件） |

全局：listen 80 default_server；charset utf-8；gzip on（min 1k，level 5，text/css/json/js/svg）。

**要点**（docs §8）：Nginx 子 location 出现新 add_header 时不继承父级全部响应头，故每个 location 都重复 CORS 头；**API 不在 Nginx 代理**——构建产物直连网关绝对地址，API 跨域由网关/后端配置。

## 5. 部署流程（README §独立部署）

```bash
npm ci
npm run build:test        # 或 build:prod
sudo mkdir -p /data/web
sudo cp -r dist/. /data/web/
sudo nginx -t
sudo nginx -s reload
```

Wujie 嵌入部署约定（docs §7）：子应用用完整独立域名入口；VITE_BASE_PATH=/（静态资源从自身域名根加载）；宿主传 `{embedded: true, token: '<access-token>'}`；宿主菜单路径与子应用内部路径需显式映射。

## 6. 验证清单（docs §9 摘要）

- 独立运行：Logo/侧边栏正常；二三级路由刷新不 404；本地 /logsim 代理到 7100。
- Wujie：`__POWERED_BY_WUJIE__` 或 props.embedded 为真时不渲染侧边栏；内容区无横向滚动；入口 HTML/JS/CSS 跨域无 CORS 错误。
- 构建：build:dev/test/prod 均通过；产物含当前环境网关地址；上传/下载/预览链接同根；index.html 不缓存、assets 长缓存。