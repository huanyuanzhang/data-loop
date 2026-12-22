// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { SAFETY_VIRTUAL_SCENE_PREDICTION_COLOR } from "./colors";
import {
  buildEmObstacleMarkers,
  buildPredictionTrajectoryMarker,
  emObstaclesConverter,
  nnObjectsConverter,
  predictionLeadVehiclesConverter,
  predictionObstaclesConverter,
  SAFETY_VIRTUAL_SCENE_PREDICTION_TOPIC,
  sensorFrameMessageConverter,
} from "./obstacleConverters";

type MarkerResult = {
  markers: Array<{
    action?: unknown;
    color?: unknown;
    id?: unknown;
    label_background_alpha?: unknown;
    label_render_order?: unknown;
    label_screen_font_size?: unknown;
    label_screen_offset?: unknown;
    ns?: unknown;
    pose?: {
      orientation?: { z?: number; w?: number };
    };
    scale?: unknown;
    text?: unknown;
    type?: unknown;
  }>;
};

function event(topic: string, sec = 1) {
  return {
    topic,
    schemaName: "test.msg",
    receiveTime: { sec, nsec: 0 },
    message: undefined,
    sizeInBytes: 0,
  };
}

function eventWithBusinessTime(
  topic: string,
  receiveTime: { sec: number; nsec: number },
  eventTime: { sec: number; nsec: number },
) {
  return {
    ...event(topic, receiveTime.sec),
    receiveTime,
    timeInfo: {
      eventTime,
      eventTimeSource: "common_header.timestamp_sec" as const,
      eventTimeQuality: "valid" as const,
      eventTimeComparable: true,
    },
  };
}

function markerText(result: unknown): string {
  return (result as MarkerResult).markers
    .map((marker) => marker.text)
    .filter((text): text is string => typeof text === "string")
    .join("\n");
}

const emObstacle = {
  id: 7,
  position: { x: 1, y: 2, z: 0 },
  velocity: { x: 0, y: 0, z: 0 },
  acceleration: { x: 0, y: 0, z: 0 },
  length: 4,
  width: 2,
  height: 1.5,
  theta: 0,
  type: { type: 1 },
  sub_type: { sub_type: 1 },
};

describe("trajectory styling", () => {
  it("keeps the original width and opacity for the default prediction trajectory style", () => {
    const marker = buildPredictionTrajectoryMarker(
      1,
      { frame_id: "vehicle", stamp: { sec: 1, nsec: 0 } },
      [
        { path_point: { x: 0, y: 0, z: 0 }, v: 1 },
        { path_point: { x: 1, y: 0, z: 0 }, v: 2 },
      ],
      0,
    ) as { scale: { x: number }; color: { a: number }; colors: Array<{ a: number }> };

    expect(marker.scale.x).toBeCloseTo(0.85);
    expect(marker.color.a).toBeCloseTo(1);
    expect(marker.colors.every((color) => color.a === 1)).toBe(true);
  });

  it("keeps the original width and opacity for obstacle history and curve trajectories", () => {
    const markers = buildEmObstacleMarkers(
      {
        header: { frame_id: "vehicle" },
        em_obstacle: [
          {
            ...emObstacle,
            trajectory: {
              trajectory_points: [
                { x: 0, y: 0, z: 0 },
                { x: 1, y: 0, z: 0 },
              ],
              trajectory_curve: { start: 0, end: 1, c0: 0, c1: 0, c2: 0, c3: 0 },
            },
          },
        ],
      },
      event("/perception/em/obstacles"),
    ) as Array<{
      ns?: string;
      scale?: { x?: number };
      color?: { a?: number };
    }>;

    const trajectory = markers.find((marker) => marker.ns === "trajectory");
    const curve = markers.find((marker) => marker.ns === "traj_curve");
    expect(trajectory?.scale?.x).toBeCloseTo(0.06);
    expect(trajectory?.color?.a).toBeCloseTo(1);
    expect(curve?.scale?.x).toBeCloseTo(0.04);
    expect(curve?.color?.a).toBeCloseTo(1);
  });

  it("uses the reduced style only for prediction obstacle trajectories", () => {
    const result = predictionObstaclesConverter.converter(
      {
        header: { frame_id: "vehicle" },
        prediction_obstacle: [
          {
            perception_obstacle: emObstacle,
            prediction_trajectory: [
              {
                probability: 1,
                trajectory: [
                  { path_point: { x: 0, y: 0, z: 0 }, v: 1 },
                  { path_point: { x: 1, y: 0, z: 0 }, v: 2 },
                ],
              },
            ],
          },
        ],
      },
      event("/perception/em/prediction"),
    ) as MarkerResult;

    const trajectory = result.markers.find((marker) => marker.ns === "prediction_trajectory");
    expect(trajectory?.scale).toMatchObject({ x: 0.6 });
    expect(trajectory?.color).toMatchObject({ a: 0.6 });
  });

  it("keeps the original style for lead vehicle prediction trajectories", () => {
    const result = predictionLeadVehiclesConverter.converter(
      {
        header: { frame_id: "vehicle" },
        prediction_lead_vehicle: [
          {
            id: 8,
            prediction_obstacle: {
              perception_obstacle: emObstacle,
              prediction_trajectory: [
                {
                  probability: 1,
                  trajectory: [
                    { path_point: { x: 0, y: 0, z: 0 }, v: 1 },
                    { path_point: { x: 1, y: 0, z: 0 }, v: 2 },
                  ],
                },
              ],
            },
          },
        ],
      },
      event("/perception/em/predictionleadervehicle"),
    ) as MarkerResult;

    const trajectory = result.markers.find((marker) => marker.ns === "prediction_trajectory");
    expect(trajectory?.scale).toMatchObject({ x: 0.85 });
    expect(trajectory?.color).toMatchObject({ a: 1 });
  });
});

