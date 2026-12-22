# @types/react-hover-observer

## 基本信息

- 目录：`packages/@types/react-hover-observer`
- 包名：`@types/react-hover-observer`
- 源码/脚本文件数：1
- 文件索引：[查看文件索引](../packages-files/types-react-hover-observer/index.md)

## 这个包干什么

这是 `react-hover-observer` 的本地类型补丁包，用来补足该组件的 render-prop/hover 交互类型。

## 为什么单独成包

第三方 UI 辅助库类型缺失时，独立补丁能避免在组件层到处手写临时类型。

## 对外入口与导出

提供类型声明，不提供运行时代码。

## 数据如何组织

围绕 hover 组件 props 和 render-prop 契约组织。

## 主要模块与职责分层

当前以类型声明为主。

## 关键文件

- `packages/@types/react-hover-observer/package.json`

## 如何使用

由 TypeScript 自动加载，主要服务于需要 hover render-prop 的 UI 代码。

## 依赖与被依赖关系

主要被 `suite-base` 的个别交互组件间接依赖。

## 修改建议与风险

要确认声明与实际组件 props 一致，否则会误导 UI 调用方式。
