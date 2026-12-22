// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { useStateToURLSynchronization } from "@lichtblick/suite-base/hooks/useStateToURLSynchronization";

// This is in simple sub组件 so it doesn't trigger rerenders of entire expensive
// 组件 like Workspace while it's listening for time values.
/** URLStateSyncAdapter React 组件 */
export function URLStateSyncAdapter(): ReactNull {
  useStateToURLSynchronization();

  return ReactNull;
}
