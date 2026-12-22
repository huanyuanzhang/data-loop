---
order: 2
title: 内置类型
description: 参考 Lichtblick 消息架构使用的基本数据类型及其字段定义。
keywords: [内置类型, 基本类型, 消息架构, boolean, string, time]
---

# 内置类型

基本类型是消息架构的构成单元。

消息架构中的每个字段都有一个类型。该类型可以是另一个消息架构、枚举或下面介绍的基本类型：

---

## boolean

值为 `true` 或 `false`。

---

## bytes

原始二进制数据，在 JavaScript 中表示为 `Uint8Array`。

---

## enum

用作一组命名常量键的数字。

---

## float64

64 位浮点数。

---

## string

使用 UTF-8 编码的字符串。

---

## time

| 字段 | 类型 | 必填 | 描述 |
| --- | --- | --- | --- |
| `sec` | `uint32` | ✓ | 自 Unix 纪元以来的秒数 |
| `nsec` | `uint32` | ✓ | 自 Unix 纪元以来的附加纳秒数 |

> **注意：**Foxglove 的 Protobuf 架构使用包含 `seconds` 和 `nanos` 字段的 `google.protobuf.Timestamp` 表示时间值。但在用户脚本、消息转换器以及 Foxglove 的其他部分中，为与其他数据格式保持一致，时间值会显示为 `sec` 和 `nsec` 字段。

---

## duration

| 字段 | 类型 | 必填 | 描述 |
| --- | --- | --- | --- |
| `sec` | `int32` | ✓ | 秒偏移量 |
| `nsec` | `uint32` | ✓ | 纳秒偏移量（正方向） |

> **注意：**Foxglove 的 Protobuf 架构使用包含 `seconds` 和 `nanos` 字段的 `google.protobuf.Duration` 表示时长值。但在用户脚本、消息转换器以及 Foxglove 的其他部分中，为与其他数据格式保持一致，时长值会显示为 `sec` 和 `nsec` 字段。

---

## uint32

范围为 0 到 2³²−1 的非负整数。

---

## int32

范围为 −2³¹ 到 2³¹−1 的整数。
