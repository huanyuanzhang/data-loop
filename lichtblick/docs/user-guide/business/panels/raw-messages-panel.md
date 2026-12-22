---
title: 原始消息面板
---

# 原始消息面板

**Raw Messages** 面板是用于调试和检查数据的工具，可以以结构化 JSON 的形式查看 [ROS](../data-connectivity/) 或 [MCAP](../data-connectivity/ebag-local) 中的原始 Message，适合分析消息结构、跟踪字段随时间的变化以及检查具体字段。

当指定 message path 收到新 Message 时，面板树默认显示该路径的最新值。字段可以展开或折叠，状态会在 Playback 过程中保留。

![原始消息面板](./images/raw-messages-panel.png)

## 功能

### 1. Diff mode

Diff mode 会比较 Message，在字段层面用绿色表示新增、红色表示删除、黄色表示变化。支持两种比较方式：

- `previous message`：与同一 message path 的上一条 Message 比较；
- `custom`：比较相同时间戳下不同 Topic 的 Message。

![Raw Messages Diff mode](../../images/diff-mode.png)

### 2. 高级过滤

可以使用逻辑表达式自定义过滤器，只查看 Message 中的特定部分。支持：

- **数组过滤**，例如 `signals[0]`；
- **逻辑运算符**，例如 `fields[:]{offset<5}`；
- **全局变量**，例如 `$last`、`$index` 或其他运行时上下文辅助变量。

过滤器使用类似 JavaScript 的语法，并会在输入过程中实时解析和校验。

![原始消息过滤](./images/raw-messages-filtering.png)

### 3. Message Schema 文档链接

面板顶部会提供当前选中 Schema 的文档链接。

![原始消息面板文档链接](./images/raw-messasges-panel-message-link.png)

### 4. 上下文操作（右键或点击）

将鼠标悬停在字段上，可以使用以下上下文操作：

- **Plot this variable**：将字段添加到 Plot 面板；

![原始消息 Plot 快捷操作](./images/raw-message-plot-shortcut.png)

- **Open state transition visualization**：打开 State Transitions 可视化；

![原始消息 State Transitions 快捷操作](./images/raw-message-state-transitions-shortcut.png)

- **Copy full path to field**：复制该字段的完整路径；

![原始消息复制路径快捷操作](./images/raw-messages-copy.png)

- **Set as filter base**：将该字段设置为过滤条件基础。

![原始消息过滤值快捷操作](./images/raw-messages-filter-value-shortcut.png)

这些操作可以减少在复杂或不熟悉的 Message 中定位数据时的重复操作。

### 5. 结构化 JSON Message 视图

每条 Message 都以 JSON 对象显示，并保留完整的结构信息。面板支持：

- **Primitive types**：字符串、数字、布尔值；
- **Arrays**：可以折叠和展开的数组；
- **Objects**：可以递归展开的对象；
- **Enumerations**：同时显示枚举标签和数值，例如 `"state": "RUNNING (1)"`。

![原始消息附加信息](../../images/additional-value-on-raw-messages.png)

## 设置

| 字段      | 说明                   |
| --------- | ---------------------- |
| Font size | 设置面板中文字的字号。 |

## 使用建议

- 调试高频 Topic 时使用 **filters** 减少无关字段；
- 将字段拖放到 Plot，快速查看数值变化；
- 使用 **Diff mode** 跟踪执行器或决策变量的变化；
- 使用上下文操作快速跳转到其他面板。
