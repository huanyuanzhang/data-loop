// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { H265 } from "./H265";
import { HevcNaluType, HevcSPS } from "./SPS";

const TIMESCALE = 90_000;
const DEFAULT_FRAME_DURATION = 3_000;

function ascii(value: string): Uint8Array {
  return Uint8Array.from(value, (char) => char.charCodeAt(0));
}

function box(type: string, ...payloads: Uint8Array[]): Uint8Array {
  const size = 8 + payloads.reduce((total, payload) => total + payload.length, 0);
  const output = new Uint8Array(size);
  const view = new DataView(output.buffer);
  view.setUint32(0, size);
  output.set(ascii(type), 4);
  let offset = 8;
  for (const payload of payloads) {
    output.set(payload, offset);
    offset += payload.length;
  }
  return output;
}

function fullBox(type: string, version: number, flags: number, payload: Uint8Array): Uint8Array {
  const header = new Uint8Array(4);
  const view = new DataView(header.buffer);
  view.setUint8(0, version);
  view.setUint8(1, (flags >>> 16) & 0xff);
  view.setUint8(2, (flags >>> 8) & 0xff);
  view.setUint8(3, flags & 0xff);
  return box(type, header, payload);
}

function u16(value: number): Uint8Array {
  const output = new Uint8Array(2);
  new DataView(output.buffer).setUint16(0, value);
  return output;
}

function i16(value: number): Uint8Array {
  const output = new Uint8Array(2);
  new DataView(output.buffer).setInt16(0, value);
  return output;
}

function u32(value: number): Uint8Array {
  const output = new Uint8Array(4);
  new DataView(output.buffer).setUint32(0, value >>> 0);
  return output;
}

function u64(value: number): Uint8Array {
  const output = new Uint8Array(8);
  const view = new DataView(output.buffer);
  const high = Math.floor(value / 0x1_0000_0000);
  view.setUint32(0, high >>> 0);
  view.setUint32(4, value >>> 0);
  return output;
}

function join(parts: Uint8Array[]): Uint8Array {
  const output = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}

function splitAnnexB(data: Uint8Array): Uint8Array[] {
  const result: Uint8Array[] = [];
  let start = -1;
  let naluStart = -1;
  for (let i = 0; i < data.length - 3; i++) {
    const isThreeByte = data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 1;
    const isFourByte = data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 0 && data[i + 3] === 1;
    if (!isThreeByte && !isFourByte) {
      continue;
    }
    const codeSize = isFourByte ? 4 : 3;
    if (naluStart >= 0 && start >= 0) {
      result.push(data.subarray(naluStart, i));
    }
    start = i;
    naluStart = i + codeSize;
    i += codeSize - 1;
  }
  if (naluStart >= 0) {
    result.push(data.subarray(naluStart));
  }
  return result.filter((nalu) => nalu.length >= 2);
}

function lengthPrefixed(nalus: Uint8Array[]): Uint8Array {
  const output = new Uint8Array(nalus.reduce((size, nalu) => size + 4 + nalu.length, 0));
  const view = new DataView(output.buffer);
  let offset = 0;
  for (const nalu of nalus) {
    view.setUint32(offset, nalu.length);
    output.set(nalu, offset + 4);
    offset += 4 + nalu.length;
  }
  return output;
}

