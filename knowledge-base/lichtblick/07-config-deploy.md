# 07 — 配置与部署（lichtblick）

> 路径约定见 [AGENT.md](AGENT.md)。构建配置、环境变量、Docker/nginx、Electron 打包、Android、多环境。
> **敏感值（APP_CODE/POOL_CODE/token）一律占位符 `<APP_CODE>`/`<POOL_CODE>`，不抄录真实值。**

## 1. 构建体系

### 1.1 yarn workspaces + webpack

- 根 `package.json`：`packageManager=yarn@3.6.3`，workspaces=`desktop/packages/*/packages/@types/*/web/benchmark`；`resolutions` 锁定 @types/react 18.3.12、esbuild 0.25.0、three/react-use/react-dnd patch 等。
- 共享构建配置：`packages/suite-base/webpack.ts` `makeConfig`(L149)——ts-loader/esbuild-loader、ForkTsCheckerWebpackPlugin、MonacoWebpackPlugin、ReactRefreshTypescript、`createTssReactNameTransformer`（typescript-transformers）、DefinePlugin、`createHelpDocsMiddleware`(L88, /help/)。
- Web 入口：`web/webpack.config.ts` → `SW/webpackConfigs.ts`（`devServerConfig` L44 + `mainConfig` L114），输出 `web/.webpack`。
- Desktop 入口：`desktop/webpack.config.ts` → 5 配置（`SD/webpackDevServerConfig.ts`/`webpackMainConfig.ts`/`webpackPreloadConfig.ts`/`webpackRendererConfig.ts`/`webpackQuicklookConfig.ts`），输出 `desktop/.webpack`（main/preload/renderer/quicklook）。
- 包构建：`yarn build:packages`（tsc --build 各包 tsconfig）。
- 构建优化：docs/features/build-bundle-optimization（sideEffects、代码分割）。

### 1.2 dev server

- `SW/webpackConfigs.ts` devServer：static=outputPath、`setupMiddlewares` 挂 `/help`（createHelpDocsMiddleware，需先 `yarn docs:build`）、historyApiFallback、hot、allowedHosts:"all"、cross-origin-opener-policy:same-origin / cross-origin-embedder-policy:credentialless（跨源隔离，SharedArrayBuffer/WASM）。
- 默认端口 8080（webpack-dev-server 默认；AGENTS.md CDP 验证 `http://localhost:8080`）；Worktree 用 `PORT=3001` 等非默认端口隔离。
- Desktop renderer dev server 同理（`SD/webpackDevServerConfig.ts`）。

## 2. 环境变量与多环境

### 2.1 加载链

```
.env.{APP_ENV}（根目录，APP_ENV=development|test|production）
  → packages/suite-base/webpack.ts dotenv.config(L24-25)
  → webpack.DefinePlugin(L374-384) 注入全局常量
  → SB/constants/config.ts APP_CONFIG（declare const API_URL/DATA_VISUAL_API_URL/…）
  → 运行时消费（DeepWayHttpService/DeepWayAuthProvider/RemoteLayoutStorageGate…）
```

### 2.2 注入变量（DefinePlugin）

| 变量 | 用途 | 消费方 |
|---|---|---|
| `API_URL` | 通用 API base（当前空） | APP_CONFIG.apiUrl |
| `DATA_VISUAL_API_URL` | 数据可视化 API（adc-gw 网关→adc-data-management） | DeepWayHttpService baseUrl |
| `USER_API_URL` | 用户 API（iov-gw，idaasweb 旧接口，现门户取代） | APP_CONFIG.userApiUrl |
| `OPEN_LOGIN_DOMAIN` | 门户登录域 | DeepWayAuthProvider signIn/401 跳转 |
| `APP_CODE` | API 鉴权应用码 **`<APP_CODE>`** | APP_CONFIG.appCode |
| `POOL_CODE` | API 鉴权池码 **`<POOL_CODE>`** | APP_CONFIG.poolCode |
| `LICHTBLICK_SUITE_VERSION` | 版本号（package.json.version） | APP_CONFIG.version |
| `DEV_WORKSPACE` | 开发 workspace 前缀（localStorage key） | APP_CONFIG.devWorkspace |

### 2.3 三环境（根 `.env.development`/`.env.test`/`.env.production`）

| 变量 | development | test | production |
|---|---|---|---|
| DATA_VISUAL_API_URL | `https://adc-gw-test.deepway-inc.com` | `https://adc-gw-test.deepway-inc.com` | `https://adc-gw.deepway-inc.com` |
| USER_API_URL | `https://iov-gw-dev01.api.deepway.com` | `https://iov-gw-test01.api.deepway.com` | `https://iov-gw.api.deepway.com` |
| OPEN_LOGIN_DOMAIN | `http://localhost:5173` | `https://adc-portal-test.deepway-inc.com` | `https://adc-portal.deepway-inc.com` |
| APP_CODE / POOL_CODE | `<APP_CODE>` / `<POOL_CODE>` | 同左（test 独立值） | 同左 |
| API_URL / DEV_WORKSPACE | 空 | 空 | 空 |

