// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/
//
// This file incorporates work covered by the following copyright and
// permission notice:
//
//   Copyright 2020-2021 Cruise LLC
//
//   This source code is licensed under the Apache License, Version 2.0,
//   found at http://www.apache.org/licenses/LICENSE-2.0
//   You may not use this file except in compliance with the License.

import { useEffect } from "react";
import { makeStyles } from "tss-react/mui";

import { parseMessagePath, MessagePath } from "@lichtblick/message-path";
import { AppSetting } from "@lichtblick/suite-base/AppSetting";
import { useMessagesByTopic } from "@lichtblick/suite-base/PanelAPI";
import EmptyState from "@lichtblick/suite-base/components/EmptyState";
import MessagePathInput from "@lichtblick/suite-base/components/MessagePathSyntax/MessagePathInput";
import { useCachedGetMessagePathDataItems } from "@lichtblick/suite-base/components/MessagePathSyntax/useCachedGetMessagePathDataItems";
import Panel from "@lichtblick/suite-base/components/Panel";
import { usePanelContext } from "@lichtblick/suite-base/components/PanelContext";
import PanelToolbar from "@lichtblick/suite-base/components/PanelToolbar";
import Stack from "@lichtblick/suite-base/components/Stack";
import { useAppConfigurationValue } from "@lichtblick/suite-base/hooks";
import { SaveConfig } from "@lichtblick/suite-base/types/panels";
import { customTypography } from "@lichtblick/theme";

import Table from "./Table";
import { filterSoftwareErrorRows } from "./softwareErrorRows";

type Config = {
  topicPath: string;
  columnOrder?: string[];
  timestampFields?: string[];
  cacheSize?: number;
};
type Props = { config: Config; saveConfig: SaveConfig<Config> };

const useStyles = makeStyles()(() => ({
  toolbar: {
    paddingBlock: 0,
  },
  monospace: {
    fontFamily: customTypography.fontMonospace,
  },
}));

function TablePanel({ config, saveConfig }: Props) {
  const { topicPath, columnOrder, timestampFields, cacheSize } = config;
  const { classes } = useStyles();
  const [timezone] = useAppConfigurationValue<string>(AppSetting.TIMEZONE);
  const effectiveCacheSize = cacheSize ?? (topicPath === "/software_error.errors" ? 50 : 0);
  const normalizedCacheSize =
    typeof effectiveCacheSize === "number" &&
    Number.isInteger(effectiveCacheSize) &&
    effectiveCacheSize > 0
      ? Math.min(effectiveCacheSize, 50)
      : 0;
  const onTopicPathChange = React.useCallback(
    (newTopicPath: string) => {
      saveConfig({ topicPath: newTopicPath });
    },
    [saveConfig],
  );

  const topicRosPath: MessagePath | undefined = React.useMemo(
    () => parseMessagePath(topicPath),
    [topicPath],
  );
  const topicName = topicRosPath?.topicName ?? "";
  const msgs = useMessagesByTopic({
    topics: [topicName],
    historySize: normalizedCacheSize === 0 ? 1 : normalizedCacheSize,
  })[topicName];
  const cachedGetMessagePathDataItems = useCachedGetMessagePathDataItems([topicPath]);
  const tableValue = React.useMemo(() => {
    if (normalizedCacheSize === 0) {
      const msg = msgs?.[0];
      const cachedMessages = msg ? (cachedGetMessagePathDataItems(topicPath, msg) ?? []) : [];
      return cachedMessages[0]?.value;
    }

    const rows: Record<string, unknown>[] = [];
    const rowsByKey = new Map<string, Record<string, unknown>>();
    for (const msg of msgs ?? []) {
      const cachedMessages = cachedGetMessagePathDataItems(topicPath, msg) ?? [];
      for (const cachedMessage of cachedMessages) {
        const values = Array.isArray(cachedMessage.value)
          ? cachedMessage.value
          : [cachedMessage.value];
        for (const value of values) {
          if (typeof value !== "object" || value == undefined || Array.isArray(value)) {
            continue;
          }
          const row = value as Record<string, unknown>;
          rows.push(row);
          const key = JSON.stringify([String(row.stamp_us), String(row.name)]) ?? "";
          rowsByKey.delete(key);
          rowsByKey.set(key, row);
        }
      }
    }

    if (topicPath === "/software_error.errors") {
      return rows.length > 0 ? filterSoftwareErrorRows(rows, normalizedCacheSize) : undefined;
    }

    return rowsByKey.size > 0
      ? Array.from(rowsByKey.values())
          .sort((left, right) => {
            try {
              const leftStamp = BigInt(String(left.stamp_us));
              const rightStamp = BigInt(String(right.stamp_us));
              return leftStamp < rightStamp ? 1 : leftStamp > rightStamp ? -1 : 0;
            } catch {
              return 0;
            }
          })
          .slice(0, normalizedCacheSize)
      : undefined;
  }, [cachedGetMessagePathDataItems, msgs, normalizedCacheSize, topicPath]);

  const { setMessagePathDropConfig } = usePanelContext();

  useEffect(() => {
    setMessagePathDropConfig({
      getDropStatus(paths) {
        if (paths.length !== 1) {
          return { canDrop: false };
        }
        return { canDrop: true, effect: "replace" };
      },
      handleDrop(paths) {
        const path = paths[0];
        if (path) {
          saveConfig({ topicPath: path.path });
        }
      },
    });
  }, [setMessagePathDropConfig, saveConfig]);

  return (
    <Stack flex="auto" overflow="hidden" position="relative">
      <PanelToolbar className={classes.toolbar}>
        <MessagePathInput index={0} path={topicPath} onChange={onTopicPathChange} />
      </PanelToolbar>
      {topicPath.length === 0 && <EmptyState>No topic selected</EmptyState>}
      {topicPath.length !== 0 && tableValue == undefined && (
        <EmptyState>Waiting for next message…</EmptyState>
      )}
      {topicPath.length !== 0 && tableValue != undefined && (
        <Stack overflow="auto" className={classes.monospace}>
          <Table
            value={tableValue}
            accessorPath=""
            columnOrder={columnOrder}
            timestampFields={timestampFields}
            timezone={timezone}
          />
        </Stack>
      )}
    </Stack>
  );
}

TablePanel.panelType = "Table";
TablePanel.defaultConfig = {
  topicPath: "",
};

export default Panel(TablePanel);
