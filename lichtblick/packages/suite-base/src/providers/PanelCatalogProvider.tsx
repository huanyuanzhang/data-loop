// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件负责装配当前能力域的状态与动作，并把它们注入到下游 React 组件树。

import { PropsWithChildren, useMemo } from "react";
import { useTranslation } from "react-i18next";

import Panel from "@lichtblick/suite-base/components/Panel";
import { PanelExtensionAdapter } from "@lichtblick/suite-base/components/PanelExtensionAdapter";
import { useExtensionCatalog } from "@lichtblick/suite-base/context/ExtensionCatalogContext";
import PanelCatalogContext, {
  PanelCatalog,
  PanelInfo,
} from "@lichtblick/suite-base/context/PanelCatalogContext";
import * as panels from "@lichtblick/suite-base/panels";
import { SaveConfig } from "@lichtblick/suite-base/types/panels";
import isDesktopApp from "@lichtblick/suite-base/util/isDesktopApp";
import isHttpsApp from "@lichtblick/suite-base/util/isHttpsApp";

type PanelProps = {
  config: unknown;
  saveConfig: SaveConfig<unknown>;
};

/** 默认导出 - PanelCatalogProvider 函数 */
export default function PanelCatalogProvider(props: PropsWithChildren): React.ReactElement {
  const { t } = useTranslation("panels");

  const extensionPanels = useExtensionCatalog((state) => state.installedPanels);

  const wrappedExtensionPanels = useMemo<PanelInfo[]>(() => {
    return Object.values(extensionPanels ?? {}).map((panel) => {
      const panelType = `${panel.extensionName}.${panel.registration.name}`;
      const PanelWrapper = (panelProps: PanelProps) => {
        return (
          <>
            <PanelExtensionAdapter
              config={panelProps.config}
              saveConfig={panelProps.saveConfig}
              initPanel={panel.registration.initPanel}
            />
          </>
        );
      };
      PanelWrapper.panelType = panelType;
      PanelWrapper.defaultConfig = {};
      return {
        category: "misc",
        title: panel.registration.name,
        type: panelType,
        module: async () => ({ default: Panel(PanelWrapper) }),
        extensionNamespace: panel.extensionNamespace,
      };
    });
  }, [extensionPanels]);

  // Re-call function when language changes to ensure that panel's information is successfully translated
  const allPanelsInfo = useMemo(() => {
    const builtin = panels
      .getBuiltin(t)
      .filter(
        (panel) =>
          (panel.desktopOnly !== true || isDesktopApp()) &&
          (panel.hideOnHttps !== true || !isHttpsApp()),
      );
    return {
      builtin,
    };
  }, [t]);

  const allPanels = useMemo(() => {
    return [...allPanelsInfo.builtin, ...wrappedExtensionPanels];
  }, [wrappedExtensionPanels, allPanelsInfo]);

  const visiblePanels = useMemo(() => {
    const panelList = allPanelsInfo.builtin.filter((panel) => panel.hideFromPanelList !== true);
    panelList.push(...wrappedExtensionPanels);
    return panelList;
  }, [wrappedExtensionPanels, allPanelsInfo]);

  const panelsByType = useMemo(() => {
    const byType = new Map<string, PanelInfo>();

    for (const panel of allPanels) {
      const type = panel.type;
      byType.set(type, panel);
    }
    return byType;
  }, [allPanels]);

  const provider = useMemo<PanelCatalog>(() => {
    return {
      getPanels() {
        return visiblePanels;
      },
      getPanelByType(type: string) {
        return panelsByType.get(type);
      },
    };
  }, [panelsByType, visiblePanels]);

  return (
    <PanelCatalogContext.Provider value={provider}>{props.children}</PanelCatalogContext.Provider>
  );
}
