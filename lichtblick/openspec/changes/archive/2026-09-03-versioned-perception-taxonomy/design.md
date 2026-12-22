## Context

现有 3D converter 将 EM、SensorFrame 与 NN 的原始分类数值直接查固定旧表；分类表和
显示逻辑分散在 `obstacleConverters.ts` 与颜色辅助函数中。消息已通过顶层
`common_header.version` 声明协议版本，而指定的 v2 NN `type` 字段不再遵循旧 NN 映射。
动机和范围见 [proposal.md](proposal.md)，行为合同见
[perception-3d-visualization spec](specs/perception-3d-visualization/spec.md)。

## Goals / Non-Goals

**Goals:**

- 以 semver 半开区间集中选择分类策略，避免 converter 自行比较版本字符串。
- 将 EM `type`、EM `sub_type` 和 NN `type` 的字段角色显式建模。
- 保持旧录包视觉结果，且在 SensorFrame 的增量缓存中保留分类上下文。
- 在源码和长期文档中留下 topic—schema 对照。

**Non-Goals:**

- 不修改 proto、不生成 ROS2 DB3 schema，也不处理 DB3 数据源。
- 不改变 `OccObstacles`、`OccPolygons`、`TrailerDetection`、NN `Boxes3D` 的行为。
- 不假定 v3 与 v2 映射兼容；未取得协议表前不启用 v3 映射。

## Decisions

### 使用现有 semver 依赖和显式区间注册表

复用项目的 `semver@7.7.2` 对严格合法的版本字符串求值。策略表采用互不重叠的范围，当前为
`<2.0.0` 与 `>=2.0.0 <3.0.0`；解析不到规则的版本进入带诊断的 legacy 回退。

选择显式上界而不是 `>=2.0.0` 无限套用 v2，避免未来主版本改变数值语义时被静默误读。
收到 v3 契约后，只需新增 `>=3.0.0 <4.0.0` 策略和映射表。

备选方案是每个 converter 判断 `version === "v2.0.0"`，但它会重复规则、无法表达版本区间，
且容易遗漏新 topic，故不采用。

### 以 taxonomy context 解码，不向全局颜色工具泄漏原始数字

新增分类模块负责：版本解析、包装/直接数值读取、旧/新名称映射，以及归一化后的视觉类别。
converter 取得 taxonomy context 后再请求名称或颜色；EM 与 NN 的同一原始数字不会被混淆。

NN context 明确声明字段角色：legacy 为 `legacy-nn-type`，v2 为 `em-v2-subtype`。NN 仍由
来源决定固定颜色，因此 v2 只改变类型文字，不改变 FUOD/FU25D/LOD 的颜色。

备选方案是将新版数值塞入旧 `colorForObstacle` 表；这会把协议版本知识散入通用辅助函数，
并可能影响未纳入范围的 `OccObstacles`，故不采用。

### SensorFrame 版本跟随缓存对象

`SensorFrameMessage` 在一个 topic 内按 source 缓存增量对象。缓存条目增加不可变的 taxonomy
context（或等价版本标识），渲染时由对象条目读取，不读取最新消息的上下文。这样旧对象与 v2
对象可在 TTL 内共存。

### topic 注释是维护索引，不是运行时路由

converter 仍以 schema 注册，topic 注释记录实际录包确认的发布约定。运行时不建立 topic 白名单，
防止上游重命名同 schema topic 时 converter 失效；NN 的既有来源颜色匹配逻辑保留。

## Risks / Trade-offs

- [上游发送无效或未登记版本] → 安全回退旧映射，并通过一次性诊断提示追踪数据契约问题。
- [版本策略重叠] → 注册表在初始化时校验规则顺序/覆盖，并在测试中覆盖边界版本。
- [SensorFrame 缓存遗漏 context] → 用跨版本增量消息的定向测试验证每个缓存对象独立解释。
- [误扩展到 OCC] → 为 `OccObstacles` 保留原函数调用，并添加不变性测试。

## Migration Plan

1. 先加入纯分类策略和定向测试，不改变未接入 converter 的行为。
2. 分别接入 EM、prediction、SensorFrame 和三个 NN Objects topic。
3. 用旧版与 v2 录包/fixture 复核 label、颜色和缓存结果。
4. 若需回滚，移除各 converter 的 context 接入即可恢复旧映射；旧映射表和原有 topic renderer 均继续保留。
