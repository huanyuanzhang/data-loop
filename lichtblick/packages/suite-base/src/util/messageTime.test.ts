// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// SPDX-FileCopyrightText: Copyright (C) 2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { MessageEvent, MessageTimeInfo } from "@lichtblick/suite";

import {
  getEffectiveEmbeddedTime,
  getEffectiveEventTime,
  getEffectiveEventTimeNs,
  shouldSuppressStaleEvent,
} from "./messageTime";
import { timePolicy } from "./timePolicy";

const receiveTime = { sec: 10, nsec: 0 };
const event = (quality?: MessageTimeInfo, overrides?: Partial<MessageEvent>): MessageEvent => ({
  topic: "/test",
  schemaName: "test/Message",
  receiveTime,
  message: {},
  sizeInBytes: 0,
  timeInfo: quality,
  ...overrides,
});

const info = (eventTimeQuality: MessageTimeInfo["eventTimeQuality"]): MessageTimeInfo => ({
  eventTime: { sec: 4, nsec: 0 },
  eventTimeSource: "common_header.timestamp_sec",
  eventTimeQuality,
  eventTimeComparable: true,
});

describe("messageTime", () => {
  it("uses only valid event time and otherwise falls back to the playback timeline", () => {
    expect(
      getEffectiveEventTime(
        event({
          eventTime: { sec: 5, nsec: 1 },
          eventTimeSource: "header.stamp",
          eventTimeQuality: "valid",
        }),
      ),
    ).toEqual({ sec: 5, nsec: 1 });
    expect(getEffectiveEventTime(event())).toEqual(receiveTime);
    expect(
      getEffectiveEventTimeNs(
        event({
          eventTime: { sec: 0, nsec: 0 },
          eventTimeSource: "header.stamp",
          eventTimeQuality: "zero",
        }),
      ),
    ).toBe(10_000_000_000n);
  });

  it("suppresses only stale business time on non-persistent topics", () => {
    expect(shouldSuppressStaleEvent(event(info("stale")))).toBe(true);
    // Static classification (name rule) and event classification are exempt.
    expect(
      shouldSuppressStaleEvent(event(info("stale"), { topic: "/vehicle/camera_params" })),
    ).toBe(false);
    expect(shouldSuppressStaleEvent(event(info("stale"), { topic: "/app_version" }))).toBe(false);
    // Other qualities keep the fallback-and-display behavior.
    for (const quality of [
      "valid",
      "missing",
      "zero",
      "malformed",
      "future",
      "incompatible-domain",
    ] as const) {
      expect(shouldSuppressStaleEvent(event(info(quality)))).toBe(false);
    }
    // Missing timeInfo behaves like missing quality: no suppression.
    expect(shouldSuppressStaleEvent(event())).toBe(false);
    // A stale verdict without a comparable time domain never suppresses rendering.
    expect(shouldSuppressStaleEvent(event({ ...info("stale"), eventTimeComparable: false }))).toBe(
      false,
    );
  });

  it("lets the policy switch disable stale display suppression", () => {
    const original = timePolicy.eventTime.suppressStaleDisplay;
    (timePolicy.eventTime as { suppressStaleDisplay: boolean }).suppressStaleDisplay = false;
    try {
      expect(shouldSuppressStaleEvent(event(info("stale")))).toBe(false);
    } finally {
      (timePolicy.eventTime as { suppressStaleDisplay: boolean }).suppressStaleDisplay = original;
    }
  });

  it("validates timestamps nested in multi-time messages", () => {
    const comparableEvent = event({
      ...info("missing"),
      eventTimeComparable: true,
    });
    expect(getEffectiveEmbeddedTime(comparableEvent, { sec: 9, nanosec: 500_000_000 })).toEqual({
      sec: 9,
      nsec: 500_000_000,
    });
    expect(getEffectiveEmbeddedTime(comparableEvent, { sec: 0, nsec: 0 })).toEqual(receiveTime);
    expect(getEffectiveEmbeddedTime(comparableEvent, { sec: 20, nsec: 0 })).toEqual(receiveTime);
    expect(
      getEffectiveEmbeddedTime(
        event({ ...info("incompatible-domain"), eventTimeComparable: false }),
        { sec: 10, nsec: 0 },
      ),
    ).toEqual(receiveTime);
  });
});
