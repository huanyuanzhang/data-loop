# packages 阅读指南

## 如果你的目标是快速理解项目

建议按下面顺序阅读：

1. `packages/suite/src/index.ts`
   先理解跨包共享的基础领域类型。

2. `packages/suite-web/src/index.tsx`
   看 Web 端如何启动应用。

3. `packages/suite-web/src/WebRoot.tsx`
   看 Web 端如何选择数据源和扩展加载器。

4. `packages/suite-base/src/SharedRoot.tsx`
   看平台无关的最外层上下文装配。

5. `packages/suite-base/src/StudioApp.tsx`
   看共享工作区应用层是如何注入 Provider 的。

6. `packages/suite-base/src/App.tsx`
   对比桌面端完整根装配版本。

7. `packages/suite-base/src/Workspace.tsx`
   理解工作区编排中心。

8. `packages/suite-desktop/src/renderer/Root.tsx`
   看桌面端如何把平台能力转换成 `App` 所需依赖。

9. `packages/suite-desktop/src/main/index.ts`
   看主进程如何管理窗口、协议、文件打开与深链。

## 如果你的目标是理解数据流

建议顺序：

1. `suite`
2. `suite-base/dataSources/*`
3. `suite-base/players/*`
4. `suite-base/components/MessagePipeline/*`
5. `suite-base/PanelAPI/*`
6. 具体 `panels/*`

## 如果你的目标是理解 UI 与工作区

建议顺序：

1. `suite-base/Workspace.tsx`
2. `suite-base/components/*`
3. `suite-base/context/*`
4. `suite-base/providers/*`
5. `suite-base/panels/*`

## 如果你的目标是理解平台差异

建议对比：

- `suite-web/src/WebRoot.tsx`
- `suite-desktop/src/renderer/Root.tsx`
- `suite-base/src/SharedRoot.tsx`
- `suite-base/src/StudioApp.tsx`
- `suite-base/src/App.tsx`

这条链路最能解释“为什么 Web 和 Desktop 共享同一内核但又保留不同入口层”。
