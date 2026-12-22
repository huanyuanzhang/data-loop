// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件实现 HEVC SPS（Sequence Parameter Set）解析，提取分辨率与 codec 字符串所需信息。

import { Bitstream } from "../h264/Bitstream";

/** HEVC NAL unit type constants */
export enum HevcNaluType {
  TRAIL_N = 0,
  TRAIL_R = 1,
  TSA_N = 2,
  TSA_R = 3,
  STSA_N = 4,
  STSA_R = 5,
  RADL_N = 6,
  RADL_R = 7,
  RASL_N = 8,
  RASL_R = 9,
  BLA_W_LP = 16,
  BLA_W_RADL = 17,
  BLA_N_LP = 18,
  IDR_W_RADL = 19,
  IDR_N_LP = 20,
  CRA_NUT = 21,
  RSV_IRAP_VCL22 = 22,
  RSV_IRAP_VCL23 = 23,
  VPS_NUT = 32,
  SPS_NUT = 33,
  PPS_NUT = 34,
  PREFIX_SEI_NUT = 39,
  SUFFIX_SEI_NUT = 40,
}

/**
 * 解析 HEVC SPS NAL unit（不含 start code，含 2-byte NAL header）。
 * 只提取 VideoDecoderConfig 所需的字段：
 * - pic_width_in_luma_samples / pic_height_in_luma_samples
 * - conformance window（用于计算显示分辨率）
 * - profile_tier_level（用于生成 hvc1 codec 字符串）
 */
export class HevcSPS {
  public nal_unit_type: number;
  public general_profile_space: number;
  public general_tier_flag: number;
  public general_profile_idc: number;
  public general_profile_compatibility_flags: number; // 32-bit
  public general_level_idc: number;
  public picWidth: number;
  public picHeight: number;
  public displayWidth: number;
  public displayHeight: number;

