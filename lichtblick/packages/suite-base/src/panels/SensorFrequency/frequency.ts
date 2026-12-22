// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

export type FrequencyPoint = { x: number; y: number };

const MIN_WINDOW_SECONDS = 0.1;

export function appendFrequencyEvent(
  events: number[],
  points: FrequencyPoint[],
  x: number,
  windowSec: number,
  maxSamples: number,
): void {
  const lastEvent = events.at(-1);
  if (!Number.isFinite(x) || x < 0 || (lastEvent != undefined && x < lastEvent)) {
    return;
  }

  events.push(x);
  while (events.length > 0 && x - events[0]! > windowSec) {
    events.shift();
  }

  if (events.length < 2) {
    return;
  }

  const span = Math.max(MIN_WINDOW_SECONDS, x - events[0]!);
  points.push({ x, y: events.length / span });
  if (points.length > maxSamples) {
    points.splice(0, points.length - maxSamples);
  }
}
