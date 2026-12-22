// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件定义或承载当前能力域的共享上下文契约，供上游 Provider 和下游消费者协作。

import { createContext, useContext } from "react";

/** UserType 类型 */
export type UserType =
  | "unauthenticated"
  | "authenticated-free"
  | "authenticated-team"
  | "authenticated-enterprise";

/** CurrentUser 类型 */
export interface CurrentUser {
  currentUserType: UserType;
  signIn?: () => void;
  signOut?: () => Promise<void>;
}

const BaseUserContext = createContext<CurrentUser>({
  currentUserType: "unauthenticated",
});
BaseUserContext.displayName = "BaseUserContext";

/** React Hook，当前 User */
export function useCurrentUser(): CurrentUser {
  return useContext(BaseUserContext);
}

/** 默认导出 BaseUserContext */
export default BaseUserContext;
