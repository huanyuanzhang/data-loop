---
status: done
owner: ebag
source_paths:
  - packages/suite-base/src/messageConverters/obstacleConverters.ts
  - packages/suite-base/src/messageConverters/obstacleConverters.test.ts
  - packages/suite-base/src/messageConverters/colors.ts
  - packages/suite-base/src/panels/ThreeDeeRender/SceneExtensionConfig.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/LeadVehicleEmFilter.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/LeadVehicleEmFilter.test.ts
  - packages/suite-base/src/panels/ThreeDeeRender/legendTopicMap.ts
  - packages/suite-base/src/panels/ThreeDeeRender/boardTopics.ts
  - packages/suite-web/public/autodrive-layouts.json
last_updated: 2026-09-09
---

# 领航车图层

> 用户帮助文档：[lead-vehicle-layer 使用说明](../../user-guide/business/3d-visualization/perception/em/lead-vehicle-layer.md)

领航车模型由 `PredictionLeadVehicles` topic 自身完整决定，不再生成
`lead_vehicle_model` synthetic topic，也不再依赖额外的挂车检测 topic。

```text
/perception/em/predictionleadervehicle
或 /slave/perception/em/predictionleadervehicle
  └─ PredictionLeadVehicles converter
       ├─ 固定尺寸牵引车
       ├─ 按 obstacle.length 推断的挂车
       ├─ 消息内嵌挂角
       ├─ 标签
       └─ 主预测轨迹
```

实现契约：

- 主板与从板真实 topic 走同一个专用 converter 分支；同 schema 的其他 topic 保留通用诊断样式；
- `prediction_obstacle.perception_obstacle.length` 是整车长度的唯一权威来源；
- 牵引车使用固定 `7.975 × 2.55 × 3.95m` 模型；整车长度大于 `7.975m` 时绘制挂车；
- `pred_v2v_hmi_veh_conf.vehicle_length` 和 `towing` 不参与几何或带挂判断；
- `tralier_valid=true` 且 `tralier_angle` 有效时采用消息内挂角，否则挂车仍显示但挂角回退为零；
- 默认 3D 布局直接打开主板 prediction topic，切换从板时由统一 topic 映射迁移显隐配置；
- 当前板 predictionleadervehicle topic 可见、`prediction_lead_vehicle` 非空且与 EM 接收时间绝对差不超过 150ms 时，普通 EM 图层过滤 `platoon_veh_order=0` 的重复领航车；过滤后的 marker 仍写回原 `/perception/em/obstacles` topic，不增加 3D topic。topic 关闭、数组为空、时间超窗、seek 或切板后均恢复普通 EM 对象。

> 产品思考见 [design.md](./design.md) · 技术实现见 [impl.md](./impl.md)
