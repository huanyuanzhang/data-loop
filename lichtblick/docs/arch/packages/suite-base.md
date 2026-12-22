# suite-base

## 基本信息

- 目录：`packages/suite-base`
- 包名：`@lichtblick/suite-base`
- 源码/脚本文件数：1521
- 文件索引：[查看文件索引](../packages-files/suite-base/index.md)

## 这个包干什么

`suite-base` 是整个项目的应用核心层。它提供根级应用装配、工作区运行时、数据源接入、播放器、面板系统、布局管理、扩展管理、上下文状态和大量共享 UI 组件。

## 为什么单独成包

它把真正的产品能力从 Web/Desktop 宿主中抽离出来，让平台包只负责启动和环境桥接，核心业务逻辑只实现一份。

## 对外入口与导出

公开入口主要在 `src/index.ts`：

- `App`
- `SharedRoot`
- `StudioApp`
- `IDataSourceFactory`
- `IAppConfiguration`
- `IExtensionLoader`
- `LayoutLoader`
- `INativeAppMenu`
- `INativeWindow`
- `initI18n`
- `waitForFonts`
- `overwriteFetch`
- 多个默认数据源工厂和扩展加载器

其中：

- `SharedRoot + StudioApp` 更适合 Web 端这类上下文先注入的宿主
- `App` 更适合 Desktop 端这类显式传入根依赖的宿主

## 数据如何组织

核心数据按能力域拆开：

- 应用设置：`IAppConfiguration`
- 启动参数：`AppParametersContext`
- 当前布局：`CurrentLayoutContext` + `CurrentLayoutProvider`
- 本地/远端布局存储：`IdbLayoutStorage`、`LayoutsAPI`、`LayoutManager`
- 数据源选择与 player：`PlayerSelectionContext` + `PlayerManager`
- 扩展目录与扩展产物：`ExtensionCatalogContext` + `ExtensionCatalogProvider`
- 工作区 UI 状态：`WorkspaceContextStore`
- 用户脚本状态：`UserScriptStateContext`

这种拆法的目的，是把“布局”“消息播放”“扩展”“工作区 UI”“平台输入”分成不同生命周期和不同拥有者。

## 主要模块与职责分层

主要分层如下：

- `components/`：共享 UI 组件与运行时容器
- `panels/`：功能面板，是业务能力最密集的区域
- `players/`：消息播放、回放、时间推进与消息管线
- `dataSources/`：不同数据源的工厂与接入
- `context/`：状态上下文与接口定义
- `providers/`：根级和功能级状态注入
- `services/`：布局、扩展、HTTP、迁移、拖拽等服务
- `PanelAPI/`：面向面板的运行时消费接口
- `hooks/`：业务相关 Hook
- `util/`：共享工具和中间层

## 关键文件

- `packages/suite-base/src/index.ts`
- `packages/suite-base/src/SharedRoot.tsx`
- `packages/suite-base/src/StudioApp.tsx`
- `packages/suite-base/src/App.tsx`
- `packages/suite-base/src/Workspace.tsx`
- `packages/suite-base/src/components/PlayerManager.tsx`
- `packages/suite-base/src/providers/CurrentLayoutProvider/index.tsx`
- `packages/suite-base/src/services/LayoutManager/LayoutManager.ts`
- `packages/suite-base/src/providers/ExtensionCatalogProvider/ExtensionCatalogProvider.tsx`

## 如何使用

典型使用方式有两类：

- Web：`SharedRoot` 注入应用配置、数据源和扩展加载器，再挂 `StudioApp`
- Desktop：把原生窗口、菜单、布局加载器、深链和配置直接传给 `App`

最终都会进入 `Workspace`，由它协调面板、布局、数据源、播放与工作区交互。

## 依赖与被依赖关系

它直接依赖 `den`、`hooks`、`log`、`mcap-support`、`message-path`、`suite`、`theme`、`comlink-transfer-handlers`、`typescript-transformers` 等内部包。

它又被 `suite-web` 和 `suite-desktop` 作为核心运行时依赖。

## 修改建议与风险

这是项目最重的中心包。修改时优先确认：

- 是否影响 Provider 顺序
- 是否改变布局持久化/同步行为
- 是否影响消息管线与 player 生命周期
- 是否破坏扩展注入边界

高风险区集中在 `Workspace`、`players/*`、`providers/*`、`services/LayoutManager/*` 和 `panels/*`。
