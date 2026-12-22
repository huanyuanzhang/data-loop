# 智能驾驶版本提示 — 实现细节

> 产品设计见 [README.md](./README.md)

## 数据流

1. `AutonomyVersion` 根据全局板卡模式选择 `/app_version` 或 `/slave/app_version`，并检查当前数据源是否包含该 topic。
2. topic 可用时，以固定 subscriber id `app-bar-autonomy-version` 注册 partial 订阅，只请求 `data` 字段。
3. MessagePipeline 将最新消息投递到该 subscriber 的 `messageEventsBySubscriberId`。
4. 组件从最新消息向前查找有效字符串，并截取第一个 `_` 之前的内容。
5. AppBar 在软件构建版本左侧渲染高亮徽标；切换 player 或板卡时先清空旧值。
6. 组件卸载或 topic 消失时，将该 subscriber 的订阅置空。

## 消息约定

```json
{
  "data": "V2.6.1-26W33-RD_E1801_3731"
}
```

展示值为 `V2.6.1-26W33-RD`。如果字符串不包含下划线，则展示完整的非空字符串。

## 维护注意事项

- 保持 `preloadType: "partial"`，版本提示不需要历史消息。
- 不要直接读取 `playerState.activeData.messages`，独立 subscriber 才能保证 MessagePipeline 正确合并订阅。
- 新数据源的 `playerId` 变化时必须清空已有版本，避免跨连接显示陈旧信息。
