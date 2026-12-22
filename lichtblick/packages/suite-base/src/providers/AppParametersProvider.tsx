// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { PropsWithChildren, useMemo } from "react";

import {
  AppParameters,
  AppParametersContext,
  AppParametersInput,
} from "@lichtblick/suite-base/context/AppParametersContext";

type Props = PropsWithChildren<{
  appParameters?: AppParametersInput;
}>;

/**
 * 将宿主注入的启动参数整理成应用内部统一的 context。
 */
export default function AppParametersProvider({
  children,
  appParameters = {},
}: Props): React.JSX.Element {
  // 这里不做额外转换，只是稳定引用，避免下游 context consumer 无谓重渲染。
  const parameters: AppParameters = useMemo(() => appParameters, [appParameters]);
  return (
    <AppParametersContext.Provider value={parameters}>{children}</AppParametersContext.Provider>
  );
}
