# 07 — 配置与部署（adc-open-frontend）

> 路径约定见 [AGENT.md](AGENT.md)。敏感值一律占位符（`<STATION_APP_KEY>`/`<STATION_APP_SECRET>` 等），真实值见仓库 .env.*（安全隐患见 §6）。

## 1. 构建配置（`C/config.ts`，Umi Max defineConfig）

| 配置 | 值/行为 | 说明 |
|---|---|---|
| routes | `C/routes.ts` | 声明式三站点路由，未挂路由的页面不编译 |
| hash | true | 产物带 hash，增量发布防缓存 |
| publicPath | '/' | 根路径部署 |
| esbuildMinifyIIFE | true | 压缩 helper 按 chunk 隔离（Webpack 输出） |
| routePrefetch + manifest | {} | 路由资源预加载 + 资源清单 |
| exportStatic | {} | **每路由生成独立 index.html**（配合 nginx 深链与 Wujie） |
| headScripts | `public/scripts/loading.js` | 首屏防白屏 |
| chainWebpack | md-raw-loader（`C/md-raw-loader.cjs`） | `.md` 以文本导入（javascript/auto） |
| alias | `@root`→项目根 | 另有 tsconfig paths：`@`→src、`@@`→src/.umi |
| proxy | `'/open/' → https://adc-open-test.deepway.com`（changeOrigin） | 仅 devServer；规避签名请求 CORS 预检 |
| mock | include `src/pages/**/_mock.ts`，exclude requestRecord.mock | 根 mock/ 为模板遗留；打标台 USE_MOCK=false |
| plugins | @umijs/max-plugin-openapi、@umijs/request-record | 契约生成 + 请求录制 |
| openAPI | 双条目：oneapi.json→services/ant-design-pro；open-api.json→services/adc-open（projectName:'adc-open'，mock:false，requestLibPath=import request from '@umijs/max'） | 生成物勿手改 |
| define | process.env.{CI,COMMIT_HASH,UMI_ENV,STATION_APP_KEY,STATION_APP_SECRET} + __APP_VERSION__/__UMI_VERSION__ | 编译期注入；COMMIT_HASH 优先 env（含 CF_PAGES_COMMIT_SHA），回退 `git rev-parse HEAD` |
| layout | locale:true + defaultSettings | ProLayout 仅管理后台生效 |
| locale | default zh-CN、antd:true、baseNavigator:true | 8 语言包 S/locales/ |
| antd | appConfig + configProvider{variant:'filled', fontFamily:'AlibabaSans'} | antd 6 |
| model/initialState/access/request/reactQuery/moment2dayjs/tailwindcss | 启用 | 见 02 架构 |
| analytics | ga_v2:'G-59NF1VHHPF' | **模板遗留 GA4 度量 ID**，上线前宜评估移除 |
| title | 'ADC 开放平台' | 打标台 layout 另设 document.title='采集车打标平台' |

## 2. 多环境体系

### 2.1 环境加载链

```
package.json scripts（cross-env UMI_ENV=dev|test|pre|prod）
  → C/config.ts L10-25：手动读取 .env.{UMI_ENV}（Umi 默认不加载此命名文件），逐行 KEY=VALUE 注入 process.env
  → define 编译进 bundle（STATION_APP_KEY/SECRET、UMI_ENV、COMMIT_HASH）
  → C/env-config.ts：按 process.env.UMI_ENV 选 apiDomains（拦截器运行时消费）
```

### 2.2 环境矩阵（`C/env-config.ts` + `.env.*` + scripts）

