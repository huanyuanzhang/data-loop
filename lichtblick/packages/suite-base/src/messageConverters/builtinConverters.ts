// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import type { RegisterMessageConverterArgs } from "@lichtblick/suite";

import { calibrationConverter } from "./calibrationConverter";
import {
  emLanesConverter,
  globalLocalizeResultLocationConverter,
  localizeOutputLocationConverter,
  localizationPoseConverter,
  nnLaneLinesConverter,
  nnTrajectoryConverter,
  planningConverter,
  sensorGpsLocationConverter,
} from "./laneAndPathConverters";
import {
  emObstaclesConverter,
  nnObjectsConverter,
  occObstaclesConverter,
  occPolygonsConverter,
  predictionObstaclesConverter,
  predictionLeadVehiclesConverter,
  pscStateOutputConverter,
  sensorFrameMessageConverter,
  trailerDetectionConverter,
} from "./obstacleConverters";
import {
  pncControlDebugPlotsConverter,
  pncPlanningDebugPlotsConverter,
  pncRefLinesConverter,
  pncSafetyConverter,
  routingConverter,
} from "./pncConverters";
import { radarPointCloudConverter } from "./radarConverter";
import { pointCloudSourceTypeConverter } from "./pointCloudSourceTypeConverter";
import { sensorParamsCameraInfoConverter } from "./sensorParamsCameraInfoConverter";
import { tfConverter } from "./tfConverter";

export const builtinMessageConverters: readonly RegisterMessageConverterArgs<unknown>[] = [
  // TF
  tfConverter,

  // 传感器外参（直接使用 /sensorparam 原始外参）
  calibrationConverter,
  sensorParamsCameraInfoConverter,

  // 点云坐标系：按 header.source_type 写死 frame_id（vehicle_coord → vehicle）
  pointCloudSourceTypeConverter,

  // 雷达点云
  radarPointCloudConverter,

  // 感知障碍物 (MarkerArray / box+edge+label，按 ns 显隐)
  nnObjectsConverter,
  // 暂不注册：当前仓库和已提供录包没有确认到对应业务 topic。
  // nnBoxes3dConverter,
  emObstaclesConverter,
  occObstaclesConverter,
  occPolygonsConverter,
  // 暂不注册：当前仓库和已提供录包没有确认到对应业务 topic。
  // canbusObjectsConverter,
  predictionObstaclesConverter,
  sensorFrameMessageConverter,
  pscStateOutputConverter,
  predictionLeadVehiclesConverter,
  trailerDetectionConverter,

  // 路径 / 车道 / 轨迹 (MarkerArray / lines，按 ns 显隐)
  planningConverter,
  nnTrajectoryConverter,
  nnLaneLinesConverter,
  emLanesConverter,
  // 暂不注册：当前仓库和已提供录包没有确认到对应业务 topic。
  // viewLaneConverter,

  // 定位姿态
  localizationPoseConverter,

  // 定位经纬度 → Map 面板 (foxglove.LocationFix)
  localizeOutputLocationConverter,
  globalLocalizeResultLocationConverter,
  sensorGpsLocationConverter,

  // PNC — 参考线 (MarkerArray / lines)
  pncRefLinesConverter,

  // PNC — 安全控制状态与 AES 虚拟目标 (MarkerArray / text + line)
  pncSafetyConverter,

  // PNC — control_debug → RViz 对齐 MarkerArray
  // 暂不注册：当前仓库和已提供录包没有确认到对应业务 topic。
  // pncControlDebugConverter,

  // PNC — 路由终点标记 (MarkerArray / text)
  routingConverter,

  // PNC — Plot 面板
  pncPlanningDebugPlotsConverter,
  pncControlDebugPlotsConverter,

  // MarkerArray 通用转换器
  // markerArrayConverter,
];
