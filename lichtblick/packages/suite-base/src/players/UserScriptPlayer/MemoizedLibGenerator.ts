// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { Topic } from "@lichtblick/suite-base/players/types";
import { RosDatatypes } from "@lichtblick/suite-base/types/RosDatatypes";

type Args = { topics: Topic[]; datatypes: RosDatatypes };
type LibGeneratorFn = (args: Args) => Promise<string>;

/**
 * LibGenerator memoizes generating library from topics and datatypes.
 *
 * Calling `update` returns boolean to indicate if library was re-generated and the
 * library source code.
 *
 * If args to update are unchanged (same topics and datatyes), then previously
 * generated value from `fn` is returned.
 */
class MemoizedLibGenerator {
  #datatypes?: RosDatatypes;
  #topics?: Topic[];
  #fn: LibGeneratorFn;
  #cached?: string;

  public constructor(fn: LibGeneratorFn) {
    this.#fn = fn;
  }

  /**
   * 更新 library with new args.
   * If arg fields have changed, generator function is run to make new library.
   *
   * 返回whether cached value was updated and cached value.
   */
  public async update(args: Args): Promise<{ didUpdate: boolean; lib: string }> {
    if (
      args.topics === this.#topics &&
      args.datatypes === this.#datatypes &&
      this.#cached != undefined
    ) {
      return { didUpdate: false, lib: this.#cached };
    }

    const lib = await this.#fn(args);
    this.#topics = args.topics;
    this.#datatypes = args.datatypes;
    this.#cached = lib;
    return { didUpdate: true, lib };
  }
}

export { MemoizedLibGenerator };
