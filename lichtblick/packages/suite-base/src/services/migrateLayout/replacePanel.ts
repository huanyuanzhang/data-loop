// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件承载不适合放进组件的服务层逻辑，负责当前能力域的副作用、适配或同步行为。

import { MosaicNode } from "react-mosaic-component";

import { LayoutData } from "@lichtblick/suite-base/context/CurrentLayoutContext/actions";
import { isTabPanel, isTabPanelConfig } from "@lichtblick/suite-base/util/layout";

function replacePanelInLayout(
  layout: MosaicNode<string>,
  oldId: string,
  newId: string,
): MosaicNode<string> {
  if (typeof layout === "string") {
    return layout === oldId ? newId : layout;
  } else {
    return {
      ...layout,
      first: replacePanelInLayout(layout.first, oldId, newId),
      second: replacePanelInLayout(layout.second, oldId, newId),
    };
  }
}

/** replace Panel */
export function replacePanel(
  panelsState: LayoutData,
  oldId: string,
  newId: string,
  newConfig: Record<string, unknown>,
): LayoutData {
  const newPanelsState = {
    ...panelsState,
    configById: { ...panelsState.configById, [newId]: newConfig },
  };
  delete newPanelsState.configById[oldId];
  if (newPanelsState.layout != undefined) {
    newPanelsState.layout = replacePanelInLayout(newPanelsState.layout, oldId, newId);
    const tabPanelIds = Object.keys(newPanelsState.configById).filter(isTabPanel);
    for (const tabId of tabPanelIds) {
      const tabConfig = newPanelsState.configById[tabId];
      if (isTabPanelConfig(tabConfig)) {
        newPanelsState.configById[tabId] = {
          ...tabConfig,
          tabs: tabConfig.tabs.map((tab) => ({
            ...tab,
            layout:
              tab.layout != undefined ? replacePanelInLayout(tab.layout, oldId, newId) : undefined,
          })),
        };
      }
    }
  }
  return newPanelsState;
}
