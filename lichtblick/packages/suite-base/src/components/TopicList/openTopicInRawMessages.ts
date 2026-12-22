// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { getLeaves } from "react-mosaic-component";

import { quoteTopicNameIfNeeded } from "@lichtblick/message-path";
import type { CurrentLayoutActions } from "@lichtblick/suite-base/context/CurrentLayoutContext";
import type { LayoutData } from "@lichtblick/suite-base/context/CurrentLayoutContext/actions";
import type { PanelConfig } from "@lichtblick/suite-base/types/panels";
import {
  getPanelIdForType,
  getPanelTypeFromId,
  inlineTabPanelLayouts,
} from "@lichtblick/suite-base/util/layout";

const RAW_MESSAGE_PANEL_TYPES = ["RawMessages", "RawMessagesVirtual"] as const;

type OpenTopicInRawMessagesParams = {
  topicName: string;
  configById: Readonly<Record<string, PanelConfig>> | undefined;
  layout: LayoutData["layout"];
  addPanel: CurrentLayoutActions["addPanel"];
  savePanelConfigs: CurrentLayoutActions["savePanelConfigs"];
};

/** Open a topic in a visible raw message panel. */
export function openTopicInRawMessages({
  topicName,
  configById,
  layout,
  addPanel,
  savePanelConfigs,
}: OpenTopicInRawMessagesParams): void {
  const topicPath = quoteTopicNameIfNeeded(topicName);
  const visiblePanelIds =
    layout == undefined
      ? []
      : getLeaves(inlineTabPanelLayouts(layout, configById ?? {}, []));
  const existingPanelId = RAW_MESSAGE_PANEL_TYPES.map((panelType) =>
    visiblePanelIds.find((panelId) => getPanelTypeFromId(panelId) === panelType),
  ).find((panelId) => panelId != undefined);

  if (existingPanelId) {
    savePanelConfigs({
      configs: [
        {
          id: existingPanelId,
          config: { topicPath, expansion: "none" },
        },
      ],
    });
    return;
  }

  addPanel({
    id: getPanelIdForType("RawMessages"),
    config: { topicPath, expansion: "none" },
  });
}