> **安全隐患**：APP_CODE/POOL_CODE 在仓库 `.env.*` 硬编码真实值（构建期注入前端 bundle，可被提取）。文档一律占位符。生产应改由部署期注入/后端代理。

### 2.4 构建命令与环境

```bash
yarn web:build:dev   # APP_ENV=development
yarn web:build:test  # APP_ENV=test（production mode）
yarn web:build:prod  # APP_ENV=production
yarn desktop:build:dev/prod  # 先 yarn ai:build
```

## 3. Docker / nginx（Web 部署）

### 3.1 Dockerfile（根）

```dockerfile
FROM node:22 AS build      # corepack enable + yarn install --immutable + yarn web:build:prod
FROM caddy:2.5.2-alpine    # COPY web/.webpack → /src，EXPOSE 8080
# entrypoint.sh：用 /lichtblick/default-layout.json 替换 index.html 的
#   /*LICHTBLICK_SUITE_DEFAULT_LAYOUT_PLACEHOLDER*/ → 注入默认布局（bind mount 可覆盖）
CMD ["caddy","file-server","--listen",":8080"]
```

- 默认布局注入：容器启动时把挂载的 `default-layout.json` 内容替换进 index.html 占位符（`CurrentLayoutProvider.loadBundledDefaultLayout` fetch 的 autodrive-layouts.json 之外的另一注入点）。

### 3.2 nginx.conf（根，生产反代/静态）

- `root /data/web`，SPA `try_files $uri $uri/ /index.html`，html `no-store`。
- **帮助站**：`location ^~ /help/` alias `/data/help/`（Rspress docs/user-guide 构建产物），`try_files $uri $uri.html $uri/ =404`，`error_page 404 /help/404.html`，**不回退主 SPA**。
- **微前端 CORS**：`map $http_origin $micro_frontend_allow_origin` 仅允许 `https://adc-portal-test.deepway-inc.com`/`https://adc-portal.deepway-inc.com`；`location ~* \.(js|mjs)$` 加 `Cross-Origin-Resource-Policy: cross-origin` + `Access-Control-Allow-Origin $micro_frontend_allow_origin` + `Vary: Origin`（map 空串自动跳过 header）→ 门户跨域加载 bundle。
- gzip、`location ~ /\.` deny、robots.txt allow。
- 另有 `web/nginx.conf`（完整 nginx 主配置模板，含 events/http/mime.types，worker_processes 1）。

### 3.3 vercel.json

安全头：X-Frame-Options DENY、Referrer-Policy origin、CSP base-uri 'self'、X-Content-Type-Options nosniff、COOP same-origin、COEP credentialless；trailingSlash false；github silent。

### 3.4 帮助文档站

- `docs-site/`（Rspress 壳，**独立安装不进 workspaces**）；`yarn docs:build` = release-notes + `scripts/sync-docs-site.mjs`（同步 docs/user-guide）+ `ensure-docs-site-deps.mjs` + npm build → `docs-site/doc_build`。
- 部署到 `/data/help`（nginx）或 dev `/help` 中间件；`scripts/check-user-guide-links.mjs` 校验链接。
- 详见 docs/features/{user-help-docs-site,release-notes,publish}/。

## 4. Electron 桌面打包

### 4.1 配置链

`desktop/electronBuilderConfig.js` → `SD/electronBuilderConfig.js` `makeElectronBuilderConfig({appPath: desktop/.webpack})`。

| 项 | 值 |
|---|---|
| appId | `dev.lichtblick.suite` |
| productName | Dviz（linux executableName/desktop Name=`dviz`，artifactName `dviz-${version}-${os}-${arch}`） |
| asar | true；npmRebuild false |
| afterPack | `SD/afterPack.ts` |
| protocols | `lichtblick://` 深链 |
| linux | deb(x64/arm64) + tar.gz(x64/arm64)；fileAssociations bag/mcap/foxe；desktop entry Icon `/opt/Dviz/resources/icon/logo-desktop.png` |
| win | nsis(x64/arm64)；`packages/suite-desktop/resources/windows/installer.nsh`（注册 CLI wrapper 到 PATH）；fileAssociations bag/mcap/foxe |
| mac | dmg(universal) + pkg(universal)；category developer-tools；`packages/suite-desktop/resources/mac/entitlements.plist`；QuickLook PreviewExtension.appex（quicklookjs）；CFBundleDocumentTypes bag/mcap/foxe |
| buildResources | `packages/suite-desktop/resources/`（icon/linux/mac/windows/dmg-background；配置内 `../resources` 相对 `SD/`） |
| 自定义 Electron | `customElectronDist`（H.265 私有构建，electron-private/） |

### 4.2 打包命令

```bash
yarn package:darwin   # docs:build + clean + desktop:build:prod + electron-builder --mac
yarn package:win      # --win
yarn package:linux    # electron:h265:fetch + docs:build + clean + desktop:build:prod + --linux
yarn package:ubuntu   # --linux deb --x64
yarn package          # electron-builder --config desktop/electronBuilderConfig.js --publish never
```

