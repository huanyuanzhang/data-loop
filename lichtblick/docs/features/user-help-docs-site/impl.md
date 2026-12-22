# 实现

> 概览与架构图见 [README.md](./README.md) · 产品思考见 [design.md](./design.md) · 覆盖矩阵见 [coverage.md](./coverage.md)

## 目录与数据流

```
docs/user-guide/**            内容单源（进 git，与代码同 PR）
   │  node scripts/sync-docs-site.mjs
   ▼
docs-site/doc/**              生成物（docs-site/.gitignore 忽略）
   │  rspress build (base=/help/)
   ▼
docs-site/doc_build/**        产物，部署到 /data/help/
```

- 站点壳 `docs-site/` 独立 `package.json` + `package-lock.json`，**不注册进根 workspaces**；根 `package.json` 提供 `docs:dev/build/preview`，均先聚合 release notes、再跑 sync，并由 `scripts/ensure-docs-site-deps.mjs` 检查 Rspress；缺少独立依赖时自动执行 `npm ci --prefix docs-site` 后进入 `docs-site`。
- `rspress.config.ts`：`base:"/help/"`、`root:doc/`、`outDir:doc_build/`、`lang:"zh"`、内置本地搜索（中文可命中）、`darkMode:"auto"`；顶部导航沿用 Foxglove 的“文档 / 指南”结构并增加“业务”，通过 `/docs/`、`/guides/`、`/business/` 三个路径键切换完整侧栏。

## 同步脚本约定（scripts/sync-docs-site.mjs）

- 整树拷贝，`--check` 模式做 CI 漂移检测（不写盘，产物与源不一致或 `_meta.json` 引用不存在的条目即退出 1）。
- 侧边栏：目录可放 `_meta.json` 钉 label/order/type；脚本对每目录生成最终 `_meta.json`（index 页在前，其余按 frontmatter `order`→名字排），未列出的页面自动追加（warn 不 fail）。页面 frontmatter 的 `sidebar_topic` 会写入生成的 `sidebarTopic` 元数据，由 `rspress.config.ts` 渲染为标题下方的 topic 注释；topic 内容不再由 URL 选择器写死在 CSS 中。
- 纯资源目录（无 `.md/.mdx`，如 `images/`）不进导航；`_meta.json` 若引用它则跳过并 warn。
- frontmatter 解析为轻量 top-level scalar 读取（`title`/`order`/`sidebar_topic`），不引 YAML 依赖。

## foxglove-docs 迁移转换规则（scripts/migrate-foxglove-docs.mjs，一次性）

- 源 `docs/** → docs/**`、`guides/** → guides/**`；`_category_.json → _meta.json`，`sidebar_position → order`，丢 `slug`/`id`。
- admonition：`:::caution → :::warning`，`:::note[x] → :::note x`（Rspress 支持 note/warning/tip/danger/info/caution/details）。
- MDX：`@theme/Tabs` import → `import { Tabs, TabItem } from '@theme'`（Rspress 原生）；`<FoxgloveNote/>` partial → 内联；`../docs/... → ../`；绝对路由统一使用 `/docs` 或 `/guides` 前缀；站内链接去 `.md/.mdx` 扩展名、相对路径补 `./`（Rspress 图片必须 `./`，否则当模块解析报错）。
- 对账：105 内容文件（源 106 减 `_partials` 1）、92 静态资源，`_category_.json` 不迁移。
- 非内容资产（源仓库 `sample-data/`、`static/`）：13 个示例数据/布局/.foxe 扩展包 → `docs/user-guide/public/sample-data/`，`sync-demonstration.mp4` 与旧站首页图 → `public/media/`，`favicon.ico` → `public/`（Rspress 站点 icon）；下载页 `docs/sample-data.md` 汇总说明。二进制统一走 `docs/user-guide/public/`（Rspress 只会 emit 被 markdown 图片引用的资产，普通文件链接指向的非图片二进制不会被拷进 `doc_build`），页面内用 `/sample-data/...`、`/media/...` 根绝对链接（Rspress 会自动补 base）。

## 应用接线

