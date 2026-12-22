// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0
import { ros1 } from "@lichtblick/rosmsg-msgs-common";

// Strings longer than this many characters will start off collapsed.
/** COLLAPSE_TEXT_OVER_LENGTH 组件 */
export const COLLAPSE_TEXT_OVER_LENGTH = 512;
/** CUSTOM_METHOD 组件 */
export const CUSTOM_METHOD = "custom";
/** DATA_ARRAY_PREVIEW_LIMIT 组件 */
export const DATA_ARRAY_PREVIEW_LIMIT = 20;
/** diff Arrow */
export const diffArrow = "->";
/** FONT_SIZE_OPTIONS 组件 */
export const FONT_SIZE_OPTIONS = [8, 9, 10, 11, 12, 14, 16, 18, 24, 30, 36, 48, 60, 72];
/** PATH_NAME_AGGREGATOR 组件 */
export const PATH_NAME_AGGREGATOR = "~";
/** PREV_MSG_METHOD 组件 */
export const PREV_MSG_METHOD = "previous message";
/** ROS1_COMMON_MSG_PACKAGES 组件 */
export const ROS1_COMMON_MSG_PACKAGES = new Set(Object.keys(ros1).map((key) => key.split("/")[0]!));