### 4.3 H.265 运行时（桌面/浏览器）

- `scripts/fetch-electron-h265.js`（`yarn electron:h265:fetch`）拉取私有 Electron H.265 构建；`scripts/start-electron-h265.js`（`yarn desktop:start`）启动；`scripts/build-electron-h265.sh`/`verify-electron-h265.js`。
- `electron-private/`：私有 Electron 分发。
- `runtime/`：Chrome H.265 VA-API 运行时包（ubuntu-20.04/22.04/24.04-amd64，私有 libva+Intel media-driver）；`scripts/install-chrome-h265.sh` 复制到 `~/.local/share/lichtblick/chrome-h265-runtime`，以 LD_LIBRARY_PATH/LIBVA_DRIVERS_PATH 启动 Chrome（不写 /usr）。
- `scripts/install-electron-vaapi-runtime.sh`/`install-user-mpv.sh`：Linux 原生 mpv 后端。
- 解码路线：WebCodecs（`DEN/video/h265/`）、Electron 原生 surface（`SD/main/nativeVideo/NativeVideoSurfaceManager.ts`+`SB/panels/DirectH265Video/NativeH265SurfaceController.ts`）、Chrome VA-API、mpv。详见 docs/features/{h265,native-h265-video-surface}/。

### 4.4 桌面主进程能力（`SD/main/`）

`index.ts`（窗口/协议/IPC/深链/文件打开/主题语言同步）、`createNewWindow.ts`/`StudioWindow.ts`、`getFilesToOpen.ts`/`injectFilesToOpen.ts`、`parseCLIFlags.ts`、`resolveSourcePaths.ts`、`rosPackageResources.ts`（package:// 资源）、`StudioAppUpdater.ts`（更新）、`helpDocs.ts`（/help）、`aiControl.ts`（AI HTTP 52631）、`nativeVideo/`、`telemetry.ts`、`installChromeExtensions.ts`。

## 5. Android（Capacitor）

- `capacitor.config.ts`：appId `com.lichtblick.suite`，appName Dviz，`webDir: web/.webpack`，androidScheme https，allowMixedContent true。
- `android/`：gradle 工程；`yarn android:setup`（scripts/setup-android.sh）→`android:sync`（web:build:prod + cap sync）→`android:build`（gradlew assembleDebug）→`android:install`（adb）。
- @capacitor/core/cli/android 8.4.2。

## 6. CI / 质量 / 发布

- `ci/`：`license-check.ts`（yarn license-check）、`lint-dependencies.ts`、`lint-unused-exports.ts`、`bump-nightly-version.ts`（release:bump-nightly-version）、`clean-build.sh`（yarn clean）、`exec.ts`、`vercel-ignore-build.sh`。
- lint：`yarn lint`（eslint --fix）/`lint:ci`（.eslintrc.ci.yaml，max-warnings 0）/`lint:ci:report`；`eslint-plugin-suite`（link-target/lodash-ramda-imports 等规则）。
- 测试：jest（`jest.config.json`，默认不跑）；Playwright e2e（`e2e/tests/{web,desktop}/playwright.config.ts`，`test:e2e:*`）；`e2e/ci-helpers/generate-test-summary.ts`。
- sonar：`sonar-project.properties`。
- 发布：`scripts/release-notes.mjs`（`yarn release:notes`/`release:notes:check`，SemVer 倒序）；`docs/user-guide/releases/`（每版本一页，文件名 vX.Y.Z.md 与根 package.json 版本一致，如 v1.25.1.md）；`scripts/upload-artifact.sh`（desktop 产物上传，docs/features/publish）。
- 版本递增：AGENTS.md 约定需用户确认才 bump 根 package.json patch。
- AI 分发：`yarn ai:build`（esbuild cli/mcp）+`scripts/check-ai-distribution.mjs`。
- proto：`scripts/generate-fds.sh`（protoc 27.3→FDS）；`scripts/fds-to-json.js`/`generate-ros2-msgs-json.js`。

## 7. 部署形态汇总

| 形态 | 产物 | 服务 | 关键定制 |
|---|---|---|---|
| Web 云端 | web/.webpack | nginx（/data/web）+ caddy（Docker 8080） | 门户 CORS、/help 帮助站、默认布局注入、hideOnHttps 裁剪 |
| Web 微前端 | js/mjs bundle | 门户 adc-portal-admin 跨域加载 | CORP cross-origin + ACAO 门户域 |
| Electron 桌面 | deb/tar.gz/nsis/dmg/pkg | 本地安装 | H.265 私有 Electron、原生视频窗口、AI CLI、lichtblick:// 深链、文件关联 |
| Android | app-debug.apk | Capacitor WebView | webDir=web/.webpack |
| 帮助站 | docs-site/doc_build | nginx /data/help | Rspress，独立安装 |