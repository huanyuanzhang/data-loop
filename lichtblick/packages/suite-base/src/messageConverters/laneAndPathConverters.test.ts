// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// SPDX-FileCopyrightText: Copyright (C) 2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { MessageEvent } from "@lichtblick/suite";

import { AVM_LINE_COLOR, VLD_CURB_COLOR } from "./colors";
import { nnLaneLinesConverter, planningConverter } from "./laneAndPathConverters";

const OBJECT_DECISION_NS = "object_decision";
const MARKER_ACTION_DELETE = 2;

const event = (receiveSec: number, topic = "/pnc/planning"): MessageEvent =>
  ({
    topic,
    schemaName: "planning_msgs.msg.Planning",
    receiveTime: { sec: receiveSec, nsec: 0 },
    sizeInBytes: 0,
    timeInfo: {
      eventTime: { sec: receiveSec, nsec: 0 },
      eventTimeSource: "common_header.timestamp_sec",
      eventTimeQuality: "valid",
      eventTimeComparable: true,
    },
    message: {},
  }) as unknown as MessageEvent;

const planningMsg = (decisions: Array<{ id?: number; obstacleId: number }>) => ({
  header: { frame_id: "vehicle" },
  path_point: [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
  ],
  trajectory_point: [],
  obstalce_decision: decisions.map(({ obstacleId }, i) => ({
    id: decisions[i]?.id ?? i,
    obstacle_id: obstacleId,
    decision_type: 1, // STOP — in VISIBLE_OBJECT_DECISION_TYPES
    fence_point: { x: 5, y: 1, z: 0, fence_heading: 0 },
    fence_heading: 0,
  })),
});

const objectDecisionMarkers = (result: { markers: unknown[] }): { id: number; action: number }[] =>
  (result.markers as Array<{ ns?: unknown; id?: unknown; action?: unknown }>)
    .filter((marker) => marker.ns === OBJECT_DECISION_NS)
    .map((marker) => ({ id: marker.id as number, action: marker.action as number }));

const baseIds = (result: { markers: unknown[] }): Set<number> =>
  new Set(objectDecisionMarkers(result).map(({ id }) => id - (id % 10)));

const deleteIds = (result: { markers: unknown[] }): Set<number> =>
  new Set(
    objectDecisionMarkers(result)
      .filter(({ action }) => action === MARKER_ACTION_DELETE)
      .map(({ id }) => id - (id % 10)),
  );

describe("planningConverter object decision lifecycle", () => {
  it("keeps fences across a decision-less frame and expires them by lifetime", () => {
    // Frame 1: two decisions → stable identities
    const first = planningConverter.converter(
      planningMsg([{ obstacleId: 11 }, { obstacleId: 22 }]),
      event(100),
    );
    expect(deleteIds(first as { markers: unknown[] }).size).toBe(0);
    const firstBaseIds = baseIds(first as { markers: unknown[] });
    expect(firstBaseIds).toEqual(new Set([210, 320])); // 100 + id*10

    // Frame 2 (within 300ms): no decisions at all → NO eager DELETE; the
    // fences persist via their Marker lifetime instead of flickering away.
    const gap = planningConverter.converter(planningMsg([]), event(100));
    expect(deleteIds(gap as { markers: unknown[] }).size).toBe(0);
    expect(baseIds(gap as { markers: unknown[] }).size).toBe(0);

    // Frame 3: decisions return with a shrunken set → only the vanished
    // identity gets a precise DELETE; the surviving one updates in place.
    const shrunk = planningConverter.converter(planningMsg([{ obstacleId: 11 }]), event(100));
    expect(deleteIds(shrunk as { markers: unknown[] })).toEqual(new Set([320]));
    expect(baseIds(shrunk as { markers: unknown[] }).has(210)).toBe(true);
  });

  it("falls back to the loop index for non-finite obstacle ids", () => {
    // NaN / undefined obstacle ids must not produce NaN marker ids and must
    // not collide: each decision falls back to its own loop index. A separate
    // topic keeps this case independent of the identity state above.
    const result = planningConverter.converter(
      planningMsg([{ obstacleId: Number.NaN }, { obstacleId: undefined as unknown as number }]),
      event(100, "/pnc/planning-id-fallback"),
    );
    const ids = objectDecisionMarkers(result as { markers: unknown[] }).map(({ id }) => id);
    expect(ids.every((id) => Number.isFinite(id))).toBe(true);
    expect(baseIds(result as { markers: unknown[] })).toEqual(new Set([100, 110]));
  });
});

describe("planning trajectory styling", () => {
  it("keeps the original width and opacity for speed-colored traj markers", () => {
    const result = planningConverter.converter(
      {
        header: { frame_id: "vehicle" },
        path_point: [],
        trajectory_point: [
          { path_point: { x: 0, y: 0 }, v: 1 },
          { path_point: { x: 1, y: 0 }, v: 2 },
        ],
      },
      event(100),
    ) as {
      markers: Array<{
        ns?: string;
        scale?: { x?: number };
        color?: { a?: number };
        colors?: Array<{ a?: number }>;
      }>;
    };

    const trajectory = result.markers.find((marker) => marker.ns === "traj");
    expect(trajectory?.scale?.x).toBeCloseTo(1.3);
    expect(trajectory?.color?.a).toBeCloseTo(0.5);
    expect(trajectory?.colors?.every((color) => color.a === 0.5)).toBe(true);
  });
});

describe("nnLaneLinesConverter AVM styling", () => {
  it("uses blue for AVM curbs while keeping regular lines magenta", () => {
    const result = nnLaneLinesConverter.converter(
      {
        header: { frame_id: "vehicle" },
        lanelines: [
          {
            id: 1,
            position: 1,
            line3d: [
              {
                type: 1,
                color: 1,
                points: [
                  { x: 0, y: 1, z: 0 },
                  { x: 1, y: 1, z: 0 },
                ],
              },
              {
                type: 9,
                color: 1,
                points: [
                  { x: 0, y: 2, z: 0 },
                  { x: 1, y: 2, z: 0 },
                ],
              },
            ],
          },
        ],
      },
      event(100, "/perception/nn/avm_edge"),
    );

    const lineMarkers = (
      result as { markers: Array<{ ns?: string; color?: unknown }> }
    ).markers.filter((marker) => marker.ns === "pointsLine");
    expect(lineMarkers).toHaveLength(2);
    expect(lineMarkers.map((marker) => marker.color)).toEqual([AVM_LINE_COLOR, VLD_CURB_COLOR]);
  });
});
