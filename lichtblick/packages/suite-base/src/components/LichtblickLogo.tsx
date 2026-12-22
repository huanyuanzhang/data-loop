// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import DeepwayIcon from "../assets/logo_dark_simple.png";

/** ∆ React 组件 */
export function LichtblickLogo(): React.JSX.Element {
  return (
    <div style={{ display: "inline-block", width: "24px", height: "24px", lineHeight: "24px" }}>
      <img style={{ width: "100%", height: "100%", objectFit: "contain" }} src={DeepwayIcon} />
    </div>
  );
}
