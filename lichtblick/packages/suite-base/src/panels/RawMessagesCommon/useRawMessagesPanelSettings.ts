// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { useCallback, useEffect } from "react";

import { SettingsTreeAction } from "@lichtblick/suite";
import { ImmutableSettingsTree } from "@lichtblick/suite-base/context/PanelStateContext";
import { FONT_SIZE_OPTIONS } from "@lichtblick/suite-base/panels/RawMessagesCommon/constants";

/**
 * Hook to manage font size settings in panel settings tree.
 * 提供reusable way to handle font size configuration for Raw 消息 panels.
 *
 * @param fontSize - 当前 font size value (undefined for "auto")
 * @param saveConfig - Function to save font size configuration
 */
type UseRawMessagesPanelSettingsOptions = {
  fontSize: number | undefined;
  saveConfig: (config: { fontSize?: number | undefined }) => void;
  updatePanelSettingsTree?: (newTree: ImmutableSettingsTree) => void;
};

/** React Hook，Raw 消息 Panel 设置 */
export function useRawMessagesPanelSettings({
  fontSize,
  saveConfig,
  updatePanelSettingsTree = () => undefined,
}: UseRawMessagesPanelSettingsOptions): void {
  const actionHandler = useCallback(
    (action: SettingsTreeAction) => {
      if (
        action.action === "update" &&
        action.payload.path[0] === "general" &&
        action.payload.path[1] === "fontSize"
      ) {
        saveConfig({
          fontSize:
            action.payload.value == undefined ? undefined : (action.payload.value as number),
        });
        return;
      }
    },
    [saveConfig],
  );

  useEffect(() => {
    updatePanelSettingsTree({
      actionHandler,
      nodes: {
        general: {
          label: "General",
          fields: {
            fontSize: {
              label: "Font size",
              input: "select",
              options: [
                { label: "auto", value: undefined },
                ...FONT_SIZE_OPTIONS.map((value) => ({
                  label: `${value} px`,
                  value,
                })),
              ],
              value: fontSize,
            },
          },
        },
      },
    });
  }, [actionHandler, fontSize, updatePanelSettingsTree]);
}
