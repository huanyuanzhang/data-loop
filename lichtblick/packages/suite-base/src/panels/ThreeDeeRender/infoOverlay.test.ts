// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { getInfoOverlayFieldValue } from "./infoOverlay";
import type { InfoOverlayItem } from "./infoOverlay";

const item: InfoOverlayItem = {
  colorMode: "none",
  displayMode: "raw",
  fallbackColor: "#90a4ae",
  label: "Speed",
  path: "/vehicle.speed",
  row: 1,
  rules: [],
  sectionTitle: "",
};

describe("getInfoOverlayFieldValue", () => {
  it("preserves missing topics while showing the normal empty value", () => {
    expect(
      getInfoOverlayFieldValue({
        item,
        label: "Speed",
        missingTopics: ["/vehicle"],
        queriedData: undefined,
      }),
    ).toMatchObject({
      missingTopics: ["/vehicle"],
      value: "—",
    });
  });

  it("preserves missing topics when a field value is available", () => {
    expect(
      getInfoOverlayFieldValue({
        item,
        label: "Speed",
        missingTopics: ["/vehicle"],
        queriedData: [{ value: 12 }],
      }),
    ).toMatchObject({
      missingTopics: ["/vehicle"],
      value: "12",
    });
  });
});
