// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件实现 HEVC/H.265 Annex B 解析能力，包括关键帧检测与解码器配置提取。

import { HevcNaluType, HevcSPS } from "./SPS";

/**
 * 从 HEVC NAL header（2 bytes）中提取 nal_unit_type。
 * HEVC NAL header layout:
 *   byte[0]: forbidden_zero_bit(1) | nal_unit_type[6:1]
 *   byte[1]: nal_unit_type[0] | nuh_layer_id[5:0] | nuh_temporal_id_plus1[2:0]
 */
function getNaluType(data: Uint8Array, offset: number): number {
  if (offset + 1 >= data.length) {
    return -1;
  }
  // nal_unit_type = (data[offset] >> 1) & 0x3F
  // Actually: bits 1-6 of byte 0, plus bit 0 of byte 1 (MSB first interpretation)
  // data[offset] & 0x7E → bits 1-6, then >> 1
  // data[offset + 1] >> 7 → bit 7 of byte 1 → actually this is the MSB of layer_id
  // Correct: nal_unit_type = ((data[offset] & 0x7E) >> 1)
  // That's 6 bits: bit[1..6] of byte[0]
  return (data[offset]! & 0x7e) >> 1;
}

// eslint-disable-next-line @typescript-eslint/no-extraneous-class
export class H265 {
  /** 检测是否为 Annex B 格式（与 H.264 相同，使用 0x000001 / 0x00000001 start code） */
  public static IsAnnexB(data: Uint8Array): boolean {
    return H265.AnnexBBoxSize(data) != undefined;
  }

  public static AnnexBBoxSize(data: Uint8Array): number | undefined {
    if (data.length < 4) {
      return undefined;
    }
    if (data[0] === 0 && data[1] === 0) {
      if (data[2] === 1) {
        return 3;
      } else if (data[2] === 0 && data[3] === 1) {
        return 4;
      }
    }
    return undefined;
  }

  /** HEVC 关键帧检测 — 搜索 IDR / BLA / CRA NAL unit */
  public static IsKeyframe(data: Uint8Array): boolean {
    const boxSize = H265.AnnexBBoxSize(data);
    if (boxSize == undefined) {
      return false;
    }

    let i = boxSize;
    while (i < data.length) {
      const naluType = getNaluType(data, i);
      // HEVC reserves NAL unit types 16..23 for IRAP pictures. Types 16..21
      // are BLA/IDR/CRA and 22..23 are reserved IRAP values, but all are valid
      // random-access points for WebCodecs' key chunk requirement.
      if (naluType >= HevcNaluType.BLA_W_LP && naluType <= HevcNaluType.RSV_IRAP_VCL23) {
        return true;
      }
      i = H265.FindNextStartCodeEnd(data, i + 1);
    }
    return false;
  }

  /** 获取第一个指定类型的 NAL unit（含 NAL header） */
  public static GetFirstNALUOfType(
    data: Uint8Array,
    naluType: HevcNaluType,
  ): Uint8Array | undefined {
    const boxSize = H265.AnnexBBoxSize(data);
    if (boxSize == undefined) {
      return undefined;
    }

    let i = boxSize;
    while (i < data.length) {
      const curType = getNaluType(data, i);
      if (curType === naluType) {
        const end = H265.FindNextStartCode(data, i + 1);
        return data.subarray(i, end);
      }
      i = H265.FindNextStartCodeEnd(data, i + 1);
    }
    return undefined;
  }

  /**
   * 从 Annex B 帧数据中提取 VideoDecoderConfig。
   * 搜索 SPS NAL unit → 解析宽高 → 生成 hvc1 codec 字符串。
   */
  public static ParseDecoderConfig(data: Uint8Array): VideoDecoderConfig | undefined {
    const spsData = H265.GetFirstNALUOfType(data, HevcNaluType.SPS_NUT);
    if (spsData == undefined) {
      return undefined;
    }

    let sps: HevcSPS;
    try {
      sps = new HevcSPS(spsData);
    } catch {
      return undefined;
    }

    if (sps.nal_unit_type !== HevcNaluType.SPS_NUT) {
      return undefined;
    }

    const config: VideoDecoderConfig = {
      codec: sps.MIME(),
      codedWidth: sps.picWidth,
      codedHeight: sps.picHeight,
    };

    if (sps.displayWidth !== sps.picWidth || sps.displayHeight !== sps.picHeight) {
      config.displayAspectWidth = sps.displayWidth;
      config.displayAspectHeight = sps.displayHeight;
    }

    return config;
  }

  /** 搜索下一个 Annex B start code 的位置 */
  public static FindNextStartCode(data: Uint8Array, start: number): number {
    let i = start;
    while (i < data.length - 3) {
      if (data[i + 0] === 0 && data[i + 1] === 0 && data[i + 2] === 1) {
        return i;
      }
      if (
        i + 3 < data.length &&
        data[i + 0] === 0 &&
        data[i + 1] === 0 &&
        data[i + 2] === 0 &&
        data[i + 3] === 1
      ) {
        return i;
      }
      i++;
    }
    return data.length;
  }

  /** 搜索下一个 Annex B start code 的结束位置（即下一个 NALU 的起始位置） */
  public static FindNextStartCodeEnd(data: Uint8Array, start: number): number {
    let i = start;
    while (i < data.length - 3) {
      if (data[i + 0] === 0 && data[i + 1] === 0 && data[i + 2] === 1) {
        return i + 3;
      }
      if (
        i + 3 < data.length &&
        data[i + 0] === 0 &&
        data[i + 1] === 0 &&
        data[i + 2] === 0 &&
        data[i + 3] === 1
      ) {
        return i + 4;
      }
      i++;
    }
    return data.length;
  }
}