function makeHvcC(
  vps: Uint8Array,
  sps: Uint8Array,
  pps: Uint8Array,
  parsedSps: HevcSPS,
): Uint8Array {
  const header = new Uint8Array(23);
  const view = new DataView(header.buffer);
  view.setUint8(0, 1);
  view.setUint8(
    1,
    (parsedSps.general_profile_space << 6) |
      (parsedSps.general_tier_flag << 5) |
      parsedSps.general_profile_idc,
  );
  view.setUint32(2, parsedSps.general_profile_compatibility_flags >>> 0);
  // Constraint flags are optional for decoder selection; leave them zero when SPS does not expose them.
  view.setUint8(12, parsedSps.general_level_idc);
  view.setUint16(13, 0xf000);
  view.setUint8(15, 0xfc);
  view.setUint8(16, 0xfc);
  view.setUint8(17, 0xf8);
  view.setUint8(18, 0xf8);
  view.setUint16(19, 0);
  view.setUint8(21, 0x03);
  view.setUint8(22, 3);
  const arrays = [
    [HevcNaluType.VPS_NUT, vps],
    [HevcNaluType.SPS_NUT, sps],
    [HevcNaluType.PPS_NUT, pps],
  ].map(([type, nalu]) =>
    join([
      Uint8Array.of(0x80 | (type as number)),
      u16(1),
      u16((nalu as Uint8Array).length),
      nalu as Uint8Array,
    ]),
  );
  return join([header, ...arrays]);
}

function makeInitSegment(
  vps: Uint8Array,
  sps: Uint8Array,
  pps: Uint8Array,
): { data: Uint8Array; codec: string; width: number; height: number } {
  const parsedSps = new HevcSPS(sps);
  const codec = parsedSps.MIME();
  const ftyp = box("ftyp", ascii("isom"), u32(0x200), ascii("isomiso6mp41"));
  const mvhd = fullBox(
    "mvhd",
    0,
    0,
    join([
      u32(0),
      u32(0),
      u32(TIMESCALE),
      u32(0),
      u32(0x00010000),
      u16(0x0100),
      new Uint8Array(10),
      u32(0x00010000),
      u32(0),
      u32(0),
      u32(0),
      u32(0x00010000),
      u32(0),
      u32(0),
      u32(0),
      u32(0x40000000),
      new Uint8Array(24),
      u32(2),
    ]),
  );
  const tkhd = fullBox(
    "tkhd",
    0,
    7,
    join([
      u32(0),
      u32(0),
      u32(1),
      u32(0),
      u32(0),
      new Uint8Array(8),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(0x00010000),
      u32(0),
      u32(0),
      u32(0),
      u32(0x00010000),
      u32(0),
      u32(0),
      u32(0),
      u32(0x40000000),
      u32(parsedSps.displayWidth << 16),
      u32(parsedSps.displayHeight << 16),
    ]),
  );
  const mdhd = fullBox(
    "mdhd",
    0,
    0,
    join([u32(0), u32(0), u32(TIMESCALE), u32(0), u16(0x55c4), u16(0)]),
  );
  const hdlr = fullBox(
    "hdlr",
    0,
    0,
    join([u32(0), ascii("vide"), new Uint8Array(12), ascii("VideoHandler\0")]),
  );
  const vmhd = fullBox("vmhd", 0, 1, join([u16(0), u16(0), u16(0), u16(0)]));
  const url = fullBox("url ", 0, 1, new Uint8Array());
  const dref = fullBox("dref", 0, 0, join([u32(1), url]));
  const dinf = box("dinf", dref);
  const compressorName = new Uint8Array(32);
  compressorName[0] = 0;
  const hvc1 = box(
    "hvc1",
    join([
      new Uint8Array(6),
      u16(1),
      u16(0),
      u16(0),
      new Uint8Array(12),
      u16(parsedSps.displayWidth),
      u16(parsedSps.displayHeight),
      u32(0x00480000),
      u32(0x00480000),
      u32(0),
      u16(1),
      compressorName,
      u16(0x0018),
      i16(-1),
      box("hvcC", makeHvcC(vps, sps, pps, parsedSps)),
    ]),
  );
  const stsd = fullBox("stsd", 0, 0, join([u32(1), hvc1]));
  const stbl = box(
    "stbl",
    stsd,
    fullBox("stts", 0, 0, u32(0)),
    fullBox("stsc", 0, 0, u32(0)),
    fullBox("stsz", 0, 0, join([u32(0), u32(0)])),
    fullBox("stco", 0, 0, u32(0)),
  );
  const minf = box("minf", vmhd, dinf, stbl);
  const mdia = box("mdia", mdhd, hdlr, minf);
  const trak = box("trak", tkhd, mdia);
  const trex = fullBox("trex", 0, 0, join([u32(1), u32(1), u32(0), u32(0), u32(0)]));
  const moov = box("moov", mvhd, trak, box("mvex", trex));
  return {
    data: join([ftyp, moov]),
    codec,
    width: parsedSps.displayWidth,
    height: parsedSps.displayHeight,
  };
}

