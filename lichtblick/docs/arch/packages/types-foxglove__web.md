# @types/foxglove__web

## 基本信息

- 目录：`packages/@types/foxglove__web`
- 包名：`@types/foxglove__web`
- 源码/脚本文件数：1
- 文件索引：[查看文件索引](../packages-files/types-foxglove__web/index.md)

## 这个包干什么

这是 `@types/foxglove__web` 的本地类型补丁包，用来补充浏览器全局能力声明，例如 `structuredClone`、`performance.memory` 等。

## 为什么单独成包

浏览器 API 在不同 TypeScript/lib 组合下可能缺类型或类型不全，单独补丁更容易维护。

## 对外入口与导出

提供类型声明，不提供运行时代码。

## 数据如何组织

核心是全局接口和浏览器能力声明增强。

## 主要模块与职责分层

当前以类型声明为主。

## 关键文件

- `packages/@types/foxglove__web/package.json`

## 如何使用

由 TypeScript 自动加载，供 `hooks/useMemoryInfo` 和使用浏览器能力的代码消费。

## 依赖与被依赖关系

主要被 `suite-base` 和 Hook 层的浏览器能力代码依赖。

## 修改建议与风险

修改时要确认声明与目标浏览器 API 一致，避免误导调用方。
