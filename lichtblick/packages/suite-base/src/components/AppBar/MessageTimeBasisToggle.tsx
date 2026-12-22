// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { Switch, Tooltip, Typography } from "@mui/material";
import { useTranslation } from "react-i18next";
import { makeStyles } from "tss-react/mui";

import { AppSetting } from "@lichtblick/suite-base/AppSetting";
import Stack from "@lichtblick/suite-base/components/Stack";
import { useAppConfigurationValue } from "@lichtblick/suite-base/hooks/useAppConfigurationValue";
import type { MessageTimeBasis } from "@lichtblick/suite-base/util/timePolicy";

const useStyles = makeStyles()((theme) => ({
  root: {
    display: "inline-flex",
    alignItems: "center",
    flexShrink: 0,
    marginRight: theme.spacing(1),
    color: "rgba(255, 255, 255, 0.78)",
    whiteSpace: "nowrap",
  },
  label: {
    width: "5em",
    fontSize: theme.typography.caption.fontSize,
    textAlign: "right",
  },
  switch: {
    marginLeft: theme.spacing(0.25),
    "& .MuiSwitch-switchBase": {
      color: "rgba(255, 255, 255, 0.62)",
    },
    "& .MuiSwitch-switchBase.Mui-checked": {
      color: theme.palette.success.light,
    },
    "& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track": {
      backgroundColor: theme.palette.success.light,
    },
    "& .MuiSwitch-track": {
      backgroundColor: "rgba(255, 255, 255, 0.42)",
    },
  },
  tooltip: {
    maxWidth: 380,
  },
}));

export function MessageTimeBasisToggle(): React.JSX.Element {
  const { classes } = useStyles();
  const { t } = useTranslation("appBar");
  const [storedBasis, setStoredBasis] = useAppConfigurationValue<string>(
    AppSetting.MESSAGE_TIME_BASIS,
  );
  const basis: MessageTimeBasis = storedBasis === "receive" ? "receive" : "business";
  const useReceiveTime = basis === "receive";

  return (
    <Tooltip
      arrow
      placement="bottom"
      classes={{ tooltip: classes.tooltip }}
      title={
        <Stack gap={0.75}>
          <Typography variant="subtitle2">{t("messageTimeBasisTooltipTitle")}</Typography>
          <Typography variant="body2">{t("messageTimeBasisTooltipAudience")}</Typography>
          <Typography variant="body2">{t("messageTimeBasisTooltipEffect")}</Typography>
          <Typography variant="caption">{t("messageTimeBasisTooltipReconnect")}</Typography>
        </Stack>
      }
    >
      <span className={classes.root} data-testid="message-time-basis-control">
        <span className={classes.label}>
          {t(useReceiveTime ? "messageTimeBasisReceive" : "messageTimeBasisBusiness")}
        </span>
        <Switch
          className={classes.switch}
          size="small"
          checked={useReceiveTime}
          slotProps={{ input: { "aria-label": t("messageTimeBasisAriaLabel") } }}
          onChange={(_, checked) => {
            void setStoredBasis(checked ? "receive" : "business");
          }}
        />
      </span>
    </Tooltip>
  );
}
