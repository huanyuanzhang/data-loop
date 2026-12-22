// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// sensor_msgs.msg.PointCloud2 → sensor_msgs/PointCloud2
//
// 部分录包数据中点云坐标已经在 vehicle 坐标系下（header.source_type = "vehicle_coord"），
// 但 frame_id 仍标注为传感器帧名。本 converter 根据 source_type 直接把 frame_id 写死为
// 对应坐标系，替代原先 calibrationConverter 输出恒等变换的做法。
//
// converter 只修改原始消息的 header.frame_id 后返回 undefined，避免产出重复点云而双渲染。

import type { RegisterMessageConverterArgs } from "@lichtblick/suite";

type Obj = Record<string, unknown>;

/**
 * 根据 header.source_type 推导点云所在坐标系对应的 frame_id。
 * - 空 / 缺失 → 兼容旧数据，视为 vehicle 坐标系
 * - 包含 "vehicle"（如 "vehicle_coord"）→ vehicle 坐标系
 * - 其他（如 "sensor"）→ 返回 undefined，保留原始 frame_id 走真实 TF 链路
 */
export function getFrameIdForSourceType(sourceType: unknown): string | undefined {
  if (typeof sourceType !== "string" || sourceType.trim() === "") {
    return "vehicle";
  }
  if (sourceType.toLowerCase().includes("vehicle")) {
    return "vehicle";
  }
  return sourceType;
}

export const pointCloudSourceTypeConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "sensor_msgs.msg.PointCloud2",
  toSchemaName: "sensor_msgs/PointCloud2", // 不同 schema 名触发 convertTo 机制
  supportsLatestPerRenderTick: true,
  converter(msg: unknown) {
    const m = msg as Obj;
    const header = m.header as Obj | undefined;
    if (!header) {
      return undefined;
    }
    const frameId = getFrameIdForSourceType(header.source_type);
    if (!frameId) {
      return undefined;
    }
    header.frame_id = frameId;
    return undefined;
  },
};