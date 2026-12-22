# suite-desktop

## 基本信息

- 目录：`packages/suite-desktop`
- 包名：`@lichtblick/suite-desktop`
- 源码/脚本文件数：85
- 文件索引：[查看文件索引](../packages-files/suite-desktop/index.md)

## 这个包干什么

`suite-desktop` 是 Electron 宿主包，负责主进程、预加载层、渲染进程与 `suite-base` 之间的桥接。

## 为什么单独成包

桌面端涉及原生窗口、菜单、深链、文件打开、IPC、本地存储和 Electron 打包，这些平台行为不应该污染共享应用内核。

## 对外入口与导出

关键入口：

- 主进程：`src/main/index.ts`
- 预加载层：`src/preload/index.ts`
- 渲染进程：`src/renderer/index.tsx`
- 渲染适配根：`src/renderer/Root.tsx`

## 数据如何组织

Desktop 端组织的不是业务数据，而是平台能力：

- 深链和 CLI 参数
- 文件打开事件
- 原生菜单与窗口控制
- 扩展与布局加载桥
- 颜色主题与语言同步

这些能力被适配成 `suite-base/App` 所需接口。

## 主要模块与职责分层

- `main/`：Electron 生命周期、窗口、协议、文件、更新
- `preload/`：暴露安全桥给 renderer
- `renderer/`：把桥接能力转换为 `suite-base` 根依赖
- `common/`：主渲染共享类型与帮助函数

## 关键文件

- `packages/suite-desktop/src/main/index.ts`
- `packages/suite-desktop/src/main/StudioWindow.ts`
- `packages/suite-desktop/src/preload/index.ts`
- `packages/suite-desktop/src/renderer/index.tsx`
- `packages/suite-desktop/src/renderer/Root.tsx`

## 如何使用

桌面应用通过 Electron 主进程启动，主进程创建窗口并挂载 preload，渲染进程再进入 `Root -> App -> Workspace`。

## 依赖与被依赖关系

它依赖 `suite-base`、`den`、`mcap-support`、`theme` 和 `log`。它本身是桌面应用壳层。

## 修改建议与风险

这里的高风险点在于：

- Electron 生命周期与单实例逻辑
- 文件打开/深链事件转发
- preload 暴露边界
- `suite-base` 接口适配是否完整一致
