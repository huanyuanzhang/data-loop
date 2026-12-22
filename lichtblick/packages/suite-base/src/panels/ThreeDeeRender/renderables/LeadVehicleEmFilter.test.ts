// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import {
  findPredictionLeadVehicleState,
  type PredictionLeadVehicleState,
} from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/LeadVehicleEmFilter";

describe("LeadVehicleEmFilter", () => {
  const states: PredictionLeadVehicleState[] = [
    { count: 1, receiveTime: 2_000_000_000n },
    { count: 0, receiveTime: 2_100_000_000n },
  ];

  it("does not use a preloaded future prediction state", () => {
    expect(findPredictionLeadVehicleState(states, 2_080_000_000n, 2_080_000_000n)).toEqual(
      states[0],
    );
  });

  it("uses a nearby prediction after playback reaches it", () => {
    expect(findPredictionLeadVehicleState(states, 2_080_000_000n, 2_100_000_000n)).toEqual(
      states[1],
    );
  });

  it("rejects a prediction outside the 150ms join window", () => {
    expect(findPredictionLeadVehicleState(states, 2_250_000_001n, 2_250_000_001n)).toBeUndefined();
  });
});
