// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { globalRequestQueue } from "./RequestQueue";
import { Range } from "./ranges";

export class UnsupportedMultiRangeError extends Error {}

function parseRange(value: string | undefined, size: number): Range {
  const match = value?.match(/^bytes (\d+)-(\d+)\/(\d+)$/i);
  if (!match) {
    throw new Error("Missing or malformed Content-Range");
  }
  const start = Number(match[1]);
  const end = Number(match[2]) + 1;
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end <= start ||
    end > size ||
    Number(match[3]) !== size
  ) {
    throw new Error("Invalid HTTP range address or file size");
  }
  return { start, end };
}

/** Decode before publishing bytes to the cache; response order is not significant. */
export function decodeHttpRanges(
  bytes: Uint8Array,
  headers: Headers,
  ranges: readonly Range[],
  size: number,
): Uint8Array[] {
  const parts: Array<Range & { bytes: Uint8Array }> = [];
  const contentType = headers.get("content-type") ?? "";
  if (/^multipart\/byteranges\s*;/i.test(contentType)) {
    const match = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
    const boundary = match?.[1] ?? match?.[2];
    if (!boundary || boundary.length > 70 || /[\r\n]/.test(boundary)) {
      throw new Error("Invalid multipart boundary");
    }
    // Latin-1 decoding preserves one string position per byte, including binary bodies.
    const text = new TextDecoder("latin1").decode(bytes);
    const delimiter = `--${boundary}`;
    let pos = text.indexOf(delimiter);
    if (pos < 0 || pos > 1024) {
      throw new Error("Missing multipart delimiter");
    }
    for (;;) {
      if (text.slice(pos, pos + delimiter.length) !== delimiter) {
        throw new Error("Invalid multipart delimiter");
      }
      pos += delimiter.length;
      if (text.slice(pos, pos + 2) === "--") {
        if (!/^\s*$/.test(text.slice(pos + 2))) {
          throw new Error("Unexpected multipart epilogue");
        }
        break;
      }
      if (text.slice(pos, pos + 2) !== "\r\n") {
        throw new Error("Invalid multipart header delimiter");
      }
      pos += 2;
      const headerEnd = text.indexOf("\r\n\r\n", pos);
      if (headerEnd < 0 || headerEnd - pos > 4096) {
        throw new Error("Invalid multipart headers");
      }
      const rangeHeaders = text
        .slice(pos, headerEnd)
        .split("\r\n")
        .filter((line) => /^Content-Range:/i.test(line));
      if (rangeHeaders.length !== 1) {
        throw new Error("Multipart part requires one Content-Range");
      }
      const range = parseRange(rangeHeaders[0]!.slice("Content-Range:".length).trim(), size);
      const bodyStart = headerEnd + 4;
      const bodyEnd = bodyStart + range.end - range.start;
      if (bodyEnd > bytes.length || text.slice(bodyEnd, bodyEnd + 2) !== "\r\n") {
        throw new Error("Truncated or oversized multipart part");
      }
      parts.push({ ...range, bytes: bytes.subarray(bodyStart, bodyEnd) });
      pos = bodyEnd + 2;
      if (parts.length > ranges.length) {
        throw new Error("Too many multipart parts");
      }
    }
  } else {
    if (!headers.get("content-range") && ranges.length > 1) {
      throw new UnsupportedMultiRangeError("Single-range response cannot be verified through CORS");
    }
    const range = parseRange(headers.get("content-range") ?? undefined, size);
    if (bytes.length !== range.end - range.start) {
      throw new Error("HTTP range body length mismatch");
    }
    parts.push({ ...range, bytes });
  }
  parts.sort((a, b) => a.start - b.start);
  for (let i = 1; i < parts.length; i++) {
    if (parts[i]!.start < parts[i - 1]!.end) {
      throw new Error("Overlapping multipart response parts");
    }
  }
  return ranges.map((range) => {
    const result = new Uint8Array(range.end - range.start);
    let cursor = range.start;
    for (const part of parts) {
      if (part.end <= cursor || part.start >= range.end) {
        continue;
      }
      if (part.start > cursor) {
        break;
      }
      const end = Math.min(part.end, range.end);
      result.set(part.bytes.subarray(cursor - part.start, end - part.start), cursor - range.start);
      cursor = end;
    }
    if (cursor !== range.end) {
      // Some servers return only the first requested interval as an ordinary 206.
      if (parts.length === 1 && !/^multipart\/byteranges/i.test(contentType)) {
        throw new UnsupportedMultiRangeError("Server returned only one requested range");
      }
      throw new Error("Multipart response does not cover requested ranges");
    }
    return result;
  });
}

/** Bounded multi-range GET; a 200 response is canceled before reading its body. */
export async function readHttpRanges(
  url: string,
  ranges: readonly Range[],
  size: number,
  signal?: AbortSignal,
): Promise<Uint8Array[]> {
  signal?.throwIfAborted();
  const response = await globalRequestQueue.run(async () => {
    signal?.throwIfAborted();
    return await fetch(url, {
      headers: { Range: `bytes=${ranges.map((r) => `${r.start}-${r.end - 1}`).join(",")}` },
      signal,
      cache: "no-store",
    });
  });
  if (response.status !== 206) {
    await response.body?.cancel();
    if ([200, 400, 403, 405, 416, 501].includes(response.status)) {
      throw new UnsupportedMultiRangeError(`Multi-range GET rejected: ${response.status}`);
    }
    throw new Error(`Multi-range GET failed: ${response.status}`);
  }
  const maxBytes =
    ranges.reduce((sum, range) => sum + range.end - range.start, 0) + ranges.length * 512 + 4096;
  const length = response.headers.get("content-length");
  const encoding = response.headers.get("content-encoding");
  if (
    (length != undefined && (!/^\d+$/.test(length) || Number(length) > maxBytes)) ||
    (encoding != undefined && encoding.toLowerCase() !== "identity")
  ) {
    await response.body?.cancel();
    throw new Error("Invalid multi-range response length or encoding");
  }
  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error("Missing multi-range response body");
  }
  const chunks: Uint8Array[] = [];
  let received = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      received += value.length;
      if (received > maxBytes) {
        throw new Error("Multi-range response exceeded its budget");
      }
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
  if (length != undefined && received !== Number(length)) {
    throw new Error("Truncated multi-range response");
  }
  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return decodeHttpRanges(bytes, response.headers, ranges, size);
}
