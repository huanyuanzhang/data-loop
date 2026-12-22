// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { useCallback, useEffect, useState } from "react";

import { quoteTopicNameIfNeeded } from "@lichtblick/message-path";
import { MessagePathDropConfig } from "@lichtblick/suite-base/components/PanelExtensionAdapter";
import { ImmutableSettingsTree } from "@lichtblick/suite-base/context/PanelStateContext";
import { RawMessagesContent } from "@lichtblick/suite-base/panels/RawMessages";
import RawMessagesPanel from "@lichtblick/suite-base/panels/RawMessages";
import { RawMessagesPanelConfig } from "@lichtblick/suite-base/panels/RawMessagesCommon/types";
import { OpenSiblingPanel, SaveConfig } from "@lichtblick/suite-base/types/panels";

type RawMessagesSidebarProps = {
  topicName: string | undefined;
};

/** RawMessages 的右侧栏容器，不依赖 Mosaic 面板上下文。 */
export default function RawMessagesSidebar({
  topicName,
}: RawMessagesSidebarProps): React.JSX.Element {
  const [config, setConfig] = useState<RawMessagesPanelConfig>(() => ({
    ...RawMessagesPanel.defaultConfig,
    topicPath: topicName == undefined ? "" : quoteTopicNameIfNeeded(topicName),
  }));

  useEffect(() => {
    setConfig((current) => ({
      ...current,
      topicPath: topicName == undefined ? "" : quoteTopicNameIfNeeded(topicName),
      expansion: "none",
    }));
  }, [topicName]);

  const saveConfig = useCallback<SaveConfig<RawMessagesPanelConfig>>((newConfig) => {
    setConfig((current) => ({
      ...current,
      ...(typeof newConfig === "function" ? newConfig(current) : newConfig),
    }));
  }, []);

  const openSiblingPanel = useCallback<OpenSiblingPanel>(() => {}, []);
  const setMessagePathDropConfig = useCallback(
    (_config: MessagePathDropConfig | undefined) => {},
    [],
  );
  const updatePanelSettingsTree = useCallback((_tree: ImmutableSettingsTree) => {}, []);

  return (
    <RawMessagesContent
      config={config}
      saveConfig={saveConfig}
      openSiblingPanel={openSiblingPanel}
      setMessagePathDropConfig={setMessagePathDropConfig}
      updatePanelSettingsTree={updatePanelSettingsTree}
      showToolbar={false}
    />
  );
}
