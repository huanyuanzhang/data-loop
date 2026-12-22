// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { EventTimeSource, MessageTimeInfo, Time } from "@lichtblick/suite";
import {
  areTimeDomainsComparable,
  getTopicTimeOverride,
  MessageTimeBasis,
  MessageTimeClockSource,
  timePolicy,
} from "@lichtblick/suite-base/util/timePolicy";

type Obj = Record<string, unknown>;

export type MessageTimeContext = {
  clockSource: MessageTimeClockSource;
  comparisonTime?: Time;
  messageTimeBasis?: MessageTimeBasis;
  topic?: string;
  schemaName?: string;
};

export type MessageTimestampNormalizationOptions = {
  messageTimeBasis?: MessageTimeBasis;
  receiveTime?: Time;
};

function isObject(value: unknown): value is Obj {
  return typeof value === "object" && value != undefined;
}

function toTimestampSeconds(value: unknown): number | undefined {
  const timestamp = Number(value);
  // Zero is structurally valid and must reach the explicit `zero` quality
  // branch below. Negative/non-finite values remain malformed.
  return Number.isFinite(timestamp) && timestamp >= 0 ? timestamp : undefined;
}

function fromTimestampSeconds(timestampSec: number): Time {
  // `timestamp_sec` is normally a decimal JSON number. Parse its shortest
  // decimal representation so values such as 1785577879.283 do not acquire
  // an 8 ns binary-floating-point error when converted to nanoseconds.
  const decimal = String(timestampSec).match(/^(\d+)(?:\.(\d+))?$/);
  if (decimal) {
    const sec = Number(decimal[1]);
    let nsec = Number((decimal[2] ?? "").padEnd(9, "0").slice(0, 9));
    if ((decimal[2]?.[9] ?? "0") >= "5") {
      nsec++;
    }
    if (nsec >= 1_000_000_000) {
      return { sec: sec + 1, nsec: nsec - 1_000_000_000 };
    }
    return { sec, nsec };
  }

  const sec = Math.floor(timestampSec);
  const nsec = Math.round((timestampSec - sec) * 1_000_000_000);
  if (nsec >= 1_000_000_000) {
    return { sec: sec + 1, nsec: nsec - 1_000_000_000 };
  }
  return { sec, nsec: Math.max(0, nsec) };
}

function readTime(value: unknown): Time | undefined {
  if (!isObject(value) || typeof value.sec !== "number") {
    return undefined;
  }
  // ROS2 builtin_interfaces/Time names the sub-second field `nanosec`; the
  // project's Time type and ROS1-style schemas call it `nsec`. DeepWay sensor
  // messages (radar/lidar/camera) carry ROS2-style stamps.
  if (typeof value.nsec === "number") {
    return { sec: value.sec, nsec: value.nsec };
  }
  if (typeof value.nanosec === "number") {
    return { sec: value.sec, nsec: value.nanosec };
  }
  return undefined;
}

function isValidTime(time: Time): boolean {
  return (
    Number.isFinite(time.sec) &&
    Number.isSafeInteger(time.sec) &&
    time.sec >= 0 &&
    Number.isFinite(time.nsec) &&
    Number.isInteger(time.nsec) &&
    time.nsec >= 0 &&
    time.nsec < 1_000_000_000
  );
}

function timeToNs(time: Time): bigint {
  return BigInt(time.sec) * 1_000_000_000n + BigInt(time.nsec);
}

type ExtractedTime = { eventTime: Time; source: EventTimeSource; malformed: boolean };

function fromNanoseconds(value: unknown): Time | undefined {
  if (
    (typeof value !== "bigint" && typeof value !== "number" && typeof value !== "string") ||
    (typeof value === "number" && (!Number.isSafeInteger(value) || value < 0)) ||
    (typeof value === "string" && !/^\d+$/.test(value))
  ) {
    return undefined;
  }
  try {
    const nanoseconds = BigInt(value);
    return {
      sec: Number(nanoseconds / 1_000_000_000n),
      nsec: Number(nanoseconds % 1_000_000_000n),
    };
  } catch {
    return undefined;
  }
}

