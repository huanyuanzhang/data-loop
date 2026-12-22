// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { produce } from "immer";
import { useCallback, useEffect } from "react";

import { SettingsTreeAction, SettingsTreeNodes } from "@lichtblick/suite";
import { usePanelSettingsTreeUpdate } from "@lichtblick/suite-base/providers/PanelStateContextProvider";
import { SaveConfig } from "@lichtblick/suite-base/types/panels";

import { SensorFrequencyConfig } from "./types";

function buildSettingsTree(config: SensorFrequencyConfig): SettingsTreeNodes {
  return {
    general: {
      label: "General",
      fields: {
        windowSec: {
          label: "Frequency window (seconds)",
          input: "number",
          min: 1,
          max: 30,
          step: 1,
          value: config.windowSec,
        },
        maxSamples: {
          label: "Maximum samples per topic",
          input: "number",
          min: 30,
          max: 1000,
          step: 10,
          value: config.maxSamples,
        },
      },
    },
  };
}

export function useSensorFrequencySettings(
  config: SensorFrequencyConfig,
  saveConfig: SaveConfig<SensorFrequencyConfig>,
): void {
  const updatePanelSettingsTree = usePanelSettingsTreeUpdate();
  const actionHandler = useCallback(
    (action: SettingsTreeAction) => {
      if (action.action !== "update") {
        return;
      }

      saveConfig(
        produce<SensorFrequencyConfig>((draft) => {
          const key = action.payload.path[1];
          if (key === "windowSec") {
            const value = Number(action.payload.value);
            draft.windowSec = Math.min(
              30,
              Math.max(1, Number.isFinite(value) && value > 0 ? value : 5),
            );
          } else if (key === "maxSamples") {
            const value = Number(action.payload.value);
            draft.maxSamples = Math.min(
              1000,
              Math.max(30, Number.isFinite(value) && value > 0 ? value : 240),
            );
          }
        }),
      );
    },
    [saveConfig],
  );

  useEffect(() => {
    updatePanelSettingsTree({
      actionHandler,
      nodes: buildSettingsTree(config),
    });
  }, [actionHandler, config, updatePanelSettingsTree]);
}
