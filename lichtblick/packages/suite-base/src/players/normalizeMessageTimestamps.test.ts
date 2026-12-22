// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import {
  computeMessageTimeInfo,
  normalizeMessageTimestampsInPlace,
} from "./normalizeMessageTimestamps";

describe("normalizeMessageTimestampsInPlace", () => {
  it("uses receive time without classifying stale business timestamps", () => {
    const receiveTime = { sec: 1787280077, nsec: 580000000 };
    const timeInfo = computeMessageTimeInfo(
      {
        common_header: { timestamp_sec: 1785577879.283 },
        header: { stamp: { sec: 1785577879, nsec: 283000000 } },
      },
      receiveTime,
      {
        clockSource: "file",
        comparisonTime: receiveTime,
        messageTimeBasis: "receive",
      },
    );

    expect(timeInfo).toEqual({
      eventTime: receiveTime,
      eventTimeSource: "receive-time-fallback",
      eventTimeQuality: "missing",
      eventTimeComparable: false,
    });
  });

  it("rewrites only the effective header stamp in receive-time mode", () => {
    const receiveTime = { sec: 1787280077, nsec: 580000000 };
    const message = {
      header: { stamp: { sec: 1785577879, nanosec: 283000000 } },
      common_header: {
        timestamp_sec: 1785577879.283,
        stamp: { sec: 1785577879, nanosec: 283000000 },
      },
    };

    expect(
      normalizeMessageTimestampsInPlace(message, {
        messageTimeBasis: "receive",
        receiveTime,
      }),
    ).toEqual(receiveTime);
    expect(message.header.stamp).toEqual(receiveTime);
    expect((message.header as Record<string, unknown>).originstamp).toEqual({
      sec: 1785577879,
      nanosec: 283000000,
    });
    expect(message.common_header.timestamp_sec).toBe(1785577879.283);
    expect(message.common_header.stamp).toEqual({
      sec: 1785577879,
      nsec: 283000000,
      nanosec: 283000000,
    });
    expect((message.common_header as Record<string, unknown>).originstamp).toBeUndefined();
  });

  it("uses common_header.timestamp_sec and preserves the original stamps", () => {
    const message = {
      header: { stamp: { sec: 1741514735, nsec: 451210425 } },
      common_header: {
        timestamp_sec: 1785577879.5,
        stamp: { sec: 1741514735, nsec: 451210425 },
      },
    };

    const canonicalTime = normalizeMessageTimestampsInPlace(message);

    expect(canonicalTime).toEqual({ sec: 1785577879, nsec: 500000000 });
    expect(message.header.stamp).toEqual({ sec: 1785577879, nsec: 500000000 });
    expect((message.header as Record<string, unknown>).originstamp).toEqual({
      sec: 1741514735,
      nsec: 451210425,
    });
    expect(message.common_header.stamp).toEqual({ sec: 1785577879, nsec: 500000000 });
    expect((message.common_header as Record<string, unknown>).originstamp).toEqual({
      sec: 1741514735,
      nsec: 451210425,
    });
  });

  it("keeps decimal nanoseconds exact for epoch-sized timestamps", () => {
    const message = { common_header: { timestamp_sec: 1785577879.283 } };

    normalizeMessageTimestampsInPlace(message);

    expect((message as Record<string, unknown>).header).toEqual({
      stamp: { sec: 1785577879, nsec: 283000000 },
    });
    expect((message.common_header as Record<string, unknown>).stamp).toEqual({
      sec: 1785577879,
      nsec: 283000000,
    });
  });

  it("supports calibration messages whose timestamp is under header", () => {
    const message = {
      header: {
        timestamp_sec: 12.000000034,
        stamp: { sec: 12, nsec: 34 },
      },
    };

    normalizeMessageTimestampsInPlace(message);

    expect(message.header.stamp).toEqual({ sec: 12, nsec: 34 });
    expect((message.header as Record<string, unknown>).originstamp).toEqual({ sec: 12, nsec: 34 });
  });

  it("does not alter native messages without a business timestamp", () => {
    const message = { header: { stamp: { sec: 12, nsec: 34 } } };

    normalizeMessageTimestampsInPlace(message);

    expect(message).toEqual({ header: { stamp: { sec: 12, nsec: 34 } } });
  });

  it("canonicalizes ROS2 nanosec-shaped stamps in place for downstream readers", () => {
    const message = { header: { stamp: { sec: 1786948310, nanosec: 408196572 } } };

    const result = normalizeMessageTimestampsInPlace(message);

    // No business timestamp_sec: no overwrite, but `nsec` is copied alongside
    // `nanosec` (both kept) so direct stamp.nsec readers and toNanoSec() work.
    expect(result).toBeUndefined();
    expect(message).toEqual({
      header: { stamp: { sec: 1786948310, nsec: 408196572, nanosec: 408196572 } },
    });
  });

  it("reads ROS2-style header.stamp with a nanosec field", () => {
    const receiveTime = { sec: 100, nsec: 50_000_000 };

    // DeepWay radar/lidar/camera messages carry builtin_interfaces/Time stamps
    // ({sec, nanosec}); they must classify as valid business time.
    expect(
      computeMessageTimeInfo(
        { header: { stamp: { sec: 100, nanosec: 408_196_572 } } },
        receiveTime,
        { clockSource: "file", comparisonTime: receiveTime },
      ),
    ).toMatchObject({
      eventTime: { sec: 100, nsec: 408_196_572 },
      eventTimeQuality: "valid",
      eventTimeSource: "header.stamp",
    });
    // nsec-shaped stamps keep working and win when both fields exist.
    expect(
      computeMessageTimeInfo(
        { header: { stamp: { sec: 100, nsec: 1, nanosec: 2 } } },
        receiveTime,
        { clockSource: "file", comparisonTime: receiveTime },
      ),
    ).toMatchObject({ eventTime: { sec: 100, nsec: 1 } });
    // Missing both sub-second fields stays malformed.
    expect(
      computeMessageTimeInfo({ header: { stamp: { sec: 100 } } }, receiveTime, {
        clockSource: "file",
        comparisonTime: receiveTime,
      }),
    ).toMatchObject({ eventTimeQuality: "malformed" });
  });

  it("classifies invalid and cross-domain business times before consumers use them", () => {
    const receiveTime = { sec: 100, nsec: 0 };

    expect(
      computeMessageTimeInfo({ header: { stamp: { sec: 0, nsec: 0 } } }, receiveTime, {
        clockSource: "file",
        comparisonTime: receiveTime,
      }),
    ).toMatchObject({ eventTimeQuality: "zero", eventTimeSource: "header.stamp" });
    expect(
      computeMessageTimeInfo({ header: { stamp: { sec: 101, nsec: 0 } } }, receiveTime, {
        clockSource: "file",
        comparisonTime: receiveTime,
      }),
    ).toMatchObject({ eventTimeQuality: "future" });
    expect(
      computeMessageTimeInfo({ header: { stamp: { sec: 94, nsec: 0 } } }, receiveTime, {
        clockSource: "file",
        comparisonTime: receiveTime,
      }),
    ).toMatchObject({ eventTimeQuality: "stale" });
    expect(
      computeMessageTimeInfo({ header: { stamp: { sec: -1, nsec: 0 } } }, receiveTime, {
        clockSource: "file",
        comparisonTime: receiveTime,
      }),
    ).toMatchObject({ eventTimeQuality: "malformed" });
    expect(
      computeMessageTimeInfo({ header: { stamp: { sec: 95, nsec: 0 } } }, receiveTime, {
        clockSource: "wall",
        comparisonTime: receiveTime,
      }),
    ).toMatchObject({ eventTimeQuality: "incompatible-domain" });
    expect(
      computeMessageTimeInfo({ header: { stamp: { sec: 95, nsec: 0 } } }, receiveTime, {
        clockSource: "server",
        comparisonTime: receiveTime,
      }),
    ).toMatchObject({ eventTimeQuality: "incompatible-domain" });
  });

  it("classifies timestamp_sec zero without changing legacy normalization fields", () => {
    const message = {
      common_header: { timestamp_sec: 0 },
      header: { stamp: { sec: 12, nsec: 34 } },
    };
    expect(
      computeMessageTimeInfo(
        message,
        { sec: 12, nsec: 34 },
        {
          clockSource: "file",
          comparisonTime: { sec: 12, nsec: 34 },
        },
      ),
    ).toMatchObject({
      eventTime: { sec: 0, nsec: 0 },
      eventTimeQuality: "zero",
      eventTimeSource: "common_header.timestamp_sec",
    });
    expect(normalizeMessageTimestampsInPlace(message)).toBeUndefined();
    expect(message.header.stamp).toEqual({ sec: 12, nsec: 34 });
  });

  it("prefers registered topic timestamps over the standard header fields", () => {
    const receiveTime = { sec: 100, nsec: 0 };
    expect(
      computeMessageTimeInfo(
        {
          timestamp_ns: 100_000_000_000n,
          header: { stamp: { sec: 1, nsec: 0 } },
        },
        receiveTime,
        {
          topic: "/nn_occupancy",
          clockSource: "file",
          comparisonTime: receiveTime,
        },
      ),
    ).toMatchObject({ eventTimeSource: "topic-override", eventTimeQuality: "valid" });
  });
});