function extractMessageTime(message: Obj, context: MessageTimeContext): ExtractedTime | undefined {
  const commonHeader = isObject(message.common_header) ? message.common_header : undefined;
  const header = isObject(message.header) ? message.header : undefined;
  const topicOverride = getTopicTimeOverride(message, context.topic, context.schemaName);
  const candidates: Array<[unknown, EventTimeSource, "seconds" | "time" | "nanoseconds"]> = [
    [topicOverride, "topic-override", "nanoseconds"],
    [commonHeader?.timestamp_sec, "common_header.timestamp_sec", "seconds"],
    [header?.timestamp_sec, "header.timestamp_sec", "seconds"],
    [header?.stamp, "header.stamp", "time"],
  ];

  for (const [value, source, format] of candidates) {
    if (value == undefined) {
      continue;
    }
    if (format === "seconds") {
      const seconds = toTimestampSeconds(value);
      return seconds == undefined
        ? { eventTime: { sec: 0, nsec: 0 }, source, malformed: true }
        : { eventTime: fromTimestampSeconds(seconds), source, malformed: false };
    }
    if (format === "nanoseconds") {
      const eventTime = fromNanoseconds(value);
      return eventTime
        ? { eventTime, source, malformed: false }
        : { eventTime: { sec: 0, nsec: 0 }, source, malformed: true };
    }
    const eventTime = readTime(value);
    return eventTime
      ? { eventTime, source, malformed: false }
      : { eventTime: { sec: 0, nsec: 0 }, source, malformed: true };
  }
  return undefined;
}

/**
 * Computes business-time metadata without changing the message's existing
 * timestamp-normalization fields. Call this before normalization so the
 * original source path remains observable.
 */
export function computeMessageTimeInfo(
  message: Obj,
  receiveTime: Time,
  context: MessageTimeContext,
): MessageTimeInfo {
  if (context.messageTimeBasis === "receive") {
    return {
      eventTime: receiveTime,
      eventTimeSource: "receive-time-fallback",
      eventTimeQuality: "missing",
      eventTimeComparable: false,
    };
  }

  const eventTimeComparable = areTimeDomainsComparable(context.clockSource);
  const extracted = extractMessageTime(message, context);
  if (!extracted) {
    return {
      eventTime: receiveTime,
      eventTimeSource: "receive-time-fallback",
      eventTimeQuality: "missing",
      eventTimeComparable,
    };
  }

  const { eventTime, source, malformed } = extracted;
  if (malformed || !isValidTime(eventTime)) {
    return {
      eventTime: receiveTime,
      eventTimeSource: source,
      eventTimeQuality: "malformed",
      eventTimeComparable,
    };
  }
  if (eventTime.sec === 0 && eventTime.nsec === 0) {
    return { eventTime, eventTimeSource: source, eventTimeQuality: "zero", eventTimeComparable };
  }
  if (!eventTimeComparable) {
    return {
      eventTime,
      eventTimeSource: source,
      eventTimeQuality: "incompatible-domain",
      eventTimeComparable,
    };
  }

  // A bootstrap candidate has no trustworthy prior clock to compare against.
  // Its caller still gets all structural checks above, but must decide whether
  // the candidate is allowed to establish a clock.
  const comparisonTime = context.comparisonTime;
  if (comparisonTime == undefined) {
    return { eventTime, eventTimeSource: source, eventTimeQuality: "valid", eventTimeComparable };
  }
  if (!isValidTime(comparisonTime)) {
    return {
      eventTime,
      eventTimeSource: source,
      eventTimeQuality: "incompatible-domain",
      eventTimeComparable: false,
    };
  }
  const deltaNs = timeToNs(eventTime) - timeToNs(comparisonTime);
  if (deltaNs > timePolicy.eventTime.futureToleranceNs) {
    return { eventTime, eventTimeSource: source, eventTimeQuality: "future", eventTimeComparable };
  }
  if (-deltaNs > timePolicy.eventTime.staleToleranceNs) {
    return { eventTime, eventTimeSource: source, eventTimeQuality: "stale", eventTimeComparable };
  }
  return { eventTime, eventTimeSource: source, eventTimeQuality: "valid", eventTimeComparable };
}

