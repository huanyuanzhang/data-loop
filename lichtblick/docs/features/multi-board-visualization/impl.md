# 实现细节：主从板 3D 可视化

> 产品与范围说明见 [README.md](README.md) 与 [design.md](design.md)。

## 中央路由

`boardTopics.ts` 定义 `BoardMode`、活动板卡、显式 canonical-to-source 映射、共享 topic、订阅过滤和 overlay 消息投影。从板能力范围以 [slave-topics-confirmed.md](slave-topics-confirmed.md) 为准：A 表为从板自有映射，B 表共用 topic 在主从模式解析为同一名称且不参与切换，excel 清单中已证实错误的映射（hu_req、ins_imu_data、hmi_interface、platoon/config、record_bag_st、v2v_comm_status）已从 `SLAVE_TOPIC_OVERRIDES` 删除。C 表（如 `/slave/perception/em/safety_related_obstacles`）从板尚未实现，保留预期映射，数据缺失时自然不显示。`/data_interface/chassis/chassis_info` 显式映射到实际的 `/slave/data_interface/chassis/chassis_info`。

前向 4D 雷达的 canonical `/data_interface/sensor/front_4d_radar` 显式映射到
`/slave/data_interface/sensor/front_4d_radar`；`FrontFourDRadar` 同时按活动板路由雷达和
`/localization/output`（从板为 `/slave/localization/output`），切板时清除两路 retained state。

路由只用于需要 canonical 输入的旧 overlay 和全局模式过滤，不改写传入的 `MessageEvent.topic`。

## Renderer 与普通图层

AppBar 将模式持久化到 `AppSetting.BOARD_VIEW_MODE`。`ThreeDeeRender` 同步到 `Renderer.boardMode`；切换时清理旧 renderable 和订阅队列，并触发 schema/topic subscription 重新计算。默认布局同时配置主从真实 topic，因此同一套 converter 根据当前模式只接收主板或从板消息。

模式变化还会对用户给出的全部主从对应 topic 成对迁移 `visible` 状态：目标板卡对应 topic 继承当前 layout 的可见状态，原板卡 topic 设为隐藏。内置 layout 会从主板配置补齐对应从板项，因此 namespace、颜色等默认设置保持一致。明确同名的共享 topic 和 `/psc/state_output` 不参与切换。

Safety Guardian 的两个 legacy overlay 共用 canonical `/pnc/safety_guardian`，从板模式显式解析为 `/slave/pnc/safety_guardian`。

## 信息覆盖层

底层缓存仍按原始 topic 保存。legacy alias 调用旧 builder 前投影回 canonical key；普通配置路径（如 `/pnc/planning.latency_stats...`）只替换 topic 部分，字段表达式保持不变。

legacy overlay 输入使用 partial subscription：顺序播放时逐条消费消息，seek 或订阅变化时由播放器回填当前位置之前的最新消息，不再把全部历史原始消息保存在面板 `allFrames`。seek、路径变化和板卡切换会先清空跨 topic retained state，再接受回填消息，防止未来时刻或旧板卡数据泄漏。Max/Mean 等累计统计从新的播放段重新起算；若需要完整文件区间统计，应使用独立的流式聚合结果，而不是恢复原始消息全量预加载。

`BlockLoader` 在 full-preload topic 被取消或订阅参数变化时立即从 block cache 删除旧消息并发布新的 progress，避免已隐藏图层的数据一直驻留到缓存满载。该清理不改变仍在订阅的 TF、Plot 或其他 full-preload topic。

MCAP 和 ebag 都通过 `IterablePlayer` 进入上述订阅与 block cache 路径，因此该浮层策略对两种离线文件格式一致生效；MCAP 的 indexed source 另外提供按 topic 的倒序 seek 回填，unindexed source 仍保留其全文件读入和 1GB 限制。

## AEB SceneExtension

`AebTargets` 只维护活动板的一套快照，并固定发布 `safety_aeb_targets`。主板关联 `/perception/em/safety_related_obstacles` 与 `/perception/em/obstacles`；从板仅关联各自的 `/slave/...` 输入。未前缀 selector 不作为从板 fallback，避免云端把主板 safety ID 与从板几何关联。扩展采用 latest-snapshot join，障碍物几何拥有输出 frame 和时间，`startFrame()` 发布完整 `DELETEALL + replacement` MarkerArray。

模式切换和 seek 沿用 Renderer 的清理生命周期，防止旧板卡 synthetic marker 残留。

## 布局与兼容

内置 3D 配置从已有主板 topic 克隆从板 topic 配置；AEB 主从共用同一个 synthetic topic。`LeadVehicles`、`TrackHistory`、`TrafficLights`、`FrontFourDRadar` 的板卡专属输入（自车定位 `/localization/output` ↔ `/slave/localization/output` 等）在订阅和 handler 两层按当前模式经 `resolveBoardTopic` 校验，切板时清除跨板缓存。依赖链没有完整从板来源的 SceneExtension 不做局部替换，避免跨板关联。布局版本与 `MAX_SUPPORTED_LAYOUT_VERSION` 同步提升到 62。`pncSafetyConverter` 精确接受 `/slave/pnc/safety_control`，不引入通用前缀剥离。

## 验证

- Prettier 已覆盖全部改动文件。
- `git diff --check` 通过。
- 定向 suite-base TypeScript 检查未报告本功能文件错误；仓库现有 stories/tests 因缺失 `test/mocks` 模块仍有基线错误。
- 按项目约定未运行 Jest，未启用 CDP。
