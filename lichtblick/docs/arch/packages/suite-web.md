# suite-web

## 基本信息

- 目录：`packages/suite-web`
- 包名：`@lichtblick/suite-web`
- 源码/脚本文件数：7
- 文件索引：[查看文件索引](../packages-files/suite-web/index.md)

## 这个包干什么

`suite-web` 是 Web 宿主包，负责把浏览器环境装配成 `suite-base` 可运行的应用。

## 为什么单独成包

浏览器启动、兼容性检测、本地配置、webpack/dev-server 配置都属于平台关注点，不应该混入应用核心。

## 对外入口与导出

主要入口是 `src/index.tsx` 的 `main()`。

关键装配点：

- `WebRoot`
- `LocalStorageAppConfiguration`
- `canRenderApp`
- `webpackConfigs`

## 数据如何组织

Web 端主要决定三类输入：

- 应用配置：本地存储实现
- 扩展加载器：IndexedDB 本地 loader，可选远端 workspace loader
- 数据源工厂：本地文件、远端连接、示例源等默认集合

## 主要模块与职责分层

- `index.tsx`：浏览器启动入口
- `WebRoot.tsx`：把浏览器环境转换为 `SharedRoot` 输入
- `services/LocalStorageAppConfiguration.ts`：Web 端设置存储
- `canRenderApp.ts`：浏览器能力兜底
- `webpackConfigs.ts`：构建与 dev-server 配置

## 关键文件

- `packages/suite-web/src/index.tsx`
- `packages/suite-web/src/WebRoot.tsx`
- `packages/suite-web/src/services/LocalStorageAppConfiguration.ts`
- `packages/suite-web/src/canRenderApp.ts`

## 如何使用

标准路径是调用 `main()`，它会先判断浏览器能力，再加载 `suite-base`，最后进入 `WebRoot -> SharedRoot -> StudioApp`。

## 依赖与被依赖关系

它依赖 `suite-base`、`theme` 和 `log`。它本身是 Web 应用壳层，一般不被其他包当作库依赖。

## 修改建议与风险

需要注意：

- 不要把浏览器专属逻辑下沉进 `suite-base`
- 启动流程中的延迟加载会影响首屏和兼容性提示
- 默认数据源和扩展加载器决定了 Web 端可用能力范围