describe("versioned obstacle converters", () => {
  it("renders EM, prediction, and lead vehicle subtype labels from their outer version", () => {
    const legacyEm = emObstaclesConverter.converter(
      { header: {}, em_obstacle: [emObstacle] },
      event("/perception/em/obstacles"),
    );
    const v2Em = emObstaclesConverter.converter(
      { header: {}, common_header: { version: "v2.0.0" }, em_obstacle: [emObstacle] },
      event("/perception/em/obstacles"),
    );
    const v2Prediction = predictionObstaclesConverter.converter(
      {
        header: {},
        common_header: { version: "2.0.0" },
        prediction_obstacle: [{ perception_obstacle: emObstacle, prediction_trajectory: [] }],
      },
      event("/perception/em/prediction"),
    );
    const v2LeadVehicle = predictionLeadVehiclesConverter.converter(
      {
        header: {},
        common_header: { version: "v2.1.0" },
        prediction_lead_vehicle: [
          {
            id: 8,
            prediction_obstacle: { perception_obstacle: emObstacle, prediction_trajectory: [] },
          },
        ],
      },
      event("/perception/em/predictionleadervehicle"),
    );

    expect(markerText(legacyEm)).toContain("UNKNOWN_MOVABLE");
    expect(markerText(v2Em)).toContain("CAR");
    expect(markerText(v2Prediction)).toContain("CAR");
    expect(markerText(v2LeadVehicle)).toContain("CAR");
  });

  it("does not add AEB markers to the raw safety obstacle topic", () => {
    const obstacles = Array.from({ length: 6 }, (_, index) => ({
      ...emObstacle,
      id: 100 + index,
      position: { x: index, y: index * 2, z: 0 },
      platoon_veh_order: index % 2 === 0 ? 0 : 99,
    }));
    const safety = emObstaclesConverter.converter(
      { header: {}, em_obstacle: obstacles },
      event("/perception/em/safety_related_obstacles"),
    ) as MarkerResult;
    expect(safety.markers.some((marker) => marker.ns === "aeb")).toBe(false);
    expect(safety.markers.some((marker) => marker.ns === "box")).toBe(true);

    const regular = emObstaclesConverter.converter(
      { header: {}, em_obstacle: obstacles },
      event("/perception/em/obstacles"),
    ) as MarkerResult;
    expect(regular.markers.some((marker) => marker.ns === "aeb")).toBe(false);
  });

  it("keeps old NN labels and uses the v2 EM subtype label without changing source colors", () => {
    const message = {
      header: {},
      objects: [
        {
          box3d: { id: 1, center: [1, 0, 0], dimensions: [4, 2, 1.5], yaw: 0, score: 0.9 },
          type: { type: 1 },
        },
      ],
    };
    const legacy = nnObjectsConverter.converter(message, event("/perception/nn/fuod"));
    const v2 = nnObjectsConverter.converter(
      { ...message, common_header: { version: "v2.0.0" } },
      event("/perception/nn/fuod"),
    );

    expect(markerText(legacy)).toContain("bicycle");
    expect(markerText(v2)).toContain("CAR");
    expect((v2 as MarkerResult).markers.find((marker) => marker.ns === "box")).toMatchObject({
      color: { r: 0.5, g: 0.5, b: 0, a: 0.2 },
    });
  });

  it("retains the taxonomy with each cached SensorFrame object", () => {
    const legacy = sensorFrameMessageConverter.converter(
      {
        header: {},
        sensor_id: "front_lidar",
        frame: { detected_objects: [{ ...emObstacle, id: 1 }] },
      },
      event("/perception/em/inner/obstacles-taxonomy-test", 10),
    );
    const v2 = sensorFrameMessageConverter.converter(
      {
        header: {},
        common_header: { version: "v2.0.0" },
        sensor_id: "front_lidar",
        frame: { detected_objects: [{ ...emObstacle, id: 2 }] },
      },
      event("/perception/em/inner/obstacles-taxonomy-test", 10),
    );

    expect(markerText(legacy)).toContain("type:UNKNOWN_MOVABLE");
    expect(markerText(v2)).toContain("type:UNKNOWN_MOVABLE");
    expect(markerText(v2)).toContain("type:VEHICLE");
  });

  it("keeps all SensorFrame sources visible when their business clocks are skewed", () => {
    const topic = "/perception/em/inner/obstacles-source-clock-skew";
    const sourceMessage = (sensorId: string, id: number) => ({
      header: {},
      sensor_id: sensorId,
      frame: { detected_objects: [{ ...emObstacle, id }] },
    });

    sensorFrameMessageConverter.converter(
      sourceMessage("front_lidar", 1),
      eventWithBusinessTime(topic, { sec: 100, nsec: 0 }, { sec: 100, nsec: 0 }),
    );
    const lod = sensorFrameMessageConverter.converter(
      sourceMessage("front_lod", 2),
      eventWithBusinessTime(topic, { sec: 100, nsec: 100_000_000 }, { sec: 99, nsec: 0 }),
    );
    const fuod = sensorFrameMessageConverter.converter(
      sourceMessage("front_fuod", 3),
      eventWithBusinessTime(topic, { sec: 100, nsec: 200_000_000 }, { sec: 101, nsec: 0 }),
    );
    const radar = sensorFrameMessageConverter.converter(
      sourceMessage("front_radar", 4),
      eventWithBusinessTime(topic, { sec: 100, nsec: 250_000_000 }, { sec: 98, nsec: 0 }),
    );

    for (const result of [lod, fuod, radar]) {
      expect((result as MarkerResult).markers.some((marker) => marker.action === 2)).toBe(false);
    }
  });

  it("retires a SensorFrame source when it stops on the playback timeline", () => {
    const topic = "/perception/em/inner/obstacles-source-timeout";
    const sourceMessage = (sensorId: string, id: number) => ({
      header: {},
      sensor_id: sensorId,
      frame: { detected_objects: [{ ...emObstacle, id }] },
    });

    sensorFrameMessageConverter.converter(
      sourceMessage("front_lidar", 1),
      eventWithBusinessTime(topic, { sec: 200, nsec: 0 }, { sec: 10, nsec: 0 }),
    );
    const result = sensorFrameMessageConverter.converter(
      sourceMessage("front_lod", 2),
      eventWithBusinessTime(topic, { sec: 200, nsec: 400_000_000 }, { sec: 10, nsec: 1 }),
    );

    expect(
      (result as MarkerResult).markers.some(
        (marker) =>
          marker.action === 2 && typeof marker.ns === "string" && marker.ns.startsWith("lidar/"),
      ),
    ).toBe(true);
  });
});

