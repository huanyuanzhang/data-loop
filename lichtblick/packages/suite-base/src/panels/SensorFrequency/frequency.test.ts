// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { appendFrequencyEvent } from "./frequency";

describe("appendFrequencyEvent", () => {
  it("calculates a rolling frequency from message timestamps", () => {
    const events: number[] = [];
    const points: { x: number; y: number }[] = [];

    appendFrequencyEvent(events, points, 0, 5, 10);
    appendFrequencyEvent(events, points, 0.1, 5, 10);
    appendFrequencyEvent(events, points, 0.2, 5, 10);

    expect(points.at(-1)).toEqual({ x: 0.2, y: 15 });
  });

  it("drops events outside the rolling window and bounds samples", () => {
    const events: number[] = [];
    const points: { x: number; y: number }[] = [];

    for (const x of [0, 1, 2, 3, 4, 5, 6]) {
      appendFrequencyEvent(events, points, x, 2, 3);
    }

    expect(events).toEqual([4, 5, 6]);
    expect(points).toHaveLength(3);
  });

  it("ignores out-of-order timestamps", () => {
    const events: number[] = [];
    const points: { x: number; y: number }[] = [];

    appendFrequencyEvent(events, points, 1, 5, 10);
    appendFrequencyEvent(events, points, 0.5, 5, 10);

    expect(events).toEqual([1]);
    expect(points).toEqual([]);
  });
});
