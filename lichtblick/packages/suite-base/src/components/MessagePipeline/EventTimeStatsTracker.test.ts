// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { MessageEvent } from "@lichtblick/suite";
import { PlayerPresence, PlayerState } from "@lichtblick/suite-base/players/types";

import EventTimeStatsTracker from "./EventTimeStatsTracker";

const playerStateWithMessages = (messages: readonly MessageEvent[]): PlayerState => ({
  presence: PlayerPresence.PRESENT,
  progress: {},
  capabilities: [],
  playerId: "test",
  profile: undefined,
  activeData: {
    topics: [{ name: "/foo", schemaName: "std_msgs/String" }],
    topicStats: new Map(),
    datatypes: new Map(),
    currentTime: { sec: 1_000, nsec: 0 },
    speed: 1,
    lastSeekTime: 1,
    startTime: { sec: 0, nsec: 0 },
    endTime: { sec: 2_000, nsec: 0 },
    isPlaying: false,
    messages,
    totalBytesReceived: messages.length,
  },
});

const message = (receiveTimeSec: number, eventTimeSec?: number): MessageEvent => ({
  topic: "/foo",
  receiveTime: { sec: receiveTimeSec, nsec: 0 },
  message: {},
  schemaName: "std_msgs/String",
  sizeInBytes: 0,
  timeInfo:
    eventTimeSec == undefined
      ? undefined
      : {
          eventTime: { sec: eventTimeSec, nsec: 0 },
          eventTimeSource: "header.stamp",
          eventTimeQuality: "valid",
          eventTimeComparable: true,
        },
});

describe("MessagePipeline/EventTimeStatsTracker", () => {
  it("keeps quality counts within the latest 100 messages", () => {
    const tracker = new EventTimeStatsTracker();
    const messages = [
      ...Array.from({ length: 100 }, (_, index) => message(index, index)),
      message(100),
    ];

    const stats = tracker.update(playerStateWithMessages(messages)).stats.get("/foo")!;

    expect(stats.aggregate.qualityCounts).toMatchObject({ valid: 99, missing: 1 });
  });

  it("removes an out-of-order conclusion once its message leaves the window", () => {
    const tracker = new EventTimeStatsTracker();
    const messages = [
      message(0, 1_000),
      message(1, 900),
      ...Array.from({ length: 99 }, (_, index) => message(index + 2, index + 1_001)),
    ];

    const beforeEviction = tracker.update(playerStateWithMessages(messages)).stats.get("/foo")!;
    expect(beforeEviction.aggregate).toMatchObject({
      outOfOrderCount: 1,
      latestOutOfOrder: { previousEventTime: 1_000_000_000_000n, eventTime: 900_000_000_000n },
    });

    const afterEviction = tracker
      .update(playerStateWithMessages([message(101, 1_100)]))
      .stats.get("/foo")!;
    expect(afterEviction.aggregate.outOfOrderCount).toBe(0);
    expect(afterEviction.aggregate.latestOutOfOrder).toBeUndefined();
  });
});
