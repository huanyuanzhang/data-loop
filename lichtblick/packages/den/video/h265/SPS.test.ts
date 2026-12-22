// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { HevcSPS, reverseBits32 } from "./SPS";

describe("HevcSPS", () => {
  it("formats profile compatibility flags using reversed bit order", () => {
    expect(reverseBits32(0x60000000)).toBe(0x00000006);

    const sps = Object.assign(Object.create(HevcSPS.prototype) as HevcSPS, {
      general_profile_space: 0,
      general_tier_flag: 0,
      general_profile_idc: 1,
      general_profile_compatibility_flags: 0x60000000,
      general_level_idc: 156,
    });

    expect(sps.MIME()).toBe("hvc1.1.6.L156");
  });
});
