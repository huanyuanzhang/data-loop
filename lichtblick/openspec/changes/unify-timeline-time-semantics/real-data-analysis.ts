// Real-data validation for tasks 2.3 / 4.2 of unify-timeline-time-semantics.
// Run from packages/suite-base with tsconfig-paths so @lichtblick aliases resolve:
//   cp real-data-analysis.ts packages/suite-base/ && cd packages/suite-base \
//   && node -r tsconfig-paths/register ../node_modules/ts-node/dist/bin.js \
//        --transpile-only --compiler-options '{"module":"commonjs","target":"es2020"}' \
//        real-data-analysis.ts && rm real-data-analysis.ts
import * as fs from "fs";
import * as path from "path";

import type { Time } from "@lichtblick/suite";
import { computeMessageTimeInfo } from "@lichtblick/suite-base/players/normalizeMessageTimestamps";
import { isTopicPersistent, timePolicy } from "@lichtblick/suite-base/util/timePolicy";
import { toNanoSec } from "@lichtblick/rostime";

const DUMP = "/Users/dell12/work/lichtblick/dump/pnc";

type Stats = {
  count: number;
  receiveNsList: bigint[]; // sorted at report time; file order is not chronological
  validEventNs: bigint[]; // eventTime of valid messages, parallel to stream order
  qualityCounts: Record<string, number>;
  deltas: number[]; // receiveTime - eventTime, ms (comparable qualities only)
  suppressed: number;
  sources: Record<string, number>;
  stampPresent: number;
};

const byTopic = new Map<string, Stats>();
const planningStreams = new Map<
  string,
  Array<{ receiveNs: bigint; decisions: number; sampleId?: string }>
>();

