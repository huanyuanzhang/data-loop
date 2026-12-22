---
title: 数据采集调试面板
feature_id: data-collection-debug
order: 3
source_paths:
  - packages/suite-base/src/panels/DataCollectionDebug/
  - packages/suite-base/src/util/isHttpsApp.ts
ai:
  capabilities:
    - panel.create
    - topic.sample
---

# 数据采集调试面板

![数据采集调试面板示例](../../images/data-collection-debug.png)

## 功能是什么

面向现场调试的数据采集（录包）控制与状态面板：展示主板/从板采集状态、磁盘占用、触发点信息，并可直接向车端数据采集服务下发 JSON 命令（开始/停止采集等）。

## 入口与按钮位置

1. 添加面板 → 搜索 **数据采集调试**（仅车端环境注册，见下）。
2. 面板上半部为采集状态表（来自 `/record_bag_st` topic）；操作按钮通过面板内控件向已建立的 WebSocket 连接发送命令。

## 展示逻辑与"为什么看不到"排查

1. **面板列表里没有它**：该面板**只在 HTTP 车端环境注册，HTTPS 云端隐藏**（同诊断面板的平台边界逻辑）。在云端部署下找不到属预期。
2. **状态表为空**：`/record_bag_st` 没有消息——确认已连接车端数据源、车端采集服务在运行。
3. **命令发了没反应**：面板通过当前活动的 WebSocket 连接发送；未连接或连接断开时命令无法送达，检查底部连接状态。
4. **主板/从板列缺失**：对应板卡未上报状态。

## 技术备注

- 状态订阅走 `PanelExtensionContext.subscribe("/record_bag_st")`；命令下发走 `sendSocketMessage` → MessagePipeline → FoxgloveWebSocketPlayer 的既有 WebSocket 通道，不另建连接。
- 平台判定：`packages/suite-base/src/util/isHttpsApp.ts`。
- 功能文档：`docs/features/data-collection-debug/`
