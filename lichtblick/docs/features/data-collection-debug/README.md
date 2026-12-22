---
status: done
owner: dw
source_paths:
  - packages/suite/src/index.ts
  - packages/ws-protocol/src/FoxgloveClient.ts
  - packages/suite-base/src/players/types.ts
  - packages/suite-base/src/players/FoxgloveWebSocketPlayer/index.ts
  - packages/suite-base/src/players/TopicAliasingPlayer/TopicAliasingPlayer.ts
  - packages/suite-base/src/players/UserScriptPlayer/index.ts
  - packages/suite-base/src/components/MessagePipeline/types.ts
  - packages/suite-base/src/components/MessagePipeline/store.ts
  - packages/suite-base/src/components/PanelExtensionAdapter/PanelExtensionAdapter.tsx
  - packages/suite-base/src/context/PanelCatalogContext.ts
  - packages/suite-base/src/providers/PanelCatalogProvider.tsx
  - packages/suite-base/src/providers/CurrentLayoutProvider/index.tsx
  - packages/suite-base/src/util/isHttpsApp.ts
  - packages/suite-base/src/util/layout.ts
  - packages/suite-base/src/panels/DataCollectionDebug/
  - packages/suite-base/src/panels/index.ts
  - packages/suite-base/src/i18n/en/panels.ts
  - packages/suite-base/src/i18n/zh-CN/panels.ts
last_updated: 2026-09-09
---

# 数据采集调试面板

> 用户帮助文档：[data-collection-debug 使用说明](../../user-guide/panels/data-collection-debug.md)

> 产品思考见 [design.md](./design.md)
> 技术实现见 [impl.md](./impl.md)

## 架构图

```text
数据采集调试 Panel
        ├─► PanelExtensionContext.subscribe("/record_bag_st")
        │                         │ 主板/从板状态、磁盘、触发点
        │                         ▼
        │                    数据采集状态表
        │
        └─► PanelExtensionContext.sendSocketMessage
        ▼
MessagePipeline
        └─► UserScriptPlayer
                  └─► TopicAliasingPlayer
                              └─► FoxgloveWebSocketPlayer
                                            │
                                            ▼
                                   已建立的 WebSocket
                                            │ JSON 文本命令
                                            ▼
                                  车辆数据采集服务端
```

## 设计决策

| 决策           | 选择                        | 原因                                                             |
| -------------- | --------------------------- | ---------------------------------------------------------------- |
| 面板形态       | 独立内建 panel              | 可从 Add Panel 单独打开，不改变既有 3D 或诊断面板布局            |
| 平台可见性     | HTTP 车端可见、HTTPS 云端隐藏 | 现场数据采集控制属于车端调试能力，云端 HTTPS 不提供该入口             |
| 默认布局       | 默认隐藏、按需添加           | 常规 Drive 视图减少现场专属控件，调试分支保留默认入口               |
| 连接方式       | 复用当前 Foxglove WebSocket | 避免面板自行创建第二条连接，保持连接生命周期由数据源管理         |
| 指令格式       | 文本 JSON                   | 与车辆侧现有 `startCollect`、`stopCollect`、`markPoint` 操作兼容 |
| 状态来源       | `/record_bag_st`            | 使用车辆侧标准 `hmi_msgs/msg/HmiBagState` 提供实时状态           |
| 状态展示       | 主从板表格 + 触发点明细     | 与现场数据采集控制组件保持一致，便于定位磁盘和录包问题           |
| 空闲状态提示   | warning 实心高亮徽标        | 明确提醒现场人员数据采集尚未启动，避免与普通“无数据”灰色状态混淆 |
| 不支持的数据源 | 禁用按钮并显示状态          | 离线文件、Rosbridge 等连接没有该自定义控制入口                   |

## 子文档

| 文档                     | 内容                           |
| ------------------------ | ------------------------------ |
| [design.md](./design.md) | 产品目标、使用边界和后续方向   |
| [impl.md](./impl.md)     | 数据流、命令约定和维护注意事项 |
