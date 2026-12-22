# 产品设计：主从板 3D 可视化

> 技术实现见 [README.md](README.md) 与 [impl.md](impl.md)。

## 要解决的问题

Bridge 场景通常只连接一个板卡，云端或离线包则可能同时包含主板和从板数据。旧实现中的默认 3D topic、信息覆盖层和部分 SceneExtension 默认只读取主板名称，导致从板数据无法独立查看；若直接全局改名，又会丢失 `/slave` 这一关键诊断线索。

## 模式语义

- 主：显示主板的板卡专属 topic，共享 topic 保持可用。
- 从：显示从板专属 topic；从板未发布的结果不显示，只有业务明确确认的共享 topic 才沿用未前缀名称。

从板能力范围以 [slave-topics-confirmed.md](slave-topics-confirmed.md) 为准：A 表是从板自有 `/slave/...` 话题，主板故障时照常可发；B 表是主从共用同名未前缀话题，"只落主板"仅指落盘位置，不参与主从切换；C 表（如 safety_related_obstacles）从板尚未实现，保留预期映射但不作可用性承诺，数据缺失时不显示。

## 边界

普通 converter 按 schema 工作，不承担板卡解析。仅显式拒绝 topic 名称的 converter 增加精确从板分支。SceneExtension 只在输出确实由板卡专属输入决定时进行状态隔离；全为共享输入的扩展保持单实例。当前不提供主从同时叠加模式，避免信息覆盖层和板卡状态产生歧义。

当前 `/psc/state_output` 等未前缀 topic 按主从共享处理。从板 IP 自动识别尚未启用，手工全局切换作为判断异常时的可靠兜底。

## 后续方向

- 结合数据源 URL 与 topic 存在性给出推荐模式，但不覆盖用户手工选择。
- 为更多确认存在主从权威输入的 SceneExtension 增加板卡隔离。
- 若需要视觉区分叠加几何，可在 topic 配置层增加主从配色模板，不改变原始 topic。
