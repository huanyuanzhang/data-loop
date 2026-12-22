#!/usr/bin/env npx tsx
/**
 * Extract frames from an ebag file, reusing existing EbagReader + msgDefParser +
 * parseChannel from the project.
 *
 * Usage:
 *   npx tsx script/dump-ebag-frames.ts <ebag_file> [options]
 *
 * Options:
 *   --count N       Number of frames to output (default: 10, 0 = all)
 *   --topic TOPIC   Filter to a single topic
 *   --raw           Output raw hex instead of decoded JSON
 *   --schema        Only output connection list and schemas (no messages)
 *   --json          Output structured JSON instead of human-readable text
 *   --output DIR    Write each frame as a separate file in DIR:
 *                     DIR/_summary.json                       — file info + connection list
 *                     DIR/{NNNN}-{safe_topic_name}.json       — one file per frame
 *                   Without --output, prints to stdout.
 */

import * as fs from "node:fs";
import * as path from "node:path";

// ===========================================================================
// Helpers
// ===========================================================================

function bigintReplacer(_key: string, value: unknown): unknown {
  if (typeof value === "bigint") return Number(value);
  if (value instanceof Uint8Array) {
    return { _bytes: Array.from(value) };
  }
  return value;
}

function formatJSON(obj: unknown): string {
  return JSON.stringify(obj, bigintReplacer, 2);
}

