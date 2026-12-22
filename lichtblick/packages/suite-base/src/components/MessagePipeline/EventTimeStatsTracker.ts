// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import Logger from "@lichtblick/log";
import { toNanoSec } from "@lichtblick/rostime";
import { EventTimeQuality, MessageEvent } from "@lichtblick/suite";
import { PlayerAlert, PlayerState } from "@lichtblick/suite-base/players/types";
import { shouldSuppressStaleEvent } from "@lichtblick/suite-base/util/messageTime";
import { timePolicy } from "@lichtblick/suite-base/util/timePolicy";

const log = Logger.getLogger(__filename);
const WARNING_INTERVAL_MS = 60_000;
const WINDOW_SIZE = 100;
// A UI-visible alert is more intrusive than a console warning, so it needs a
// stronger signal than a single suppressed message.
const STALE_ALERT_MIN_SAMPLES = 10;
const STALE_ALERT_RATIO = 0.2;

export type EventTimeTopicStats = {
  latestSample: {
    timelineTime: bigint;
    eventTime: bigint;
    source: string;
    quality: EventTimeQuality;
    comparable: boolean;
    deltaNs?: bigint;
  };
  aggregate: {
    intervalMeanNs?: bigint;
    intervalEwmaNs?: bigint;
    intervalMaxNs?: bigint;
    deltaMedianNs?: bigint;
    deltaMaxNs?: bigint;
    qualityCounts: Readonly<Record<EventTimeQuality, number>>;
    outOfOrderCount: number;
    latestOutOfOrder?: { previousEventTime: bigint; eventTime: bigint };
  };
};

type MutableTopicStats = EventTimeTopicStats & {
  lastReceiveTime?: bigint;
  lastValidEventTime?: bigint;
  qualityWindow: EventTimeQuality[];
  outOfOrderWindow: Array<{ previousEventTime: bigint; eventTime: bigint } | undefined>;
  intervalWindow: bigint[];
  deltaWindow: bigint[];
  suppressedWindow: boolean[];
  lastSuppressedDeltaNs?: bigint;
  lastInvalidWarningAt?: number;
  lastOutOfOrderWarningAt?: number;
};

const EMPTY_COUNTS = (): Record<EventTimeQuality, number> => ({
  valid: 0,
  missing: 0,
  zero: 0,
  malformed: 0,
  future: 0,
  stale: 0,
  "incompatible-domain": 0,
});

function pushWindow<T>(values: T[], value: T): T | undefined {
  values.push(value);
  return values.length > WINDOW_SIZE ? values.shift() : undefined;
}

function latestOutOfOrder(
  values: readonly ({ previousEventTime: bigint; eventTime: bigint } | undefined)[],
): { previousEventTime: bigint; eventTime: bigint } | undefined {
  for (let index = values.length - 1; index >= 0; index--) {
    const value = values[index];
    if (value) {
      return value;
    }
  }
  return undefined;
}

function mean(values: readonly bigint[]): bigint | undefined {
  return values.length === 0
    ? undefined
    : values.reduce((sum, value) => sum + value, 0n) / BigInt(values.length);
}

function max(values: readonly bigint[]): bigint | undefined {
  return values.reduce<bigint | undefined>(
    (result, value) => (result == undefined || value > result ? value : result),
    undefined,
  );
}

function median(values: readonly bigint[]): bigint | undefined {
  if (values.length === 0) {
    return undefined;
  }
  const sorted = [...values].sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1]! + sorted[middle]!) / 2n;
}

/**
 * Per-topic business-time diagnostics. It only observes message order; it
 * never reorders or drops a message.
 */
export default class EventTimeStatsTracker {
  #byTopic = new Map<string, MutableTopicStats>();
  #lastMessages?: readonly MessageEvent[];
  #lastSeekTime?: number;