- `constants/documentation.ts`：`location.protocol` 为 http/https → `new URL("/help/", location.origin)`；打包 Electron → `lichtblick-help://help/help/`（host 为 `help`、pathname 仍为 `/help/`，与 Rspress base 对齐）；其他无 origin 环境 → 构建期常量 `LICHTBLICK_DOCS_URL` → 兜底原官网。
- `packages/suite-desktop/src/main/helpDocs.ts` 导出 `HELP_DOCS_SCHEME_PRIVILEGES`，由 `index.ts` 在 `app.ready` 前与 `rosPackageResources.ts` 的 `ROS_PACKAGE_SCHEME_PRIVILEGES` 合并成**一次** `protocol.registerSchemesAsPrivileged()` 调用（见「已知坑」的自定义 scheme 覆盖问题）。协议处理器把空 host 的 `/help/` 或 authority host `help` 的 `/`、已带 `/help/` 的 Rspress 资源路径安全映射到开发环境 `docs-site/doc_build/` 或安装包 `resources/help/`。普通静态资源沿用 `net.fetch(file://...)`；Rspress 的 `search_index*.json` 由协议层直接读取，并以明确的 `application/json` MIME 和 CORS 响应头返回。
- 帮助入口仍由 AppMenu / DataSourceDialog SidebarItems / AppSettingsDialog constants 共用同一链接；Electron 的 `setWindowOpenHandler` 拦截本地帮助协议，创建带父窗口的内置 BrowserWindow，帮助窗口内的外部链接才交给系统浏览器。
- `electronBuilderConfig.js` 将 `docs-site/doc_build/` 作为 `extraResources` 的 `help/` 打进安装包；`package:*` 流程先执行 `yarn docs:build`，直接执行 `yarn package` 时若缺少 `doc_build/index.html` 会明确失败。
- **dev 环境 `/help/` 入口**：`packages/suite-base/webpack.ts` 导出 `createHelpDocsMiddleware()`，web（`suite-web/webpackConfigs.ts`）与 Electron renderer（`suite-desktop/webpackDevServerConfig.ts`）的 devServer 通过 `setupMiddlewares` 挂到 `/help`，try_files 行为对齐 nginx（`$uri → $uri.html → $uri/index.html → 404.html`），支持 Range（演示视频可拖动）。前提是本地已跑过 `yarn docs:build`，否则 404 页会提示。

## 发布链路

- `scripts/release-notes.mjs` 在构建前扫描各个正式版本页，按 SemVer 倒序生成独立 `/releases/` 栏目的版本列表。详细契约见 [release-notes feature](../release-notes/README.md)。
- Nginx：`root /data/web` 主 SPA 不变；新增 `location ^~ /help/ { alias /data/help/; try_files $uri $uri.html $uri/ =404; error_page 404 /help/404.html; }`，`^~` 防止文档 js/css 被正则 location 抢走；`/help → /help/` 301。
- 两目录独立部署：`web/.webpack` 与 `docs-site/doc_build` 分别收集。

## 已知坑

- **Rspress 图片相对路径必须 `./`**：`images/x.png` 会被当 npm 模块解析报 Rspack build failed，迁移脚本统一补前缀。
- **hero action 键名是 `link` 不是 `url`**：写成 `url` 时 SSG `withBase(undefined)` 报 `charAt of undefined`，CSR 掩盖后不易发现。
- **`lang` 配了必须配 `locales`**：否则 auto-nav-sidebar 报 error（navbar 级别配置无法生成）。
- **`<TabItem>` 内混用未转义 `<...>` 文本**（如迁移的 `<user>`）会触发 MDX 编译错误；正文内尖括号一律反引号包裹。
- **`docs:preview` 走 rspress preview**（读 doc_build），dev/build 前都隐式跑 sync，直接 `rspress build` 会用到旧 doc/。
- **非图片文件链接默认被追加 `.html`**：Rspress `cleanUrls: false`（默认）时站内链接统一按页面路由处理，`.mcap/.bag/.foxe/.mp4` 链接变成 `xxx.html` 死链；已开 `route.cleanUrls: true`，nginx `try_files $uri $uri.html` 同时兼容两种形态。
- **Electron 自定义 scheme 必须合并成一次 `registerSchemesAsPrivileged()`**：该 API 每次调用会用 `AppendSwitchASCII` 重写子进程的 `--fetch-schemes`/`--cors-schemes`/`--secure-schemes` 等开关，`base::CommandLine` 对同名开关取最后一次值，因此后一次调用会抹掉前一次 scheme 的 `supportFetchAPI`。历史实现里 `lichtblick-help` 先注册、`package` 后注册，导致帮助页 `location.origin` 正常、页面可加载，但渲染进程 `fetch()` 报 `URL scheme "lichtblick-help" is not supported`，Rspress 本地搜索索引取不到、输入后始终无结果（XHR 不受该开关影响，所以资源仍能加载）。修复方式是把所有自定义 scheme 常量合并到 `index.ts` 的单次注册调用。
- **Rspress 搜索索引的 JSON 响应契约**：协议层为 `search_index*.json` 直接返回字节并声明 `application/json`，避免二次包装 `file://` 流在 `fetch().json()` 下不可读。搜索失效时应先确认请求是否真的到达协议层，再排查这一层。
- **MD 正文里裸 `<a>` 标签会被 MDX 剥掉 href**（列表上下文中的 raw HTML 只剩文本），二进制下载链接必须用 markdown 链接语法 + `public/` 根绝对路径。
- 校验 skip 行的 coverage 表格匹配依赖表格列格式，新增行务必对齐。

## 验证

- `yarn docs:build` 成功产出 `docs-site/doc_build/`（base=/help/）；Electron 打包产物包含 `resources/help/index.html`。
- `node scripts/check-user-guide-links.mjs` 全站相对/锚点断链为 0。
- 每 feature 覆盖矩阵登记后跑 `bash scripts/check-feature-docs.sh <feature>`。