function newStats(): Stats {
  return {
    count: 0,
    receiveNsList: [],
    validEventNs: [],
    qualityCounts: {},
    deltas: [],
    suppressed: 0,
    sources: {},
    stampPresent: 0,
  };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return NaN;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

const files = fs
  .readdirSync(DUMP)
  .filter((f) => f.endsWith(".json") && f !== "_summary.json")
  .sort();

let processed = 0;
for (const file of files) {
  let entry: { topic: string; datatype: string; time: Time; decoded: Record<string, unknown> };
  try {
    entry = JSON.parse(fs.readFileSync(path.join(DUMP, file), "utf8"));
  } catch (err) {
    console.warn("PARSE FAIL", file, (err as Error).message);
    continue;
  }
  const receiveNs = toNanoSec(entry.time);
  const info = computeMessageTimeInfo(entry.decoded, entry.time, {
    clockSource: "file",
    comparisonTime: entry.time,
    topic: entry.topic,
    schemaName: entry.datatype,
  });

  let stats = byTopic.get(entry.topic);
  if (!stats) {
    stats = newStats();
    byTopic.set(entry.topic, stats);
  }
  stats.count++;
  stats.receiveNsList.push(receiveNs);
  stats.qualityCounts[info.eventTimeQuality] = (stats.qualityCounts[info.eventTimeQuality] ?? 0) + 1;
  stats.sources[info.eventTimeSource] = (stats.sources[info.eventTimeSource] ?? 0) + 1;

  const header = entry.decoded.header as { stamp?: unknown } | undefined;
  if (header?.stamp != null) stats.stampPresent++;

  if (info.eventTimeQuality === "valid" || info.eventTimeQuality === "future" || info.eventTimeQuality === "stale") {
    const deltaMs = Number(receiveNs - toNanoSec(info.eventTime)) / 1e6;
    stats.deltas.push(deltaMs);
  }
  if (info.eventTimeQuality === "valid") {
    stats.validEventNs.push(toNanoSec(info.eventTime));
  }
  if (info.eventTimeQuality === "stale" && !isTopicPersistent(entry.topic, entry.datatype)) {
    stats.suppressed++;
  }

  if (entry.topic === "/pnc/planning" || entry.topic === "/v2v/pnc/planning") {
    const decisions = entry.decoded.obstalce_decision;
    const list = Array.isArray(decisions) ? decisions : [];
    let stream = planningStreams.get(entry.topic);
    if (!stream) {
      stream = [];
      planningStreams.set(entry.topic, stream);
    }
    stream.push({
      receiveNs,
      decisions: list.length,
      sampleId: list.length > 0 ? String((list[0] as { id?: unknown }).id) : undefined,
    });
  }

  processed++;
  if (processed % 20000 === 0) console.log(`... ${processed}/${files.length}`);
}

// ── Report ──────────────────────────────────────────────────────────────────
console.log(`\n=== per-topic stats (${processed} messages, ${byTopic.size} topics) ===`);
console.log(
  "topic\tcount\tintP50ms\tintP95ms\tintMaxms\tvalid%\tstale%\tfuture%\tmissing/malformed/zero%\tdeltaP50ms\tdeltaP95ms\tdeltaMaxms\tooo\tsuppressed\tpersistent",
);
const rows = [...byTopic.entries()].sort((a, b) => b[1].count - a[1].count);
for (const [topic, s] of rows) {
  // File order in the dump is not chronological; the player emits messages in
  // receiveTime order, so sort before computing intervals / out-of-order.
  const sortedNs = [...s.receiveNsList].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const intervals: number[] = [];
  let outOfOrder = 0;
  let lastValidNs: bigint | undefined;
  for (let i = 0; i < sortedNs.length; i++) {
    if (i > 0) intervals.push(Number(sortedNs[i]! - sortedNs[i - 1]!) / 1e6);
  }
  for (const eventNs of s.validEventNs) {
    if (lastValidNs != undefined && eventNs + timePolicy.eventTime.outOfOrderToleranceNs < lastValidNs) {
      outOfOrder++;
    }
    lastValidNs = eventNs;
  }
  const intervalsSorted = [...intervals].sort((a, b) => a - b);
  const deltas = [...s.deltas].sort((a, b) => a - b);
  const pctOf = (q: string) => (((s.qualityCounts[q] ?? 0) / s.count) * 100).toFixed(1);
  const other = ["missing", "malformed", "zero", "incompatible-domain"]
    .reduce((acc, q) => acc + (s.qualityCounts[q] ?? 0), 0);
  console.log(
    [
      topic,
      s.count,
      percentile(intervalsSorted, 50).toFixed(1),
      percentile(intervalsSorted, 95).toFixed(1),
      (intervalsSorted[intervalsSorted.length - 1] ?? NaN).toFixed(0),
      pctOf("valid"),
      pctOf("stale"),
      pctOf("future"),
      ((other / s.count) * 100).toFixed(1),
      deltas.length ? percentile(deltas, 50).toFixed(1) : "-",
      deltas.length ? percentile(deltas, 95).toFixed(1) : "-",
      deltas.length ? deltas[deltas.length - 1].toFixed(0) : "-",
      outOfOrder,
      s.suppressed,
      isTopicPersistent(topic) ? "yes" : "no",
    ].join("\t"),
  );
}

console.log("\n=== quality/source breakdown for selected topics ===");
for (const topic of [
  "/platoon/copmm",
  "/v2v/platoon/copmm",
  "/psc/state_output",
  "/v2v/localization/output",
  "/localization/output",
  "/app_version",
  "/v2v/pnc/planning",
]) {
  const s = byTopic.get(topic);
  if (!s) continue;
  console.log(topic, JSON.stringify({ quality: s.qualityCounts, sources: s.sources, stampPresent: s.stampPresent }));
}

console.log("\n=== PSC burst analysis (/psc/state_output, time-sorted) ===");
{
  const s = byTopic.get("/psc/state_output");
  if (s) {
    const sortedNs = [...s.receiveNsList].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const intervals: number[] = [];
    for (let i = 1; i < sortedNs.length; i++) intervals.push(Number(sortedNs[i]! - sortedNs[i - 1]!) / 1e6);
    const sorted = [...intervals].sort((a, b) => a - b);
    console.log(
      JSON.stringify({
        count: s.count,
        intP50Ms: percentile(sorted, 50).toFixed(1),
        intP95Ms: percentile(sorted, 95).toFixed(1),
        intervalsUnder100ms: intervals.filter((i) => i < 100).length,
        silentGapsOver5s: intervals.filter((i) => i > 5000).length,
        maxGapMs: sorted[sorted.length - 1]?.toFixed(0),
      }),
    );
  }
}

console.log("\n=== planning fence sequences (task 4.2) ===");
for (const [topic, stream] of planningStreams) {
  let transitions = 0;
  let gapsOverLifetime = 0;
  let maxGapMs = 0;
  const LIFETIME_MS = Number(timePolicy.planningObjectDecision.durationNs) / 1e6;
  for (let i = 1; i < stream.length; i++) {
    const prev = stream[i - 1]!;
    const cur = stream[i]!;
    if (prev.decisions > 0 && cur.decisions === 0) {
      transitions++;
      // find next message with decisions
      let j = i;
      while (j < stream.length && stream[j]!.decisions === 0) j++;
      if (j < stream.length) {
        const gapMs = Number(stream[j]!.receiveNs - prev.receiveNs) / 1e6;
        if (gapMs > LIFETIME_MS) gapsOverLifetime++;
        maxGapMs = Math.max(maxGapMs, gapMs);
      } else {
        const tailMs = Number(stream[stream.length - 1]!.receiveNs - prev.receiveNs) / 1e6;
        maxGapMs = Math.max(maxGapMs, tailMs);
      }
    }
  }
  const withDecisions = stream.filter((m) => m.decisions > 0).length;
  console.log(
    JSON.stringify({
      topic,
      messages: stream.length,
      messagesWithDecisions: withDecisions,
      withToWithoutTransitions: transitions,
      gapsOverLifetime: gapsOverLifetime,
      maxDecisionlessGapMs: maxGapMs.toFixed(0),
      lifetimeMs: LIFETIME_MS,
      sampleDecisionId: stream.find((m) => m.sampleId)?.sampleId,
    }),
  );
}

console.log("\n=== data-quality findings ===");
{
  const v2vPlanning = byTopic.get("/v2v/pnc/planning");
  if (v2vPlanning && (v2vPlanning.qualityCounts["future"] ?? 0) > 0) {
    // Re-scan one file to show the raw bogus value.
    for (const file of files) {
      if (!file.endsWith("-v2v_pnc_planning.json")) continue;
      const entry = JSON.parse(fs.readFileSync(path.join(DUMP, file), "utf8"));
      const ch = (entry.decoded?.common_header ?? {}) as { timestamp_sec?: unknown };
      console.log(
        "v2v/pnc/planning bogus future stamp sample:",
        JSON.stringify({ receiveTime: entry.time, common_header_timestamp_sec: ch.timestamp_sec }),
      );
      break;
    }
  }
  const copmm = byTopic.get("/platoon/copmm");
  if (copmm && (copmm.qualityCounts["malformed"] ?? 0) > 0) {
    for (const file of files) {
      if (!file.endsWith("-platoon_copmm.json")) continue;
      const entry = JSON.parse(fs.readFileSync(path.join(DUMP, file), "utf8"));
      console.log(
        "platoon/copmm fields when timestamp_sec=0:",
        JSON.stringify({
          receiveTime: entry.time,
          top_stamp: entry.decoded?.stamp,
          header_timestamp_p: (entry.decoded?.header as { timestamp_p?: unknown } | undefined)?.timestamp_p,
        }),
      );
      break;
    }
  }
}

console.log("\n=== global suppression impact ===");
let total = 0;
let suppressed = 0;
for (const [, s] of byTopic) {
  total += s.count;
  suppressed += s.suppressed;
}
console.log(JSON.stringify({ total, suppressed, ratio: ((suppressed / total) * 100).toFixed(3) + "%" }));