describe("safety virtual scene prediction", () => {
  it("reuses prediction geometry and renders static and dynamic boxes in yellow", () => {
    const result = predictionObstaclesConverter.converter(
      {
        header: {},
        prediction_obstacle: [
          { perception_obstacle: emObstacle, prediction_trajectory: [] },
          {
            perception_obstacle: { ...emObstacle, id: 8 },
            is_static: true,
            prediction_trajectory: [],
          },
        ],
      },
      event(SAFETY_VIRTUAL_SCENE_PREDICTION_TOPIC),
    ) as MarkerResult;

    const boxes = result.markers.filter((marker) => marker.ns === "box");
    const edges = result.markers.filter((marker) => marker.ns === "edge");
    expect(boxes).toHaveLength(2);
    expect(edges).toHaveLength(2);
    expect(boxes.map((marker) => marker.color)).toEqual([
      { ...SAFETY_VIRTUAL_SCENE_PREDICTION_COLOR, a: 0.7 },
      { ...SAFETY_VIRTUAL_SCENE_PREDICTION_COLOR, a: 0.7 },
    ]);
    expect(edges.map((marker) => marker.color)).toEqual([
      SAFETY_VIRTUAL_SCENE_PREDICTION_COLOR,
      SAFETY_VIRTUAL_SCENE_PREDICTION_COLOR,
    ]);
  });
});