/** Convert "/pnc/control" → "pnc_control" for use in filenames */
function safeTopicName(topic: string): string {
  return topic.replace(/^\/+/, "").replace(/\/+$/, "").replace(/\//g, "_");
}

// ===========================================================================
// CLI args
// ===========================================================================

const args = process.argv.slice(2);
let ebagPath = "";
let maxFrames = 10;
let filterTopic = "";
let rawMode = false;
let schemaOnly = false;
let jsonMode = false;
let outputDir = "";

for (let i = 0; i < args.length; i++) {
  switch (args[i]) {
    case "--count": maxFrames = parseInt(args[++i] || "10", 10); break;
    case "--topic": filterTopic = args[++i] || ""; break;
    case "--raw": rawMode = true; break;
    case "--schema": schemaOnly = true; break;
    case "--json": jsonMode = true; break;
    case "--output": outputDir = args[++i] || ""; break;
    default: if (!ebagPath && !(args[i] || "").startsWith("--")) ebagPath = args[i] || ""; break;
  }
}

if (!ebagPath) {
  console.error("Usage: npx tsx script/dump-ebag-frames.ts <ebag_file> [--count N] [--topic TOPIC] [--raw] [--schema] [--json] [--output DIR]");
  process.exit(1);
}

// Ensure output directory exists
if (outputDir) {
  fs.mkdirSync(outputDir, { recursive: true });
}

// ===========================================================================
// Output abstraction
// ===========================================================================

let outBuf = "";

function out(s: string): void {
  outBuf += s + "\n";
}

/** Write a single frame to its own file when --output is used */
function writeFrameFile(frameIndex: number, topic: string, data: unknown): void {
  if (!outputDir) return;
  const idx = String(frameIndex).padStart(4, "0");
  const name = safeTopicName(topic);
  const filePath = path.join(outputDir, `${idx}-${name}.json`);
  fs.writeFileSync(filePath, formatJSON(data), "utf-8");
}

async function flushOut(): Promise<void> {
  if (outputDir && outBuf.length > 0) {
    fs.writeFileSync(path.join(outputDir, "_dump.txt"), outBuf, "utf-8");
  } else if (!outputDir && outBuf) {
    process.stdout.write(outBuf);
  }
}

// ===========================================================================
// Node.js Filelike adapter
// ===========================================================================

import type { Filelike } from "@lichtblick/rosbag";

function createNodeFilelike(filePath: string): Filelike {
  const fd = fs.openSync(filePath, "r");
  const stat = fs.fstatSync(fd);

  return {
    async read(offset: number, length: number): Promise<Uint8Array> {
      const buf = new Uint8Array(length);
      const bytesRead = fs.readSync(fd, buf, 0, length, offset);
      return buf.subarray(0, bytesRead);
    },
    size(): number {
      return stat.size;
    },
  };
}

// ===========================================================================
// Main
// ===========================================================================

interface FrameOutput {
  index: number;
  topic: string;
  datatype: string;
  time: { sec: number; nsec: number };
  rawSize: number;
  decoded?: unknown;
  rawHex?: string;
  error?: string;
}

interface ConnectionSchema {
  id: number;
  topic: string;
  datatype: string;
  md5sum: string;
  msgDefSize: number;
  types: string[];
  error?: string;
}

interface EbagSummary {
  file: string;
  bagRevision: number;
  connectionCount: number;
  chunkCount: number;
  startTime: { sec: number; nsec: number };
  endTime: { sec: number; nsec: number };
  connections: ConnectionSchema[];
  frames: FrameOutput[];
  frameCount: number;
}

async function main() {
  // Dynamic imports of project source (tsx handles .ts directly)
  const { EbagReader } = await import(
    "../packages/suite-base/src/players/IterablePlayer/Ebag/EbagReader.ts"
  );
  const { parseEbagMsgDef } = await import(
    "../packages/suite-base/src/players/IterablePlayer/Ebag/msgDefParser.ts"
  );
  const { parseChannel } = await import("../packages/mcap-support/src/parseChannel.ts");

  const filelike = createNodeFilelike(ebagPath);
  const reader = new EbagReader(filelike, "eager");
  await reader.open();

  // Build summary
  const summary: EbagSummary = {
    file: ebagPath,
    bagRevision: reader.bagRevision,
    connectionCount: reader.connections.size,
    chunkCount: reader.chunks.length,
    startTime: reader.startTime,
    endTime: reader.endTime,
    connections: [],
    frames: [],
    frameCount: 0,
  };

  if (jsonMode) {
    // ---- JSON mode ----
    // Build connection schemas
    const connections: ConnectionSchema[] = [];

    for (const [id, conn] of reader.connections) {
      const cs: ConnectionSchema = {
        id,
        topic: conn.topic,
        datatype: conn.datatype,
        md5sum: conn.md5sum,
        msgDefSize: conn.msg_def.length,
        types: [],
      };

      const msgDefBytes = new Uint8Array(conn.msg_def.length);
      for (let i = 0; i < conn.msg_def.length; i++) {
        msgDefBytes[i] = conn.msg_def.charCodeAt(i) & 0xff;
      }

      if (msgDefBytes.length > 0) {
        try {
          const schemaData = parseEbagMsgDef(msgDefBytes);
          const parsed = parseChannel({
            messageEncoding: "protobuf",
            schema: { name: conn.datatype, encoding: "protobuf", data: schemaData },
          });
          for (const [name] of parsed.datatypes) {
            cs.types.push(name);
          }
        } catch (e: any) {
          cs.error = e.message;
        }
      }
      connections.push(cs);
    }

    // Write summary
    const summary = {
      file: ebagPath,
      bagRevision: reader.bagRevision,
      connectionCount: reader.connections.size,
      chunkCount: reader.chunks.length,
      startTime: reader.startTime,
      endTime: reader.endTime,
      connections,
    };

    if (outputDir) {
      fs.writeFileSync(path.join(outputDir, "_summary.json"), formatJSON(summary), "utf-8");
    } else {
      // stdout mode: bundle summary + frames into one JSON
      out(formatJSON({ ...summary, frames: "(see below)" }));
    }

    if (!schemaOnly) {
      const globalIndex = reader.buildMessageIndex();
      let frameCount = 0;

      for (const entry of globalIndex) {
        const conn = reader.connections.get(entry.connId);
        if (!conn) continue;
        if (filterTopic && conn.topic !== filterTopic) continue;

        try {
          await reader.ensureChunkDecompressed(entry.chunkPos);
          const rawData = reader.readMessageData(entry.chunkPos, entry.offset);

          frameCount++;
          const frame: FrameOutput = {
            index: frameCount,
            topic: conn.topic,
            datatype: conn.datatype,
            time: entry.time,
            rawSize: rawData.length,
          };

          // Decode
          const msgDefBytes = new Uint8Array(conn.msg_def.length);
          for (let i = 0; i < conn.msg_def.length; i++) {
            msgDefBytes[i] = conn.msg_def.charCodeAt(i) & 0xff;
          }
          const schemaData = parseEbagMsgDef(msgDefBytes);
          const parsed = parseChannel({
            messageEncoding: "protobuf",
            schema: { name: conn.datatype, encoding: "protobuf", data: schemaData },
          });

          if (rawMode) {
            frame.rawHex = Array.from(rawData)
              .map(b => b.toString(16).padStart(2, "0"))
              .join("");
          } else {
            frame.decoded = parsed.deserialize(rawData);
          }

          if (outputDir) {
            writeFrameFile(frameCount, conn.topic, frame);
          } else {
            out(formatJSON(frame));
          }
        } catch (e: any) {
          if (outputDir) {
            const errorFrame: FrameOutput = {
              index: frameCount,
              topic: conn?.topic ?? "(unknown)",
              datatype: conn?.datatype ?? "",
              time: entry.time,
              rawSize: 0,
              error: e.message,
            };
            writeFrameFile(frameCount, conn?.topic ?? "unknown", errorFrame);
          } else {
            out(formatJSON({ index: frameCount, error: e.message }));
          }
        }

        if (maxFrames > 0 && frameCount >= maxFrames) break;
      }

      if (outputDir) {
        console.log(`Done: ${frameCount} frames → ${outputDir}/`);
      } else {
        out(`\n# Done: ${frameCount} frames`);
      }
    }
  } else {
    // ---- Human-readable mode ----

    out(`# Version: revision ${reader.bagRevision}`);
    out(`# Connections: ${reader.connections.size}, Chunks: ${reader.chunks.length}`);
    out(`# Time range: ${reader.startTime.sec}.${reader.startTime.nsec} → ${reader.endTime.sec}.${reader.endTime.nsec}`);
    out(`\n# ====== Connections (${reader.connections.size}) ======`);

    const schemaCache = new Map<number, {
      deserialize: (data: ArrayBufferView) => unknown;
      schemaName: string;
    }>();

    for (const [id, conn] of reader.connections) {
      out(`\n## Connection ${id}: ${conn.topic}`);
      out(`   datatype: ${conn.datatype}`);
      out(`   md5sum: ${conn.md5sum}`);

      const msgDefBytes = new Uint8Array(conn.msg_def.length);
      for (let i = 0; i < conn.msg_def.length; i++) {
        msgDefBytes[i] = conn.msg_def.charCodeAt(i) & 0xff;
      }
      out(`   msg_def size: ${msgDefBytes.length} bytes`);

      if (msgDefBytes.length === 0) continue;

      try {
        const schemaData = parseEbagMsgDef(msgDefBytes);
        const parsed = parseChannel({
          messageEncoding: "protobuf",
          schema: { name: conn.datatype, encoding: "protobuf", data: schemaData },
        });
        schemaCache.set(id, {
          deserialize: parsed.deserialize,
          schemaName: conn.datatype,
        });

        out(`   Schema OK (${parsed.datatypes.size} types)`);
        const limit = parsed.datatypes.size <= 20 ? parsed.datatypes.size : 10;
        let count = 0;
        for (const [name] of parsed.datatypes) {
          if (count++ >= limit) break;
          out(`     - ${name}`);
        }
        if (parsed.datatypes.size > 20) {
          out(`     ... and ${parsed.datatypes.size - 10} more`);
        }
      } catch (e: any) {
        out(`   Schema parse failed: ${e.message}`);
      }
    }

    if (schemaOnly) {
      await flushOut();
      reader.close();
      return;
    }

    out(`\n# ====== Messages ======`);
    if (maxFrames > 0) {
      out(`# (first ${maxFrames} frames)`);
    }

    const globalIndex = reader.buildMessageIndex();
    let frameCount = 0;

    for (const entry of globalIndex) {
      const conn = reader.connections.get(entry.connId);
      if (!conn) continue;
      if (filterTopic && conn.topic !== filterTopic) continue;

      try {
        await reader.ensureChunkDecompressed(entry.chunkPos);
        const rawData = reader.readMessageData(entry.chunkPos, entry.offset);

        frameCount++;
        out(`\n--- Frame ${frameCount} ---`);
        out(`  topic: ${conn.topic}`);
        out(`  datatype: ${conn.datatype}`);
        out(`  time: ${entry.time.sec}.${String(entry.time.nsec).padStart(9, "0")}`);
        out(`  raw_size: ${rawData.length} bytes`);

        if (rawMode) {
          const hexStr = Array.from(rawData.subarray(0, Math.min(128, rawData.length)))
            .map(b => b.toString(16).padStart(2, "0"))
            .join(" ");
          out(`  raw_hex: ${hexStr}${rawData.length > 128 ? "..." : ""}`);
        } else {
          const schema = schemaCache.get(entry.connId);
          if (schema) {
            try {
              const decoded = schema.deserialize(rawData);
              out(`  decoded: ${formatJSON(decoded)}`);
            } catch (e: any) {
              out(`  decode_error: ${e.message}`);
            }
          } else {
            out(`  (no schema)`);
            const hexStr = Array.from(rawData.subarray(0, Math.min(64, rawData.length)))
              .map(b => b.toString(16).padStart(2, "0"))
              .join(" ");
            out(`  raw_hex(first 64): ${hexStr}`);
          }
        }

        if (maxFrames > 0 && frameCount >= maxFrames) break;
      } catch (e: any) {
        out(`  read_error: ${e.message}`);
      }
    }

    out(`\n# Done: ${frameCount} frames`);
  }

  await flushOut();
  reader.close();
}

main().catch(err => {
  console.error("Fatal error:", err);
  process.exit(1);
});