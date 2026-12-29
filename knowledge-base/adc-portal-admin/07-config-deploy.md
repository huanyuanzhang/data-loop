# 07 — 配置与部署（adc-portal-admin）

> 路径约定见 [AGENT.md](AGENT.md)。敏感值（AES 密钥、百度 key、ihome/钉钉 appCode/poolCode/clientId、BI accessTicket）一律 `<占位符>`，真实值见仓库 `.env*`。

## 1. Vite 配置（vite.config.ts）

| 项 | 值/行为 |
|---|---|
| base | `env.VITE_BASE_PATH`（prod/test=/，stage=''） |
| env 加载 | dev 按 `process.argv` 解析 --mode；build 按 ConfigEnv.mode（loadEnv） |
| server | port=`VITE_PORT`(5173)、host 0.0.0.0、open=`VITE_OPEN`；**proxy 已注释**（网关支持跨域，直连 VITE_BASE_URL） |
| alias | `@/ → src/` |
| css | lightningcss errorRecovery；scss `charset:false`（防 CSS Modules 移除 :export 后残留无分号 @charset 吞规则）；additionalData 自动注入 `src/styles/variables.scss`（variables/global.module 自身跳过，防 Sass 重复全局变量）；api modern-compiler |
| build | minify terser；outDir=`VITE_OUT_DIR`(dist)；sourcemap=`VITE_SOURCEMAP==='true'`→inline；drop_debugger/drop_console 按环境；rollup codeSplitting 仅 echarts 命名分组（form-create 不单独分组，防 element-plus 并入入口静态依赖；infra/build 页内动态 import 懒加载） |
| optimizeDeps | include/exclude 见 `B/optimize.ts`（vue/axios/pinia/echarts 子路径/wangeditor/markmap 等预构建） |

## 2. 插件装配（B/index.ts createVitePlugins）

Vue、VueJsx、UnoCSS、progress、unplugin-element-plus（样式按需）、AutoImport（vue/vue-router/useI18n/useMessage/useTable/useCrudSchemas/required/DICT_TYPE → `S/types/auto-imports.d.ts`）、Components（globs `src/components/**`，dts auto-components.d.ts；**AppSelectResolver 将 ElSelect 全局替换为 `S/components/Select/index.vue`**，必须先于 ElementPlusResolver；回滚=删除该 resolver）、构建期 ESLint（vite-plugin-eslint2）、VueI18n（runtimeOnly/compositionOnly）、svg-icons-ng（`src/assets/svgs`，symbolId icon-[dir]-[name]）、viteCompression（gzip，>10KB 产 .gz，保留原文件）、ViteEjsPlugin（index.html `%VITE_APP_TITLE%` 注入）、top-level-await。

> ⚠️ `@vitejs/plugin-legacy` 仅在 devDependencies，**未注册**（docs/01-architecture/context.md 的「legacy 向下兼容」描述过时）；构建目标为现代浏览器 ES2020+。

## 3. UnoCSS / TS / 代码规范

- `uno.config.ts`：presetUno + 自定义规则（custom-hover、layout-border__left/right/top/bottom 等布局语义类，全部走 CSS 变量）；`@unocss/eslint-plugin` 禁固定色/数字字号绕开 `--app-*`（AGENTS.md）。
- `tsconfig.json`：target esnext、strict（但 noImplicitAny:false、strictFunctionTypes:false）、jsx preserve、paths `@/*→src/*`、typeRoots `node_modules/@types` + `types`、include src + types/**/*.d.ts + auto-imports/auto-components；outDir target（占位防报错）。
- eslint.config.mjs（平坦配置）/ prettier.config.js / stylelint.config.js / postcss.config.js。
- UI 契约检查：`scripts/check-ui.mjs` + `scripts/ui-exceptions.json`（例外精确登记文件/规则/值/原因）；`pnpm check:ui`=`pnpm check`。设计值约束见 `AGENTS.md` 与 `docs/features/layout-system/gi-theme.md`。

## 4. 多环境矩阵（.env*）

| 变量 | .env(公共) | local | dev | test | stage | prod |
|---|---|---|---|---|---|---|
| NODE_ENV | — | development | production | production | production | production |
| VITE_DEV | — | true | true | false | false | false |
| VITE_BASE_URL | — | adc-gw-test.deepway-inc.com | adc-portal-test.deepway-inc.com | adc-gw-test.deepway-inc.com | ''（同域） | adc-gw.deepway-inc.com |
| VITE_API_URL | — | /admin-api | /admin-api | /admin-api | /admin-api | /admin-api |
| VITE_DROP_CONSOLE/DEBUGGER | — | false | false | true | true | true |
| VITE_BASE_PATH | — | / | / | / | '' | / |
| VITE_OUT_DIR | — | — | dist | dist | dist | dist |
| 子应用地址 | — | clip-viewer/ml-platform 指本地 5182/5280 | 测试域名 | 测试域名 | 测试域名 | 生产域名 |
| 统一登录 | — | ihome/钉钉测试配置 `<占位>` | — | 测试配置 `<占位>` | — | 生产配置 `<占位>` |

