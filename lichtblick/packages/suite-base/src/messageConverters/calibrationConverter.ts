// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// calibration_msgs.msg.TransForms → foxglove.FrameTransforms
//
// 直接透传 sensorParams 中的真实外参，不再对 lidar/radar 做恒等变换的额外处理。
// 点云坐标系对齐改由 pointCloudSourceTypeConverter / radarConverter 按 source_type 处理。

import type { RegisterMessageConverterArgs } from "@lichtblick/suite";
import { getEffectiveEventTime } from "@lichtblick/suite-base/util/messageTime";

type Obj = Record<string, unknown>;

function toFrameTransform(
  t: Obj,
  parentFrameId: string,
  timestamp: { sec: number; nsec: number },
): Record<string, unknown> {
  const frameId = (t.frame_id as string | undefined) ?? "";
  const x = (t.x as number) ?? 0;
  const y = (t.y as number) ?? 0;
  const z = (t.z as number) ?? 0;
  const yaw = (t.yaw as number) ?? 0;
  const pitch = (t.pitch as number) ?? 0;
  const roll = (t.roll as number) ?? 0;

  const cy = Math.cos(yaw * 0.5);
  const sy = Math.sin(yaw * 0.5);
  const cp = Math.cos(pitch * 0.5);
  const sp = Math.sin(pitch * 0.5);
  const cr = Math.cos(roll * 0.5);
  const sr = Math.sin(roll * 0.5);

  return {
    timestamp,
    parent_frame_id: parentFrameId,
    child_frame_id: frameId,
    translation: { x, y, z },
    rotation: {
      x: sr * cp * cy - cr * sp * sy,
      y: cr * sp * cy + sr * cp * sy,
      z: cr * cp * sy - sr * sp * cy,
      w: cr * cp * cy + sr * sp * sy,
    },
  };
}

export const calibrationConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "calibration_msgs.msg.TransForms",
  toSchemaName: "foxglove.FrameTransforms",
  converter(msg: unknown, event) {
    const m = msg as Obj;
    const header = m.header as Obj | undefined;
    const transforms = (m.transforms as Obj[] | undefined) ?? [];
    const commonFrameId = (header?.common_frame_id as string | undefined) || undefined;
    const parentFrameId = commonFrameId ?? "vehicle";
    const stamp = getEffectiveEventTime(event);

    return {
      transforms: transforms.map((t) => toFrameTransform(t, parentFrameId, stamp)),
    };
  },
};
