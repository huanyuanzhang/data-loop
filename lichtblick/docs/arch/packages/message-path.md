# message-path

## 基本信息

- 目录：`packages/message-path`
- 包名：`@lichtblick/message-path`
- 源码/脚本文件数：5
- 文件索引：[查看文件索引](../packages-files/message-path/index.md)

## 这个包干什么

`message-path` 负责解析 Lichtblick 的消息路径语法，支撑 topic/字段/筛选/切片表达式。

## 为什么单独成包

消息路径语法是横跨多个面板和输入组件的共享协议，不适合散落在 `suite-base` 各个面板内部重复实现。

## 对外入口与导出

主要导出：

- `parseMessagePath`
- `quoteTopicNameIfNeeded`
- `quoteFieldNameIfNeeded`
- 路径与结构相关类型

## 数据如何组织

围绕“路径语法树”组织：

- `MessagePath`
- `MessagePathPart`
- `MessagePathName`
- `MessagePathFilter`
- `MessagePathStructureItem`

## 主要模块与职责分层

- `parseMessagePath.ts`：Nearley 语法解析与缓存
- `types.ts`：路径节点与结构树类型
- `typings/extensions.ts`：扩展相关声明

## 关键文件

- `packages/message-path/src/parseMessagePath.ts`
- `packages/message-path/src/types.ts`
- `packages/message-path/src/index.ts`

## 如何使用

当面板或输入框需要把用户输入的 topic/字段表达式转换为结构化表示时，应统一通过这个包解析。

## 依赖与被依赖关系

主要被 `suite-base` 中的 Plot、表格、消息浏览、输入自动补全等功能使用。

## 修改建议与风险

这是协议层能力。解析规则变更可能影响多个面板的表达式兼容性和历史配置可用性。
