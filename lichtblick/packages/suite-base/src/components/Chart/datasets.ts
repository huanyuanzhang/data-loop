// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import * as R from "ramda";

import { TypedData, ObjectData } from "./types";

/** Point 类型 */
export type Point = { index: number; x: number; y: number; label?: string | undefined };

/**
 * iterateObjects iterates over ObjectData, yielding `Point` for each entry.
 */
export function* iterateObjects(dataset: ObjectData): Generator<Point> {
  let index = 0;
  for (const datum of dataset) {
    if (datum == undefined) {
      index++;
      continue;
    }

    const { x, y, label } = datum;
    yield {
      index,
      x,
      y,
      label,
    };
    index++;
  }
}

/**
 * ExtractPoint maps object type with array properties to one with the
 * arrays replaced by their element type. 例如:
 * type Foo = {
 *   foo: Float32Array;
 *   bar: number[];
 *   baz: string[];
 * }
 * would be mapped to:
 * ExtractPoint<Foo> == {
 *   foo: number;
 *   bar: number;
 *   baz: string;
 * }
 * It is used to go from `TypedData`'s various incarnations to what single
 * point would look like as `Datum`.
 *
 * These `any`s do not introduce anything unsafe; they are necessary for
 * specifying type (which is ultimately type-checked at point of use.)
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
/** ExtractPoint 类型 */
export type ExtractPoint<T extends { [key: string]: Array<any> | Float32Array }> = {
  [P in keyof T]-?: NonNullable<T[P]>[0];
} & {
  index: number;
  // downsampling requires label, so even if T does not have `label` property, we still
  // include one
  label: string | undefined;
};

/**
 *   Iterate over typed dataset one point at time. This abstraction is
 *   necessary because Plot panel extends TypedData with more fields; we
 *   still want those to be available while iterating.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function* iterateTyped<T extends { [key: string]: Array<any> | Float32Array }>(
  dataset: T[],
): Generator<ExtractPoint<T>> {
  const point: ExtractPoint<T> = {
    index: 0,
    label: undefined,
  } as ExtractPoint<T>;

  let index = 0;
  for (const slice of dataset) {
    // 查找 property for which we can check length
    const first = R.head(Object.values(slice));
    if (first == undefined) {
      continue;
    }

    for (let j = 0; j < first.length; j++) {
      for (const key of Object.keys(slice) as (keyof typeof slice)[]) {
        point[key] = slice[key]?.[j];
      }

      point.index = index;
      index++;
      yield point;
    }
  }
}

/** Indices 类型 */
export type Indices = [slice: number, offset: number];
/**
 * Given dataset and index inside of that dataset, return index of the
 * slice and offset inside of that slice.
 */
export function findIndices(dataset: TypedData[], index: number): Indices | undefined {
  let offset = index;
  for (let i = 0; i < dataset.length; i++) {
    const slice = dataset[i];
    if (slice == undefined) {
      continue;
    }

    const {
      x: { length: numElements },
    } = slice;

    if (offset === numElements && i === dataset.length - 1) {
      return [i, offset];
    }

    if (offset >= numElements) {
      offset -= numElements;
      continue;
    }

    return [i, offset];
  }

  return undefined;
}