export class H265Fmp4Muxer {
  #mimeType = "video/mp4";
  public mimeType(): string {
    return this.#mimeType;
  }
  #initSegment: Uint8Array | undefined;
  #initEmitted = false;
  #decodeTime = 0;
  #sequence = 1;
  #lastTimestampMicros: number | undefined;
  #frameDuration = DEFAULT_FRAME_DURATION;

  public constructor(private readonly maxFrameDuration = 9_000) {}

  /** Current fragmented-MP4 decode time in the 90 kHz media timescale. */
  public decodeTime(): number {
    return this.#decodeTime;
  }

  /**
   * Rewinds only fragments that have not been submitted to MediaSource.
   * The caller must pass a previously captured decodeTime() checkpoint.
   */
  public rebaseDecodeTime(decodeTime: number): void {
    this.#decodeTime = Math.max(0, Math.floor(decodeTime));
    this.#lastTimestampMicros = undefined;
  }

  public push(data: Uint8Array, timestampMicros: number): Uint8Array[] {
    const nalus = splitAnnexB(data);
    const vps = nalus.find((nalu) => ((nalu[0]! >> 1) & 0x3f) === HevcNaluType.VPS_NUT);
    const sps = nalus.find((nalu) => ((nalu[0]! >> 1) & 0x3f) === HevcNaluType.SPS_NUT);
    const pps = nalus.find((nalu) => ((nalu[0]! >> 1) & 0x3f) === HevcNaluType.PPS_NUT);
    if (this.#initSegment == undefined && vps && sps && pps) {
      const init = makeInitSegment(vps, sps, pps);
      this.#initSegment = init.data;
      this.#mimeType = `video/mp4; codecs="${init.codec}"`;
    }
    if (this.#initSegment == undefined || nalus.length === 0) {
      return [];
    }
    if (this.#lastTimestampMicros != undefined) {
      const duration = Math.round(
        ((timestampMicros - this.#lastTimestampMicros) * TIMESCALE) / 1_000_000,
      );
      if (duration > 0) {
        this.#frameDuration = Math.min(duration, this.maxFrameDuration);
      }
    }
    this.#lastTimestampMicros = timestampMicros;
    const payload = lengthPrefixed(nalus);
    const keyframe = H265.IsKeyframe(data);
    const mfhd = fullBox("mfhd", 0, 0, u32(this.#sequence++));
    const tfhd = fullBox("tfhd", 0, 0x020000, u32(1));
    const tfdt = fullBox("tfdt", 1, 0, u64(this.#decodeTime));
    const sampleFlags = keyframe ? 0x02000000 : 0x01010000;
    const trunPayload = join([
      u32(1),
      u32(0),
      u32(this.#frameDuration),
      u32(payload.length),
      u32(sampleFlags),
    ]);
    const traf = box("traf", tfhd, tfdt, fullBox("trun", 0, 0x701, trunPayload));
    let moof = box("moof", mfhd, traf);
    const dataOffset = moof.length + 8;
    const trun = fullBox(
      "trun",
      0,
      0x701,
      join([
        u32(1),
        u32(dataOffset),
        u32(this.#frameDuration),
        u32(payload.length),
        u32(sampleFlags),
      ]),
    );
    moof = box("moof", mfhd, box("traf", tfhd, tfdt, trun));
    this.#decodeTime += this.#frameDuration;
    const segment = box("mdat", payload);
    const output: Uint8Array[] = [];
    if (!this.#initEmitted) {
      output.unshift(this.#initSegment);
      this.#initEmitted = true;
    }
    output.push(moof, segment);
    return output;
  }
}
