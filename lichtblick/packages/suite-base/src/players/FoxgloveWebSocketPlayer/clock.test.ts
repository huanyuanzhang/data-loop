// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { getCanonicalClockTransition, isLocalizationMessage } from "./index";

describe("FoxgloveWebSocketPlayer canonical clock topic selection", () => {
  const localizationMessage = {
    common_header: {
      module_name: "localization",
      common_frame_id: "imu_ins",
    },
    local_localize_result: {},
  };

  it("allows the ego localization topic to drive the canonical clock", () => {
    expect(isLocalizationMessage("/localization/output", localizationMessage)).toBe(true);
  });

  it("excludes V2V localization from the canonical clock", () => {
    expect(isLocalizationMessage("/v2v/localization/output", localizationMessage)).toBe(false);
  });
});

describe("getCanonicalClockTransition", () => {
  const time = (sec: number) => ({ sec, nsec: 0 });

  it("bootstraps and accepts forward progress after subtracting arrival elapsed time", () => {
    expect(getCanonicalClockTransition(undefined, time(100), 0n)).toBe("bootstrap");
    expect(getCanonicalClockTransition(time(100), time(110), 10_000_000_000n)).toBe("advance");
  });

  it("separates small out-of-order samples from replay seeks", () => {
    expect(getCanonicalClockTransition(time(100), { sec: 99, nsec: 500_000_000 }, 0n)).toBe(
      "ignore-rewind",
    );
    expect(getCanonicalClockTransition(time(100), time(98), 0n)).toBe("seek");
  });

  it("rejects only the unexplained portion of a forward jump", () => {
    expect(getCanonicalClockTransition(time(100), time(130), 1_000_000_000n)).toBe(
      "reject-forward-jump",
    );
    expect(getCanonicalClockTransition(time(100), time(130), 26_000_000_000n)).toBe("advance");
  });
});
