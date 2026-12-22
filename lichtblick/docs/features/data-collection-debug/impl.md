# 实现细节

> 产品设计见 [design.md](./design.md)
> 整体入口见 [README.md](./README.md)

## 关键数据流

1. `DataCollectionDebug` 通过 `PanelExtensionContext` 获取 `sendSocketMessage`。
2. `PanelExtensionAdapter` 将当前 `MessagePipelineContext` 的能力转给 panel；没有对应 player 能力时不暴露该函数。
3. `MessagePipeline` 将字符串转发到当前 `Player.sendSocketMessage`。
4. `UserScriptPlayer` 和 `TopicAliasingPlayer` 仅在其底层 player 支持该方法时，条件透传 `sendSocketMessage`；这既保留 WebSocket 控制能力，也避免离线数据源误启用控制按钮。
5. `FoxgloveWebSocketPlayer` 调用 `FoxgloveClient.sendRawMessage`，由 `FoxgloveClient` 使用已经连接的底层 WebSocket 发送文本。

## 平台可见性

- `PanelInfo.hideOnHttps` 标记 HTTPS 环境隐藏的内建面板，`PanelCatalogProvider` 在 HTTPS 下过滤 `DataCollectionDebug`。
- `autodrive-layouts.json` 仍由不同部署环境共用；`CurrentLayoutProvider` 在 HTTPS 加载默认布局和已有布局时，通过 `removePanelTypesFromLayout` 删除该面板及 Tab 内嵌布局引用。
- HTTP 车端和 Electron 不执行该 HTTPS 裁剪；bundled layout v44 起不再默认放置 `DataCollectionDebug`，面板仍可从 Add Panel 手动添加，`debug_tool` 分支保留含该面板的默认布局。

## 状态数据流

1. panel 订阅 `/record_bag_st`，按 `latest-per-render-tick` 取每个渲染周期的最新消息，并监听 `currentFrame`。
2. `HmiBagState` 按 `hostname` 合并到内存中的主板/从板状态表，避免某一块板卡消息更新时清空另一块板卡的状态。
3. `record_st === false` 映射为空闲；`record_st === true` 且 `data_err_st === true` 映射为错误；其余运行状态映射为运行中。空闲使用 warning 色实心徽标和警告图标，明确表示采集尚未启动；无数据仍保持灰色。
4. `disk_space` 和 `dist_free_space` 是字节数，面板换算为 GB 并计算使用率；字段名 `dist_free_space` 保持车辆消息中的原始拼写。
5. `trigger_point_list` 映射为可展开的触发点表，`trigger_point_st` 为 `1` 时显示运行、为 `2` 时显示完成。
6. 播放跳转时清空缓存状态，防止跳转后继续展示旧板卡数据。

状态消息字段映射如下：

| HmiBagState 字段     | panel 字段            | 用途                     |
| -------------------- | --------------------- | ------------------------ |
| `hostname`           | `key` / `isMainBoard` | 合并状态、显示主板或从板 |
| `current_bag_name`   | `bagName`             | 录包名称                 |
| `current_conf_name`  | `configName`          | 配置名称                 |
| `disk_space`         | `diskSpace`           | 磁盘总容量               |
| `dist_free_space`    | `diskFreeSpace`       | 磁盘剩余容量             |
| `trigger_point_list` | `triggerPoints`       | 触发点明细               |

## 命令约定

| 操作     | JSON                                                        |
| -------- | ----------------------------------------------------------- |
| 开始采集 | `{"op":"startCollect","type":"All"}`（`type` 使用下拉框值） |
| 结束采集 | `{"op":"stopCollect"}`                                      |
| 打点     | `{"op":"markPoint"}`                                        |

采集类型值为 `All`、`Pnc`、`Em`、`MapCollect`、`Localization`、`DataRecord`、`Calib`。

命令发送成功或失败时使用全局 message 弹出反馈，不在操作按钮下方占用固定提示行；采集状态仍以 `/record_bag_st` 为准。

## 维护注意事项

- 不要在 panel 内通过 `new WebSocket()` 创建连接，否则会绕过当前数据源的重连和生命周期管理。
- 新增 Player 包装层时必须条件透传 `sendSocketMessage`：不能无条件声明可调用方法，否则不支持控制的底层数据源也会被识别为可用。
- `sendSocketMessage` 是可选能力，新增 Player 时不需要实现；只有确认底层协议支持原始 JSON 文本时才应实现它。
- `FoxgloveClient.sendRawMessage` 不参与 Foxglove 控制消息解析，只负责把文本原样写入当前 socket。服务端需要同时接受对应的自定义命令。
- 面板只将“发送成功”作为控制反馈，采集状态以 `/record_bag_st` 为准。若协议增加命令回执，应在 player 或独立 topic 中接入，而不是在 panel 内监听底层 WebSocket。
- 打点按钮只依赖当前数据源是否支持 `sendSocketMessage`，不再根据 `/record_bag_st` 判断是否处于采集中；是否允许打点由车辆侧服务端处理。
