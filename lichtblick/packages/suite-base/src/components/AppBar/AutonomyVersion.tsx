// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { Tooltip } from "@mui/material";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { makeStyles } from "tss-react/mui";

import { useMessagePipeline } from "@lichtblick/suite-base/components/MessagePipeline";
import {
  getBoardMode,
  resolveBoardTopic,
  subscribeBoardMode,
} from "@lichtblick/suite-base/panels/ThreeDeeRender/boardTopics";
import { customTypography } from "@lichtblick/theme";

const APP_VERSION_TOPIC = "/app_version";
const APP_VERSION_SUBSCRIBER_ID = "app-bar-autonomy-version";

const useStyles = makeStyles()((theme) => ({
  root: {
    marginRight: theme.spacing(1),
    fontFamily: customTypography.fontMonospace,
    fontSize: theme.typography.caption.fontSize,
    lineHeight: 1.5,
    whiteSpace: "nowrap",
  },
  label: {
    color: "rgba(255, 255, 255, 0.72)",
  },
  value: {
    color: "#4ff609",
    fontSize: "0.875rem",
    fontWeight: 900,
    lineHeight: 1.25,
  },
  missing: {
    color: "rgba(255, 255, 255, 0.5)",
    fontWeight: 400,
  },
}));

function parseAutonomyVersion(message: unknown): string | undefined {
  if (typeof message !== "object" || message == undefined) {
    return undefined;
  }
  const data = (message as { data?: unknown }).data;
  if (typeof data !== "string") {
    return undefined;
  }
  const normalized = data.trim();
  const separatorIndex = normalized.indexOf("_");
  const version = (separatorIndex >= 0 ? normalized.slice(0, separatorIndex) : normalized).trim();
  return version.length > 0 ? version : undefined;
}

export function AutonomyVersion(): React.JSX.Element {
  const { classes } = useStyles();
  const { t } = useTranslation("appBar");
  const [version, setVersion] = useState<string>();
  const boardMode = useSyncExternalStore(subscribeBoardMode, getBoardMode, getBoardMode);
  const appVersionTopic = resolveBoardTopic(APP_VERSION_TOPIC, boardMode) ?? APP_VERSION_TOPIC;
  const playerId = useMessagePipeline(useCallback(({ playerState }) => playerState.playerId, []));
  const topicAvailable = useMessagePipeline(
    useCallback(
      ({ sortedTopics }) => sortedTopics.some((topic) => topic.name === appVersionTopic),
      [appVersionTopic],
    ),
  );
  const setSubscriptions = useMessagePipeline(
    useCallback(({ setSubscriptions: setPipelineSubscriptions }) => setPipelineSubscriptions, []),
  );
  const messages = useMessagePipeline(
    useCallback(
      ({ messageEventsBySubscriberId }) =>
        messageEventsBySubscriberId.get(APP_VERSION_SUBSCRIBER_ID),
      [],
    ),
  );

  useEffect(() => {
    setVersion(undefined);
  }, [appVersionTopic, playerId]);

  useEffect(() => {
    setSubscriptions(
      APP_VERSION_SUBSCRIBER_ID,
      topicAvailable
        ? [
            {
              topic: appVersionTopic,
              fields: ["data"],
              preloadType: "partial",
              samplingRequest: { mode: "latest-per-render-tick" },
            },
          ]
        : [],
    );
    return () => {
      setSubscriptions(APP_VERSION_SUBSCRIBER_ID, []);
    };
  }, [appVersionTopic, setSubscriptions, topicAvailable]);

  useEffect(() => {
    if (!messages) {
      return;
    }
    for (let index = messages.length - 1; index >= 0; index--) {
      const nextVersion = parseAutonomyVersion(messages[index]?.message);
      if (nextVersion != undefined) {
        setVersion(nextVersion);
        return;
      }
    }
  }, [messages]);

  return (
    <Tooltip title={`${APP_VERSION_TOPIC}: ${version ?? t("unknown")}`} placement="bottom">
      <span className={classes.root} data-testid="autonomy-version">
        <span className={classes.label}>{t("autonomyVersion")}: </span>
        <span className={version == undefined ? classes.missing : classes.value}>
          {version ?? "--"}
        </span>
      </span>
    </Tooltip>
  );
}
