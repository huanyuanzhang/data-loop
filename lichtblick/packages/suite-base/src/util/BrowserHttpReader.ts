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

import { FileReader, FileStream } from "@lichtblick/suite-base/util/CachedFilelike";
import FetchReader from "@lichtblick/suite-base/util/FetchReader";
import isDesktopApp from "@lichtblick/suite-base/util/isDesktopApp";

import { Range } from "./ranges";
import { readHttpRanges, UnsupportedMultiRangeError } from "./readHttpRanges";

// A file reader that reads from a remote HTTP URL, for usage in the browser (not for node.js).
export default class BrowserHttpReader implements FileReader {
  #url: string;
  #size: number | undefined;
  #supportsMultiRanges: boolean | undefined;

  public constructor(url: string) {
    this.#url = url;
  }

  public async open(): Promise<{ size: number; identifier?: string }> {
    let response: Response;
    try {
      // Make a GET request and then immediately cancel it. This is more robust than a HEAD request,
      // since the server might not accept HEAD requests (e.g. when using S3 presigned URLs that
      // only work for one particular method like GET).
      // The initial GET supplies the full file size. FetchReader validates visible
      // Content-Range, or uses exact Content-Length when CORS hides the range header.
      // "no-store" forces an unconditional remote request. When the browser's cache is populated,
      // it may add a `range` header to the request, which causes some servers to omit the
      // `accept-ranges` header in the response.
      const controller = new AbortController();
      response = await fetch(this.#url, { signal: controller.signal, cache: "no-store" });
      controller.abort();
    } catch (error) {
      let errMsg = `Fetching remote file failed. ${error}`;

      if (!isDesktopApp()) {
        errMsg +=
          "\n\nSometimes this is due to a CORS configuration error on the server. Make sure CORS is enabled.";
      }

      throw new Error(errMsg);
    }
    if (!response.ok) {
      throw new Error(
        `Fetching remote file failed. <${this.#url}> Status code: ${response.status}.`,
      );
    }
    const size = response.headers.get("content-length");
    if (size == undefined) {
      throw new Error(`Remote file is missing file size. <${this.#url}>`);
    }
    const parsedSize = Number(size);
    if (!/^\d+$/.test(size) || !Number.isSafeInteger(parsedSize) || parsedSize < 0) {
      throw new Error(`Remote file has an invalid file size. <${this.#url}>`);
    }
    if (response.headers.get("accept-ranges")?.trim().toLowerCase() !== "bytes") {
      try {
        if (parsedSize === 0) {
          throw new Error("Cannot probe a range on an empty file");
        }
        await this.#probeRangeSupport(parsedSize);
      } catch (error) {
        let message = "Support for HTTP Range requests could not be verified on the remote file.";
        if (!isDesktopApp()) {
          message +=
            "\n\nConfirm the server supports single-range GET and CORS. Expose Accept-Ranges and Content-Range to avoid the capability probe.";
        }
        throw new Error(`${message}\n\n${error}`);
      }
    }
    this.#size = parsedSize;
    return {
      size: parsedSize,
      identifier:
        response.headers.get("etag") ?? response.headers.get("last-modified") ?? undefined,
    };
  }

  /** Accept-Ranges can be absent or hidden by CORS even when single ranges work. */
  async #probeRangeSupport(size: number): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const reader = new FetchReader(
        this.#url,
        {
          headers: new Headers({ Range: "bytes=0-0" }),
          cache: "no-store",
        },
        { start: 0, end: 1, size },
      );
      reader.on("error", (error) => {
        reader.destroy();
        reject(error);
      });
      // FetchReader checks 206, visible range/length headers, and the full body length.
      reader.on("end", () => {
        reader.destroy();
        resolve();
      });
      reader.read();
    });
  }

  public fetch(offset: number, length: number): FileStream {
    const size = this.#size;
    if (size == undefined) {
      throw new Error("BrowserHttpReader has not been opened");
    }
    if (
      !Number.isSafeInteger(offset) ||
      !Number.isSafeInteger(length) ||
      offset < 0 ||
      length <= 0 ||
      offset + length > size
    ) {
      throw new Error("BrowserHttpReader received an invalid byte range");
    }
    const headers = new Headers({ range: `bytes=${offset}-${offset + (length - 1)}` });
    const reader = new FetchReader(
      this.#url,
      { headers },
      { start: offset, end: offset + length, size },
    );
    reader.read();
    return reader;
  }

  public supportsMultiRanges(): boolean | undefined {
    return this.#supportsMultiRanges;
  }

  public async fetchRanges(ranges: readonly Range[], signal?: AbortSignal): Promise<Uint8Array[]> {
    const size = this.#size;
    if (size == undefined) {
      throw new Error("BrowserHttpReader has not been opened");
    }
    if (
      ranges.length < 2 ||
      ranges.length > 64 ||
      ranges.some(
        (range) =>
          !Number.isSafeInteger(range.start) ||
          !Number.isSafeInteger(range.end) ||
          range.start < 0 ||
          range.end <= range.start ||
          range.end > size,
      )
    ) {
      throw new Error("Invalid multi-range request");
    }
    try {
      const bytes = await readHttpRanges(this.#url, ranges, size, signal);
      this.#supportsMultiRanges = true;
      return bytes;
    } catch (error) {
      if (
        error instanceof UnsupportedMultiRangeError ||
        (error instanceof TypeError && signal?.aborted !== true)
      ) {
        this.#supportsMultiRanges = false;
        throw new UnsupportedMultiRangeError("Multi-range GET unavailable; use single ranges");
      }
      throw error;
    }
  }
}
