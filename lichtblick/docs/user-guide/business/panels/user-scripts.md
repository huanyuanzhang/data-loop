---
title: User Scripts
---

# User Scripts

User Scripts 可以在 Lichtblick 中处理和重组已有 Message，从而创建 synthetic topic。它适合提取数据、生成便于可视化的结果，或过滤 Playback 和完整范围数据中的无关内容。

本文介绍如何使用 TypeScript 编写和调试 User Scripts，并提供常用示例。

---

## User Scripts 是什么

User Scripts 是运行在 Lichtblick 中的 TypeScript 自定义函数，可以：

- **Filter** Message，例如只显示 error log；
- **Aggregate** 多条 Message 的值，例如计算传感器读数的平均值；
- **Transform** Message 为可视化数据，例如 Marker 或 State Transitions；
- 从多个输入合成新的 Topic。

脚本可以处理两类数据：

- **Playback messages**：按帧流入 Raw Messages 或 3D 等面板的实时数据；
- **Range-loaded messages**：覆盖整个 Playback 范围的数据，供 Plot 或 State Transitions 等面板使用。

![User Scripts 概览](./images/user-scripts-overview.png)

---

## User Scripts 的工作方式

每个脚本包含三部分：

1. **Input topics**：脚本要消费的 Topic；
2. **Output topic**：发布转换结果的 synthetic topic；
3. **Script function**：执行转换的函数。

下面的脚本会将每条 `/diagnostics` Message 原样发布到新 Topic：

```ts
import { Input, Message } from "./types";

export const inputs = ["/diagnostics"];
export const output = "/custom_script/diagnostics_mirror";

export default function script(
  event: Input<"/diagnostics">,
): Message<"diagnostic_msgs/DiagnosticArray"> {
  return event.message;
}
```

![User Scripts 诊断消息镜像](./images/user-scripts-diagnostics-mirror.png)

---

## 创建第一个转换脚本

假设要突出显示传感器 Topic 中的高温读数，可以这样编写：

```ts
import { Input } from "./types";

type Output = {
  timestamp: number;
  temperatureC: number;
  alert: boolean;
};

export const inputs = ["/sensors/temperature"];
export const output = "/custom_script/high_temp_alerts";

export default function script(event: Input<"/sensors/temperature">): Output | undefined {
  const { temperatureC, timestamp } = event.message;

  if (temperatureC < 70) return; // 不发布正常读数

  return {
    timestamp,
    temperatureC,
    alert: true,
  };
}
```

该脚本会忽略正常读数，只在温度达到或超过 70°C 时发布结果。

---

## 使用多个输入 Topic

要组合不同 Topic（例如 GPS 和 IMU）的数据，可以使用 union type：

```ts
import { Input, Message } from "./types";

export const inputs = ["/gps", "/imu"];
export const output = "/custom_script/combined_pose";

type UnionGPSandIMUOutput = {
  lat: number;
  lon: number;
  orientation: number[];
};

let latestGPS: Message<"foxglove.LocationFix"> | undefined;
let latestIMU: Message<"IMU"> | undefined;

export default function script(
  event: Input<"/gps"> | Input<"/imu">,
): UnionGPSandIMUOutput | undefined {
  if (event.topic === "/gps") {
    latestGPS = event.message;
  } else {
    latestIMU = event.message;
  }

  if (!latestGPS || !latestIMU) return;

  return {
    lat: latestGPS.latitude,
    lon: latestGPS.longitude,
    orientation: [latestIMU.q.w, latestIMU.q.x, latestIMU.q.y, latestIMU.q.z],
  };
}
```

![User Scripts 组合姿态](./images/user-scripts-combined-pose.png)

---

## Type Safety 与 Message 类型

User Scripts 使用 TypeScript 编写，可以进行类型检查，确保脚本与每条 Message 的结构匹配，并尽早发现 Schema 错误。

可以将已知 ROS Message 类型包裹在 `Message<"type_name">` 工具类型中：

```ts
import { Input, Message } from "./types";

export default function script(event: Input<"/cmd_vel">): Message<"geometry_msgs/Twist"> {
  return event.message;
}
```

如果不确定 Message 格式，可以检查脚本环境中的 `types.ts` 工具文件。该文件会自动生成，包含当前数据集中的已知 Message 类型。

---

## 跳过 Message

当不应发布某条 Message 时，直接返回 `undefined` 即可。这种方式适合进行过滤：

```ts
export default function script(event: Input<"/status">): { error: boolean } | undefined {
  if (event.message.status !== "ERROR") return;

  return { error: true };
}
```

---

## 使用 Log 调试

在脚本中添加 `log(...)` 调用，可以查看执行过程中的值：

```ts
log(event.message.temperatureC, "Temperature received");

return {
  // 转换后的输出
};
```

![User Scripts Log 调试](./images/user-scripts-logging.png)

避免在高频 Topic 中记录函数或过于频繁的值，否则可能降低性能。

---

## 使用 Global Variables

Global Variables 可以在脚本的多次调用之间共享，从而创建更动态的脚本。它们作为脚本函数的第二个参数传入，并且在 User Scripts 中是只读的。

```ts
import { Input, Message } from "./types";

export const inputs = ["/odom"];
export const output = "/custom_script/odom_z_global_variable";

type Output = {
  odom_accel_z: number;
  odom_accel_z_fixed: number;
};

type GlobalVariables = { multiplier: number };

export default function script(event: Input<"/odom">, globalVariables: GlobalVariables): Output {
  const { accel } = event.message;
  const { multiplier } = globalVariables;
  return {
    odom_accel_z: accel.z,
    odom_accel_z_fixed: accel.z * multiplier,
  };
}
```

![User Scripts Global Variables](./images/user-scripts-global-variables.png)

---

## 使用 `@foxglove/schemas` 类型

Lichtblick 提供了一组已知类型，可以直接导入并生成结构化输出。虽然 Lichtblick 仍在迁移部分次级依赖，但当前可以使用 Foxglove schemas：

```ts
import { Input } from "./types";
import { Color, Pose } from "@foxglove/schemas";

export default function script(event: Input<"/pose">): {
  pose: Pose;
  color: Color;
} {
  return {
    pose: event.message.pose,
    color: { r: 0, g: 1, b: 0, a: 1 },
  };
}
```

---

## 适合配合脚本使用的面板

| 面板                  | 用途                                  |
| --------------------- | ------------------------------------- |
| **Raw Messages**      | 实时检查输入和脚本输出 Message。      |
| **Plot**              | 可视化随时间变化的数值。              |
| **State Transitions** | 跟踪 Message 状态及派生出的状态转换。 |
| **3D**                | 可视化位置、姿态和 Marker。           |