  public constructor(data: Uint8Array) {
    const bs = new Bitstream(data);

    // ── NAL header (2 bytes = 16 bits) ──
    const forbidden_zero_bit = bs.u_1();
    if (forbidden_zero_bit !== 0) {
      throw new Error("HEVC NALU error: invalid NAL header");
    }
    this.nal_unit_type = bs.u(6);
    if (this.nal_unit_type !== HevcNaluType.SPS_NUT) {
      throw new Error(`HEVC SPS error: not SPS (got type ${this.nal_unit_type})`);
    }
    bs.u(6); // nuh_layer_id
    bs.u(3); // nuh_temporal_id_plus1

    // ── SPS body ──
    bs.u(4); // sps_video_parameter_set_id
    const sps_max_sub_layers_minus1 = bs.u(3);
    bs.u_1(); // sps_temporal_id_nesting_flag

    // ── profile_tier_level(1, sps_max_sub_layers_minus1) ──
    this.general_profile_space = bs.u(2);
    this.general_tier_flag = bs.u_1();
    this.general_profile_idc = bs.u(5);

    // 4 bytes of general_profile_compatibility_flag[32]
    this.general_profile_compatibility_flags = bs.u(32);

    // general_constraint_indicator_flags — 48 bits total (6 bytes)
    // 已读取：general_progressive/interlaced/non_packed/frame_only = 4 bits
    bs.u_1(); // general_progressive_source_flag
    bs.u_1(); // general_interlaced_source_flag
    bs.u_1(); // general_non_packed_constraint_flag
    bs.u_1(); // general_frame_only_constraint_flag

    // 跳过剩余 44 bits of constraint flags（共 48 bits = 6 bytes）
    bs.u(44);

    // general_level_idc — 在 sub-layer 循环之前
    this.general_level_idc = bs.u(8);

    // sub_layer_profile_present_flag[i] + sub_layer_level_present_flag[i]
    const subLayerProfilePresentFlags: boolean[] = [];
    const subLayerLevelPresentFlags: boolean[] = [];
    for (let i = 0; i < sps_max_sub_layers_minus1; i++) {
      subLayerProfilePresentFlags[i] = bs.u_1() !== 0;
      subLayerLevelPresentFlags[i] = bs.u_1() !== 0;
    }
    if (sps_max_sub_layers_minus1 > 0) {
      for (let i = sps_max_sub_layers_minus1; i < 8; i++) {
        bs.u(2); // reserved_zero_2bits[i]
      }
    }
    // Skip sub-layer profile_tier_level structures
    for (let i = 0; i < sps_max_sub_layers_minus1; i++) {
      if (subLayerProfilePresentFlags[i] === true) {
        // sub_layer_profile_space + tier + idc + compat + constraint flags
        bs.u(8); // profile space/tier/idc byte
        bs.u(32); // compatibility flags
        bs.u(48); // constraint flags (6 bytes = 48 bits)
      }
      if (subLayerLevelPresentFlags[i] === true) {
        bs.u(8); // sub_layer_level_idc[i]
      }
    }

    // ── SPS continued ──
    bs.ue_v(); // sps_seq_parameter_set_id
    const chroma_format_idc = bs.ue_v();
    if (chroma_format_idc === 3) {
      bs.u_1(); // separate_colour_plane_flag
    }

    this.picWidth = bs.ue_v(); // pic_width_in_luma_samples
    this.picHeight = bs.ue_v(); // pic_height_in_luma_samples

    const conformance_window_flag = bs.u_1();
    if (conformance_window_flag !== 0) {
      const conf_win_left_offset = bs.ue_v();
      const conf_win_right_offset = bs.ue_v();
      const conf_win_top_offset = bs.ue_v();
      const conf_win_bottom_offset = bs.ue_v();

      // SubWidthC / SubHeightC depend on chroma_format_idc
      let subWidthC = 1;
      let subHeightC = 1;
      if (chroma_format_idc === 1) {
        // 4:2:0
        subWidthC = 2;
        subHeightC = 2;
      } else if (chroma_format_idc === 2) {
        // 4:2:2
        subWidthC = 2;
        subHeightC = 1;
      }

      this.displayWidth =
        this.picWidth - subWidthC * (conf_win_left_offset + conf_win_right_offset);
      this.displayHeight =
        this.picHeight - subHeightC * (conf_win_top_offset + conf_win_bottom_offset);
    } else {
      this.displayWidth = this.picWidth;
      this.displayHeight = this.picHeight;
    }
  }

  /** 生成 hvc1 codec 字符串，供 VideoDecoder.configure() 使用 */
  public MIME(): string {
    // profile byte
    const profileByte =
      (this.general_profile_space << 6) | (this.general_tier_flag << 5) | this.general_profile_idc;
    const profileHex = profileByte.toString(16).toUpperCase();

    // RFC 6381 writes the compatibility flags with their bit order reversed. This is a bit-level
    // reversal, not byte trimming: a raw SPS value of 0x60000000 must become "6", not "60".
    const compatHex = reverseBits32(this.general_profile_compatibility_flags)
      .toString(16)
      .toUpperCase();

    // tier + level (use decimal level_idc — Chrome rejects hex level values)
    const tier = this.general_tier_flag !== 0 ? "H" : "L";
    const levelDec = this.general_level_idc;

    return `hvc1.${profileHex}.${compatHex}.${tier}${levelDec}`;
  }
}

export function reverseBits32(value: number): number {
  let result = value >>> 0;
  result = (((result & 0x55555555) << 1) | ((result >>> 1) & 0x55555555)) >>> 0;
  result = (((result & 0x33333333) << 2) | ((result >>> 2) & 0x33333333)) >>> 0;
  result = (((result & 0x0f0f0f0f) << 4) | ((result >>> 4) & 0x0f0f0f0f)) >>> 0;
  result = (((result & 0x00ff00ff) << 8) | ((result >>> 8) & 0x00ff00ff)) >>> 0;
  return ((result << 16) | (result >>> 16)) >>> 0;
}
