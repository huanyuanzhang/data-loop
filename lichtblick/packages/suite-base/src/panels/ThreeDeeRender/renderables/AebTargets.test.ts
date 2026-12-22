// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { MarkerAction } from "../ros";
import {
  buildAebTargetMarkers,
  EM_OBSTACLES_TOPIC,
  getAebSourceKind,
  SAFETY_RELATED_OBSTACLES_TOPIC,
  SLAVE_EM_OBSTACLES_TOPIC,
  SLAVE_SAFETY_RELATED_OBSTACLES_TOPIC,
} from "./AebTargets";

const MARKER_TIME = 1_000_000_000n;

function obstacle(id: number, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    position: { x: 10, y: 2, z: 1 },
    theta: Math.PI / 2,
    length: 4,
    height: 3,
    ...overrides,
  };
}

function aebLabels(markers: ReturnType<typeof buildAebTargetMarkers>) {
  return markers.filter((marker) => marker.ns === "aeb");
}

function foregroundLabel(markers: ReturnType<typeof buildAebTargetMarkers>) {
  return aebLabels(markers).find((marker) => marker.label_render_order === 2_001);
}

describe("buildAebTargetMarkers", () => {
  it("uses safety slots 1, 3, and 5 to associate normal EM obstacles by ID", () => {
    const markers = buildAebTargetMarkers(
      {
        em_obstacle: [
          obstacle(10),
          obstacle(101, { platoon_veh_order: 0 }),
          obstacle(12),
          obstacle(103, { platoon_veh_order: 99 }),
          obstacle(14),
          obstacle(105, { platoon_veh_order: -1 }),
        ],
      },
      {
        em_obstacle: [
          obstacle(101),
          obstacle(103, { position: { x: 20, y: 4, z: 0 } }),
          obstacle(105, { position: { x: 30, y: 6, z: 2 } }),
        ],
      },
      {},
      MARKER_TIME,
    );

    expect(aebLabels(markers)).toHaveLength(27);
    expect(markers.filter((marker) => marker.action === MarkerAction.DELETEALL)).toHaveLength(1);
  });

  it("uses the matching normal obstacle rear position, not safety geometry", () => {
    const markers = buildAebTargetMarkers(
      { em_obstacle: [{ id: 0 }, { id: 42, position: { x: -999, y: -999, z: 0 } }] },
      { em_obstacle: [obstacle(42)] },
      {},
      MARKER_TIME,
    );

    const label = foregroundLabel(markers);
    expect(label?.text).toBe("AEB-T");
    expect(label?.pose.position.x).toBeCloseTo(10);
    expect(label?.pose.position.y).toBeCloseTo(-0.4);
    expect(label?.pose.position.z).toBeCloseTo(4.6);
  });

  it("ignores empty safety placeholders and safety IDs without a normal EM match", () => {
    const markers = buildAebTargetMarkers(
      { em_obstacle: [{ id: 0 }, { id: 0 }, { id: 0 }, { id: 999 }, { id: 0 }, { id: 0 }] },
      { em_obstacle: [obstacle(42)] },
      {},
      MARKER_TIME,
    );

    expect(aebLabels(markers)).toHaveLength(0);
    expect(markers).toHaveLength(1);
  });

  it("applies the same showDebugObstacles filter as normal EM obstacles", () => {
    const safety = { em_obstacle: [{ id: 0 }, { id: 42 }] };
    const normal = { em_obstacle: [obstacle(42, { is_debug_obstacle: 0 })] };

    expect(
      buildAebTargetMarkers(safety, normal, { showDebugObstacles: true }, MARKER_TIME),
    ).toHaveLength(1);
    expect(
      buildAebTargetMarkers(safety, normal, { showDebugObstacles: false }, MARKER_TIME),
    ).toHaveLength(10);
  });
});

describe("getAebSourceKind", () => {
  it("only accepts obstacle geometry for the active board", () => {
    expect(getAebSourceKind(EM_OBSTACLES_TOPIC, "main")).toBe("obstacles");
    expect(getAebSourceKind(SLAVE_EM_OBSTACLES_TOPIC, "slave")).toBe("obstacles");
    expect(getAebSourceKind(EM_OBSTACLES_TOPIC, "slave")).toBeUndefined();
    expect(getAebSourceKind(SLAVE_EM_OBSTACLES_TOPIC, "main")).toBeUndefined();
  });

  it("does not reuse the main safety selector as a slave fallback", () => {
    expect(getAebSourceKind(SAFETY_RELATED_OBSTACLES_TOPIC, "main")).toBe("safety");
    expect(getAebSourceKind(SLAVE_SAFETY_RELATED_OBSTACLES_TOPIC, "slave")).toBe("safety");
    expect(getAebSourceKind(SAFETY_RELATED_OBSTACLES_TOPIC, "slave")).toBeUndefined();
  });
});
