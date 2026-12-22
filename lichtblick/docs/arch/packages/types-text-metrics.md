# @types/text-metrics

## 基本信息

- 目录：`packages/@types/text-metrics`
- 包名：`@types/text-metrics`
- 源码/脚本文件数：1
- 文件索引：[查看文件索引](../packages-files/types-text-metrics/index.md)

## 这个包干什么

这是 `text-metrics` 的本地类型补丁包，用来补足文本测量 API 的声明。

## 为什么单独成包

文本布局和测量相关库经常缺完整类型，独立补丁更适合作为基础设施层维护。

## 对外入口与导出

提供类型声明，不提供运行时代码。

## 数据如何组织

核心围绕 `init`、`TextMeasure` 等文本测量能力的类型定义组织。

## 主要模块与职责分层

当前以类型声明为主。

## 关键文件

- `packages/@types/text-metrics/package.json`

## 如何使用

由 TypeScript 自动加载，主要服务于 topic graph、toolbar/tab 布局等需要文本测量的代码。

## 依赖与被依赖关系

主要被 `suite-base` 的布局和图形界面代码间接消费。

## 修改建议与风险

类型若与实际库偏差过大，会让 UI 布局相关代码在编译期和运行期行为脱节。
