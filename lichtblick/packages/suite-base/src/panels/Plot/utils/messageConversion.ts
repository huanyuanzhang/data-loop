// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { parseMessagePath } from "@lichtblick/message-path";
import { Immutable, Subscription } from "@lichtblick/suite";
import { fillInGlobalVariablesInPath } from "@lichtblick/suite-base/components/MessagePathSyntax/useCachedGetMessagePathDataItems";
import {
  collateTopicSchemaConversions,
  convertMessage,
} from "@lichtblick/suite-base/components/PanelExtensionAdapter/messageProcessing";
import { GlobalVariables } from "@lichtblick/suite-base/hooks/useGlobalVariables";
import { PlotConfig } from "@lichtblick/suite-base/panels/Plot/utils/config";
import { PlayerState, Topic as PlayerTopic } from "@lichtblick/suite-base/players/types";
import { InstalledMessageConverter } from "@lichtblick/suite-base/types/messageConverters";

function collectConvertedSubscriptions(
  config: Immutable<PlotConfig>,
  globalVariables: GlobalVariables,
): Subscription[] {
  const subscriptions = new Map<string, Subscription>();

  const addPath = (value: string | undefined, convertTo: string | undefined) => {
    if (!value || !convertTo) {
      return;
    }
    const parsed = parseMessagePath(value);
    if (!parsed) {
      return;
    }
    const filled = fillInGlobalVariablesInPath(parsed, globalVariables);
    const key = `${filled.topicName}\n${convertTo}`;
    subscriptions.set(key, { topic: filled.topicName, convertTo });
  };

  for (const path of config.paths) {
    addPath(path.value, path.convertTo);
  }
  addPath(config.xAxisPath?.value, config.xAxisPath?.convertTo);

  return [...subscriptions.values()];
}

export function addConvertedMessagesToPlayerState(
  playerState: Immutable<PlayerState>,
  config: Immutable<PlotConfig>,
  sortedTopics: readonly PlayerTopic[],
  messageConverters: readonly InstalledMessageConverter[],
  globalVariables: GlobalVariables,
): Immutable<PlayerState> {
  const activeData = playerState.activeData;
  if (!activeData || activeData.messages.length === 0) {
    return playerState;
  }

  const subscriptions = collectConvertedSubscriptions(config, globalVariables);
  if (subscriptions.length === 0) {
    return playerState;
  }

  const { topicSchemaConverters } = collateTopicSchemaConversions(
    subscriptions,
    sortedTopics,
    messageConverters,
  );
  if (topicSchemaConverters.size === 0) {
    return playerState;
  }

  const messages = [];
  for (const messageEvent of activeData.messages) {
    messages.push(messageEvent);
    convertMessage(messageEvent, topicSchemaConverters, messages, globalVariables);
  }

  if (messages.length === activeData.messages.length) {
    return playerState;
  }

  return {
    ...playerState,
    activeData: {
      ...activeData,
      messages,
    },
  };
}
