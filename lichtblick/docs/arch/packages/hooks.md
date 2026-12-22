# hooks

## 基本信息

- 目录：`packages/hooks`
- 包名：`@lichtblick/hooks`
- 源码/脚本文件数：24
- 文件索引：[查看文件索引](../packages-files/hooks/index.md)

## 这个包干什么

`hooks` 提供共享 React Hook，覆盖 memo、上下文安全、错误传播、会话存储和开发诊断等场景。

## 为什么单独成包

把通用 Hook 从业务包里抽离，可以让 `suite-base` 直接复用，而不必在每个功能域重复维护类似实现。

## 对外入口与导出

主要导出包括：

- `useDeepMemo`
- `useShallowMemo`
- `useGuaranteedContext`
- `useCrash`
- `useRethrow`
- `useSessionStorageValue`
- `useSynchronousMountedState`
- `useVisibilityState`
- `useMemoryInfo`
- `useMustNotChange`
- `useValueChangedDebugLog`
- `useWarnImmediateReRender`

## 数据如何组织

基本都是无状态 Hook 或围绕 React 生命周期的小型状态封装，核心是把易错模式固化成共享能力。

## 主要模块与职责分层

- 稳定性/memo 相关 Hook
- 错误传播 Hook
- 浏览器状态与 session storage Hook
- 调试/诊断 Hook

## 关键文件

- `packages/hooks/src/index.ts`
- `packages/hooks/src/useDeepMemo.ts`
- `packages/hooks/src/useSessionStorageValue.ts`
- `packages/hooks/src/useGuaranteedContext.ts`

## 如何使用

在 `suite-base` 或其他 React 包中按需导入对应 Hook，优先复用现成行为而不是重新写一套。

## 依赖与被依赖关系

它主要被 `suite-base` 广泛使用，并依赖 `log` 提供开发期日志诊断。

## 修改建议与风险

这类 Hook 常被上下文、Provider 和复杂面板复用，变更后应重点关注渲染次数、引用稳定性和错误边界行为。
