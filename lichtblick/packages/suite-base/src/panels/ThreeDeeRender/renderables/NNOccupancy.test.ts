// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { decodeNNOccupancy, NNOccupancyMessage } from "./NNOccupancy";

const baseSettings = {
  showFree: false,
  showUnknown: false,
  maxVoxels: 100,
};

describe("decodeNNOccupancy object filter", () => {
  it("filters sparse voxels by a full topic message path before rendering", () => {
    const message: NNOccupancyMessage = {
      voxel_size_m: [1, 1, 1],
      sparse: {
        voxels: [
          { vx: 0, vy: 0, vz: 0, voxel_type: 2, voxel_score: 0.4 },
          { vx: 1, vy: 0, vz: 0, voxel_type: 2, voxel_score: 0.8 },
        ],
      },
    };

    const decoded = decodeNNOccupancy(message, {
      ...baseSettings,
      objectFilter: {
        enabled: true,
        field: "/perception/nn/occ.sparse.voxels[:].voxel_score",
        operator: ">",
        value: 0.5,
      },
    });

    expect(decoded.points).toEqual([{ x: 1.5, y: 0.5, z: 0.5 }]);
  });

  it("filters dense voxels using normalized probability values", () => {
    const message: NNOccupancyMessage = {
      voxel_size_m: [1, 1, 1],
      nx: 2,
      ny: 1,
      nz: 1,
      dense: {
        occ_state: Uint8Array.from([2, 2]),
        occ_prob: Uint8Array.from([64, 230]),
      },
    };

    const decoded = decodeNNOccupancy(message, {
      ...baseSettings,
      objectFilter: {
        enabled: true,
        field: "/perception/nn/occ.dense.occ_prob[:]",
        operator: ">=",
        value: 0.8,
      },
    });

    expect(decoded.points).toEqual([{ x: 1.5, y: 0.5, z: 0.5 }]);
  });

  it("hides voxels when the selected field does not belong to the active payload", () => {
    const message: NNOccupancyMessage = {
      voxel_size_m: [1, 1, 1],
      sparse: { voxels: [{ vx: 0, vy: 0, vz: 0, voxel_type: 2, voxel_score: 0.9 }] },
    };

    const decoded = decodeNNOccupancy(message, {
      ...baseSettings,
      objectFilter: {
        enabled: true,
        field: "/perception/nn/occ.dense.occ_prob[:]",
        operator: ">",
        value: 0.5,
      },
    });

    expect(decoded.points).toEqual([]);
  });
});
