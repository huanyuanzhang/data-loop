// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Grid,
  Typography,
} from "@mui/material";
import { ReactElement, useState } from "react";
import { makeStyles } from "tss-react/mui";

import { useSessionStorageValue } from "@lichtblick/hooks";
import { AppSetting } from "@lichtblick/suite-base/AppSetting";
import Stack from "@lichtblick/suite-base/components/Stack";
import { useAppConfigurationValue } from "@lichtblick/suite-base/hooks";
import { LaunchPreferenceValue } from "@lichtblick/suite-base/types/LaunchPreferenceValue";

const useStyles = makeStyles()((theme) => ({
  button: {
    textAlign: "left",
    justifyContent: "flex-start",
    padding: theme.spacing(2),
    gap: theme.spacing(1.5),
    borderColor: theme.palette.divider,
    height: "100%",
  },
  paper: {
    maxWidth: 480,
  },
  dialogTitle: {
    textAlign: "center",
    fontSize: theme.typography.h2.fontSize,
    paddingBlock: theme.spacing(3),
  },
}));

/** LaunchPreferenceScreen React 组件 */
export function LaunchPreferenceScreen(): ReactElement {
  const { classes } = useStyles();
  const [globalPreference, setGlobalPreference] = useAppConfigurationValue<string | undefined>(
    AppSetting.LAUNCH_PREFERENCE,
  );
  const [, setSessionPreference] = useSessionStorageValue(AppSetting.LAUNCH_PREFERENCE);
  const [rememberPreference, setRememberPreference] = useState(globalPreference != undefined);

  // 先写入会话偏好，再决定是否把选择记到全局配置里
  async function launchInWeb() {
    // 总是写 session，确保后续能覆盖 URL 参数
    setSessionPreference(LaunchPreferenceValue.WEB);
    await setGlobalPreference(rememberPreference ? LaunchPreferenceValue.WEB : undefined);
  }

  async function launchInDesktop() {
    // 总是写 session，确保后续能覆盖 URL 参数
    setSessionPreference(LaunchPreferenceValue.DESKTOP);
    await setGlobalPreference(rememberPreference ? LaunchPreferenceValue.DESKTOP : undefined);
  }

  function toggleRememberPreference() {
    // 仅控制是否把偏好持久化到全局配置
    setRememberPreference(!rememberPreference);
  }

  const actions = [
    {
      key: LaunchPreferenceValue.WEB,
      primary: "Web",
      secondary: "Requires Chrome v76+",
      onClick: () => void launchInWeb(),
    },
    {
      key: LaunchPreferenceValue.DESKTOP,
      primary: "Desktop App",
      secondary: "For Linux, Windows, and macOS",
      onClick: () => void launchInDesktop(),
    },
  ];

  return (
    <Dialog open classes={{ paper: classes.paper }}>
      <DialogTitle className={classes.dialogTitle}>Launch Lichtblick</DialogTitle>
      <DialogContent>
        <Grid container spacing={1}>
          {actions.map((action) => (
            <Grid key={action.key} size={{ xs: 12, sm: 6 }}>
              <Button
                className={classes.button}
                fullWidth
                color="inherit"
                variant="outlined"
                onClick={action.onClick}
              >
                <Stack flex="auto" zeroMinWidth>
                  <Typography variant="subtitle1" color="text.primary">
                    {action.primary}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    {action.secondary}
                  </Typography>
                </Stack>
              </Button>
            </Grid>
          ))}
          <Grid size={{ xs: 12 }}>
            <FormControlLabel
              label="Remember my preference"
              control={
                <Checkbox
                  color="primary"
                  checked={rememberPreference}
                  onChange={toggleRememberPreference}
                />
              }
            />
          </Grid>
        </Grid>
      </DialogContent>
    </Dialog>
  );
}
