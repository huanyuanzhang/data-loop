// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { Metadata } from "@lichtblick/suite";

/**
 * Freezes array of metadata objects and all their internal properties,
 * making them completely immutable.
 *
 * @param {readonly Metadata[]} metadataObject - A readonly array of Metadata objects.
 * This function uses Object.freeze to prevent modifications to metadata array,
 * 以及to each object and their 'name' and 'metadata' properties within array.
 *
 * This function is useful for ensuring immutability of critical data that should not be altered
 * during execution of program, helping to maintain data integrity and consistency.
 */
export const freezeMetadata = (metadataObject: readonly Metadata[]): void => {
  // Freeze array of metadata
  Object.freeze(metadataObject);

  // Freeze each item of array and its properties
  metadataObject.forEach((item) => {
    Object.freeze(item);
    Object.freeze(item.name);
    Object.freeze(item.metadata);
  });
};
