// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

/** PANEL_STYLE 组件 */
export const PANEL_STYLE: React.CSSProperties = {
  width: "100%",
  height: "100%",
  display: "flex",
  position: "relative",
};

// Limit amount of transform messages stored to avoid excessive memory usage
/** MAX_TRANSFORM_MESSAGES 组件 */
export const MAX_TRANSFORM_MESSAGES = 10_000;

/** DEFAULT_FOLLOW_MODE 组件 */
export const DEFAULT_FOLLOW_MODE = "follow-pose";

// Throttle hover GPU picking to reduce load (10 Hz)
/** HOVER_PICK_THROTTLE_MS 组件 */
export const HOVER_PICK_THROTTLE_MS = 100;
