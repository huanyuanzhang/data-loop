// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { FileDescriptorProto, FileDescriptorSet, IFileDescriptorProto } from "protobufjs/ext/descriptor";

/**
 * Read a protobuf varint from a byte array starting at the given position.
 *
 * Varint encoding uses 7 bits per byte for the value, with the MSB used as a
 * continuation flag (1 = more bytes follow, 0 = this is the last byte).
 *
 * @param data - The byte array to read from
 * @param startPos - The starting position within the byte array
 * @returns An object containing the decoded value and the number of bytes consumed
 */
function readVarint(data: Uint8Array, startPos: number): { value: number; bytesRead: number } {
  let value = 0;
  let multiplier = 1; // 1, 128, 16384, ... — avoids 32-bit bitwise overflow on <<
  let pos = startPos;
  while (pos < data.length) {
    const byte = data[pos]!;
    value += (byte & 0x7f) * multiplier;
    pos++;
    if ((byte & 0x80) === 0) {
      break;
    }
    multiplier *= 128;
    if (multiplier > Number.MAX_SAFE_INTEGER) {
      break;
    }
  }
  return { value, bytesRead: pos - startPos };
}

/**
 * Recursively extract all FileDescriptorProto objects from ebag's msg_def wire format.
 *
 * The msg_def binary uses a custom two-level protobuf wire format:
 *   - Field 1 (tag 0x0a, wire type 2): Contains the serialized FileDescriptorProto bytes
 *   - Field 2 (tag 0x12, wire type 2): Contains a nested msg_def with dependency protos
 *
 * This function walks the wire format recursively and decodes each FileDescriptorProto
 * using protobufjs.
 *
 * @param data - The msg_def binary data (or a sub-range for recursive calls)
 * @param out - An output array that FileDescriptorProto objects are pushed into
 */
function extractDescriptors(data: Uint8Array, out: IFileDescriptorProto[]): void {
  let pos = 0;
  while (pos < data.length) {
    const tag = data[pos]!;

    if (tag === 0x0a) {
      // Field 1 (wire type 2): FileDescriptorProto bytes
      pos++;
      const { value: len, bytesRead } = readVarint(data, pos);
      pos += bytesRead;

      // Safety: guard against out-of-bounds or zero-length reads that
      // could cause an infinite loop.
      if (bytesRead === 0 || pos + len > data.length) {
        break;
      }

      const fdpBytes = data.subarray(pos, pos + len);
      pos += len;

      try {
        const fdp = FileDescriptorProto.decode(fdpBytes);
        out.push(fdp as unknown as IFileDescriptorProto);
      } catch (err) {
        // Skip invalid protobuf data gracefully — the msg_def may contain
        // entries produced by a different protobuf version or corrupted data.
        console.warn("Failed to decode FileDescriptorProto in msg_def:", err);
      }
    } else if (tag === 0x12) {
      // Field 2 (wire type 2): nested dependency block
      pos++;
      const { value: len, bytesRead } = readVarint(data, pos);
      pos += bytesRead;

      if (bytesRead === 0 || pos + len > data.length) {
        break;
      }

      const subData = data.subarray(pos, pos + len);
      pos += len;

      // Recursively extract descriptors from the nested dependency block
      extractDescriptors(subData, out);
    } else {
      // Unknown tag — end of the wire format wrapper
      break;
    }
  }
}

/**
 * Sort FileDescriptorProto objects using Kahn's algorithm so that dependencies
 * appear before dependents. This topological ordering is required by
 * protobufjs Root.fromDescriptor() because it builds file descriptors in array
 * order — a dependency must be registered before any proto that depends on it.
 *
 * If the dependency graph contains a cycle, the unsorted protos are appended at
 * the end as a graceful fallback rather than erroring.
 *
 * @param fdps - The array of FileDescriptorProto objects to sort in place
 */
function sortTopologically(fdps: IFileDescriptorProto[]): void {
  const nameToIdx = new Map<string, number>();
  fdps.forEach((f, i) => {
    if (f.name) nameToIdx.set(f.name, i);
  });

  // Build adjacency list and in-degree for every known dependency edge
  const adj = new Map<number, number[]>();
  const inDegree = new Array<number>(fdps.length).fill(0);
  for (let i = 0; i < fdps.length; i++) {
    adj.set(i, []);
  }
  for (let i = 0; i < fdps.length; i++) {
    for (const dep of fdps[i]!.dependency ?? []) {
      const depIdx = nameToIdx.get(dep);
      if (depIdx !== undefined) {
        adj.get(depIdx)!.push(i);
        inDegree[i]!++;
      }
    }
  }

  // BFS topological sort
  const queue: number[] = [];
  for (let i = 0; i < fdps.length; i++) {
    if (inDegree[i] === 0) queue.push(i);
  }
  const sorted: IFileDescriptorProto[] = [];
  while (queue.length > 0) {
    const idx = queue.shift()!;
    sorted.push(fdps[idx]!);
    for (const next of adj.get(idx) ?? []) {
      if (--inDegree[next]! === 0) queue.push(next);
    }
  }

  // Cycle fallback: append any protos that were not reached by the BFS
  if (sorted.length < fdps.length) {
    const seen = new Set(sorted.map((f) => f.name));
    for (const fdp of fdps) {
      if (!seen.has(fdp.name)) sorted.push(fdp);
    }
  }

  fdps.length = 0;
  fdps.push(...sorted);
}

/**
 * Parse ebag msg_def bytes into a protobuf-encoded FileDescriptorSet binary.
 *
 * The ebag format stores protobuf schema information in each connection's msg_def
 * field. This function extracts all FileDescriptorProto definitions (including
 * transitive dependencies), deduplicates them, sorts them in topological order,
 * and packages them into a standard google.protobuf.FileDescriptorSet.
 *
 * The returned Uint8Array can be:
 *  - Decoded by `FileDescriptorSet.decode(bytes)`
 *  - Used by `protobufjs.Root.fromDescriptor(descriptorSet)` to build a type tree
 *  - Passed as `schemaData` to `parseProtobufSchema()` in mcap-support
 *
 * @param msgDefBytes - The raw msg_def bytes from an ebag connection record
 * @returns A protobuf-encoded FileDescriptorSet binary (Uint8Array)
 */
export function parseEbagMsgDef(msgDefBytes: Uint8Array): Uint8Array {
  const fdps: IFileDescriptorProto[] = [];
  extractDescriptors(msgDefBytes, fdps);

  // Deduplicate by name: the same proto file can appear multiple times in the
  // dependency chain, but protobufjs throws "duplicate name" errors if a file
  // is included more than once in the FileDescriptorSet.
  const seen = new Set<string>();
  const uniqueFdps: IFileDescriptorProto[] = [];
  for (const fdp of fdps) {
    if (fdp.name && !seen.has(fdp.name)) {
      seen.add(fdp.name);
      uniqueFdps.push(fdp);
    }
  }

  // Topological sort: dependencies before dependents. protobufjs
  // Root.fromDescriptor() builds descriptors in array order, so a file
  // must appear after all of its dependencies.
  sortTopologically(uniqueFdps);

  // Build the FileDescriptorSet and serialize it to binary
  const fds = FileDescriptorSet.create({ file: uniqueFdps });
  return FileDescriptorSet.encode(fds).finish();
}
