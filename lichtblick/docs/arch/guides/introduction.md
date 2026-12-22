---
order: 1
title: 开发指南
description: 通过分步教程学习如何为 Lichtblick 开发扩展并接入机器人工作流。
keywords: [指南, 扩展, TypeScript, 面板, 消息转换器]
---

# 开发指南

本节提供分步教程，帮助你扩展 Lichtblick 的能力并将其集成到机器人工作流中。

## 扩展开发

学习如何构建自定义扩展，增强 Lichtblick 的功能：

- **[创建自定义面板](./create-custom-panel)**：构建用于可视化和控制机器人数据的交互式面板。
- **[创建消息转换器](./create-message-converter)**：将自定义消息格式转换为 Lichtblick 支持的架构。
- **[创建话题别名](./create-topic-alias)**：使用易读名称简化复杂的话题层级。
- **[创建自定义相机模型](./create-custom-camera-model)**：支持特殊的相机配置和投影模型。

## 数据集成

将数据源和系统连接到 Lichtblick：

- **[创建自定义 WebSocket 服务器](./create-custom-websocket-server)**：使用 Foxglove WebSocket Protocol 传输实时数据。

## 开始使用

### 扩展设置

所有扩展指南都要求你具备：

- Node.js 18 或更高版本。
- TypeScript 基础知识。

创建扩展时，请运行：

```bash
npm init lichtblick-extension@latest my-extension-name
```

### 构建和测试

所有扩展都使用相同的构建流程：

```bash
npm run package  # 在扩展项目根目录创建 .foxe 文件
```

安装扩展：

1. 打开 Lichtblick。
2. 将 `.foxe` 文件拖放到应用中。
3. 扩展会立即可用。

**本地开发**：为了加快开发迭代，可以使用：

```bash
npm run local-install
```

该命令会将扩展直接安装到 `~/.lichtblick-suite/extensions`。桌面版 Lichtblick 无需先打包并拖放 `.foxe` 文件即可使用它。

### 指南结构

每篇指南都聚焦于对应扩展类型的实现细节，并提供完整的可运行代码示例和最佳实践。

无论你是在构建第一个扩展，还是在集成复杂的机器人系统，这些指南都能帮助你充分发挥 Lichtblick 的能力。
