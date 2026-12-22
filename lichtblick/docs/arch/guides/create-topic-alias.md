---
order: 4
title: 创建 Topic Alias
description: 开发 Topic Alias Extension，为复杂 Topic 层级创建易读的替代名称。
keywords: [Guide, Extension, Topic Alias, globalVariables, ROS]
---

# 创建 Topic Alias

构建话题别名扩展，为话题创建替代名称，简化复杂层级或统一命名规范。

话题别名可用于统一不同机器人之间的命名、简化复杂层级、创建语义化名称并支持旧配置。

## Prerequisites

请参阅[开始使用](./introduction#开始使用)，了解扩展设置要求。

## Basic implementation

```typescript
import { ExtensionContext } from "@lichtblick/suite";

export function activate(extensionContext: ExtensionContext) {
  extensionContext.registerTopicAliases(({ baseTopics, globalVariables }) => {
    const aliases: TopicAlias[] = [];

    // Simplify camera topics
    const cameraTopics = baseTopics.filter(
      (topic) =>
        topic.name.includes("/cameras/") && topic.name.endsWith("/image_raw")
    );

    cameraTopics.forEach((topic) => {
      if (topic.name.includes("/front/")) {
        aliases.push({
          name: "/camera/front/image",
          sourceTopicName: topic.name,
        });
      }
    });

    // Simplify IMU topics
    const imuTopics = baseTopics.filter(
      (topic) => topic.name.includes("/imu/") && topic.name.endsWith("/data")
    );

    if (imuTopics.length > 0) {
      aliases.push({
        name: "/imu/data",
        sourceTopicName: imuTopics[0].name,
      });
    }

    return aliases;
  });
}
```

### Multi-environment support

Different aliases for different deployment environments using globalVariables:

```typescript
export function activate(extensionContext: ExtensionContext) {
  extensionContext.registerTopicAliases(({ baseTopics, globalVariables }) => {
    const aliases: TopicAlias[] = [];
    const environment = globalVariables.ROBOT_ENV || "development";

    if (environment === "production") {
      // Production aliases with full names
      const prodCamera = baseTopics.find(
        (topic) => topic.name === "/production/sensors/front_camera/image_raw"
      );
      if (prodCamera) {
        aliases.push({
          name: "/camera/front",
          sourceTopicName: prodCamera.name,
        });
      }
    } else {
      // Development aliases with simulator topics
      const devCamera = baseTopics.find(
        (topic) => topic.name === "/gazebo/robot/camera/image"
      );
      if (devCamera) {
        aliases.push({
          name: "/camera/front",
          sourceTopicName: devCamera.name,
        });
      }
    }

    return aliases;
  });
}
```

## Building and testing

请遵循标准的[扩展构建流程](./introduction#构建和测试)。

Both original and aliased topics will appear in the topic list, and panels can subscribe to either version.

Your topic alias extension is now ready to simplify and organize your data source topics!

### Testing your aliases

1. Package and install your extension in Lichtblick
2. Load a data source that contains your original topic
3. Check that both original and aliased topics appear in the topic list
4. Verify that panels can subscribe to both versions
5. Confirm that the aliased topics show the same data as the originals

## Best practices

- **Topic validation**: Always check if topics exist in baseTopics before creating aliases
- **Descriptive names**: Make alias names descriptive and intuitive
- **Avoid conflicts**: Ensure alias names don't conflict with existing topics
- **Documentation**: Document your aliasing scheme for team members

```typescript
// Good: Check topic exists and use descriptive name
const cameraTopic = baseTopics.find(
  (topic) => topic.name === "/robot/camera/front/image_raw"
);
if (cameraTopic) {
  aliases.push({
    name: "/camera/front/image",
    sourceTopicName: cameraTopic.name,
  });
}

// Avoid: Creating aliases without validation
aliases.push({
  name: "/s/c/f/img",
  sourceTopicName: "/might/not/exist",
});
```

## Next steps

- Learn about [message schemas](../docs/visualization/message-schemas) to understand data types
- Explore [custom panels](../docs/visualization/panels) that can use your aliased topics
- Check out [message converters](../docs/extensions/extension-api/message-converters) for transforming message formats
- Read about [live data connections](../docs/connecting-to-data/live-data) to understand data sources

Your topic alias extension is now ready to simplify and organize your data source topics for better usability in Lichtblick!
