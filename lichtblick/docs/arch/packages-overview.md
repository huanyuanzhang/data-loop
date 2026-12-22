# packages 总览

## 这部分代码干什么

`packages/` 是 Lichtblick 的核心工作区。这里既包含应用本体的 UI 与运行时框架，也包含支撑它的主题系统、数据源适配器、协议解析、通用工具、构建扩展和类型补丁。

从职责上看，它不是“一个 package 集合”这么简单，而是整个产品的分层实现：

- `suite-base` 提供应用核心骨架、工作区、面板体系、数据源接入、播放器、上下文、服务和大量业务 UI。
- `suite-web` 和 `suite-desktop` 分别把 `suite-base` 组装成 Web 端和 Electron 桌面端应用。
- `suite` 提供跨包共享的基础领域类型，例如时间、消息、订阅、变量、相机模型等。
- `theme` 提供统一的 MUI 主题与视觉变量。
- `den`、`hooks`、`log`、`message-path`、`mcap-support` 等包提供工具、Hook、日志和协议支持。

## 为什么这样拆

这种拆法的核心目标是把“平台入口”“应用骨架”“协议处理”“通用工具”分开，降低以下耦合：

- 避免桌面端和 Web 端重复实现同一套工作区逻辑。
- 避免协议解析、消息路径、主题系统直接嵌入 UI 核心，便于复用与测试。
- 让 `suite-base` 可以专注于产品能力，而平台包只负责启动、桥接、存储和环境适配。

## 主要分层

### 1. 基础领域层

- `suite`
- `@types/*`

这一层定义跨包共享的基础类型、消息与时间概念、相机模型接口等，是上层数据结构的公共语言。

### 2. 通用能力层

- `den`
- `hooks`
- `log`
- `theme`
- `typescript-transformers`
- `eslint-plugin-suite`

这一层提供工具函数、通用 React Hook、日志封装、主题系统以及构建/代码规范相关能力。

### 3. 协议与解析层

- `message-path`
- `mcap-support`
- `comlink-transfer-handlers`

这一层处理消息路径解析、MCAP 与 schema 解析、跨线程对象传输等底层协议问题。

### 4. 应用核心层

- `suite-base`

这一层是项目的中心。它持有工作区框架、面板系统、播放器、数据源工厂、上下文状态、服务与 UI 组件。

### 5. 平台集成层

- `suite-web`
- `suite-desktop`

这一层把 `suite-base` 组装成具体平台应用，补充平台存储、环境桥接、桌面 IPC、窗口管理、浏览器兼容性与入口渲染。

## 当前规模概况

基于当前仓库扫描结果：

- `packages/` 下共 20 个 package 目录项（含 `@types/*` 子包）。
- 源码/脚本文件约 `1725` 个。
- `suite-base` 单包约 `1519` 个源码文件，是绝对主工作区。
- `suite-base` 内部按 `components / panels / players / services / providers / context / hooks / dataSources / util` 等域拆分。

## 关键运行链路

### Web 端

1. `packages/suite-web/src/index.tsx`
2. 兼容性检测与按需加载 `suite-base`
3. `packages/suite-web/src/WebRoot.tsx`
4. 组装应用配置、扩展加载器、数据源工厂
5. `packages/suite-base/src/SharedRoot.tsx`
6. `packages/suite-base/src/StudioApp.tsx`
7. `packages/suite-base/src/Workspace.tsx`

### Desktop 端

1. `packages/suite-desktop/src/main/index.ts`
2. Electron 主进程初始化、协议与窗口管理
3. `packages/suite-desktop/src/renderer/index.tsx`
4. 渲染进程初始化 RPC / 字体 / i18n
5. `packages/suite-desktop/src/renderer/Root.tsx`
6. `packages/suite-base/src/App.tsx`
7. `packages/suite-base/src/Workspace.tsx`

## 数据和状态大致怎么组织

### 配置

- 应用设置通过 `AppConfiguration` 抽象访问。
- Web 端主要由本地存储实现。
- Desktop 端会在桥接层和本地能力之间同步。

### 布局

- 当前布局、布局加载、布局存储由 `suite-base` 的上下文和服务统一管理。
- 本地布局默认落到 IndexedDB（例如 `IdbLayoutStorage`）。
- Web 端在满足条件时还会启用远端布局存储。

### 数据源

- 数据源通过 `IDataSourceFactory` 工厂列表注入。
- 运行时由 `PlayerManager` 与 `players/*` 管理连接、解码、播放和消息流。

### UI 状态

- 大量 UI 状态散落在 `context/*`、`providers/*`、`hooks/*` 与 `Workspace` 相关 store 中。
- `Workspace` 是面板编排、侧边栏、事件列表、设置面板等交互的汇总点。

## 如何使用这套文档

如果你是第一次接触项目，建议按这个顺序读：

1. [packages 系统地图](./packages-system-map.md)
2. [packages 数据模型](./packages-data-model.md)
3. [packages 状态与流程](./packages-state-and-flow.md)
4. [packages 依赖关系](./packages-dependency-map.md)
5. [packages 阅读指南](./packages-reading-guide.md)
6. [packages/index](./packages/index.md)

## 下一步文档下钻方向

后续会继续补充：

- 每个 package 的职责、导出与数据组织文档
- `suite-base` 的模块域拆解
- 文件级索引与核心文件详解
- 代码内关键函数和主要功能的中文注释
