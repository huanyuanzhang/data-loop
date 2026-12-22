// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import type { RawImage } from "@foxglove/schemas";

import * as Comlink from "@lichtblick/comlink";

import { decodeRawImage, RawImageOptions } from "./decodeImage";
import type { Image as RosImage } from "../../ros";

function decode(image: RosImage | RawImage, options: Partial<RawImageOptions>): ImageData {
  const width = image.width ?? 0;
  const height = image.height ?? 0;
  if (width === 0 || height === 0) {
    throw new Error(`Invalid image dimensions: ${width}x${height}`);
  }
  const result = new ImageData(width, height);
  decodeRawImage(image, options, result.data);
  return Comlink.transfer(result, [result.data.buffer]);
}

/** service */
export const service = {
  decode,
};
Comlink.expose(service);
