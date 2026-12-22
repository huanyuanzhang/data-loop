// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

/**
 * Time (ms) user must dwell on single object before tooltip
 * "settles". Once settled, moving to new object delays update by
 * HOVER_TOOLTIP_GRACE_PERIOD_MS, giving user time to reach tooltip.
 */
export const HOVER_TOOLTIP_DWELL_MS = 700;

/**
 * Grace period (ms) used in two situations:
 *  1. After cursor leaves settled object – delays updating to next
 *     object so user can move onto tooltip and pin it.
 *  2. After entities clear completely – keeps tooltip visible so user
 *     has time to reach it.
 */
export const HOVER_TOOLTIP_GRACE_PERIOD_MS = 350;

/** Delay (ms) before tooltip hides after mouse leaves tooltip. */
export const HOVER_TOOLTIP_LEAVE_DELAY_MS = 300;

/** Pixel offset from cursor to tooltip edge. */
export const HOVER_TOOLTIP_OFFSET_PX = 6;

/** Maximum tooltip width (px) – used for positioning calculations. Must match CSS maxWidth. */
export const HOVER_TOOLTIP_MAX_W = 620;

/** Maximum tooltip height (px) – used for positioning calculations. Must match CSS maxHeight. */
export const HOVER_TOOLTIP_MAX_H = 480;
