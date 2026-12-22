// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { useMemo } from "react";

import { useCrash } from "@lichtblick/hooks";
import { PanelExtensionContext } from "@lichtblick/suite";
import { CaptureErrorBoundary } from "@lichtblick/suite-base/components/CaptureErrorBoundary";
import Panel from "@lichtblick/suite-base/components/Panel";
import { PanelExtensionAdapter } from "@lichtblick/suite-base/components/PanelExtensionAdapter";
import { createSyncRoot } from "@lichtblick/suite-base/panels/createSyncRoot";
import { SaveConfig } from "@lichtblick/suite-base/types/panels";

import { DirectH265Video } from "./DirectH265Video";
import { DirectH265VideoConfig } from "./types";

function DirectH265VideoPanelAdapter({
  config,
  saveConfig,
}: {
  config: DirectH265VideoConfig;
  saveConfig: SaveConfig<DirectH265VideoConfig>;
}) {
  const crash = useCrash();
  const initPanel = useMemo(
    () => (context: PanelExtensionContext) =>
      createSyncRoot(
        <CaptureErrorBoundary onError={crash}>
          <DirectH265Video context={context} />
        </CaptureErrorBoundary>,
        context.panelElement,
      ),
    [crash],
  );
  return (
    <PanelExtensionAdapter
      config={config}
      saveConfig={saveConfig}
      initPanel={initPanel}
      highestSupportedConfigVersion={1}
    />
  );
}

export default Panel(
  Object.assign(DirectH265VideoPanelAdapter, {
    panelType: "DirectH265Video",
    defaultConfig: { topic: "" },
  }),
);
