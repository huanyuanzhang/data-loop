// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { normalizeMessageFrameIdsInPlace } from "./normalizeMessageFrameIds";

describe("normalizeMessageFrameIdsInPlace", () => {
  it("normalizes camelCase frame id aliases recursively", () => {
    const message: Record<string, unknown> = {
      header: {
        frameId: "base_link",
        commonFrameId: "vehicle",
      },
      transforms: [
        {
          childFrameId: "sensor",
          parentFrameId: "map",
          header: {
            frameId: "odom",
          },
        },
      ],
      sensor_info: {
        frameId: "lidar_front",
      },
    };

    normalizeMessageFrameIdsInPlace(message);

    expect(message).toMatchObject({
      header: {
        frameId: "base_link",
        frame_id: "base_link",
        frame_id_origin: "base_link",
        commonFrameId: "vehicle",
        common_frame_id: "vehicle",
      },
      transforms: [
        {
          childFrameId: "sensor",
          child_frame_id: "sensor",
          parentFrameId: "map",
          parent_frame_id: "map",
          header: {
            frameId: "odom",
            frame_id: "odom",
            frame_id_origin: "odom",
          },
        },
      ],
      sensor_info: {
        frameId: "lidar_front",
        frame_id: "lidar_front",
      },
    });
  });

  it("fills invalid header frame ids with the default frame", () => {
    const message: Record<string, unknown> = {
      header: {
        frame_id: "   ",
      },
      transforms: [
        {
          header: {
            frameId: "nn_models/front_camera.hbm",
          },
        },
      ],
    };

    normalizeMessageFrameIdsInPlace(message, "vehicle");

    expect(message).toMatchObject({
      header: {
        frame_id: "vehicle",
        frame_id_origin: "   ",
      },
      transforms: [
        {
          header: {
            frameId: "nn_models/front_camera.hbm",
            frame_id: "vehicle",
            frame_id_origin: "nn_models/front_camera.hbm",
          },
        },
      ],
    });
  });

  it("preserves existing snake_case values", () => {
    const message: Record<string, unknown> = {
      header: {
        frame_id: "map",
        frameId: "base_link",
      },
    };

    normalizeMessageFrameIdsInPlace(message);

    expect(message).toMatchObject({
      header: {
        frame_id: "map",
        frameId: "base_link",
        frame_id_origin: "map",
      },
    });
  });

  it("does not add frame id aliases or origin snapshots to scalar-only leaf arrays", () => {
    const message: Record<string, unknown> = {
      header: {
        frame_id: "vehicle",
      },
      points: [
        { x: 1, y: 2 },
        { x: 3, y: 4 },
      ],
    };

    normalizeMessageFrameIdsInPlace(message);

    expect(message).toMatchObject({
      header: {
        frame_id: "vehicle",
        frame_id_origin: "vehicle",
      },
      points: [
        { x: 1, y: 2 },
        { x: 3, y: 4 },
      ],
    });
  });
});
