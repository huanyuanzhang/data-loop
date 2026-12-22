// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件定义或承载当前能力域的共享上下文契约，供上游 Provider 和下游消费者协作。

import { createContext, useContext } from "react";

import { LayoutID } from "@lichtblick/suite-base/context/CurrentLayoutContext";

/** UserProfile 类型 */
export type UserProfile = {
  /** id of layout user is currently working with. */
  currentLayoutId?: LayoutID;

  /** Timestamp of first time user loaded app. */
  firstSeenTime?: string;

  /**
   * True if at time we assigned firstSeenTime it appeared to be the
   * user's first load of app.
   */
  firstSeenTimeIsFirstLoad?: boolean;

  /**
   * 用户上次"接受"的默认布局版本号（对应 bundled autodrive-layouts.json 的 version 字段）。
   * 启动时若 bundled 版本大于该值则弹出升级提示；首次登录未赋值视为已接受当前版本。
   */
  acceptedDefaultLayoutVersion?: number;

  /** Onboarding flow status */
  onboarding?: {
    /** List of panel types for which settings tooltip has been shown */
    settingsTooltipShownForPanelTypes?: string[];
  };
};

/** UserProfileStorage 类型 */
export type UserProfileStorage = {
  getUserProfile: () => Promise<UserProfile>;
  setUserProfile: (data: UserProfile | ((profile: UserProfile) => UserProfile)) => Promise<void>;
};

/** UserProfileStorageContext React 上下文 */
export const UserProfileStorageContext = createContext<UserProfileStorage | undefined>(undefined);
UserProfileStorageContext.displayName = "UserProfileStorageContext";
/** React Hook，User Profile Storage */
export function useUserProfileStorage(): UserProfileStorage {
  const storage = useContext(UserProfileStorageContext);
  if (storage == undefined) {
    throw new Error("A UserProfileStorage provider is required to useUserProfileStorage");
  }

  return storage;
}
