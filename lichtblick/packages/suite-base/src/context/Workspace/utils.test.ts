// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// 本文件通过测试用例锁定 utils.test 相关行为，防止后续重构引入回归。

import { normalizeExtensions } from "./utils";

describe("normalizeExtensions", () => {
  it("should add dot to extensions without leading dot", () => {
    expect(normalizeExtensions(["txt", "json"])).toEqual([".txt", ".json"]);
  });

  it("should leave extensions with leading dot unchanged", () => {
    expect(normalizeExtensions([".png", ".jpg"])).toEqual([".png", ".jpg"]);
  });

  it("should handle mixed extensions", () => {
    expect(normalizeExtensions([".md", "csv"])).toEqual([".md", ".csv"]);
  });

  it("should return empty array for empty input", () => {
    expect(normalizeExtensions([])).toEqual([]);
  });
});
