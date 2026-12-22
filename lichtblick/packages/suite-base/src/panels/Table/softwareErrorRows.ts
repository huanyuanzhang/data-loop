// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

type TableRow = Record<string, unknown>;

const SOFTWARE_ERROR_DEDUP_WINDOW_US = 120_000_000n;

function getStampUs(row: TableRow): bigint | undefined {
  try {
    return BigInt(String(row.stamp_us));
  } catch {
    return undefined;
  }
}

function compareByStampAscending(left: TableRow, right: TableRow): number {
  const leftStamp = getStampUs(left);
  const rightStamp = getStampUs(right);
  if (leftStamp == undefined) {
    return rightStamp == undefined ? 0 : 1;
  }
  if (rightStamp == undefined) {
    return -1;
  }
  return leftStamp < rightStamp ? -1 : leftStamp > rightStamp ? 1 : 0;
}

function compareByStampDescending(left: TableRow, right: TableRow): number {
  const leftStamp = getStampUs(left);
  const rightStamp = getStampUs(right);
  if (leftStamp == undefined) {
    return rightStamp == undefined ? 0 : 1;
  }
  if (rightStamp == undefined) {
    return -1;
  }
  return leftStamp < rightStamp ? 1 : leftStamp > rightStamp ? -1 : 0;
}

/** Keep the oldest occurrence of each error/level/name tuple within a two-minute window. */
export function filterSoftwareErrorRows(rows: readonly TableRow[], limit: number): TableRow[] {
  const oldestKeptStampByKey = new Map<string, bigint>();
  const filteredRows: TableRow[] = [];

  for (const row of [...rows].sort(compareByStampAscending)) {
    const stamp = getStampUs(row);
    if (stamp == undefined) {
      filteredRows.push(row);
      continue;
    }

    const key = JSON.stringify([String(row.error), String(row.level), String(row.name)]) ?? "";
    const oldestKeptStamp = oldestKeptStampByKey.get(key);
    if (oldestKeptStamp != undefined && stamp - oldestKeptStamp <= SOFTWARE_ERROR_DEDUP_WINDOW_US) {
      continue;
    }

    oldestKeptStampByKey.set(key, stamp);
    filteredRows.push(row);
  }

  return filteredRows.sort(compareByStampDescending).slice(0, limit);
}
