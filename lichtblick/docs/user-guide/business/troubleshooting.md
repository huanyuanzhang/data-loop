---
title: 常见问题排查
order: 8
---

# 常见问题排查

本页汇总"**某个东西没有出现 / 看不到**"的跨功能排查路径。先过一遍通用五问，再查分类速查表。

![从工作区、面板和时间轴定位问题](../images/workspace-overview.png)

## 通用五问（按顺序问）

1. **连上数据源了吗？** AppBar 无布局名右侧/底部播放条有连接指示；没连源，一切数据类 UI 都是空的。
2. **这个 topic 在数据源里存在吗？** 左侧栏 Topics 列表搜一下；不在列表 = 录包/服务端没发，前端一切设置都救不了。
3. **当前布局里有这个面板吗？** 「添加面板」能搜到 ≠ 已添加；布局各自保存面板与显隐。
4. **播放位置有消息吗？** 时间轴 seek 到数据段内；很多图层只在消息存在的时间窗内有内容。
5. **平台环境允许吗？** 部分面板只在 HTTP 车端/Electron 注册（诊断、数据采集调试）；部分能力只在桌面端可用（原生 H.265 硬解绑定）。

## 症状速查表

### 面板/菜单类

| 症状                      | 最可能原因                                        | 详细文档                                           |
| ------------------------- | ------------------------------------------------- | -------------------------------------------------- |
| 面板列表搜不到"诊断面板"  | HTTPS 云端不注册该面板（仅车端/桌面端）           | [车辆诊断面板](./panels/vehicle-diagnostics)       |
| 搜不到"数据采集调试"      | 同上，云端隐藏                                    | [数据采集调试面板](./panels/data-collection-debug) |
| 「帮助→文档」打不开 / 404 | Web 端需部署文档站到同域 `/help/`；离线环境不可达 | —                                                  |
| 语言选项里没找到中文      | 入口在设置 → General → Language                   | [语言设置](./getting-started/language-settings)    |
| 布局"升级提示"哪去了      | 只在默认布局版本 bump 后启动时出现一次            | [默认布局](./layouts/autodrive-layouts)            |

### 3D 图层类

| 症状                                 | 最可能原因                                                             | 详细文档                                                                                                                 |
| ------------------------------------ | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 图层过一会儿就整层消失               | 断更 1s 过期隐藏（实时流正常行为）                                     | [Topic 过期隐藏](./3d-visualization/common/topic-staleness)                                                              |
| 所有带 frame_id 的层都不出、报 TF 错 | `/sensorparam` 缺失或坐标系名对不上                                    | [SensorParams 标定处理](./3d-visualization/data-interface/sensorparams)                                                  |
| 仿真/回灌数据全被判过期              | 业务时间没同步改写 → 切「到达」时间基准                                | [时间轴与业务时间](./playback-and-timeline/timeline)                                                                     |
| 领航车没有挂车                       | 整车长度 ≤ 7.975m 不画挂车                                             | [EM 障碍物](./3d-visualization/perception/em/em-obstacles)                                                               |
| 轨迹只有短短一截                     | 历史轨迹固定只显示最近 50m                                             | [历史轨迹点](./3d-visualization/perception/em/track-history)                                                             |
| 没有红绿灯/抬杆                      | 场景里就没有该设施，或 `/perception/nn/tlr`、`/perception/nn/tan` 未录 | [红绿灯](./3d-visualization/perception/nn/traffic-light-state)、[抬杆](./3d-visualization/perception/nn/toll-gate-state) |
| 图例少了某层                         | 该 topic 无图例映射规则（宁缺勿错设计）                                | [3D 图例](./3d-visualization/common/legend)                                                                              |
| 覆盖层字段显示灰色 topic 名          | 配置的 topic 不在当前数据源                                            | [信息覆盖层](./3d-visualization/common/info-overlay)                                                                     |
| 覆盖层字段显示 `—`                   | topic 存在但该时刻无消息/无值                                          | [信息覆盖层](./3d-visualization/common/info-overlay)                                                                     |
| 切「从」后部分图层消失               | 缺失的从板 topic 不显示（不顶替）                                      | [主从板可视化](./3d-visualization/common/multi-board)                                                                    |
| 设置树里看不到 schema 类型           | 实验性功能开关未开 / 节点未展开                                        | [Schema Type 展示](./panels/schema-type-display)                                                                         |

### 视频/图像类

| 症状                             | 最可能原因                                                       | 详细文档                              |
| -------------------------------- | ---------------------------------------------------------------- | ------------------------------------- |
| H.265 相机画面黑屏               | 浏览器不支持/未启用 HEVC，GPU 链路失败                           | [H.265 视频解码](./panels/h265-video) |
| 桌面端提示部分图像硬件解码不可用 | Chromium 的 H.265 VA-API 路径不可用，原生 MPV 仍可按显卡选择硬解 | [H.265 视频解码](./panels/h265-video) |
| 画面播一阵冻一下又活             | 解码过载自恢复（丢 delta 等新关键帧）                            | [H.265 视频解码](./panels/h265-video) |
| 地图面板底图空白                 | 百度地图 SDK 代理不可达（离线/网络限制）                         | [百度地图面板](./panels/baidumap)     |
| 地图没有轨迹                     | 未勾选可转 LocationFix 的 topic 或定位值非法                     | [百度地图面板](./panels/baidumap)     |

### 数据与时间类

| 症状                               | 最可能原因                              | 详细文档                                                                      |
| ---------------------------------- | --------------------------------------- | ----------------------------------------------------------------------------- |
| 实时连接被浏览器静默拒绝           | HTTPS 页面不能连 `ws://`（混合内容）    | [WebSocket 远程数据源](./data-connectivity/websocket-remote)                  |
| 远程 ebag/mcap 打开极慢或失败      | 服务端不支持 HTTP Range 请求            | [ebag 与本地文件](./data-connectivity/ebag-local)                             |
| `.db3` 自定义类型 topic 全部被跳过 | 自定义 DB3 支持已废弃                   | 建议转 mcap/ebag                                                              |
| 智驾版本一直 `--`                  | 活动板无 `app_version` 消息或 data 为空 | [智驾版本提示](./getting-started/autonomy-version-indicator)                  |
| URL 打开不自动播                   | 数据源未就绪/参数值非法/时间超范围      | [URL 播放控制](./data-connectivity/url-playback)                              |
| 布局没同步                         | 未登录（云端同步以登录为前提）          | [登录](./data-connectivity/login)、[布局存储与同步](./layouts/layout-storage) |

## 还是排查不出来？

1. 打开右侧栏 Raw Messages 确认 topic 在该时刻有消息（消息在而 UI 没有，才可能是渲染问题）；
2. 记录：数据源文件/topic 名/板卡模式/时间基准/布局名/应用版本（AppBar「关于」）；
3. 带上述信息提给工具维护同学，或附复现文件。