| UMI_ENV | 部署环境 | /admin-api/ 域 | /web/、/open/ 域 | 签名凭证文件 | 构建命令 |
|---|---|---|---|---|---|
| dev | dev01 | adc-gw-test.deepway-inc.com | adc-open-test.deepway.com | `.env.dev`（共用测试后端） | build:dev |
| test | ali-adc-test | adc-gw-test.deepway-inc.com | adc-open-test.deepway.com | `.env.test` | build:test |
| pre | 预发布 | adc-gw-pre.deepway-inc.com | adc-open-pre.deepway.com | （无 .env.pre，define 回退空串→sign.ts 兜底） | build（UMI_ENV=pre） |
| prod | online01 | adc-gw.deepway-inc.com | adc-open.deepway.com | `.env.prod` | build:prod |

- 四环境 `enableDomainRewrite:true`（**docs 中「生产同域不改写」已过时**，以代码为准）。
- `.env`：通用注释文件；`.env.dev/.env.test/.env.prod` 各含 `STATION_APP_KEY=<占位符>`、`STATION_APP_SECRET=<占位符>`。
- 页面部署域名（与接口域分离）：门户外网 `adc-open-portal[-test].deepway.com`；管理后台内网 `adc-open-portal[-test].deepway-inc.com`（`C/routes.ts` 注释 + docs/features/adc-open-portal/README.md）。
- 本地开发：`npm run dev`（UMI_ENV=dev MOCK=none）直连测试域；`/open/` 走 devServer proxy。

## 3. nginx 部署（`nginx.conf`）

- 部署布局：`dist/` → `/data/web/`（root）；TLS 终结器转发到 HTTP 80（`absolute_redirect off` 保持相对重定向，浏览器保留 HTTPS scheme）。
- **CORS 全开**（Wujie 宿主跨域 fetch 子应用资源）：server 级 `Access-Control-Allow-Origin *` + `Cross-Origin-Resource-Policy cross-origin`（always）；`location /` 对 OPTIONS 直接 204（Allow-Methods GET/POST/OPTIONS/HEAD，Allow-Headers 含 Authorization/Content-Type，Max-Age 1728000）。
- **深链回落**：`try_files $uri $uri/index.html /index.html`——exportStatic 生成的页面入口（如 /open-platform-admin/apps/index.html）直接命中，避免目录补斜杠 301。
- 静态资产 location（html|js|mjs|css|图片|字体|wasm|json|map）：显式重复 CORS 头（子 location add_header 覆盖 server 级）；**html no-store**（入口不缓存），hash 资产走默认长缓存。
- gzip：comp_level 5、min_length 1k、常见文本类型。
- 安全：`location ~ /\.` deny all（隐藏文件）；robots.txt 放行；50x 错误页。
- 注释中「Vite-built SPA」为历史措辞，实际构建器是 Umi Max/Webpack（见 02 §2.3 决策）。

## 4. OpenAPI 契约重录流程（后端契约变更时）

```
① node scripts/openapi-merge.mjs
   ├─ 管理端源：https://adc-gw-test.deepway-inc.com/admin-api/open/v3/api-docs
   │    filterPaths 仅保留 /admin-api/open** + schemaClosure 可达 schema（排除 system/infra 噪音）
   ├─ 门户端源：https://adc-open-portal-test.deepway.com/v3/api-docs（保留除 '/' 外全部 path）
   ├─ schema 合并：同名冲突保留门户版并 console.warn
   └─ 写出 config/open-api.json（合并导出快照）
② npm run openapi（max openapi）
   ├─ C/oneapi.json → V/ant-design-pro/（模板契约）
   └─ C/open-api.json → V/adc-open/（ADC 契约，中文 tag 拼音文件名）
③ 验证：npm run lint / npm test / npm run build
```