公共 `.env`：VITE_APP_TITLE=数据闭环、VITE_PORT=5173、VITE_APP_TENANT_ENABLE=true、VITE_APP_CAPTCHA_ENABLE=true、VITE_APP_DOCALERT_ENABLE=false、VITE_APP_API_ENCRYPT_ENABLE=true（HEADER=X-Api-Encrypt、ALGORITHM=AES、REQUEST_KEY=`<AES_REQUEST_KEY_32>`、RESPONSE_KEY=`<AES_RESPONSE_KEY_32>`；注释中保留 RSA 密钥对备选 `<RSA_KEYS>`）、百度统计/地图 key `<占位>`、默认登录账号密码（空）。

- `VITE_LABEL_API_URL`：仅 local 注释示例（`http://<内网IP>:8082`），配置后 `/dl/`、`/data-label/` 直连标注后端；不配走网关。
- `VITE_PIPELINE_API_URL`：local/dev/test=adc-gw-test，prod=adc-gw（不带 /admin-api）。
- `VITE_MICRO_*`：DATA_VISUALIZATION(traffic-viewer)、SLICE_ANALYSIS_DASHBOARD/PROBLEM_ANALYSIS（阿里云 BI token3rd 看板，URL 含 accessTicket=`<占位>`）、PIPELINE、LOGSIM、CLIP_VIEWER、ML_PLATFORM；DATA_COLLECTION/DATA_MANAGEMENT 未配时回退 localhost:5174/5175（S/micro-apps.ts）。
- `VITE_CLIP_VIEWER_BASE_URL`、`VITE_OPEN_PORTAL_URL`（打标人员端门户，计划共享链接）、`VITE_GOVIEW_URL`。
- 环境类型声明 `types/env.d.ts`（未穷尽所有 VITE_MICRO_* 变量）。

## 5. 构建产物与部署

- 产物：`dist/`（VITE_OUT_DIR），terser 压缩 + >10KB 资源附带 `.gz`（viteCompression，nginx 可 gzip_static 复用）；echarts 独立 chunk；页面级动态 import 分包；`index.html` 经 Ejs 注入标题。
- 部署布局（nginx.conf 注释）：admin dist → `/data/web/`。
- `nginx.conf`（include 进主配置 http{}）：
  - `map $http_origin $micro_frontend_allow_origin`：放行 localhost/127.0.0.1 任意端口与 `*.deepway-inc.com`（微前端跨域资源）。
  - server listen 80（backlog/reuseport/fastopen 等调优）；root /data/web。
  - `location /`：html 加 `Cache-Control: private,no-store,no-cache,must-revalidate`（防入口缓存）；`try_files $uri $uri/ /index.html`（history 路由回退）。
  - `location ~* \.(js|mjs)$`：加 `Cross-Origin-Resource-Policy: cross-origin` + `Access-Control-Allow-Origin $micro_frontend_allow_origin` + `Vary: Origin`（map 空串自动跳过）；try_files =404。
  - gzip on（1k 起，comp_level 5，常见文本类型）；50x 错误页；robots.txt 放行；隐藏文件 deny。
- **API 不经 nginx 反代**：浏览器直连网关域名（VITE_BASE_URL），跨域由网关侧解决；stage 环境 BASE_URL='' 时同域网关。
- 缓存策略要点：入口 html 不缓存 + chunk 哈希变化兜底（router.onError 自动 assign、vite:preloadError reload，见 02 §2.2）。

## 6. 开发工作流约束（AGENTS.md 摘要）

- 页面样式任务先读 `.agents/skills/portal-ui|portal-table|portal-select/SKILL.md` 与 `docs/features/layout-system/gi-theme.md`。
- 标准列表用 `DataTablePage`（标题/筛选/工具栏/表格/分页同框，auto-height/content-height 工作台模式）；普通页 `ContentWrap`；弹窗 `Dialog/AppDialog`；多选下拉由全局 Select 接管，禁手写全选。
- 主题只用 `--app-*` 语义变量（入口 `S/config/theme.ts`、`S/styles/theme.scss`/`semantic.scss`/`var.css`）；保留 scss charset:false。
- 交付口径：区分源码检查/真实页面观察/构建/类型检查；`pnpm check:ui` 通过不能代替视觉验收。