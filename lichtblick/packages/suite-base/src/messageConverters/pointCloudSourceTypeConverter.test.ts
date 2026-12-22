// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import {
  getFrameIdForSourceType,
  pointCloudSourceTypeConverter,
} from "./pointCloudSourceTypeConverter";

describe("getFrameIdForSourceType", () => {
  it("maps vehicle coordinates to the vehicle frame", () => {
    expect(getFrameIdForSourceType("vehicle_coord")).toBe("vehicle");
    expect(getFrameIdForSourceType("vehicle")).toBe("vehicle");
    expect(getFrameIdForSourceType("VEHICLE_COORD")).toBe("vehicle");
  });

  it("treats empty or missing source_type as vehicle coordinates for compatibility", () => {
    expect(getFrameIdForSourceType("")).toBe("vehicle");
    expect(getFrameIdForSourceType(undefined)).toBe("vehicle");
    expect(getFrameIdForSourceType("   ")).toBe("vehicle");
  });

  it("keeps other source types untouched", () => {
    expect(getFrameIdForSourceType("sensor")).toBeUndefined();
    expect(getFrameIdForSourceType("sensor_coord")).toBeUndefined();
  });
});

describe("pointCloudSourceTypeConverter", () => {
  it("rewrites frame_id from source_type in place and emits no new message", () => {
    const msg = {
      header: {
        stamp: { sec: 1, nsec: 2 },
        frame_id: "front_long_lidar",
        source_type: "vehicle_coord",
      },
      width: 1,
      height: 1,
    };

    const result = pointCloudSourceTypeConverter.converter(msg, {
      topic: "/data_interface/sensor/front_long_lidar/pointcloud",
      schemaName: "sensor_msgs.msg.PointCloud2",
      receiveTime: { sec: 1, nsec: 2 },
      message: undefined,
      sizeInBytes: 0,
    });

    expect(result).toBeUndefined();
    expect(msg.header.frame_id).toBe("vehicle");
  });

  it("leaves the message untouched when source_type is not vehicle", () => {
    const msg = {
      header: {
        frame_id: "front_long_lidar",
        source_type: "sensor",
      },
    };

    const result = pointCloudSourceTypeConverter.converter(msg, {
      topic: "/data_interface/sensor/front_long_lidar/pointcloud",
      schemaName: "sensor_msgs.msg.PointCloud2",
      receiveTime: { sec: 1, nsec: 2 },
      message: undefined,
      sizeInBytes: 0,
    });

    expect(result).toBeUndefined();
    expect(msg.header.frame_id).toBe("front_long_lidar");
  });

  it("leaves the message untouched when header is missing", () => {
    const msg = { width: 1, height: 1 };

    const result = pointCloudSourceTypeConverter.converter(msg as never, {
      topic: "/data_interface/sensor/front_long_lidar/pointcloud",
      schemaName: "sensor_msgs.msg.PointCloud2",
      receiveTime: { sec: 1, nsec: 2 },
      message: undefined,
      sizeInBytes: 0,
    });

    expect(result).toBeUndefined();
    expect((msg as { header?: unknown }).header).toBeUndefined();
  });
});