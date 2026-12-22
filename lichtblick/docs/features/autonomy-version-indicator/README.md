---
status: done
owner: dw
source_paths:
  - packages/suite-base/src/components/AppBar/AutonomyVersion.tsx
  - packages/suite-base/src/components/AppBar/index.tsx
  - packages/suite-base/src/components/MessagePipeline/
  - packages/suite-base/src/panels/ThreeDeeRender/boardTopics.ts
  - packages/suite-base/src/i18n/en/appBar.ts
  - packages/suite-base/src/i18n/zh-CN/appBar.ts
last_updated: 2026-09-09
---

# 智能驾驶版本提示

> 用户帮助文档：[autonomy-version-indicator 使用说明](../../user-guide/getting-started/autonomy-version-indicator.md)

> 产品思考见 [design.md](./design.md)
> 实现细节见 [impl.md](./impl.md)

## 架构图

```text
活动板 app_version { data }
        │ partial subscription，fields=["data"]
        ▼
MessagePipeline
        │ app-bar-autonomy-version subscriber
        ▼
AutonomyVersion
        │ 下划线前缀提取
        ▼
AppBar 右侧真实版本高亮文字 ──► dviz 软件构建版本
```

## 设计决策

| 决策     | 选择                                             | 原因                                                   |
| -------- | ------------------------------------------------ | ------------------------------------------------------ |
| 数据来源 | 主板 `/app_version`；从板 `/slave/app_version`   | 与当前查看板卡的软件版本保持一致                       |
| 展示位置 | 软件构建版本左侧                                 | 同一区域同时核对车端版本和可视化工具版本               |
| 取值规则 | `data` 第一个 `_` 之前                           | 从 `V2.6.1-26W33-RD_E1801_3731` 得到 `V2.6.1-26W33-RD` |
| 视觉层级 | 标签弱化、真实版本值用较大字号的高对比亮红色粗体 | 不使用背景和发光阴影，保证版本文字清晰醒目             |
| 订阅方式 | partial、仅 `data` 字段                          | 不预加载历史，不引入与数据长度相关的内存占用           |
| 无有效值 | 显示 `--`                                        | 保留固定位置，并明确当前尚未收到版本消息               |

## 子文档

| 文档                     | 内容                     |
| ------------------------ | ------------------------ |
| [design.md](./design.md) | 产品目标、展示选择与限制 |
| [impl.md](./impl.md)     | 订阅、解析及生命周期实现 |
