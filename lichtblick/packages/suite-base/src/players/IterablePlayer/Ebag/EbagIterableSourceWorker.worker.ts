// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import * as Comlink from "@lichtblick/comlink";
import { IterableSourceInitializeArgs } from "@lichtblick/suite-base/players/IterablePlayer/IIterableSource";
import { WorkerSerializedIterableSourceWorker } from "@lichtblick/suite-base/players/IterablePlayer/WorkerSerializedIterableSourceWorker";
import { MultiIterableSource } from "@lichtblick/suite-base/players/IterablePlayer/shared/MultiIterableSource";

import { EbagIterableSource } from "./EbagIterableSource";

export function initialize(
  args: IterableSourceInitializeArgs,
): WorkerSerializedIterableSourceWorker {
  let source:
    | EbagIterableSource
    | MultiIterableSource<EbagIterableSource, ConstructorParameters<typeof EbagIterableSource>[0]>;
  if (args.file) {
    source = new EbagIterableSource({ type: "file", file: args.file });
  } else if (args.files?.length === 1) {
    source = new EbagIterableSource({ type: "file", file: args.files[0]! });
  } else if (args.files && args.files.length > 1) {
    source = new MultiIterableSource({ type: "files", files: args.files }, EbagIterableSource);
  } else if (args.url) {
    source = new EbagIterableSource({ type: "remote", url: args.url });
  } else if (args.urls?.length === 1) {
    source = new EbagIterableSource({ type: "remote", url: args.urls[0]! });
  } else if (args.urls && args.urls.length > 1) {
    source = new MultiIterableSource(
      { type: "urls", urls: args.urls, totalCacheSizeInBytes: 200 * 1024 * 1024 },
      EbagIterableSource,
    );
  } else {
    throw new Error("file or url required");
  }
  return Comlink.proxy(new WorkerSerializedIterableSourceWorker(source));
}

Comlink.expose(initialize);
