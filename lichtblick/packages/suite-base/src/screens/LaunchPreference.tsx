// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { PropsWithChildren } from "react";

import { useSessionStorageValue } from "@lichtblick/hooks";
import { LaunchPreferenceValue } from "@lichtblick/suite-base/types/LaunchPreferenceValue";

import { LaunchPreferenceScreen } from "./LaunchPreferenceScreen";
import { LaunchingInDesktopScreen } from "./LaunchingInDesktopScreen";
import { AppSetting } from "../AppSetting";
import { useAppConfigurationValue } from "../hooks";

/** LaunchPreference React 组件 */
export function LaunchPreference(props: PropsWithChildren): React.JSX.Element {
  const [globalLaunchPreference] = useAppConfigurationValue<string>(AppSetting.LAUNCH_PREFERENCE);
  const [sessionLaunchPreference] = useSessionStorageValue(AppSetting.LAUNCH_PREFERENCE);

  const url = new URL(window.location.href);

  // 会话偏好优先于 URL 和全局偏好，这样按钮点击后可以立刻覆盖 URL 参数
  let activePreference =
    sessionLaunchPreference ?? url.searchParams.get("openIn") ?? globalLaunchPreference;
  switch (activePreference) {
    case LaunchPreferenceValue.WEB:
    case LaunchPreferenceValue.DESKTOP:
    case LaunchPreferenceValue.ASK:
      break;
    case undefined:
    default:
      activePreference = LaunchPreferenceValue.WEB;
  }

  const hasParams = Array.from(url.searchParams.entries()).length > 0;
  // 仅在有会话参数时才展示选择页，否则直接渲染主应用
  if (activePreference === LaunchPreferenceValue.ASK && hasParams) {
    return <LaunchPreferenceScreen />;
  } else if (activePreference === LaunchPreferenceValue.DESKTOP && hasParams) {
    return <LaunchingInDesktopScreen />;
  } else {
    return <>{props.children}</>;
  }
}