  public update(playerState: PlayerState): {
    stats: ReadonlyMap<string, EventTimeTopicStats>;
    alerts: PlayerAlert[];
  } {
    const activeData = playerState.activeData;
    if (!activeData) {
      return { stats: this.snapshot(), alerts: [] };
    }
    if (this.#lastSeekTime !== activeData.lastSeekTime) {
      this.#lastSeekTime = activeData.lastSeekTime;
      this.#byTopic.clear();
      this.#lastMessages = undefined;
    }
    if (this.#lastMessages !== activeData.messages) {
      this.#lastMessages = activeData.messages;
      for (const event of activeData.messages) {
        this.record(event);
      }
    }
    // Alerts are recomputed (not cached) so they persist across player-state
    // emissions while the condition holds and disappear once it clears.
    return { stats: this.snapshot(), alerts: this.#computeAlerts() };
  }

  private record(event: MessageEvent): void {
    const timelineTime = toNanoSec(event.receiveTime);
    const info = event.timeInfo;
    const quality = info?.eventTimeQuality ?? "missing";
    const eventTime = toNanoSec(info?.eventTime ?? event.receiveTime);
    const comparable =
      info?.eventTimeComparable ??
      (quality === "valid" || quality === "future" || quality === "stale");
    const deltaNs = comparable ? timelineTime - eventTime : undefined;
    let stats = this.#byTopic.get(event.topic);
    if (!stats) {
      stats = {
        latestSample: {
          timelineTime,
          eventTime,
          source: info?.eventTimeSource ?? "receive-time-fallback",
          quality,
          comparable,
          deltaNs,
        },
        aggregate: { qualityCounts: EMPTY_COUNTS(), outOfOrderCount: 0 },
        qualityWindow: [],
        outOfOrderWindow: [],
        intervalWindow: [],
        deltaWindow: [],
        suppressedWindow: [],
      };
      this.#byTopic.set(event.topic, stats);
    }

    if (stats.lastReceiveTime != undefined && timelineTime >= stats.lastReceiveTime) {
      const interval = timelineTime - stats.lastReceiveTime;
      pushWindow(stats.intervalWindow, interval);
      stats.aggregate.intervalMeanNs = mean(stats.intervalWindow);
      // Retain the old field for debug-state compatibility. It now reports the
      // exact rolling mean required by the observability contract.
      stats.aggregate.intervalEwmaNs = stats.aggregate.intervalMeanNs;
      stats.aggregate.intervalMaxNs = max(stats.intervalWindow);
    }
    stats.lastReceiveTime = timelineTime;
    const qualityCounts = stats.aggregate.qualityCounts as Record<EventTimeQuality, number>;
    const evictedQuality = pushWindow(stats.qualityWindow, quality);
    qualityCounts[quality]++;
    if (evictedQuality != undefined) {
      qualityCounts[evictedQuality]--;
    }
    if (deltaNs != undefined) {
      pushWindow(stats.deltaWindow, deltaNs);
      stats.aggregate.deltaMedianNs = median(stats.deltaWindow);
      stats.aggregate.deltaMaxNs = max(stats.deltaWindow);
    }
    // Same predicate the renderer applies, so alert and suppression always
    // agree (including the timePolicy switch and persistent classification).
    const suppressed = shouldSuppressStaleEvent(event);
    pushWindow(stats.suppressedWindow, suppressed);
    if (suppressed && deltaNs != undefined) {
      stats.lastSuppressedDeltaNs = deltaNs;
    }

    let outOfOrder: { previousEventTime: bigint; eventTime: bigint } | undefined;
    if (quality === "valid") {
      if (
        stats.lastValidEventTime != undefined &&
        eventTime + timePolicy.eventTime.outOfOrderToleranceNs < stats.lastValidEventTime
      ) {
        outOfOrder = {
          previousEventTime: stats.lastValidEventTime,
          eventTime,
        };
      }
      stats.lastValidEventTime = eventTime;
    }
    const evictedOutOfOrder = pushWindow(stats.outOfOrderWindow, outOfOrder);
    if (outOfOrder) {
      stats.aggregate.outOfOrderCount++;
    }
    if (evictedOutOfOrder) {
      stats.aggregate.outOfOrderCount--;
    }
    stats.aggregate.latestOutOfOrder = latestOutOfOrder(stats.outOfOrderWindow);
    stats.latestSample = {
      timelineTime,
      eventTime,
      source: info?.eventTimeSource ?? "receive-time-fallback",
      quality,
      comparable,
      deltaNs,
    };
    this.warnWhenInvalid(event.topic, stats);
    this.warnWhenOutOfOrder(event.topic, stats, outOfOrder);
  }

  /**
   * Player-state alerts for topics whose business time is stale enough that
   * the renderer hides their 3D content. Emitted on every update while the
   * condition holds (same pattern as MessageOrderTracker), so the alert is
   * visible in the UI alert panel and disappears once the topic recovers.
   */
  #computeAlerts(): PlayerAlert[] {
    const alerts: PlayerAlert[] = [];
    const staleToleranceSec = Number(timePolicy.eventTime.staleToleranceNs / 1_000_000_000n);
    for (const [topic, stats] of this.#byTopic) {
      const samples = stats.suppressedWindow;
      if (samples.length < STALE_ALERT_MIN_SAMPLES) {
        continue;
      }
      const suppressed = samples.filter(Boolean).length;
      if (suppressed / samples.length < STALE_ALERT_RATIO) {
        continue;
      }
      const latestLagMs =
        stats.lastSuppressedDeltaNs == undefined
          ? undefined
          : Number(stats.lastSuppressedDeltaNs) / 1e6;
      alerts.push({
        severity: "warn",
        message: `Stale business time on ${topic}: 3D content hidden`,
        error: new Error(
          `${suppressed} of ${samples.length} recent messages lag the playback timeline by more than ${staleToleranceSec}s` +
            (latestLagMs == undefined ? "" : ` (latest lag ${latestLagMs.toFixed(0)}ms)`),
        ),
      });
    }
    return alerts;
  }

