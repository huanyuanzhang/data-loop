// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import EmptyState from "@lichtblick/suite-base/components/EmptyState";
import withPanel from "@lichtblick/suite-base/components/Panel";
import PanelToolbar from "@lichtblick/suite-base/components/PanelToolbar";
import Stack from "@lichtblick/suite-base/components/Stack";
import { SaveConfig } from "@lichtblick/suite-base/types/panels";

// Since unknown panel never saves its config, config fields here are used with `overrideConfig`
// to connected Panel 组件 (returned from withPanel).
//
// _type_ config option should be type of missing panel.
type Props = {
  config: { type: string; id: string };
  saveConfig: SaveConfig<unknown>;
};

function UnconnectedUnknownPanel(props: Props) {
  const { config, saveConfig: _saveConfig } = props;

  return (
    <Stack flex="auto" alignItems="center" justifyContent="center" data-testid={config.id}>
      <PanelToolbar isUnknownPanel />
      <EmptyState>Unknown panel type: {config.type}.</EmptyState>
    </Stack>
  );
}
UnconnectedUnknownPanel.panelType = "unknown";
UnconnectedUnknownPanel.defaultConfig = {};

/**
 * An UnknownPanel stands in for missing panels. When panel referenced in layout is not
 * available (maybe extension was un-installed), this panel is shown instead.
 */
export const UnknownPanel = withPanel(UnconnectedUnknownPanel);
