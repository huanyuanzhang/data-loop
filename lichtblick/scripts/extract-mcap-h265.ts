// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { McapIndexedReader } from "@mcap/core";
import fs from "node:fs";
import path from "node:path";

import { H265 } from "../packages/den/video/h265/H265";
import { loadDecompressHandlers, parseChannel } from "../packages/mcap-support/src/index";

const [mcapPath, topic, outputDirectory = "/tmp/lichtblick-mcap-h265", targetBytesText] =
  process.argv.slice(2);
if (!mcapPath || !topic) {
  throw new Error(
    "Usage: extract-mcap-h265.ts <file.mcap> <topic> [output-directory] [target-keyframe-bytes]",
  );
}
const targetBytes = targetBytesText != undefined ? Number(targetBytesText) : undefined;

async function main(): Promise<void> {
  const fileHandle = fs.openSync(mcapPath, "r");
  const fileSize = fs.fstatSync(fileHandle).size;
  const reader = await McapIndexedReader.Initialize({
    readable: {
      size: async () => BigInt(fileSize),
      read: async (offset, length) => {
        const data = Buffer.allocUnsafe(Number(length));
        const bytesRead = fs.readSync(fileHandle, data, 0, Number(length), Number(offset));
        return data.subarray(0, bytesRead);
      },
    },
    decompressHandlers: await loadDecompressHandlers(),
  });

  const channel = [...reader.channelsById.values()].find((item) => item.topic === topic);
  if (!channel) {
    throw new Error(`Topic not found: ${topic}`);
  }
  const schema = reader.schemasById.get(channel.schemaId);
  const { deserialize } = parseChannel({ messageEncoding: channel.messageEncoding, schema });
  process.stdout.write(
    `${JSON.stringify({ topic, schema: schema?.name, messageEncoding: channel.messageEncoding })}\n`,
  );

  function getNaluTypes(data: Uint8Array): number[] {
    const result: number[] = [];
    for (let index = 0; index + 4 < data.length; index++) {
      const prefixLength =
        data[index] === 0 && data[index + 1] === 0 && data[index + 2] === 1
          ? 3
          : data[index] === 0 &&
              data[index + 1] === 0 &&
              data[index + 2] === 0 &&
              data[index + 3] === 1
            ? 4
            : 0;
      if (prefixLength > 0) {
        result.push((data[index + prefixLength]! >> 1) & 0x3f);
        index += prefixLength - 1;
      }
    }
    return result;
  }

  fs.mkdirSync(outputDirectory, { recursive: true });
  const extracted: Uint8Array[] = [];
  let foundKeyframe = false;
  let index = 0;
  for await (const record of reader.readMessages({ topics: [topic], validateCrcs: false })) {
    const message = deserialize(record.data) as {
      data?: unknown;
      encoding?: unknown;
      format?: unknown;
    };
    const data = message.data;
    if (!(data instanceof Uint8Array)) {
      continue;
    }
    const keyframe = H265.IsKeyframe(data);
    if (targetBytes != undefined && !foundKeyframe) {
      if (!keyframe || data.byteLength !== targetBytes) {
        continue;
      }
    }
    if (!foundKeyframe && !keyframe) {
      continue;
    }
    foundKeyframe ||= keyframe;
    index++;
    fs.writeFileSync(path.join(outputDirectory, `${String(index).padStart(2, "0")}.h265`), data);
    extracted.push(data);
    process.stdout.write(
      `${JSON.stringify({ index, bytes: data.byteLength, keyframe, naluTypes: getNaluTypes(data), encoding: message.encoding, format: message.format, logTime: String(record.logTime), publishTime: String(record.publishTime) })}\n`,
    );
    if (index >= 8) {
      break;
    }
  }

  fs.writeFileSync(path.join(outputDirectory, "sequence.h265"), Buffer.concat(extracted));
  fs.closeSync(fileHandle);
}

void main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  process.exitCode = 1;
});