  private warnWhenInvalid(topic: string, stats: MutableTopicStats): void {
    const invalid = stats.qualityWindow.filter((quality) => quality !== "valid").length;
    if (stats.qualityWindow.length < 10 || invalid / stats.qualityWindow.length < 0.5) {
      return;
    }
    const now = Date.now();
    if (
      stats.lastInvalidWarningAt != undefined &&
      now - stats.lastInvalidWarningAt < WARNING_INTERVAL_MS
    ) {
      return;
    }
    stats.lastInvalidWarningAt = now;
    const windowCounts = EMPTY_COUNTS();
    for (const quality of stats.qualityWindow) {
      windowCounts[quality]++;
    }
    const [dominantQuality] = Object.entries(windowCounts).sort(
      ([, left], [, right]) => right - left,
    )[0] ?? ["missing"];
    log.warn("Business time is frequently invalid for topic", { topic, dominantQuality });
  }

  private warnWhenOutOfOrder(
    topic: string,
    stats: MutableTopicStats,
    outOfOrder: { previousEventTime: bigint; eventTime: bigint } | undefined,
  ): void {
    if (!outOfOrder) {
      return;
    }
    const now = Date.now();
    if (
      stats.lastOutOfOrderWarningAt != undefined &&
      now - stats.lastOutOfOrderWarningAt < WARNING_INTERVAL_MS
    ) {
      return;
    }
    stats.lastOutOfOrderWarningAt = now;
    log.warn("Business time moved backwards for topic", {
      topic,
      ...outOfOrder,
    });
  }

  private snapshot(): ReadonlyMap<string, EventTimeTopicStats> {
    return new Map(
      [...this.#byTopic].map(([topic, stats]) => [
        topic,
        {
          latestSample: { ...stats.latestSample },
          aggregate: {
            ...stats.aggregate,
            qualityCounts: { ...stats.aggregate.qualityCounts },
            latestOutOfOrder: stats.aggregate.latestOutOfOrder
              ? { ...stats.aggregate.latestOutOfOrder }
              : undefined,
          },
        },
      ]),
    );
  }
}
