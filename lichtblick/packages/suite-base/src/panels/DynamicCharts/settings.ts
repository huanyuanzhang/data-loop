// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { produce } from "immer";
import { useCallback, useEffect } from "react";

import { SettingsTreeAction, SettingsTreeNodes } from "@lichtblick/suite";
import { usePanelSettingsTreeUpdate } from "@lichtblick/suite-base/providers/PanelStateContextProvider";
import { SaveConfig } from "@lichtblick/suite-base/types/panels";

import { DynamicChartsConfig } from "./types";

function buildSettingsTree(
  config: DynamicChartsConfig,
  pathParseError?: string,
): SettingsTreeNodes {
  return {
    general: {
      label: "General",
      fields: {
        topicPath: {
          label: "Message path",
          input: "messagepath",
          value: config.topicPath,
          error: pathParseError,
        },
        chartHeight: {
          label: "Chart height",
          input: "number",
          value: config.chartHeight,
        },
        maxChartsPerRow: {
          label: "Fullscreen charts per row",
          input: "number",
          value: config.maxChartsPerRow,
        },
        showPolygons: {
          label: "Show polygons",
          input: "boolean",
          value: config.showPolygons,
        },
      },
    },
  };
}

export function useDynamicChartsSettings(
  config: DynamicChartsConfig,
  saveConfig: SaveConfig<DynamicChartsConfig>,
  pathParseError?: string,
): void {
  const updatePanelSettingsTree = usePanelSettingsTreeUpdate();

  const actionHandler = useCallback(
    (action: SettingsTreeAction) => {
      if (action.action !== "update") {
        return;
      }

      saveConfig(
        produce<DynamicChartsConfig>((draft) => {
          const key = action.payload.path[1];
          if (!key) {
            return;
          }
          if (key === "chartHeight") {
            draft.chartHeight = Math.max(300, Number(action.payload.value) || 300);
            return;
          }
          if (key === "maxChartsPerRow") {
            draft.maxChartsPerRow = Math.max(1, Number(action.payload.value) || 1);
            return;
          }
          if (key === "showPolygons") {
            draft.showPolygons = Boolean(action.payload.value);
            return;
          }
          if (key === "topicPath") {
            draft.topicPath = String(action.payload.value ?? "");
          }
        }),
      );
    },
    [saveConfig],
  );

  useEffect(() => {
    updatePanelSettingsTree({
      actionHandler,
      nodes: buildSettingsTree(config, pathParseError),
    });
  }, [actionHandler, config, pathParseError, updatePanelSettingsTree]);
}