describe("prediction lead vehicle model", () => {
  function leadMessage(overrides: Record<string, unknown> = {}) {
    return {
      header: { frame_id: "vehicle" },
      prediction_lead_vehicle: [
        {
          id: 4,
          pred_v2v_hmi_veh_conf: { vehicle_length: 0, towing: 0 },
          tralier_valid: true,
          tralier_angle: 0.25,
          prediction_obstacle: {
            perception_obstacle: {
              ...emObstacle,
              length: 13,
              width: 2.55,
              height: 3.35,
              ...overrides,
            },
            prediction_trajectory: [],
          },
        },
      ],
    };
  }

  it.each([
    "/perception/em/predictionleadervehicle",
    "/slave/perception/em/predictionleadervehicle",
  ])("renders tractor and trailer directly for %s", (topic) => {
    const result = predictionLeadVehiclesConverter.converter(
      leadMessage(),
      event(topic),
    ) as MarkerResult;
    const namespaces = result.markers.map((marker) => marker.ns);

    expect(namespaces).toContain("lead_vehicle");
    expect(namespaces).toContain("trailer");
    const trailer = result.markers.find((marker) => marker.ns === "trailer");
    expect(trailer?.pose?.orientation?.z).toBeCloseTo(Math.sin(0.125));
    expect(trailer?.pose?.orientation?.w).toBeCloseTo(Math.cos(0.125));
  });

  it("ignores HMI towing and vehicle_length when obstacle length is tractor-only", () => {
    const message = leadMessage({ length: 7.975 });
    const lead = message.prediction_lead_vehicle[0]!;
    lead.pred_v2v_hmi_veh_conf = { vehicle_length: 100, towing: 1 };
    const result = predictionLeadVehiclesConverter.converter(
      message,
      event("/perception/em/predictionleadervehicle"),
    ) as MarkerResult;

    expect(result.markers.some((marker) => marker.ns === "lead_vehicle")).toBe(true);
    expect(result.markers.some((marker) => marker.ns === "trailer")).toBe(false);
  });

  it("keeps the trailer but falls back to zero angle when tralier_valid is false", () => {
    const message = leadMessage();
    const lead = message.prediction_lead_vehicle[0]!;
    lead.tralier_valid = false;
    lead.tralier_angle = 1;
    const result = predictionLeadVehiclesConverter.converter(
      message,
      event("/perception/em/predictionleadervehicle"),
    ) as MarkerResult;
    const trailer = result.markers.find((marker) => marker.ns === "trailer");

    expect(trailer).toBeDefined();
    expect(trailer?.pose?.orientation?.z).toBeCloseTo(0);
    expect(trailer?.pose?.orientation?.w).toBeCloseTo(1);
  });

  it("builds an EM snapshot with or without the duplicate platoon lead", () => {
    const leadObstacle = { ...emObstacle, platoon_veh_order: 0 };
    const unfiltered = buildEmObstacleMarkers(
      { header: {}, em_obstacle: [leadObstacle] },
      event("/perception/em/obstacles"),
    );
    const filtered = buildEmObstacleMarkers(
      { header: {}, em_obstacle: [leadObstacle] },
      event("/perception/em/obstacles"),
      { filterPlatoonLead: true },
    );

    expect(unfiltered.some((marker) => marker.ns === "box")).toBe(true);
    expect(filtered.some((marker) => marker.ns === "box")).toBe(false);
  });
});

