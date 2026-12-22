// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { EbagReader, unpackTime } from "./EbagReader";

describe("unpackTime", () => {
  it("decodes sec=1234567890, nsec=500000000", () => {
    const sec = 1234567890;
    const nsec = 500000000;
    const packed = (BigInt(nsec) << 32n) | (BigInt(sec) & 0x1ffffffffn);
    const result = unpackTime(packed);
    expect(result.sec).toBe(sec);
    expect(result.nsec).toBe(nsec);
  });

  it("decodes sec=0, nsec=0", () => {
    const result = unpackTime(0n);
    expect(result.sec).toBe(0);
    expect(result.nsec).toBe(0);
  });

  it("decodes max sec (0x1FFFFFFFF) with nsec=999999999", () => {
    const sec = 0x1ffffffff;
    const nsec = 999999999;
    const packed = (BigInt(nsec) << 32n) | (BigInt(sec) & 0x1ffffffffn);
    const result = unpackTime(packed);
    expect(result.sec).toBe(sec);
    expect(result.nsec).toBe(nsec);
  });
});

describe("EbagReader constructor and basic state", () => {
  it("initializes with empty state", () => {
    const mockFilelike = {
      read: jest.fn().mockResolvedValue(new Uint8Array(0)),
      size: jest.fn().mockReturnValue(4096),
    };
    const reader = new EbagReader(mockFilelike);
    expect(reader.connections.size).toBe(0);
    expect(reader.chunks).toHaveLength(0);
    expect(reader.bagRevision).toBe(0);
    expect(reader.startTime.sec).toBe(0);
    expect(reader.endTime.sec).toBe(0);
  });
});
