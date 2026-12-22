// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/
//
// This file incorporates work covered by the following copyright and
// permission notice:
//
//   Copyright 2019-2021 Cruise LLC
//
//   This source code is licensed under the Apache License, Version 2.0,
//   found at http://www.apache.org/licenses/LICENSE-2.0
//   You may not use this file except in compliance with the License.
import generateRosLib from "@lichtblick/suite-base/players/UserScriptPlayer/transformerWorker/generateRosLib";
import transform from "@lichtblick/suite-base/players/UserScriptPlayer/transformerWorker/transform";
import Rpc from "@lichtblick/suite-base/util/Rpc";
import { setupSendReportNotificationHandler } from "@lichtblick/suite-base/util/RpcWorkerUtils";
import { enforceFetchIsBlocked, inSharedWorker } from "@lichtblick/suite-base/util/workers";

let unsentErrors: string[] = [];
(global as unknown as SharedWorkerGlobalScope).onerror = (event: ErrorEvent) => {
  unsentErrors.push((event.error as Error).toString());
};
(global as unknown as SharedWorkerGlobalScope).onunhandledrejection = (
  event: PromiseRejectionEvent,
) => {
  unsentErrors.push(String(event.reason instanceof Error ? event.reason.message : event.reason));
};

// Workaround for missing process.versions in worker.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(process as any).versions ??= {};

function setupPort(port: MessagePort): void {
  const rpc = new Rpc(port);

  unsentErrors.forEach(async (message) => {
    await rpc.send("error", message);
  });
  unsentErrors = [];
  (global as unknown as SharedWorkerGlobalScope).onerror = (event: ErrorEvent) => {
    void rpc.send("error", event.error.toString());
  };
  (global as unknown as SharedWorkerGlobalScope).onunhandledrejection = (
    event: PromiseRejectionEvent,
  ) => {
    void rpc.send(
      "error",
      String(event.reason instanceof Error ? event.reason.message : event.reason),
    );
  };

  setupSendReportNotificationHandler(rpc);
  rpc.receive("close", () => {
    global.close();
  });
  rpc.receive("transform", enforceFetchIsBlocked(transform));
  rpc.receive("generateRosLib", generateRosLib);
  port.start();
}

if (inSharedWorker()) {
  (global as unknown as SharedWorkerGlobalScope).onconnect = (connectEvent: MessageEvent) => {
    const port = connectEvent.ports[0];
    if (!port) {
      throw new Error("TransformWorker connect requires at least 1 message port.");
    }
    setupPort(port);
  };
} else {
  self.onmessage = (event: MessageEvent) => {
    if (event.data?.type === "__sharedworker_polyfill_connect") {
      const port = event.ports[0];
      if (!port) {
        throw new Error("TransformWorker polyfill connect requires at least 1 message port.");
      }
      self.onmessage = null;
      setupPort(port);
    }
  };
}
