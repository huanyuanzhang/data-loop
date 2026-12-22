// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { filterSoftwareErrorRows } from "./softwareErrorRows";

const row = (stamp_us: bigint, error: number, level: number, name: string) => ({
  stamp_us,
  error,
  level,
  name,
});

describe("filterSoftwareErrorRows", () => {
  it("keeps only the oldest row for the same error, level, and name within two minutes", () => {
    const rows = filterSoftwareErrorRows(
      [
        row(1_000_000_000n, 100, 3, "same-error"),
        row(1_120_000_000n, 100, 3, "same-error"),
        row(1_120_000_001n, 100, 3, "same-error"),
        row(1_120_000_001n, 100, 3, "different-name"),
        row(1_120_000_001n, 100, 2, "same-error"),
      ],
      50,
    );

    expect(rows).toEqual([
      row(1_120_000_001n, 100, 3, "same-error"),
      row(1_120_000_001n, 100, 3, "different-name"),
      row(1_120_000_001n, 100, 2, "same-error"),
      row(1_000_000_000n, 100, 3, "same-error"),
    ]);
  });

  it("applies the row limit after filtering", () => {
    const rows = filterSoftwareErrorRows(
      [
        row(3_000_000_000n, 300, 1, "third"),
        row(2_000_000_000n, 200, 1, "second"),
        row(1_000_000_000n, 100, 1, "first"),
      ],
      2,
    );

    expect(rows).toEqual([
      row(3_000_000_000n, 300, 1, "third"),
      row(2_000_000_000n, 200, 1, "second"),
    ]);
  });
});
