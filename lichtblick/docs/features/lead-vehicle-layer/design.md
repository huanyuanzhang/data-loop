# 领航车图层 — 产品思考

> 技术实现见 [README.md](./README.md)

## 设计目标

领航车展示应与数据所有权一致：一条 `PredictionLeadVehicles` 消息已经包含车辆几何、预测轨迹和挂角状态，因此一个原始 topic 就能生成完整画面。3D 配置直接控制真实 topic，排查时也能明确看到当前使用的是主板还是从板数据。

## 设计决策

- 使用 canonical `PredictionLeadVehicles` converter 内的精确 topic 分支，不注册重复 schema converter；
- 去掉 SceneExtension、synthetic topic、跨 topic trailer history 和 seek join；
- 不信任未正确赋值的 HMI `vehicle_length/towing`，用内嵌 EM obstacle 的整车长度判断是否带挂；
- `tralier_valid` 只表示挂角能否采用，不否定由整车长度确认的挂车存在性；
- 默认布局直接打开原始 prediction topic，主从板切换沿用统一 resolver；
- EM 中 `platoon_veh_order=0` 的车辆仅在对应 prediction topic 可见且 `prediction_lead_vehicle` 非空时作为重复实体过滤；关闭 prediction 图层、收到空数组或切换播放位置后由 EM 恢复显示。

## 局限

prediction 与 EM 在同一个 render frame 内的到达顺序不固定，回放预加载还可能先转换未来消息。`LeadVehicleEmFilter` extension 在每个播放帧读取 `currentTime`，只让接收时间不晚于当前播放位置的 prediction 参与匹配；然后从主/从板独立历史中选择与 EM 接收时间绝对差最小且不超过 150ms 的样本。过滤后的完整 MarkerArray 覆盖写回原 EM topic，因此不会产生难以解释的派生 3D topic。topic 显隐、切板、seek 和面板卸载会清空 extension 状态，避免重新显示或跳转后沿用旧数量。

牵引车尺寸和轴距参数仍是固定车型参数；车型发生变化时需要将其配置化。UTM 特殊坐标分支不在当前范围内。
