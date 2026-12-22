// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import GlobalCss from "@lichtblick/suite-base/components/GlobalCss";
import {
  ISharedRootContext,
  SharedRootContext,
} from "@lichtblick/suite-base/context/SharedRootContext";
import AppParametersProvider from "@lichtblick/suite-base/providers/AppParametersProvider";

import { ColorSchemeThemeProvider } from "./components/ColorSchemeThemeProvider";
import CssBaseline from "./components/CssBaseline";
import ErrorBoundary from "./components/ErrorBoundary";
import AppConfigurationContext from "./context/AppConfigurationContext";

// SharedRoot 负责放置跨平台共享的最外层环境信息。
// 它不直接装配 Workspace 运行时，而是先把配置、主题、错误边界和宿主注入的上下文统一收口，
// 让 Web/Desktop 等不同入口可以在更薄的一层上复用同一套应用根环境。
/** SharedRoot React 组件 */
export function SharedRoot(
  props: ISharedRootContext & { children: React.JSX.Element },
): React.JSX.Element {
  const {
    appBarLeftInset,
    appConfiguration,
    onAppBarDoubleClick,
    AppBarComponent,
    children,
    customWindowControlProps,
    dataSources,
    deepLinks,
    enableGlobalCss = false,
    enableLaunchPreferenceScreen,
    extensionLoaders,
    extraProviders,
  } = props;

  return (
    <AppConfigurationContext.Provider value={appConfiguration}>
      <AppParametersProvider>
        <ColorSchemeThemeProvider>
          {enableGlobalCss && <GlobalCss />}
          <CssBaseline>
            <ErrorBoundary>
              {/* 这里集中承载宿主传入的环境输入，后续由 StudioApp 消费并装配真正的运行时 Provider。 */}
              <SharedRootContext.Provider
                value={{
                  appBarLeftInset,
                  AppBarComponent,
                  appConfiguration,
                  customWindowControlProps,
                  dataSources,
                  deepLinks,
                  enableLaunchPreferenceScreen,
                  extensionLoaders,
                  extraProviders,
                  onAppBarDoubleClick,
                }}
              >
                {children}
              </SharedRootContext.Provider>
            </ErrorBoundary>
          </CssBaseline>
        </ColorSchemeThemeProvider>
      </AppParametersProvider>
    </AppConfigurationContext.Provider>
  );
}
