// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { buildEgoModelMarkers } from "./EgoVehicles";

describe("buildEgoModelMarkers", () => {
  it("uses self HMI vehicle length to size the attached trailer", () => {
    const trailer = buildEgoModelMarkers(0n, 0.25, { towing: 1, vehicleLength: 18 }).find(
      (marker) => marker.ns === "trailer",
    );

    expect(trailer).toBeDefined();
    expect(trailer!.scale.x).toBeCloseTo(11.179);
    expect(trailer!.pose.orientation.z).toBeCloseTo(Math.sin(0.125));
    expect(trailer!.pose.orientation.w).toBeCloseTo(Math.cos(0.125));
  });

  it("uses self HMI towing status instead of trailer detection to decide trailer visibility", () => {
    expect(buildEgoModelMarkers(0n, 0.25, { towing: 2, vehicleLength: 18 })).not.toContainEqual(
      expect.objectContaining({ ns: "trailer" }),
    );

    expect(buildEgoModelMarkers(0n, undefined, { towing: 1, vehicleLength: 18 })).toContainEqual(
      expect.objectContaining({ ns: "trailer" }),
    );

    expect(buildEgoModelMarkers(0n, 0.25, { towing: 2, vehicleLength: 18 })).toContainEqual(
      expect.objectContaining({ ns: "trailer" }),
    );
  });

  it("does not create invalid trailer geometry for a too-short configured vehicle", () => {
    expect(buildEgoModelMarkers(0n, 0, { towing: 1, vehicleLength: 6 })).not.toContainEqual(
      expect.objectContaining({ ns: "trailer" }),
    );
  });
});
