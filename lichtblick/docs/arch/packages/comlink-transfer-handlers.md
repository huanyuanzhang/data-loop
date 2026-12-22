# comlink-transfer-handlers

## 基本信息

- 目录：`packages/comlink-transfer-handlers`
- 包名：`@lichtblick/comlink-transfer-handlers`
- 源码/脚本文件数：2
- 文件索引：[查看文件索引](../packages-files/comlink-transfer-handlers/index.md)

## 这个包干什么

`comlink-transfer-handlers` 提供 Comlink 的自定义传输处理器，当前主要解决 `AbortSignal` 的跨线程传递。

## 为什么单独成包

Worker 互操作属于独立基础设施，单独抽出可以被多个跨线程调用场景复用。

## 对外入口与导出

当前主要导出：

- `abortSignalTransferHandler`

## 数据如何组织

核心结构是一个 `TransferHandler<AbortSignal, [boolean, MessagePort]>`，通过 `MessageChannel` 在两端同步 abort 状态。

## 主要模块与职责分层

当前只有一个核心实现文件和一个入口文件。

## 关键文件

- `packages/comlink-transfer-handlers/src/abortSignalTransferHandler.ts`
- `packages/comlink-transfer-handlers/src/index.ts`

## 如何使用

当 Worker/RPC 层需要在主线程和 worker 之间传递取消信号时，可复用该 transfer handler。

## 依赖与被依赖关系

主要被 `suite-base` 中基于 Comlink 的 worker 场景使用。

## 修改建议与风险

虽然包很小，但它位于跨线程取消语义的边界。改动时要确认 abort 时序和端口生命周期不被破坏。
