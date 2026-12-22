---
order: 1
title: Extensions（扩展）
description: 使用 Extensions、Custom Panel、Message Converter 和 Topic Alias 增强 Lichtblick 的能力。
keywords: [Extensions, Custom Panel, Message Converter, Topic Alias, Extension API]
---

# Extensions（扩展）

使用自定义扩展增强 Lichtblick，适配团队独特的工作流。你可以构建专用面板、将自定义消息转换为 Lichtblick 支持的架构，或为话题创建别名。

开发并安装扩展后，可以打开应用设置查看所有可用和已安装的扩展。

---

## Custom Panel

Lichtblick 提供用于机器人数据可视化和调试的一组内置面板，但现成面板不一定能覆盖所有领域需求。

Custom Panel Extension 允许你构建完整 Panel。Custom Panel 可以订阅多个 Topics 的 Messages、声明并发布 Messages，还可以按照工作流需要的方式显示信息。

当可视化或交互需求特殊，无法通过内置面板轻松实现时，自定义面板最为适合。

**链接和资源**

- 具体开发入口见本页的 Extension API 参考。

---

## Message Converter

Message Converter Extension 可以将 Message 从一种 Schema 转换为另一种 Schema。当内部 Schema 与已知 Lichtblick Schema 存在一对一关系时，Message Converter 非常适用。

例如，将自定义 GPS 消息转换为 `lichtblick.LocationFix`，供地图面板可视化。

| | 消息转换器 |
| --- | --- |
| **使用场景** | 使用内置面板可视化自定义消息 |
| **转换类型** | 一对一架构映射 |
| **输入来源** | 任意架构 |
| **状态处理** | 无状态 |
| **输出** | 已知架构 |

:::note

消息转换器仅在面板订阅话题时按需运行。

:::

**链接和资源**

- 具体开发入口见本页的 Extension API 参考。

---

## Topic Alias

Topic Alias Extension 可以将 Data Source 中的 Topic 映射为新 Topic。Lichtblick Panels 既可以订阅别名 Topic，也可以订阅原始 Topic。

**链接和资源**

- 具体开发入口见本页的 Extension API 参考。

---

## 编写 Extension

你可以使用 JavaScript 或 TypeScript 编写扩展，并将其打包为 `.foxe` 文件。文件可以在组织内部发布，也可以通过 Lichtblick 注册表公开发布。通过注册表安装扩展目前仅支持桌面应用。一个扩展可以包含多个面板或转换器。

Lichtblick 在 `create-lichtblick-extension` 软件包中提供了入门模板和命令，简化扩展开发。

**要求**

- Node.js 18+

要创建扩展项目，请在终端中进入准备存放源代码的目录，然后运行以下命令：

```bash
npm init lichtblick-extension@latest my-extension-name
```

命令会创建扩展目录结构。扩展入口文件是 `index.ts`。

入口脚本**必须**导出 `ExtensionModule`，也就是一个接收单个 `ExtensionContext` 参数的 `activate` 函数。Extension 通过此 Context 注册 Panel、Converter、Topic Alias 或其他 API 能力。

---

## API 参考

- [`ExtensionContext`](./extension-api/extension-context)
- [`@lichtblick/suite`](https://www.npmjs.com/package/@lichtblick/suite)
