// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件通过测试用例锁定 pickFields.test 相关行为，防止后续重构引入回归。

import { pickFields } from "./pickFields";

describe("pickFields", () => {
  it("returns an empty object with no picked fields", () => {
    expect(pickFields({ a: 1 }, [])).toEqual({});
  });

  it("picks fields", () => {
    const record = { a: 1, b: 2, c: { d: 4 } };
    const result = pickFields(record, ["a", "c", "not-present"]);

    expect(result).toStrictEqual({ a: 1, c: { d: 4 } });
  });
});
