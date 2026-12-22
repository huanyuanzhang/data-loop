// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { ToggleButton, ToggleButtonGroup, Tooltip, Typography } from "@mui/material";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { makeStyles } from "tss-react/mui";

import { AppSetting } from "@lichtblick/suite-base/AppSetting";
import Stack from "@lichtblick/suite-base/components/Stack";
import { useAppConfigurationValue } from "@lichtblick/suite-base/hooks/useAppConfigurationValue";
import {
  normalizeBoardMode,
  setBoardMode,
} from "@lichtblick/suite-base/panels/ThreeDeeRender/boardTopics";

const useStyles = makeStyles()((theme) => ({
  root: { marginRight: theme.spacing(1), flexShrink: 0 },
  button: {
    color: "rgba(255, 255, 255, 0.72)",
    borderColor: "rgba(255, 255, 255, 0.28)",
    padding: theme.spacing(0.15, 0.75),
    fontSize: theme.typography.caption.fontSize,
    "&.Mui-selected": {
      color: theme.palette.common.white,
      backgroundColor: theme.palette.primary.main,
    },
  },
  tooltip: { maxWidth: 360 },
}));

export function BoardModeToggle(): React.JSX.Element {
  const { classes } = useStyles();
  const { t } = useTranslation("appBar");
  const [storedMode, setStoredMode] = useAppConfigurationValue<string>(AppSetting.BOARD_VIEW_MODE);
  const mode = normalizeBoardMode(storedMode);

  useEffect(() => {
    setBoardMode(mode);
  }, [mode]);

  return (
    <Tooltip
      arrow
      placement="bottom"
      classes={{ tooltip: classes.tooltip }}
      title={
        <Stack gap={0.5}>
          <Typography variant="subtitle2">{t("boardModeTooltipTitle")}</Typography>
          <Typography variant="body2">{t("boardModeTooltipEffect")}</Typography>
        </Stack>
      }
    >
      <ToggleButtonGroup
        className={classes.root}
        size="small"
        exclusive
        value={mode}
        aria-label={t("boardModeAriaLabel")}
        onChange={(_, value: unknown) => {
          if (value === "main" || value === "slave") {
            setBoardMode(value);
            void setStoredMode(value);
          }
        }}
      >
        <ToggleButton className={classes.button} value="main">
          {t("boardModeMain")}
        </ToggleButton>
        <ToggleButton className={classes.button} value="slave">
          {t("boardModeSlave")}
        </ToggleButton>
      </ToggleButtonGroup>
    </Tooltip>
  );
}
