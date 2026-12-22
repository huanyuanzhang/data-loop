---
title: 遥操作面板
---

# 遥操作面板

遥操作面板可以通过向当前 ROS 系统直接发送 [geometry_msgs/Twist](https://docs.ros.org/en/api/geometry_msgs/html/msg/Twist.html) 或 [geometry_msgs/msg/Twist](https://github.com/ros2/common_interfaces/blob/master/geometry_msgs/msg/Twist.msg) Message，远程控制机器人。

## 使用前提

要使用方向控制界面远程移动机器人，请确认 Lichtblick 已通过原生 ROS 连接或 Rosbridge 建立连接。

## 常规设置

- **Message Frequency**：设置发布 `geometry_msgs/Twist` 或 `geometry_msgs/msg/Twist` Message 的频率。
- **ROS Topic**：设置发布 Message 的 ROS Topic。
- **Up Control**：选择参数（`linear`/`angular` 下的 `x`、`y` 或 `z`），并设置按下 Up 箭头时发送的值。
- **Down Control**：选择参数（`linear`/`angular` 下的 `x`、`y` 或 `z`），并设置按下 Down 箭头时发送的值。
- **Left Control**：选择参数（`linear`/`angular` 下的 `x`、`y` 或 `z`），并设置按下 Left 箭头时发送的值。
- **Right Control**：选择参数（`linear`/`angular` 下的 `x`、`y` 或 `z`），并设置按下 Right 箭头时发送的值。

## 支持的 Message 类型

要正常使用该面板，请确认连接的数据源提供兼容的 Message 类型。
