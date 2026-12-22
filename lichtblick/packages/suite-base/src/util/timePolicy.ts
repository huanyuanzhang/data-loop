// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

export type TimeBasis = "timelineTime" | "eventTime";
export type MessageTimeBasis = "business" | "receive";
export type TopicTimeClass = "realtime" | "low-rate" | "event" | "static";

type TimeRule = { basis: TimeBasis; durationNs: bigint };

/** Central policy for time comparisons. Existing values are migrated unchanged. */
export const timePolicy = {
  genericStale: { basis: "timelineTime", durationNs: 1_000_000_000n } satisfies TimeRule,
  eventTime: {
    futureToleranceNs: 500_000_000n,
    staleToleranceNs: 5_000_000_000n,
    outOfOrderToleranceNs: 0n,
    /** Hide 3D content whose business time lags the playback timeline beyond
     * staleToleranceNs (non-persistent topics only; rate-limited warning). */
    suppressStaleDisplay: true as boolean,
  },
  sensorFrame: {
    // SensorFrame sources have independent business clocks. Keep Marker headers
    // in event time, but expire merged source caches on the shared playback axis.
    objectTtl: { basis: "timelineTime", durationNs: 500_000_000n } satisfies TimeRule,
    layerTtl: { basis: "timelineTime", durationNs: 300_000_000n } satisfies TimeRule,
    radarLayerTtl: { basis: "timelineTime", durationNs: 500_000_000n } satisfies TimeRule,
  },
  leadVehicle: {
    trailerTtl: { basis: "timelineTime", durationNs: 1_000_000_000n } satisfies TimeRule,
  },
  frontRadar: { basis: "timelineTime", durationNs: 500_000_000n } satisfies TimeRule,
  trafficLight: { basis: "timelineTime", durationNs: 500_000_000n } satisfies TimeRule,
  planningObjectDecision: { basis: "timelineTime", durationNs: 300_000_000n } satisfies TimeRule,
  obstacleDecisionCache: { basis: "eventTime", durationNs: 500_000_000n } satisfies TimeRule,
  tollAccess: { basis: "timelineTime", durationNs: 5_000_000_000n } satisfies TimeRule,
  canonicalClock: {
    rewindToleranceNs: 1_000_000_000n,
    forwardJumpToleranceNs: 5_000_000_000n,
    // When ego localization stops advancing the canonical clock for longer than
    // this window, the last accepted value no longer represents "now"; the
    // playback timeline falls back to the server/wall clock until localization
    // recovers (the stale value is kept for the recovery transition).
    staleTimeoutNs: 1_000_000_000n,
  },
  periodicStale: { enabled: false, multiplier: 2 },
} as const;

const TOPIC_CLASS_OVERRIDES: Readonly<Record<string, TopicTimeClass>> = {
  "/platoon/copmm": "low-rate",
  "/v2v/platoon/copmm": "low-rate",
  // PSC emits ~3ms clusters on a ~1s cadence (dump/pnc E2521: p50 3.3ms,
  // p95 1000.6ms, max 1002ms) — the 1s generic stale would flicker.
  "/psc/state_output": "low-rate",
  "/app_version": "event",
  "/robot_description": "static",
  traffic_light_anchors: "static",
  toll_gate_anchors: "static",
  toll_gate_state: "static",
};

const LOW_RATE_TOPIC_PERIOD_NS: Readonly<Record<string, bigint>> = {
  "/platoon/copmm": 1_000_000_000n,
  "/v2v/platoon/copmm": 1_000_000_000n,
  "/psc/state_output": 1_000_000_000n,
};

/** Explicit registrations win; conservative name rules cover standard parameters/calibration. */
export function getTopicTimeClass(topic: string, schemaName?: string): TopicTimeClass {
  const explicit = TOPIC_CLASS_OVERRIDES[topic];
  if (explicit) {
    return explicit;
  }
  if (
    /(?:^|[/_.:-])(?:sensorparams?|params?|parameters?|config|configs|calib|calibration|camera_info)(?:$|[/_.:-])/i.test(
      topic,
    ) ||
    /(?:CameraInfo|CameraCalibration)/.test(schemaName ?? "")
  ) {
    return "static";
  }
  return "realtime";
}

/** A topic's timeout is part of the classification policy, not a renderer-local constant. */
export function getTopicStaleTimeout(topic: string, schemaName?: string): bigint | undefined {
  const classification = getTopicTimeClass(topic, schemaName);
  if (classification === "static" || classification === "event") {
    return undefined;
  }
  if (classification === "low-rate") {
    const periodNs = LOW_RATE_TOPIC_PERIOD_NS[topic] ?? timePolicy.genericStale.durationNs;
    return periodNs * 2n;
  }
  return timePolicy.genericStale.durationNs;
}

export function isTopicPersistent(topic: string, schemaName?: string): boolean {
  const classification = getTopicTimeClass(topic, schemaName);
  return classification === "static" || classification === "event";
}

/** File playback, canonical, generated (same-sample) and ROS /clock time share the
 * device business-time domain. The bridge's server clock and the browser wall clock
 * are different domains and must not drive future/stale classification. */
export type MessageTimeClockSource =
  | "file"
  | "canonical"
  | "server"
  | "generated"
  | "wall"
  | "clock";

export function areTimeDomainsComparable(clockSource: MessageTimeClockSource): boolean {
  // "server" is the bridge host clock, unverified against the device business
  // clock; it must not be compared unless a canonical clock proves same-domain.
  return clockSource !== "wall" && clockSource !== "server";
}

/**
 * Topic/schema-specific extraction rules are deliberately opt-in. The first
 * registered rule covers NN occupancy's top-level nanosecond timestamp; all
 * other messages use the standard header precedence.
 */
export function getTopicTimeOverride(
  message: Record<string, unknown>,
  topic?: string,
  schemaName?: string,
): unknown {
  if (
    /(?:nn.?occupancy|occupancy.?nn)/i.test(topic ?? "") ||
    /(?:NNOccupancy|NnOccupancy)/.test(schemaName ?? "")
  ) {
    const value = message.timestamp_ns;
    // Legacy decode paths surface uint64 as a double; a nanosecond epoch never
    // fits Number.isSafeInteger, so convert here — same value fidelity as the
    // historical BigInt(Math.trunc(value)) — instead of letting the strict
    // nanoseconds extractor mark it malformed.
    return typeof value === "number" ? BigInt(Math.trunc(value)) : value;
  }
  return undefined;
}
