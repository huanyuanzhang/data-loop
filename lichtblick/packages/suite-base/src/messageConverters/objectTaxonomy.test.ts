// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import {
  getNnObjectTypeName,
  getObjectSubTypeName,
  getObjectTypeName,
  resolveObjectTaxonomy,
} from "./objectTaxonomy";

describe("resolveObjectTaxonomy", () => {
  it("uses the legacy mapping for missing and pre-v2 versions", () => {
    expect(resolveObjectTaxonomy(undefined)).toEqual({ version: "legacy" });
    expect(resolveObjectTaxonomy({ version: "1.99.9" })).toMatchObject({ version: "legacy" });
  });

  it("accepts the v prefix and resolves the complete v2 interval", () => {
    expect(resolveObjectTaxonomy({ version: "v2.0.0" })).toMatchObject({ version: "em-v2" });
    expect(resolveObjectTaxonomy({ version: "2.9.9" })).toMatchObject({ version: "em-v2" });
  });

  it("safely falls back for invalid, prerelease, and unregistered major versions", () => {
    expect(resolveObjectTaxonomy({ version: "version-two" })).toMatchObject({
      version: "legacy",
      diagnostic: "invalid",
    });
    expect(resolveObjectTaxonomy({ version: "2.0.0-rc.1" })).toMatchObject({
      version: "legacy",
      diagnostic: "prerelease",
    });
    expect(resolveObjectTaxonomy({ version: "3.0.0" })).toMatchObject({
      version: "legacy",
      diagnostic: "unsupported",
    });
  });
});

describe("versioned classification names", () => {
  const legacy = { version: "legacy" } as const;
  const v2 = { version: "em-v2" } as const;

  it("keeps legacy EM values and resolves v2 values independently", () => {
    expect(getObjectTypeName(1, legacy)).toBe("UNKNOWN_MOVABLE");
    expect(getObjectTypeName(1, v2)).toBe("VEHICLE");
    expect(getObjectSubTypeName(1, legacy)).toBe("UNKNOWN_MOVABLE");
    expect(getObjectSubTypeName(1, v2)).toBe("CAR");
  });

  it("uses the legacy NN mapping before v2 and the EM v2 subtype mapping in v2", () => {
    expect(getNnObjectTypeName(1, legacy)).toBe("bicycle");
    expect(getNnObjectTypeName(1, v2)).toBe("CAR");
  });
});
