# suite

## 基本信息

- 目录：`packages/suite`
- 包名：`@lichtblick/suite`
- 源码/脚本文件数：3
- 文件索引：[查看文件索引](../packages-files/suite/index.md)

## 这个包干什么

`suite` 提供跨包共享的基础领域类型和扩展契约，是整个项目的公共语言层。

## 为什么单独成包

这样可以避免 `suite-base`、工具包和平台包各自重复定义消息、时间、订阅、扩展与设置树模型。

## 对外入口与导出

主要通过 `src/index.ts` 暴露：

- `Time`
- `Topic`
- `Subscription`
- `MessageEvent`
- `RenderState`
- `ParameterValue`
- `VariableValue`
- `PanelExtensionContext`
- `ExtensionContext`
- `SettingsTree`
- 相机模型相关接口和类型

## 数据如何组织

这个包的重点不是状态，而是静态契约：

- 消息与订阅如何表达
- 时间如何表达
- 渲染帧状态如何表达
- 面板扩展与扩展宿主如何交互
- 设置树如何描述

## 主要模块与职责分层

当前主要集中在一个入口文件中，按概念分为：

- 消息/时间/订阅模型
- 参数与变量模型
- 面板与扩展接口
- 设置树与动作协议
- 相机模型与视觉相关类型

## 关键文件

- `packages/suite/src/index.ts`
- `packages/suite/src/cameraModels.ts`
- `packages/suite/src/immutable.ts`

## 如何使用

当你需要跨包共享类型时，应优先从 `@lichtblick/suite` 引用，而不是在消费包里重新声明近似类型。

## 依赖与被依赖关系

它被 `suite-base` 和 `den` 等包依赖，用于统一消息和视觉相关类型。

## 修改建议与风险

这里属于高稳定契约层。变更可能波及大量下游类型检查、扩展接口和面板实现，应尽量保持向后兼容。
