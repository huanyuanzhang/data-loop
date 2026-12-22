// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

/** AppSetting 枚举 */
export enum AppSetting {
  // 通用显示与行为设置。
  COLOR_SCHEME = "colorScheme",
  TIMEZONE = "timezone",
  TIME_FORMAT = "time.format",
  MESSAGE_TIME_BASIS = "time.messageBasis",
  BOARD_VIEW_MODE = "visualization.boardMode",
  MESSAGE_RATE = "messageRate",
  UPDATES_ENABLED = "updates.enabled",
  LANGUAGE = "language",
  DEFAULT_STEP_SIZE = "stepSize",

  // 与 ROS 或导航能力相关的设置。
  ROS_PACKAGE_PATH = "ros.ros_package_path",
  ENABLE_NEW_TOPNAV = "enableNewTopNav",

  // 隐私与遥测控制。
  TELEMETRY_ENABLED = "telemetry.telemetryEnabled",
  CRASH_REPORTING_ENABLED = "telemetry.crashReportingEnabled",

  // 实验性或调试能力开关。
  SHOW_DEBUG_PANELS = "showDebugPanels",

  // 设置面板显示选项。
  SHOW_SCHEMA_TYPE_NAME = "settings.showSchemaTypeName",

  // 杂项 UI/启动行为设置。
  HIDE_SIGN_IN_PROMPT = "hideSignInPrompt",
  LAUNCH_PREFERENCE = "launchPreference",
  SHOW_OPEN_DIALOG_ON_STARTUP = "ui.open-dialog-startup",
  ENABLE_UNIFIED_NAVIGATION = "ui.new-app-menu",

  // 仅开发调试时使用的开关。
  ENABLE_LAYOUT_DEBUGGING = "enableLayoutDebugging",
  ENABLE_MEMORY_USE_INDICATOR = "dev.memory-use-indicator",
}
