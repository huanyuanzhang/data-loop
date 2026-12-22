// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

/** Suppress warnings about messages on unknown subscriptions if susbscription was recently canceled. */
export const SUBSCRIPTION_WARNING_SUPPRESSION_MS = 2000;

/** ZERO_TIME 组件 */
export const ZERO_TIME = Object.freeze({ sec: 0, nsec: 0 });
/** GET_ALL_PARAMS_REQUEST_ID 组件 */
export const GET_ALL_PARAMS_REQUEST_ID = "get-all-params";
/** GET_ALL_PARAMS_PERIOD_MS 组件 */
export const GET_ALL_PARAMS_PERIOD_MS = 15000;
/** ROS_ENCODINGS 组件 */
export const ROS_ENCODINGS = ["ros1", "cdr"];
/** SUPPORTED_PUBLICATION_ENCODINGS 组件 */
export const SUPPORTED_PUBLICATION_ENCODINGS = ["json", ...ROS_ENCODINGS];
/** FALLBACK_PUBLICATION_ENCODING 组件 */
export const FALLBACK_PUBLICATION_ENCODING = "json";
/** SUPPORTED_SERVICE_ENCODINGS 组件 */
export const SUPPORTED_SERVICE_ENCODINGS = ["json", ...ROS_ENCODINGS];

/**
 * When tab is inactive setTimeout's are throttled to at most once per second.
 * 因为 MessagePipeline listener uses timeouts to resolve its Promises, it throttles our ability to
 * emit frame more than once per second. In websocket player this was causing
 * accumulation of messages that were waiting to be emitted, this could keep growing
 * indefinitely if rate at which we emit frame is low enough.
 * 400MB
 */
export const CURRENT_FRAME_MAXIMUM_SIZE_BYTES = 400 * 1024 * 1024;

/** Keep background-tab websocket queues small because rendering timers are throttled there. */
export const BACKGROUND_FRAME_MAXIMUM_SIZE_BYTES = 64 * 1024 * 1024;
