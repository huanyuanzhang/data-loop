// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { Time, compare } from "@lichtblick/rostime";
import { IIterableSource } from "@lichtblick/suite-base/players/IterablePlayer/IIterableSource";

/**
 * 返回true if source's time range [getStart(), getEnd()] overlaps with
 * query range [start, end]. If source does not report start/end times,
 * 返回 true (conservative — assume it might be relevant).
 */
export function sourceOverlapsRange<T>(
  source: IIterableSource<T>,
  start?: Time,
  end?: Time,
): boolean {
  const sourceStart = source.getStart?.();
  const sourceEnd = source.getEnd?.();
  return (
    (!end || !sourceStart || compare(sourceStart, end) <= 0) &&
    (!start || !sourceEnd || compare(start, sourceEnd) <= 0)
  );
}

/**
 * Filters sources to only those whose time range overlaps with [start, end].
 * Sources without getStart/getEnd are always included.
 */
export function filterSourcesByTimeRange<T>(
  sources: IIterableSource<T>[],
  start?: Time,
  end?: Time,
): IIterableSource<T>[] {
  return sources.filter((source) => sourceOverlapsRange(source, start, end));
}

/**
 * For backfill operations, returns sources that could contain messages at or before
 * given time. A source is relevant if its start time is <= backfill time.
 */
export function filterSourcesForBackfill<T>(
  sources: IIterableSource<T>[],
  time: Time,
): IIterableSource<T>[] {
  return sources.filter((source) => {
    const sourceStart = source.getStart?.();
    // If source doesn't report start time, include it conservatively
    if (!sourceStart) {
      return true;
    }
    // 源 is relevant if it starts at or before backfill time
    return compare(sourceStart, time) <= 0;
  });
}
