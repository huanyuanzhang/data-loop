// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { timePolicy } from "@lichtblick/suite-base/util/timePolicy";

import type { Obj } from "./markerHelpers";

type TimeLike = { sec?: number; nsec?: number };

export type CachedPerceptionObstacle = {
  id: number;
  frameId: string;
  stampNs: bigint;
  x: number;
  y: number;
  z: number;
  theta: number;
  length: number;
  width: number;
  height: number;
};

let latestPerceptionObstacles = new Map<number, CachedPerceptionObstacle>();

function toNs(stamp: unknown): bigint | undefined {
  if (stamp == undefined || typeof stamp !== "object") {
    return undefined;
  }
  const time = stamp as TimeLike;
  if (typeof time.sec !== "number" || typeof time.nsec !== "number") {
    return undefined;
  }
  return BigInt(time.sec) * 1_000_000_000n + BigInt(time.nsec);
}

export function updatePerceptionObstacleCache(
  obstacles: readonly Obj[],
  frameId: string,
  stamp: unknown,
): void {
  const stampNs = toNs(stamp);
  if (stampNs == undefined) {
    return;
  }

  const next = new Map<number, CachedPerceptionObstacle>();
  for (const obs of obstacles) {
    const pos = (obs.position as Obj | undefined) ?? {};
    const id = obs.id;
    if (typeof id !== "number") {
      continue;
    }

    next.set(id, {
      id,
      frameId,
      stampNs,
      x: (pos.x as number) ?? 0,
      y: (pos.y as number) ?? 0,
      z: (pos.z as number) ?? 0,
      theta: (obs.theta as number) ?? 0,
      length: (obs.length as number) ?? 1,
      width: (obs.width as number) ?? 1,
      height: (obs.height as number) ?? 1,
    });
  }

  latestPerceptionObstacles = next;
}

export function findPerceptionObstacleForDecision(
  obstacleId: number,
  frameId: string,
  stamp: unknown,
): CachedPerceptionObstacle | undefined {
  const stampNs = toNs(stamp);
  const obstacle = latestPerceptionObstacles.get(obstacleId);
  if (stampNs == undefined || obstacle == undefined) {
    return undefined;
  }
  if (obstacle.frameId !== frameId) {
    return undefined;
  }
  if (stampNs < obstacle.stampNs) {
    return undefined;
  }
  if (stampNs - obstacle.stampNs > timePolicy.obstacleDecisionCache.durationNs) {
    return undefined;
  }
  return obstacle;
}
