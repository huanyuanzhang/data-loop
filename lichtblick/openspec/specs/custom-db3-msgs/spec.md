# custom-db3-msgs Specification

## Purpose
为仍能打开历史 ROS2 `.db3` 数据提供有限的遗留容错，同时明确自定义消息定义加载已废弃，后续消息与 proto 演进不再以其兼容性为约束。

## Requirements

### Requirement: 自定义 ROS2 DB3 消息定义加载的废弃边界

系统 SHALL 将自定义 ROS2 DB3 消息定义加载标记为已废弃。该能力不再构成对自定义 ROS2 `.db3` topic 解析成功的支持承诺，后续 proto、消息分类和可视化功能 SHALL NOT 要求维护其静态消息定义。

#### Scenario: 后续消息兼容变更
- **WHEN** 开发者更新 protobuf 定义、字段语义或可视化 converter
- **THEN** 该变更不要求同步更新遗留的自定义 ROS2 DB3 静态消息定义

### Requirement: 遗留 DB3 路径保持容错

在废弃功能被移除前，系统 SHALL 保留当前尽力加载的容错行为：静态定义不可用或自定义类型无法解析时，不得阻止 DB3 文件初始化；受影响的 topic SHALL 以不支持告警或跳过方式降级。

#### Scenario: 静态定义资源不可用
- **WHEN** 应用无法加载遗留的自定义消息定义资源
- **THEN** DB3 初始化继续使用标准 ROS2 定义，无法解析的自定义 topic 产生不支持告警而不导致整个文件打开失败

### Requirement: 废弃状态对维护者可见

系统的源码注释和长期 feature 文档 SHALL 明确标注该能力为已废弃，并说明它不再是后续开发的兼容性约束。

#### Scenario: 维护者查看 DB3 自定义定义代码
- **WHEN** 维护者查看加载静态定义的运行时代码或 feature 文档
- **THEN** 可以直接得知该路径仅为遗留容错，且不应为新 proto 或消息功能更新它