- 锚点：`scripts/openapi-merge.mjs`（ADMIN_URL/PORTAL_URL/filterPaths/schemaClosure）、`C/config.ts` openAPI、AGENTS.md「Never hand-edit src/services/ant-design-pro」。
- 注意：docs/features/adc-open-portal/README.md 写的门户源为 `adc-open-test.deepway.com/v3/api-docs`，**脚本实际用 `adc-open-portal-test.deepway.com/v3/api-docs`**，以脚本为准。
- 契约快照规模（docs 记录，2026-09-11）：30 path / 36 operationId / 40 schema；业务接口 29 个全部被页面消费，其余为 /open/** dispatcher。

## 5. 工程与质量门禁

| 项 | 配置 | 要点 |
|---|---|---|
| 包管理 | pnpm workspace（`pnpm-workspace.yaml`） | 单包；allowBuilds 白名单放行 esbuild/core-js 等 postinstall；`.npmrc` legacy-peer-deps=true |
| Node | engines >=22 | package.json |
| Lint/格式化 | Biome（`biome.json`） | **排除 src/services（生成物）、mock、.umi、dist、public 等**；css.parser.tailwindDirectives；非 ESLint/Prettier |
| Git hooks | husky 9 + `.lintstagedrc` + `.commitlintrc.js` | lint-staged 对 js/ts/css/less/md 跑 biome check --write；commitlint conventional |
| 类型 | `tsconfig.json` strict + bundler resolution + paths | `npm run tsc`；docs 记录 typescript-go wrapper 本机 vfs panic 时改用原生二进制 `node_modules/@typescript/typescript-darwin-arm64/lib/tsc --noEmit -p tsconfig.json` |
| 测试 | `vitest.config.ts` | happy-dom、globals、setupTests（localStorage mock 等）、include src/**/*.test.*、排除 .umi/Umi 集成测试；coverage v8 排除生成物 |
| antd 专项 | AGENTS.md | 写 antd 前 `npx antd info <Component> --format json`；改后 `npx antd lint ./src` |
| Trae 环境修复 | `scripts/fix-tpl-preload.js` + `tpl-templates.json` + `setup-tpl-fix.sh` | Trae 对 .tpl 透明编码致 Mustache 渲染失败 → 拦截 fs.readFileSync 从 JSON 读模板；`*:trae` 脚本经 NODE_OPTIONS=--require 注入 |
| 发布验证 | AGENTS.md | lint + test（行为变更）+ build（发布/配置变更） |

## 6. 安全隐患清单（勘探发现，文档不落实值）

1. **真实签名密钥入库**：`.env.dev`/`.env.test`/`.env.prod` 含真实 `STATION_APP_KEY/SECRET`（占位符表示：`<STATION_APP_KEY>`/`<STATION_APP_SECRET>`），且经 define 编译进前端 bundle——任何访问者均可提取。打标台凭证本质是「前端公开的应用凭证」，安全边界依赖后端访问码+stationToken+nonce 防重放，但密钥入库仍违反最小暴露原则（config.ts 注释称「从 .env.local 注入不提交 git」，与实际 .env.* 已提交不符）。
2. **sign.ts 开发兜底默认凭证**：`P/station/sign.ts` APP_KEY/APP_SECRET 在 env 缺省时回退硬编码默认值（`<兜底appKey>`/`<兜底secret>`），pre 环境无 .env.pre 时会命中兜底。
3. **模板 GA4 ID**（C/config.ts analytics）与 `public/CNAME`（preview.pro.ant.design，gh-pages 遗留）宜清理。
4. 管理后台无前端鉴权兜底：独立访问内网域名时完全依赖网关登录态（设计如此，docs 注明「内部网络，原型无登录设计」）。

## 7. 部署形态汇总

| 站点 | 域名 | 构建 | 备注 |
|---|---|---|---|
| 开发者门户 | adc-open-portal[-test].deepway.com | build:test / build:prod | 同一 dist，路由 / 入口 |
| 管理后台（独立） | adc-open-portal[-test].deepway-inc.com | 同上 | /open-platform-admin/* 深链由 exportStatic+nginx 承接 |
| 管理后台（嵌入） | 宿主 adc-portal-admin 内 /open/open-platform-admin/* | 同上 | Wujie appKey=open；nginx CORS 供跨域加载 |
| 打标台 | 外网（计划链接 /station/{planNo}） | 同上 | 接口经 adc-open 域转发 collection |
