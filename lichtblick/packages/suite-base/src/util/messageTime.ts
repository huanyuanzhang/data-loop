// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { toNanoSec } from "@lichtblick/rostime";
import { MessageEvent, MessageTimeInfo, Time } from "@lichtblick/suite";
import { isTopicPersistent, timePolicy } from "@lichtblick/suite-base/util/timePolicy";

/** Returns the normalized business-time metadata when a producer supplied it. */
export function getEventTimeInfo(event: MessageEvent): MessageTimeInfo | undefined {
  return event.timeInfo;
}

/**
 * Returns the only safe business time for consumers: a valid event time, or
 * the playback timeline receive time for missing or invalid metadata.
 */
export function getEffectiveEventTime(event: MessageEvent): Time {
  return event.timeInfo?.eventTimeQuality === "valid"
    ? event.timeInfo.eventTime
    : event.receiveTime;
}

/** Nanosecond form of {@link getEffectiveEventTime}. */
export function getEffectiveEventTimeNs(event: MessageEvent): bigint {
  return toNanoSec(getEffectiveEventTime(event));
}

type EmbeddedTime = { sec?: unknown; nsec?: unknown; nanosec?: unknown };

/**
 * Validate a timestamp nested inside a multi-time message (for example each
 * TF or MarkerArray element). Such messages cannot be represented by the
 * event-level `eventTime` alone, so every element is checked against the same
 * producer-domain verdict and timeline tolerances.
 */
export function getEffectiveEmbeddedTime(event: MessageEvent, value: unknown): Time {
  if (
    event.timeInfo?.eventTimeComparable !== true ||
    typeof value !== "object" ||
    value == undefined
  ) {
    return event.receiveTime;
  }
  const stamp = value as EmbeddedTime;
  const nsec = stamp.nsec ?? stamp.nanosec;
  if (
    typeof stamp.sec !== "number" ||
    typeof nsec !== "number" ||
    !Number.isSafeInteger(stamp.sec) ||
    stamp.sec < 0 ||
    !Number.isInteger(nsec) ||
    nsec < 0 ||
    nsec >= 1_000_000_000 ||
    (stamp.sec === 0 && nsec === 0)
  ) {
    return event.receiveTime;
  }

  const candidate = { sec: stamp.sec, nsec };
  const deltaNs = toNanoSec(candidate) - toNanoSec(event.receiveTime);
  if (
    deltaNs > timePolicy.eventTime.futureToleranceNs ||
    -deltaNs > timePolicy.eventTime.staleToleranceNs
  ) {
    return event.receiveTime;
  }
  return candidate;
}

/**
 * Whether the renderer must hide this message's content: its business time
 * lags the playback timeline beyond the stale tolerance and its topic is not a
 * persistent (static/event) classification. Gated by
 * timePolicy.eventTime.suppressStaleDisplay; callers own the rate-limited
 * warning so the decision itself stays pure and testable.
 */
export function shouldSuppressStaleEvent(event: MessageEvent): boolean {
  if (!timePolicy.eventTime.suppressStaleDisplay) {
    return false;
  }
  // "stale" is only meaningful within a comparable time domain; without that
  // verdict (incompatible-domain/missing clock) the message must render via
  // the receive-time fallback rather than being hidden.
  return (
    event.timeInfo?.eventTimeQuality === "stale" &&
    event.timeInfo.eventTimeComparable === true &&
    !isTopicPersistent(event.topic, event.schemaName)
  );
}
