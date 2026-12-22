// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { FileDescriptorProto, FileDescriptorSet, IFileDescriptorSet } from "protobufjs/ext/descriptor";
import { parseEbagMsgDef } from "./msgDefParser";

/** Helper: decode and cast to IFileDescriptorSet */
function decodeFds(bytes: Uint8Array): IFileDescriptorSet {
  return FileDescriptorSet.decode(bytes) as unknown as IFileDescriptorSet;
}

describe("parseEbagMsgDef", () => {
  it("returns valid FileDescriptorSet for empty input", () => {
    const result = parseEbagMsgDef(new Uint8Array(0));
    expect(result).toBeInstanceOf(Uint8Array);
    // Should be a valid (empty) FileDescriptorSet
    const fds = decodeFds(result);
    expect(fds.file).toHaveLength(0);
  });

  it("handles single FileDescriptorProto (tag 0x0a)", () => {
    // Build a minimal FileDescriptorProto
    const fdp = FileDescriptorProto.create({ name: "foo.proto", package: "test" });
    const fdpBytes = FileDescriptorProto.encode(fdp).finish();

    // Wire format: tag 0x0a (field 1, wire type 2) + varint length + data
    const wire = new Uint8Array(1 + 1 + fdpBytes.length);
    let pos = 0;
    wire[pos++] = 0x0a;
    // Varint-encode the length (length < 128: single byte)
    wire[pos++] = fdpBytes.length;
    wire.set(fdpBytes, pos);

    const result = parseEbagMsgDef(wire);
    const fds = decodeFds(result);
    expect(fds.file).toHaveLength(1);
    expect(fds.file[0]!.name).toBe("foo.proto");
    expect(fds.file[0]!.package).toBe("test");
  });

  it("recursively extracts nested dependencies (tag 0x12)", () => {
    // Inner proto
    const innerFdp = FileDescriptorProto.create({ name: "dep.proto", package: "dep" });
    const innerBytes = FileDescriptorProto.encode(innerFdp).finish();

    // Inner wire: tag 0x0a + varint length + fdp bytes
    const innerWire = new Uint8Array(1 + 1 + innerBytes.length);
    innerWire[0] = 0x0a;
    innerWire[1] = innerBytes.length;
    innerWire.set(innerBytes, 2);

    // Outer proto
    const outerFdp = FileDescriptorProto.create({ name: "main.proto", package: "main", dependency: ["dep.proto"] });
    const outerBytes = FileDescriptorProto.encode(outerFdp).finish();

    // Outer wire: tag 0x12 + varint length + innerWire
    const outerWire = new Uint8Array(1 + 1 + outerBytes.length + 1 + 1 + innerWire.length);
    let pos = 0;
    outerWire[pos++] = 0x0a;
    outerWire[pos++] = outerBytes.length;
    outerWire.set(outerBytes, pos);
    pos += outerBytes.length;
    outerWire[pos++] = 0x12;
    // Varint length of innerWire (innerWire.length < 128)
    outerWire[pos++] = innerWire.length;
    outerWire.set(innerWire, pos);

    const result = parseEbagMsgDef(outerWire);
    const fds = decodeFds(result);
    expect(fds.file).toHaveLength(2);
    // Dependency (dep.proto) should come before main.proto (topological sort)
    expect(fds.file[0]!.name).toBe("dep.proto");
    expect(fds.file[1]!.name).toBe("main.proto");
  });

  it("deduplicates by name", () => {
    const fdp = FileDescriptorProto.create({ name: "dup.proto" });
    const fdpBytes = FileDescriptorProto.encode(fdp).finish();

    // Build wire with two copies of the same proto
    const wire = new Uint8Array((1 + 1 + fdpBytes.length) * 2);
    let pos = 0;
    for (let i = 0; i < 2; i++) {
      wire[pos++] = 0x0a;
      wire[pos++] = fdpBytes.length;
      wire.set(fdpBytes, pos);
      pos += fdpBytes.length;
    }

    const result = parseEbagMsgDef(wire);
    const fds = decodeFds(result);
    expect(fds.file).toHaveLength(1);
  });

  it("handles 3-proto chain: C → B → A (dependency order)", () => {
    // proto_c depends on proto_b which depends on proto_a
    const fdpA = FileDescriptorProto.create({ name: "a.proto" });
    const fdpB = FileDescriptorProto.create({ name: "b.proto", dependency: ["a.proto"] });
    const fdpC = FileDescriptorProto.create({ name: "c.proto", dependency: ["b.proto"] });

    const bytesA = FileDescriptorProto.encode(fdpA).finish();
    const bytesB = FileDescriptorProto.encode(fdpB).finish();
    const bytesC = FileDescriptorProto.encode(fdpC).finish();

    // Build wire: all three as flat tag 0x0a entries (order doesn't matter)
    const totalSize = (1 + 1 + bytesA.length) + (1 + 1 + bytesB.length) + (1 + 1 + bytesC.length);
    const wire = new Uint8Array(totalSize);
    let pos = 0;
    for (const bytes of [bytesB, bytesC, bytesA]) {
      // intentionally reverse-ordered input
      wire[pos++] = 0x0a;
      wire[pos++] = bytes.length;
      wire.set(bytes, pos);
      pos += bytes.length;
    }

    const result = parseEbagMsgDef(wire);
    const fds = decodeFds(result);
    const names = fds.file.map((f) => f.name);
    // After topological sort: a → b → c
    expect(names).toEqual(["a.proto", "b.proto", "c.proto"]);
  });

  it("handles varint > 127 (multi-byte varint)", () => {
    // Create a FileDescriptorProto with length > 127 bytes
    const longName = "x".repeat(200);
    const fdp = FileDescriptorProto.create({ name: `${longName}.proto` });
    const fdpBytes = FileDescriptorProto.encode(fdp).finish();

    // Varint-encode the length (will be multi-byte)
    let len = fdpBytes.length; // should be > 200
    const varintBytes: number[] = [];
    while (len > 0) {
      let byte = len & 0x7f;
      len >>>= 7;
      if (len > 0) byte |= 0x80;
      varintBytes.push(byte);
    }

    const wire = new Uint8Array(1 + varintBytes.length + fdpBytes.length);
    wire[0] = 0x0a;
    wire.set(varintBytes, 1);
    wire.set(fdpBytes, 1 + varintBytes.length);

    const result = parseEbagMsgDef(wire);
    const fds = decodeFds(result);
    expect(fds.file).toHaveLength(1);
  });
});
