## Context

见 [proposal.md](./proposal.md) 的问题说明与
[lead-vehicle-layer spec](./specs/lead-vehicle-layer/spec.md) 的行为合同。`LeadVehicles` 直接订阅
固定 prediction topic 并构造 `lead_vehicle_model` synthetic markers，因此不经过已经接入版本化
taxonomy 的通用 message converter；当前标签仍使用 legacy-only 的名称辅助函数。

分类策略已集中在 `objectTaxonomy.ts`：它从顶层 `common_header.version` 解析显式 semver 区间，
并为缺失、非法、预发布和未登记版本返回 legacy fallback。通用 prediction lead converter 已使用
这套策略，可作为合成图层的语义基准。

## Goals / Non-Goals

**Goals:**

- 合成层与通用 converter 对同一条 lead prediction 的 type/subtype 语义一致。
- 重用唯一的 taxonomy 策略与既有 fallback，避免在渲染扩展内复制版本规则或枚举表。
- 用直接覆盖 synthetic marker 文本的测试防止这一独立渲染路径再次遗漏。

**Non-Goals:**

- 不改变领航车的选车公式、模型几何、颜色、轨迹、topic 路由或时间新鲜度规则。
- 不扩展 taxonomy 支持范围，也不改变 OCC、TrailerDetection 或其他未纳入版本化 taxonomy 的消息。
- 不为每个嵌入 obstacle 支持独立版本；其版本继续继承 enclosing prediction message。

## Decisions

### 在构建 synthetic marker 时从外层消息解析 context

`buildLeadVehicleMarkers` 的输入已经是完整 prediction message，因此在这里从其
`common_header` 解出 taxonomy，并同时用于 label 的 type/subtype 名称。该位置让 context 的生命期
精确绑定缓存的 prediction 内容，也与普通 converter 的外层消息继承规则一致。

备选方案是把 context 在 prediction 缓存结构中单独保存。当前不采用，因为 marker 构建始终取得
原始 prediction message，重新解析是纯函数且不会改变缓存、时序或回放重建行为。

### 复用公开 taxonomy API，不保留 extension 私有的 legacy wrapper

扩展将导入 `resolveObjectTaxonomy` 与版本化名称辅助函数，替代仅适合未版本化调用方的
legacy wrapper。这样新版本范围、未知版本回退和未来 taxonomy 扩展都只需维护一个策略模块。

备选方案是仅在 v2 时对若干 subtype 值做条件映射。它会复制协议知识，无法正确处理版本边界与
未来版本，故不采用。

### 测试 synthetic output 而非仅测试 converter

测试将构造最小 prediction/PSC 输入并检查 `lead_vehicle_model` 的文本 marker：相同 `sub_type`
在 legacy 与 v2 消息中分别显示两种预期类别，并保留无法识别版本的 legacy fallback。通用 converter
已有覆盖但无法验证 extension 绕过 converter 时的行为。

## Risks / Trade-offs

- [合成层重建时错误使用最新消息的版本] → 从用于当前构建的缓存 prediction message 解析，确保
  seek/backfill 重建仍保留该消息自己的版本。
- [包装式 `sub_type` 被当作对象字符串化] → 继续使用集中式枚举值读取逻辑，与通用 converter
  接受直接数值和包装对象的方式一致。
- [文档只说明通用 converter，未来再次遗漏 extension] → 在领航车长期文档中明确其 taxonomy
  继承规则，并加入 extension 定向测试。

## Migration Plan

1. 接入集中 taxonomy context 并替换 synthetic label 的 legacy 名称调用。
2. 执行新增的 legacy/v2/fallback 定向测试以及受影响 package 的轻量 TypeScript 检查。
3. 同步领航车长期文档并运行 feature 文档校验。
4. 若需回滚，恢复 synthetic label 使用 legacy 名称辅助函数即可；不会影响消息格式、缓存或普通
   converter。