describe("fusion occ visualization", () => {
  const fusionOccTopic = "/perception/nn/fusion_occ";

  const trackedObject = {
    track_id: 123,
    center: { x: 5, y: 1, z: 0.5 },
    velocity: { x: 2, y: 0, z: 0 },
    polygon: [
      { x: 4, y: 0, z: 0.1 },
      { x: 6, y: 0, z: 0.1 },
      { x: 6, y: 2, z: 0.1 },
      { x: 4, y: 2, z: 0.1 },
    ],
  };

  function fusionOccMessage(frame: Record<string, unknown>) {
    return { header: {}, sensor_id: "fusion_occ", frame };
  }

  function markersOf(result: unknown) {
    return (result as MarkerResult).markers;
  }

  it("renders polygon, velocity arrow, and track id label from objects only", () => {
    const result = sensorFrameMessageConverter.converter(
      fusionOccMessage({
        objects: [trackedObject],
        // detected_objects / tracked_objects 必须被忽略
        detected_objects: [{ ...emObstacle, id: 99 }],
        tracked_objects: [{ ...trackedObject, track_id: 98 }],
      }),
      event(fusionOccTopic),
    );
    const markers = markersOf(result);

    const polygon = markers.find((marker) => marker.ns === "fusion_occ/polygon");
    expect(polygon).toMatchObject({ type: 4, id: 0 });
    expect((polygon as { points: unknown[] }).points).toHaveLength(5); // 闭合线环首尾相连

    const velocity = markers.find((marker) => marker.ns === "fusion_occ/velocity");
    expect(velocity).toMatchObject({ type: 0, id: 0 });
    expect((velocity as { points: [{ x: number }, { x: number }] }).points[1].x).toBeCloseTo(5.9);

    const label = markers.find((marker) => marker.ns === "fusion_occ/label");
    expect(label).toMatchObject({ type: 9, id: 0, text: "#123" });

    // DELETEALL 之外只应有 fusion_occ/* 三类 marker
    expect(
      markers.filter(
        (marker) => typeof marker.ns === "string" && marker.ns.startsWith("fusion_occ/"),
      ),
    ).toHaveLength(3);
    expect(markerText(result)).not.toContain("#99");
    expect(markerText(result)).not.toContain("#98");
  });

  it("normalizes the topic before dispatching and keeps inner obstacles on the source path", () => {
    const fusion = sensorFrameMessageConverter.converter(
      fusionOccMessage({ objects: [trackedObject] }),
      event("perception/nn/fusion_occ"), // 缺少前导斜杠
    );
    expect(
      markersOf(fusion).some(
        (marker) => typeof marker.ns === "string" && marker.ns.startsWith("fusion_occ/"),
      ),
    ).toBe(true);

    const inner = sensorFrameMessageConverter.converter(
      {
        header: {},
        sensor_id: "front_lidar",
        frame: { tracked_objects: [{ ...emObstacle, id: 1 }] },
      },
      event("/perception/em/inner/obstacles"),
    );
    const innerMarkers = markersOf(inner);
    expect(
      innerMarkers.some(
        (marker) => typeof marker.ns === "string" && marker.ns.startsWith("lidar/"),
      ),
    ).toBe(true);
    expect(
      innerMarkers.some(
        (marker) => typeof marker.ns === "string" && marker.ns.startsWith("fusion_occ/"),
      ),
    ).toBe(false);
  });

  it("degrades safely on missing or non-finite geometry", () => {
    const result = sensorFrameMessageConverter.converter(
      fusionOccMessage({
        objects: [
          {
            // 无 center、无 velocity、polygon 只有两点 → 仅折线 + 下标标签
            polygon: [
              { x: 0, y: 0, z: 0 },
              { x: 1, y: 0, z: 0 },
            ],
          },
          {
            // 速度接近零 → 不产生箭头；track_id 非法 → 回退 id
            track_id: Number.NaN,
            id: 7,
            center: { x: 2, y: 2, z: 0 },
            velocity: { x: 0.01, y: 0, z: 0 },
            polygon: [
              { x: 1, y: 1, z: 0 },
              { x: 3, y: 1, z: 0 },
              { x: 3, y: 3, z: 0 },
            ],
          },
          {
            // 全部几何缺失 → 无任何输出，不产生 NaN marker
            track_id: 9,
          },
        ],
      }),
      event(fusionOccTopic),
    );
    const markers = markersOf(result);

    expect(
      markers.find((marker) => marker.ns === "fusion_occ/polygon" && marker.id === 0),
    ).toMatchObject({ type: 4 }); // LINE_STRIP（折线）
    expect(
      markers.find((marker) => marker.ns === "fusion_occ/polygon" && marker.id === 1),
    ).toMatchObject({ type: 4 });
    expect(
      markers.find((marker) => marker.ns === "fusion_occ/polygon" && marker.id === 2),
    ).toBeUndefined();

    expect(markers.find((marker) => marker.ns === "fusion_occ/velocity")).toBeUndefined();

    const labels = markers.filter((marker) => marker.ns === "fusion_occ/label");
    expect(labels.map((marker) => marker.text)).toEqual(["#0", "#7"]);

    const serialized = JSON.stringify(markers);
    expect(serialized).not.toContain("null");
    expect(serialized).not.toMatch(/-?\d+\.?\d*e\+?\d+/i); // 无 NaN/Infinity 序列化产物
  });

  it("keeps fusion occ and inner obstacle lifecycles isolated on interleaved topics", () => {
    const innerTopic = "/perception/em/inner/obstacles";
    const innerMessage = {
      header: {},
      sensor_id: "front_lidar",
      frame: { detected_objects: [{ ...emObstacle, id: 1 }] },
    };

    // 两侧先各渲染一帧
    sensorFrameMessageConverter.converter(
      innerMessage,
      eventWithBusinessTime(innerTopic, { sec: 300, nsec: 0 }, { sec: 10, nsec: 0 }),
    );
    sensorFrameMessageConverter.converter(
      fusionOccMessage({ objects: [trackedObject] }),
      event(fusionOccTopic, 1),
    );

    // fusion_occ 的全量 DELETEALL 不得携带 inner 的删除；随后 inner 更新仍完整输出
    const fusionRefresh = sensorFrameMessageConverter.converter(
      fusionOccMessage({ objects: [{ ...trackedObject, track_id: 456 }] }),
      event(fusionOccTopic, 2),
    );
    for (const marker of markersOf(fusionRefresh)) {
      expect(typeof marker.ns === "string" && marker.ns.startsWith("lidar/")).toBe(false);
    }

    // inner 的 TTL 删除不得触碰 fusion_occ markers
    const innerRefresh = sensorFrameMessageConverter.converter(
      innerMessage,
      eventWithBusinessTime(innerTopic, { sec: 300, nsec: 600_000_000 }, { sec: 10, nsec: 1 }),
    );
    for (const marker of markersOf(innerRefresh)) {
      expect(typeof marker.ns === "string" && marker.ns.startsWith("fusion_occ/")).toBe(false);
    }
  });
});
