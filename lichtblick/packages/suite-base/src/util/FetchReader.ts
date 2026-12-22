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
import { EventEmitter } from "eventemitter3";

import Log from "@lichtblick/log";
import { globalRequestQueue } from "@lichtblick/suite-base/util/RequestQueue";

const log = Log.getLogger(__filename);

type ExpectedRange = { start: number; end: number; size: number };

type EventTypes = {
  data: (chunk: Uint8Array) => void;
  end: () => void;
  error: (err: Error) => void;
};

// An event-emitting wrapper for the Streams API:
// https://developer.mozilla.org/en-US/docs/Web/API/Streams_API
export default class FetchReader extends EventEmitter<EventTypes> {
  #response: Promise<Response>;
  #reader?: ReadableStreamDefaultReader<Uint8Array>;
  #controller: AbortController;
  #aborted: boolean = false;
  #url: string;
  readonly #expectedRange: ExpectedRange | undefined;
  #bytesRead = 0;

  public constructor(url: string, options?: RequestInit, expectedRange?: ExpectedRange) {
    super();
    this.#url = url;
    this.#expectedRange = expectedRange;
    this.#controller = new AbortController();
    this.#response = globalRequestQueue.run(
      async () => await fetch(url, { ...options, signal: this.#controller.signal }),
    );
  }

  // you can only call getReader once on a response body
  // so keep a local copy of the reader and return it after the first call to get a reader
  async #getReader(): Promise<ReadableStreamDefaultReader<Uint8Array> | undefined> {
    if (this.#reader) {
      return this.#reader;
    }
    let data: Response;
    try {
      data = await this.#response;
    } catch (err: unknown) {
      this.emit("error", new Error(`GET <${this.#url}> failed: ${err}`));
      return undefined;
    }
    if (!data.ok) {
      const errMsg = data.statusText;
      this.emit(
        "error",
        new Error(
          `GET <$${this.#url}> failed with status ${data.status}${errMsg ? ` (${errMsg})` : ``}`,
        ),
      );
      return undefined;
    }

    const range = this.#expectedRange;
    if (range) {
      const contentRange = data.headers.get("content-range");
      const match = contentRange?.match(/^bytes (\d+)-(\d+)\/(\d+)$/i);
      const contentLength = data.headers.get("content-length");
      const encoding = data.headers.get("content-encoding");
      // Some object stores return Content-Range but do not expose it through CORS.
      // In that case require a visible, exact Content-Length and a 206 response.
      // Visible Content-Range must always match; never ignore a malformed range.
      const rangeMatches =
        contentRange == undefined
          ? contentLength != undefined
          : match != undefined &&
            Number(match[1]) === range.start &&
            Number(match[2]) === range.end - 1 &&
            Number(match[3]) === range.size;
      if (
        data.status !== 206 ||
        !rangeMatches ||
        (contentLength != undefined &&
          (!/^\d+$/.test(contentLength) || Number(contentLength) !== range.end - range.start)) ||
        (encoding != undefined && encoding.toLowerCase() !== "identity")
      ) {
        this.destroy();
        this.emit(
          "error",
          new Error(
            `GET <${this.#url}> returned an invalid byte range: expected 206 bytes ${range.start}-${range.end - 1}/${range.size}, got ${data.status} ${contentRange ?? "missing Content-Range"}. Expose Content-Range in the server CORS headers.`,
          ),
        );
        return undefined;
      }
    }

    if (!data.body) {
      this.emit("error", new Error(`GET <${this.#url}> succeeded, but returned no data`));
      return undefined;
    }

    // The fetch succeeded, but there might still be an error streaming.
    try {
      // When a stream is closed or errors, any reader it is locked to is released.
      // If the getReader method is called on an already locked stream, an exception will be thrown.
      // This is caused by server-side errors, but we should catch it anyway.
      this.#reader = data.body.getReader();
    } catch (err: unknown) {
      log.error(`Failed to get reader for <${this.#url}>`, err);
      this.emit("error", new Error(`GET <${this.#url}> succeeded, but failed to stream`));
      return undefined;
    }

    return this.#reader;
  }

  public read(): void {
    this.#getReader()
      .then((reader) => {
        // if no reader is returned then we've encountered an error
        if (!reader) {
          return;
        }

        reader
          .read()
          .then(({ done, value }) => {
            // no more to read, signal stream is finished
            const expectedLength = this.#expectedRange
              ? this.#expectedRange.end - this.#expectedRange.start
              : undefined;
            if (done) {
              if (
                !this.#aborted &&
                expectedLength != undefined &&
                this.#bytesRead !== expectedLength
              ) {
                this.emit("error", new Error(`GET <${this.#url}> returned a truncated byte range`));
              } else {
                this.emit("end");
              }
              return;
            }
            if (this.#aborted) {
              return;
            }
            this.#bytesRead += value.byteLength;
            if (expectedLength != undefined && this.#bytesRead > expectedLength) {
              this.destroy();
              this.emit("error", new Error(`GET <${this.#url}> exceeded the requested byte range`));
              return;
            }
            this.emit("data", value);
            this.read();
          })
          .catch((unk: unknown) => {
            // canceling the xhr request causes the promise to reject
            if (this.#aborted) {
              this.emit("end");
              return;
            }
            const err = unk instanceof Error ? unk : new Error(unk as string);
            this.emit("error", err);
          });
      })
      .catch((unk: unknown) => {
        const err = unk instanceof Error ? unk : new Error(unk as string);
        this.emit("error", err);
      });
  }

  public destroy(): void {
    this.#aborted = true;
    this.#controller.abort();
  }
}
