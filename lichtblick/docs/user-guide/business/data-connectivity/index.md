---
title: 数据接入总览
order: 0
---

# 数据接入总览

![打开数据源对话框](../../images/data-source-dialog.png)

Lichtblick 的入口第一步是连接数据源（统一从「文件」菜单发起）：

| 场景 | 方式 | 文档 |
|---|---|---|
| 回看本地录包 | 文件 → 打开本地文件…（`.mcap` / `.ebag` / `.db3` / `.rosbag`） | [ebag 与本地文件](./ebag-local) |
| 直接播远程文件 | 粘贴 HTTP(S) 文件链接（Range 流式，边下边播） | [ebag 与本地文件](./ebag-local#远程文件) |
| 实时连车端/桥接 | 文件 → 打开连接… → Foxglove WebSocket (`ws://` `wss://`) | [WebSocket 远程数据源](./websocket-remote) |
| 门户账号登录（启用布局云同步） | 右上角设置菜单 → 登录 | [登录](./login) |

用 URL 直接分享"打开即播"的链接见 [URL 播放控制](./url-playback)。
