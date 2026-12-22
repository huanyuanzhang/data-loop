# 时间语义设计

> 技术实现见 [README.md](./README.md)。

## 目标

把播放器的时间轴与消息的业务时间分开：`receiveTime` 是播放、排序与 seek 的唯一依据；`eventTime` 仅用于 TF 和业务窗口。业务时间不可用时，显示仍继续按播放时间运行。

## 决策

| 决策                                                   | 原因                                                                                                                                 |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| 以 `MessageTimeInfo` 传递业务时间质量                  | 不让零值、畸形值或跨域值静默进入 TF / TTL。                                                                                          |
| 元数据携带 `eventTimeComparable`，多时间消息逐元素校验 | 顶层单一 eventTime 无法表达 TFMessage/MarkerArray 中多个 stamp；不做整包误抑制，converter 与 Renderer 原始入口都在消费前逐元素判断。 |
| 不在播放管线层因质量异常丢弃或重排消息                 | 时间元数据是诊断和消费降级，不改变播放器的事件顺序。                                                                                 |
| stale 业务时间在 3D 中不显示（2026-09-01）             | 滞后超过 5 秒的数据渲染出来是旧时刻的世界状态，比不显示更误导排障；static/event topic 豁免，开关与阈值在 `timePolicy`。              |
| 阈值集中在 `timePolicy`                                | 使每个 TTL 的数值和时间基准可审计。                                                                                                  |
| topic 分为 realtime、low-rate、event、static           | 配置、标定和低频心跳不应被通用 1 秒 stale 错误隐藏。                                                                                 |
| planning fence 使用稳定 id + lifetime                  | 避免 DELETEALL 抵消 lifetime，也能在对象数量减少时精确清理。                                                                         |
| canonical 前跳扣除单调到达间隔                         | 绝对比较会把正常网络停顿误判为时钟跳变；只拦截无法由实际经过时间解释的剩余前跳。                                                     |
| LeadVehicle cache 同时保存 receive/event time          | TTL 与未来判断必须遵循 timelineTime，TF/业务对齐才使用 eventTime，不能用一个字段承担两种语义。                                       |
| UserScript 输出重新判定而非复制输入 quality            | 脚本可能改写 header stamp；只继承时间域可比性，再根据输出消息重新提取，避免输入结论与输出内容不一致。                                |
| 提供全局业务时间 / 接收时间双模式                      | 正常数据保留业务时间语义；仿真回灌无法修正 `common_header` 时，可明确选择 ebag 落盘时间或实时到达时间，避免跨时钟域的 stale 误抑制。 |
| 接收时间模式保留原始业务字段                           | Raw Messages 仍需展示生产端数据；只改有效 `header.stamp` 与 `MessageTimeInfo`，不覆盖 `common_header.timestamp_sec`。                |

## 边界

`originstamp` 与 Legacy Info Overlay 不在本变更范围。时间基准在创建数据源时固定，切换设置后需重新打开文件或重新连接；这样避免运行中的离线反序列化缓存同时包含两套时间语义。真实数据分布已经用 `dump/pnc` 校准；planning 的最终画面对照仍需在运行应用后完成。
