// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件位于主进程侧，负责窗口、生命周期、系统事件或平台级协调逻辑。

import { AppSetting } from "@lichtblick/suite-base/src/AppSetting";

import { getAppSetting } from "./settings";

export function getTelemetrySettings(): {
  crashReportingEnabled: boolean;
  telemetryEnabled: boolean;
} {
  const crashReportingEnabled = getAppSetting<boolean>(AppSetting.CRASH_REPORTING_ENABLED) ?? true;
  const telemetryEnabled = getAppSetting<boolean>(AppSetting.TELEMETRY_ENABLED) ?? true;

  return { crashReportingEnabled, telemetryEnabled };
}