function overwriteStamp(header: Obj, stamp: Time): void {
  if (header.stamp != undefined && header.originstamp == undefined) {
    header.originstamp = header.stamp;
  }
  header.stamp = stamp;
}

/**
 * ROS2 builtin_interfaces/Time names the sub-second field `nanosec`, while the
 * project Time type (and ROS1) calls it `nsec`. At the normalization boundary
 * copy the value into `nsec` while keeping `nanosec` in place, so downstream
 * readers — including direct `stamp.nsec` access and toNanoSec(), which would
 * otherwise hit BigInt(undefined) — see a usable field while the decoded
 * message keeps its original shape. Readers that accept both (readTime,
 * normalizeTime) prefer `nsec`.
 */
function canonicalizeStampShape(header: Obj | undefined): void {
  const stamp = header?.stamp;
  if (
    isObject(stamp) &&
    stamp.nsec == undefined &&
    typeof stamp.nanosec === "number" &&
    Number.isFinite(stamp.nanosec)
  ) {
    stamp.nsec = stamp.nanosec;
  }
}

/**
 * Normalize business-message timestamps immediately after deserialization.
 *
 * DeepWay business messages carry their playback/measurement timestamp in
 * common_header.timestamp_sec. Calibration messages use the same header type
 * under `header`, where the field is `header.timestamp_sec`. Keep the original
 * ROS stamp for diagnostics, then expose the canonical timestamp as stamp so
 * all downstream consumers (including Foxglove converters and TF lookup) see
 * the same time. Messages without a business timestamp still get their
 * header.stamp canonicalized from the ROS2 `nanosec` field name to `nsec`.
 */
export function normalizeMessageTimestampsInPlace(
  message: Obj,
  options: MessageTimestampNormalizationOptions = {},
): Time | undefined {
  const existingHeader = isObject(message.header) ? message.header : undefined;
  const commonHeader = isObject(message.common_header) ? message.common_header : undefined;

  if (options.messageTimeBasis === "receive") {
    // Raw common-header times remain diagnostic data; only the effective top-level stamp changes.
    canonicalizeStampShape(commonHeader);
    if (options.receiveTime == undefined) {
      return undefined;
    }

    const header = existingHeader ?? (commonHeader ? ((message.header = {}) as Obj) : undefined);
    if (header) {
      overwriteStamp(header, options.receiveTime);
    }
    return header ? options.receiveTime : undefined;
  }

  const timestampSec =
    toTimestampSeconds(commonHeader?.timestamp_sec) ??
    toTimestampSeconds(existingHeader?.timestamp_sec);

  // Preserve the historical field-normalization behavior: an explicit zero is
  // observed by timeInfo as quality=zero, but it is not promoted to the
  // canonical header stamp or used to create a new header object.
  if (timestampSec == undefined || timestampSec === 0) {
    canonicalizeStampShape(existingHeader);
    canonicalizeStampShape(commonHeader);
    return undefined;
  }

  const stamp = fromTimestampSeconds(timestampSec);
  // Some business schemas expose only common_header. Add the standard ROS-like
  // header shape so downstream Foxglove renderables can consistently read
  // header.stamp without knowing the private schema.
  const header = existingHeader ?? (commonHeader ? ((message.header = {}) as Obj) : undefined);
  if (header) {
    overwriteStamp(header, stamp);
  }
  if (commonHeader && commonHeader !== header) {
    overwriteStamp(commonHeader, stamp);
  }

  return stamp;
}
