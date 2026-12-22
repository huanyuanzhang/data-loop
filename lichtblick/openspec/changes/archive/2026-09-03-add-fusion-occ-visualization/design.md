## Context

详见 [proposal.md](proposal.md)。现有 `SensorFrameMessage` converter 按
`event.topic + sensor source` 缓存对象、marker identity 和 Radar 渲染槽位，服务于
`/perception/em/inner/obstacles` 的异步多源合并。Fusion OCC 与其共用 schema，但上游仅将
融合跟踪结果写入 `frame.tracked_objects`，并以 `center`、`velocity` 和 `polygon` 定义目标几何。

## Goals / Non-Goals

**Goals:**

- 在单一 schema 注册入口中按精确 topic 分派 Fusion OCC 和既有 SensorFrame 行为。
- 为 Fusion OCC 构造直观、独立可控且稳定的 polygon、速度和 ID marker。
- 使 Fusion OCC 和 inner topic 的缓存、删除和 3D 设置互不影响。

**Non-Goals:**

- 不改变 SensorFrame schema、上游发布器或其他 topic 的渲染风格。
- 不为 Fusion OCC 绘制 3D bbox、语义分类、Radar slot 或跨帧对象缓存。
- 不修改通用 extension converter 注册协议。

## Decisions

### 在现有注册 converter 内按精确 topic 分派

`RegisterMessageConverterArgs` 按源 schema 和目标 schema 选择 converter，注册项没有 topic
matcher；同 schema、同 `MarkerArray` 输出的两个注册项不能形成“第一个返回 undefined 后再尝试
另一个”的 fallback。故保留一个注册入口，在其最前面识别标准化后的
`/perception/nn/fusion_occ` 并调用独立的 Fusion OCC 渲染函数。

替代方案是让 custom extension 注册第二个 converter，但会与内置 converter 竞争同一 schema，且
无法回退到 inner converter，故不采用。

### Fusion OCC 每帧全量刷新，不进入 SensorFrame 多来源缓存

Fusion OCC 从当前消息的 `tracked_objects` 构造完整 marker 集，并以该 topic 的 `DELETEALL`
清理上一帧遗留 marker。它不读取或写入 SensorFrame 的 layer cache、marker identity map 和
Radar slot map。

替代方案是复用现有 source cache 并将 Fusion OCC 视为 generic source；这会把它纳入 300ms TTL，
并且按照 center/size/theta 生成不符合上游语义的 bbox，故不采用。

### polygon 为主几何，速度与 ID 使用独立 namespace

polygon 至少三个点时绘制为保留原始 z 坐标的闭合线环；速度箭头从 center 出发并使用 velocity
的 x/y 分量决定方向，静止阈值以下不绘制。ID 标签优先取 `track_id`，非法或缺失时回退 `id`，再
回退数组下标以确保 marker 可管理。三种元素使用独立 `fusion_occ/*` namespace。

替代方案是复用 `edge` namespace 或以 bbox 估算 polygon；前者不能单独隐藏，后者会丢失上游
polygon 数据，故不采用。

## Risks / Trade-offs

- [上游 polygon 不满足三个点] → 跳过闭合轮廓，保留可用标签；两点数据可按折线安全显示。
- [速度字段缺失、非有限或接近零] → 不生成箭头，避免 NaN 和零长度 marker。
- [全量刷新增加 marker 更新量] → Fusion OCC 数据为完整 tracked object 帧，且避免了缓存一致性与
  过期清理的复杂度；实施时仍以稳定 ID 组织 marker，便于渲染器更新。
- [topic 名带多余前导斜杠] → 复用项目的 topic 标准化函数后再做精确比较。

## Migration Plan

1. 添加专用 helper 与 topic 分派，同时保留既有 inner 逻辑不变。
2. 使用 converter 单元测试验证目标几何、topic 隔离和 inner 回归。
3. 同步长期 feature 文档并运行文档检查；如需回滚，移除精确 topic 分派即可恢复既有 schema 默认行为。
