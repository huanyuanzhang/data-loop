// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { useMemo } from "react";

import { useCrash } from "@lichtblick/hooks";
import Panel from "@lichtblick/suite-base/components/Panel";
import { PanelExtensionAdapter } from "@lichtblick/suite-base/components/PanelExtensionAdapter";
import { SaveConfig } from "@lichtblick/suite-base/types/panels";

import { initPanel } from "./initPanel";

type Props = {
  config: unknown;
  saveConfig: SaveConfig<unknown>;
};

function BMapPanelAdapter(props: Props) {
  const crash = useCrash();
  const boundInitPanel = useMemo(() => initPanel.bind(undefined, crash), [crash]);

  return (
    <PanelExtensionAdapter
      config={props.config}
      saveConfig={props.saveConfig}
      initPanel={boundInitPanel}
      highestSupportedConfigVersion={1}
    />
  );
}

BMapPanelAdapter.panelType = "BMap";
BMapPanelAdapter.defaultConfig = {};

/** 百度地图面板 */
export default Panel(BMapPanelAdapter);
