// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { CUSTOM_METHOD } from "@lichtblick/suite-base/panels/RawMessagesCommon/constants";
import { RawMessagesVirtualPanelConfig } from "@lichtblick/suite-base/panels/RawMessagesCommon/types";

/** RAW_MESSAGES_VIRTUAL_DEFAULT_CONFIG 组件 */
export const RAW_MESSAGES_VIRTUAL_DEFAULT_CONFIG: RawMessagesVirtualPanelConfig = {
  diffEnabled: false,
  diffMethod: CUSTOM_METHOD,
  diffTopicPath: "",
  showFullMessageForDiff: false,
  topicPath: "",
  fontSize: undefined,
};

/** EXPANDED_ICON 组件 */
export const EXPANDED_ICON = "▶";

/** COLLAPSED_ICON 组件 */
export const COLLAPSED_ICON = "▼";

/** ROW_HEIGHT 组件 */
export const ROW_HEIGHT = 24;
/** TREE_NODE_INDENTATION 组件 */
export const TREE_NODE_INDENTATION = 16;
/** SCROLLL_OVERSCAN 组件 */
export const SCROLLL_OVERSCAN = 5;
/** DEFAULT_FONT_SIZE 组件 */
export const DEFAULT_FONT_SIZE = 12;
