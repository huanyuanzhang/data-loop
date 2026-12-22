// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { MessagePath } from "@lichtblick/message-path";
import { MessageEvent } from "@lichtblick/suite";
import { GlobalVariables } from "@lichtblick/suite-base/hooks/useGlobalVariables";

/** GaugeAndIndicatorState 状态类型 */
export type GaugeAndIndicatorState = {
  error: Error | undefined;
  globalVariables: GlobalVariables | undefined;
  latestMatchingQueriedData: unknown;
  latestMessage: MessageEvent | undefined;
  parsedPath: MessagePath | undefined;
  path: string;
  pathParseError: string | undefined;
};

/** FrameAction 类型 */
export type FrameAction = { type: "frame"; messages: readonly MessageEvent[] };
/** PathAction 类型 */
export type PathAction = { type: "path"; path: string };
/** SeekAction 类型 */
export type SeekAction = { type: "seek" };
/** UpdateGlobalVariablesAction 类型 */
export type UpdateGlobalVariablesAction = {
  type: "updateGlobalVariables";
  globalVariables: GlobalVariables;
};
/** GaugeAndIndicatorAction 类型 */
export type GaugeAndIndicatorAction =
  | FrameAction
  | PathAction
  | SeekAction
  | UpdateGlobalVariablesAction;
