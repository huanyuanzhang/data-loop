# Timeline 统一时间语义修改大纲

> 状态：规划中。详细行为契约与任务以 `openspec/changes/unify-timeline-time-semantics/` 为准。

## 修改目标

- 明确区分播放时间 `timelineTime`（现字段 `receiveTime`）与业务时间 `eventTime`。
- 统一业务时间的提取、质量判定、fallback 与传播方式。
- 收敛分散在 player、3D renderable 和 converter 中的时间阈值及时间域。
- 修复已确认的 TF、缓存 TTL、未来消息与低频 topic 闪隐问题。
- 增加按 topic 的时间质量、乱序和延迟统计，便于诊断真实数据。

## 分阶段修改

### P1：时间元数据与集中策略

- 为内置 player 产生的 `MessageEvent` 增加完整 `timeInfo`：`eventTime`、来源和质量。
- 支持 `valid`、`missing`、`zero`、`malformed`、`future`、`stale`、`incompatible-domain`。
- 新增统一有效取时 API；无效业务时间回退 `receiveTime`。
- 新增 `timePolicy`，集中维护阈值、比较时间域、topic 分类及时间域可比较性。
- 保证 schema converter 转换后继续传播 `timeInfo`。

### P2：时间观测与诊断

- 按 topic 统计发布间隔、质量分布和可比较时间域内的时间差。
- 记录有效业务时间的乱序次数与最近异常；只诊断，不重排或丢弃消息。
- 在 MessagePipeline 调试状态暴露最近样本和聚合统计。
- 使用真实 bag/bridge 数据校准阈值和 topic 分类。

### P3：行为收敛与缺陷修复

- PointCloud、LaserScan、Camera、Image、Grid、SceneEntity、Occupancy 等动态 renderable 不再以 epoch 0 查询非 frame-lock TF。
- SensorFrame 的无效业务时间自动 fallback，并统一 active/retire 窗口。
- TrafficSignalStopLines 补齐未来消息检查。
- TrafficControlAnchors/TollGates 使用显式 persistent/max-age 策略，不再刷新 `receiveTime` 绕过 stale。
- canonical clock 使用更新前快照判定前跳/回退，并明确首条定位消息的初始化规则。
- 修正 converter cache 中混淆业务时间与接收时间的字段命名和取时方式。
- 为低频、事件和静态 topic 建立分类，避免固定 1 秒阈值误判。
- 完成 renderable/converter 取时路径的全量残留审计。

### P4：Planning fence 生命周期单轨化

- 移除“每帧 `DELETEALL` + converter 内 300ms 缓存回填”的双轨机制。
- 使用稳定 `namespace + id`、Marker lifetime 和精确 DELETE 管理生命周期。
- 300ms 保留按播放时间轴计算，业务时间只用于 TF 对齐。

### 渲染帧协调

- 多条 Bridge 消息先进入队列，再批量提交，不要求一条消息对应一帧。
- 一次 `startFrame` 到 `endFrame` 使用统一的 `currentTime` 快照。
- 重复 `requestAnimationFrame` 请求合并；普通 3D 保持约 30 FPS 边界。
- 新消息、时间变化、配置/相机变化和 seek 可触发渲染；无状态变化时不持续空转。
- seek 即使前后时间值相同也必须强制刷新，stale/TTL 在帧提交阶段统一判断。

### P5：文档与归档

- 更新本目录 README 的目标模型、问题处置状态、阈值表和源码范围。
- 新增 `impl.md`，记录最终数据流、策略键、诊断入口和维护要点。
- 更新 `docs/INDEX.md`（适用时），并通过 `bash scripts/check-feature-docs.sh timeline`。

## 明确不处理

- 不增加 `originstamp` 的消费、诊断或展示入口。
- 不改造 Legacy Info Overlay。
- 不处理障碍物 track 跳变、近距杂波等上游数据质量问题。
- 不按业务时间重排或丢弃消息。
- 不引入 `publishTime` 或 `common_header.lidar_timestamp` 参与本轮时间语义。

## 验收重点

- 四个内置归一化入口均生成完整 `timeInfo`，converter 转换后元数据不丢失。
- 无效或不可比较的业务时间不会用于 TF、TTL 或 canonical clock 推进。
- Bridge 前跳判定基于 canonical 更新前快照，不存在“先推进再自证有效”。
- 低频 topic、SensorFrame、交通控制层和 planning fence 的生命周期符合集中策略。
- 时间诊断能查询最近样本、质量分布、有效时间差和乱序摘要。
- 取时消费者审计无未解释的 epoch 0 或直接业务时间读取路径。
- 突发消息批量、同帧时间一致性、RAF 合并、空闲不重绘和同值 seek 刷新均符合渲染帧协调规则。
