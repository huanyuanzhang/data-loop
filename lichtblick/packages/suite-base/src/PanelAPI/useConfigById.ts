// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件提供面板侧消费消息、配置或布局状态的接口封装，降低面板直接耦合底层上下文的成本。

import * as _ from "lodash-es";
import { useCallback, useMemo } from "react";
import { DeepPartial } from "ts-essentials";

import { Topic } from "@lichtblick/suite";
import { useMessagePipeline } from "@lichtblick/suite-base/components/MessagePipeline";
import { ExtensionSettings } from "@lichtblick/suite-base/components/PanelSettings/types";
import {
  LayoutState,
  useCurrentLayoutActions,
  useCurrentLayoutSelector,
} from "@lichtblick/suite-base/context/CurrentLayoutContext";
import {
  getExtensionPanelSettings,
  useExtensionCatalog,
} from "@lichtblick/suite-base/context/ExtensionCatalogContext";
import { SaveConfig } from "@lichtblick/suite-base/types/panels";
import { maybeCast } from "@lichtblick/suite-base/util/maybeCast";

import { getPanelTypeFromId } from "../util/layout";

/**
 * Like `useConfig`, but for specific panel id. This generally shouldn't be used by panels
 * directly, but is for use in internal code that's running outside of regular context providers.
 */
export default function useConfigById<Config extends Record<string, unknown>>(
  panelId: string | undefined,
): [Config | undefined, SaveConfig<Config>, ExtensionSettings] {
  const { getCurrentLayoutState, savePanelConfigs } = useCurrentLayoutActions();
  const extensionSettings = useExtensionCatalog(getExtensionPanelSettings);
  const sortedTopics = useMessagePipeline((state) => state.sortedTopics);
  const customSettingsByTopic: Topic[] = useMemo(() => {
    if (!panelId) {
      return {};
    }

    const panelType = getPanelTypeFromId(panelId);

    return _.merge(
      {},
      ...sortedTopics.map(({ name: topic, schemaName }) => {
        if (schemaName == undefined) {
          return {};
        }
        const defaultConfig = extensionSettings[panelType]?.[schemaName]?.defaultConfig;
        if (defaultConfig == undefined) {
          return {};
        }
        return { [topic]: defaultConfig };
      }),
    );
  }, [sortedTopics, extensionSettings, panelId]);

  const configSelector = useCallback(
    (state: DeepPartial<LayoutState>) => {
      if (panelId == undefined) {
        return undefined;
      }

      const stateConfig = maybeCast<Config>(state.selectedLayout?.data?.configById?.[panelId]);
      const customSettings = _.merge({}, customSettingsByTopic, stateConfig?.topics);

      // Avoid returning new object if nothing has changed
      const hasCustomSettingsChanged =
        Object.keys(customSettings).length !== 0 && !_.isEqual(customSettings, stateConfig?.topics);

      // If custom settings haven't changed, return existing stateConfig
      if (!hasCustomSettingsChanged) {
        return stateConfig;
      }

      // Only return new object if there's change
      return maybeCast<Config>({ ...stateConfig, topics: customSettings });
    },
    [panelId, customSettingsByTopic],
  );

  const config = useCurrentLayoutSelector(configSelector);

  const saveConfig: SaveConfig<Config> = useCallback(
    (newConfig) => {
      if (panelId == undefined) {
        return;
      }

      if (typeof newConfig === "function") {
        // We use getter here 而不是referring directly to config object
        // 以便this callback is stable across config changes.
        const currentConfig = getCurrentLayoutState().selectedLayout?.data?.configById[panelId] as
          | undefined
          | Config;
        if (currentConfig) {
          savePanelConfigs({
            configs: [{ id: panelId, config: newConfig(currentConfig) }],
          });
        }
      } else {
        savePanelConfigs({
          configs: [{ id: panelId, config: newConfig }],
        });
      }
    },
    [getCurrentLayoutState, panelId, savePanelConfigs],
  );

  return [config, saveConfig, extensionSettings];
}
