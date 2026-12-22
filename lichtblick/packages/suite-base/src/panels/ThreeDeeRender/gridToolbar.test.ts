// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { getCustomGridLayerIds, getGridToolbarState } from "./gridToolbar";

describe("custom Grid toolbar state", () => {
  it("does not expose a toolbar state without a custom Grid layer", () => {
    expect(getGridToolbarState({ marker: { layerId: "foxglove.Marker", visible: true } })).toEqual({
      hasGrid: false,
      visible: false,
    });
  });

  it("treats omitted visibility in an existing layout as visible", () => {
    expect(getGridToolbarState({ grid: { layerId: "foxglove.Grid" } })).toEqual({
      hasGrid: true,
      visible: true,
    });
  });

  it("uses any visible custom Grid layer for its active state", () => {
    expect(
      getGridToolbarState({
        hiddenGrid: { layerId: "foxglove.Grid", visible: false },
        visibleGrid: { layerId: "foxglove.Grid", visible: true },
      }),
    ).toEqual({ hasGrid: true, visible: true });
  });

  it("is inactive when all custom Grid layers are hidden", () => {
    expect(
      getGridToolbarState({
        firstGrid: { layerId: "foxglove.Grid", visible: false },
        secondGrid: { layerId: "foxglove.Grid", visible: false },
      }),
    ).toEqual({ hasGrid: true, visible: false });
  });

  it("selects only custom Grid instances for the settings action", () => {
    expect(
      getCustomGridLayerIds({
        firstGrid: { layerId: "foxglove.Grid" },
        marker: { layerId: "foxglove.Marker" },
        secondGrid: { layerId: "foxglove.Grid" },
      }),
    ).toEqual(["firstGrid", "secondGrid"]);
  });
});
