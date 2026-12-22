---
title: Localization Pose 定位姿态
sidebar_topic: /localization/output
order: 38
feature_id: perception-3d-visualization
source_paths:
  - packages/suite-base/src/messageConverters/laneAndPathConverters.ts
last_updated: 2026-09-14
---

# Localization Pose 定位姿态

保持 `ego_model`，只打开使用定位 Pose schema 的 topic。截图暂使用站位图，正式截图需展开姿态图元和图例。

## 数据组成与渲染规则

`localizationPoseConverter` 将定位位置和姿态转换为 3D 位姿/方向图元；它不同于供 Map 面板使用的经纬度 `LocationFix` converter。

### 字段到图元的渲染逻辑

`LocalLocalizeResult.position.{x,y,z}` 和 `rotation.{qx,qy,qz,qw}` 被直接包装为 `foxglove.PoseInFrame`，输出时间取消息有效时间，输出 `frame_id` 固定为 `local`；这条 converter 不生成 MarkerArray。缺失字段按当前实现回退位置 0、四元数 `w=1`，所以需要核对原始字段是否真的存在；它与 `LocationFix` 的经纬度 converter 是两条独立路径。

## 看不到时排查

检查位置、四元数、topic 显隐和 frame/TF；LocationFix 只在 Map 面板中查看。
