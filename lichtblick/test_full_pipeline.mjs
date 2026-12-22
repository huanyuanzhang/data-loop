// Full pipeline test: simulate what Lichtblick does when loading the MCAP file
import { McapIndexedReader } from "@mcap/core";
import { readFile } from "fs/promises";
import { fromNanoSec } from "@lichtblick/rostime";

const filePath = process.argv[2] || process.env.HOME + "/learn/lichtblick/test/test_original.mcap";

async function main() {
  const buffer = await readFile(filePath);

  class B {
    constructor(b) { this.b = b; }
    async size() { return BigInt(this.b.byteLength); }
    async read(o, l) {
      const s = Number(o);
      return new Uint8Array(this.b.buffer.slice(s, s + Number(l)));
    }
  }

  const readable = new B(buffer);

  // Step 1: McapIndexedReader.Initialize (same as Lichtblick's tryCreateIndexedReader)
  console.log("=== Step 1: McapIndexedReader.Initialize ===");
  const reader = await McapIndexedReader.Initialize({ readable, decompressHandlers: {} });
  console.log(`chunks: ${reader.chunkIndexes.length}, channels: ${reader.channelsById.size}`);

  // Step 2: Compute start/end (same as McapIndexedIterableSource.initialize)
  console.log("\n=== Step 2: Compute start/end ===");
  let startTime, endTime;
  let badChunks = 0;
  for (const chunk of reader.chunkIndexes) {
    if (chunk.messageStartTime === 0n) badChunks++;
    if (startTime == undefined || chunk.messageStartTime < startTime) {
      startTime = chunk.messageStartTime;
    }
    if (endTime == undefined || chunk.messageEndTime > endTime) {
      endTime = chunk.messageEndTime;
    }
  }
  console.log(`startTime=${startTime}, endTime=${endTime}`);
  console.log(`badChunks (startTime=0): ${badChunks}`);

  // Step 3: fromNanoSec (same as Lichtblick)
  console.log("\n=== Step 3: fromNanoSec ===");
  const start = fromNanoSec(startTime ?? 0n);
  const end = fromNanoSec(endTime ?? startTime ?? 0n);
  console.log(`start: sec=${start.sec}, nsec=${start.nsec}`);
  console.log(`  -> ${new Date(start.sec * 1000).toISOString()}`);
  console.log(`end: sec=${end.sec}, nsec=${end.nsec}`);
  console.log(`  -> ${new Date(end.sec * 1000).toISOString()}`);

  // Step 4: Check first few chunks individually
  console.log("\n=== Step 4: First 5 chunks ===");
  for (let i = 0; i < 5; i++) {
    const c = reader.chunkIndexes[i];
    console.log(`[${i}] start=${c.messageStartTime}, end=${c.messageEndTime}`);
  }

  // Step 5: Check Statistics
  if (reader.statistics) {
    console.log("\n=== Step 5: Statistics ===");
    console.log(`msgStartTime=${reader.statistics.messageStartTime}`);
    console.log(`msgEndTime=${reader.statistics.messageEndTime}`);
  }
}

main().catch(err => { console.error(err); process.exit(1); });