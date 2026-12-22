// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// canbus_sensor_msgs.msg.DeepwayRadarObsArray → sensor_msgs/PointCloud2

import type { RegisterMessageConverterArgs } from "@lichtblick/suite";
import { getEffectiveEventTime } from "@lichtblick/suite-base/util/messageTime";

import { getFrameIdForSourceType } from "./pointCloudSourceTypeConverter";

type Obj = Record<string, unknown>;

export const radarPointCloudConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "canbus_sensor_msgs.msg.DeepwayRadarObsArray",
  toSchemaName: "sensor_msgs/PointCloud2",
  converter(msg: unknown, event) {
    const m = msg as Obj;
    const obsList = (m.radar_obs as Obj[] | undefined) ?? [];
    const validObs = obsList.filter((obs) => (obs.exist_conf as number) > 0);
    const header = m.header as Obj | undefined;
    const frameId = getFrameIdForSourceType(header?.source_type) ?? header?.frame_id ?? "radar";

    const FLOAT32 = 7;
    const POINT_STEP = 28; // x + y + z + intensity + vx + vy + obs_prob = 7 floats

    const numPoints = validObs.length;
    if (numPoints === 0) {
      return undefined;
    }
    const data = new ArrayBuffer(numPoints * POINT_STEP);
    const view = new DataView(data);

    for (let i = 0; i < numPoints; i++) {
      const obs = validObs[i]!;
      const offset = i * POINT_STEP;
      view.setFloat32(offset, (obs.long_pos as number) ?? 0, true);
      view.setFloat32(offset + 4, (obs.lat_pos as number) ?? 0, true);
      view.setFloat32(offset + 8, (obs.height as number) ?? 0, true);
      view.setFloat32(offset + 12, (obs.exist_conf as number) ?? 0, true);
      view.setFloat32(offset + 16, (obs.long_vel as number) ?? 0, true);
      view.setFloat32(offset + 20, (obs.lat_vel as number) ?? 0, true);
      view.setFloat32(offset + 24, (obs.obstacle_probability as number) ?? 0, true);
    }

    return {
      header: {
        stamp: getEffectiveEventTime(event),
        frame_id: frameId,
      },
      height: 1,
      width: numPoints,
      fields: [
        { name: "x", offset: 0, datatype: FLOAT32, count: 1 },
        { name: "y", offset: 4, datatype: FLOAT32, count: 1 },
        { name: "z", offset: 8, datatype: FLOAT32, count: 1 },
        { name: "intensity", offset: 12, datatype: FLOAT32, count: 1 },
        { name: "vx", offset: 16, datatype: FLOAT32, count: 1 },
        { name: "vy", offset: 20, datatype: FLOAT32, count: 1 },
        { name: "obs_prob", offset: 24, datatype: FLOAT32, count: 1 },
      ],
      is_bigendian: false,
      point_step: POINT_STEP,
      row_step: numPoints * POINT_STEP,
      data: new Uint8Array(data),
      is_dense: true,
    };
  },
};
