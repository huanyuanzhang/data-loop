// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { IconButtonProps, TooltipProps } from "@mui/material";
import { CSSProperties, ReactNode } from "react";

import { MessagePath, MessagePathStructureItem } from "@lichtblick/message-path";
import { Immutable, Topic } from "@lichtblick/suite";
import { MessagePathDataItem } from "@lichtblick/suite-base/components/MessagePathSyntax/useCachedGetMessagePathDataItems";
import { useMessageDataItem } from "@lichtblick/suite-base/components/MessagePathSyntax/useMessageDataItem";
import { MessagePathDropConfig } from "@lichtblick/suite-base/components/PanelExtensionAdapter";
import { Topic as PlayerTopic, MessageEvent } from "@lichtblick/suite-base/players/types";
import { OpenSiblingPanel, SaveConfig } from "@lichtblick/suite-base/types/panels";

/** RawMessagesPanelConfig 配置类型 */
export type RawMessagesPanelConfig = {
  diffEnabled: boolean;
  diffMethod: "custom" | "previous message";
  diffTopicPath: string;
  expansion?: NodeExpansion;
  showFullMessageForDiff: boolean;
  topicPath: string;
  fontSize: number | undefined;
};

/** RawMessagesVirtualPanelConfig 配置类型 */
export type RawMessagesVirtualPanelConfig = {
  diffEnabled: boolean;
  diffMethod: "custom" | "previous message";
  diffTopicPath: string;
  expansion?: NodeExpansion;
  showFullMessageForDiff: boolean;
  topicPath: string;
  fontSize: number | undefined;
};

// Terse to save space in layout. c = collapsed, e = expanded.
/** NodeState 状态类型 */
export enum NodeState {
  Collapsed = "c",
  Expanded = "e",
}

/** NodeExpansion 类型 */
export type NodeExpansion = "all" | "none" | Record<string, NodeState>;

/** DiffObject 类型 */
export type DiffObject = Record<string, unknown>;

/** TreeNode 类型 */
export type TreeNode = {
  key: string;
  label: string;
  value: unknown;
  depth: number;
  isExpandable: boolean;
  keyPath: (string | number)[];
  parentPath: string;
};

/** ValueAction 类型 */
export type ValueAction = {
  singleSlicePath: string;
  multiSlicePath: string;
  primitiveType: string;
  filterPath: string;
};

// Props

/** PropsDiffSpan 类型 */
export type PropsDiffSpan = {
  children?: ReactNode;
  style?: CSSProperties;
};

/** PropsDiffStats 类型 */
export type PropsDiffStats = {
  data: DiffObject;
  itemType: ReactNode;
};

/** PropsHighlightedValue 类型 */
export type PropsHighlightedValue = {
  itemLabel: string;
};

/** PropsRawMessages 类型 */
export type PropsRawMessages = {
  config: Immutable<RawMessagesPanelConfig>;
  saveConfig: SaveConfig<RawMessagesPanelConfig>;
};

/** PropsRawMessagesVirtual 类型 */
export type PropsRawMessagesVirtual = {
  config: Immutable<RawMessagesVirtualPanelConfig>;
  saveConfig: SaveConfig<RawMessagesVirtualPanelConfig>;
};

/** PropsMaybeCollapsedValue 类型 */
export type PropsMaybeCollapsedValue = { itemLabel: string };

/** PropsMetadata 类型 */
export type PropsMetadata = {
  data: unknown;
  diffData: unknown;
  diff: unknown;
  datatype?: string;
  message: MessageEvent;
  diffMessage?: MessageEvent;
};

/** PropsToolbar 类型 */
export type PropsToolbar = {
  canExpandAll: boolean;
  diffEnabled: boolean;
  diffMethod: RawMessagesVirtualPanelConfig["diffMethod"];
  diffTopicPath: string;
  onDiffTopicPathChange: (path: string) => void;
  onToggleDiff: () => void;
  onToggleExpandAll: () => void;
  onTopicPathChange: (path: string) => void;
  saveConfig: SaveConfig<RawMessagesVirtualPanelConfig>;
  topic?: Topic;
  topicPath: string;
};

/** PropsValue 类型 */
export type PropsValue = {
  arrLabel: string;
  basePath: string;
  itemLabel: string;
  itemValue: unknown;
  valueAction: ValueAction | undefined;
  onTopicPathChange: (arg0: string) => void;
  openSiblingPanel: OpenSiblingPanel;
};

/** ValueActionItem 类型 */
export type ValueActionItem = {
  key: string;
  tooltip: TooltipProps["title"];
  icon: React.ReactNode;
  onClick?: IconButtonProps["onClick"];
  activeColor?: IconButtonProps["color"];
  color?: IconButtonProps["color"];
};

/** PropsVirtualizedTree 类型 */
export type PropsVirtualizedTree = {
  data: unknown;
  expandedNodes: Set<string>;
  onToggleExpand: (keyPath: string) => void;
  fontSize?: number;
  renderValue: (node: TreeNode) => React.ReactNode;
};
/** ValueLabelsProps 属性类型 */
export type ValueLabelsProps = {
  constantName: string | undefined;
  label: string;
  itemValue: unknown;
  keyPath: ReadonlyArray<number | string>;
};

/** ValueLabels 类型 */
export type ValueLabels = {
  arrLabel: string;
  itemLabel: string;
};

/** SharedConfig 配置类型 */
export type SharedConfig = {
  topicPath: string;
  diffMethod: "custom" | "previous message";
  diffTopicPath: string;
  diffEnabled: boolean;
  expansion?: NodeExpansion;
};

type SharedConfigActions<T extends SharedConfig> = {
  saveConfig: (config: Partial<T>) => void;
};

/** UseSharedRawMessagesLogicProps 属性类型 */
export type UseSharedRawMessagesLogicProps<T extends SharedConfig> = {
  config: T;
  saveConfig: SharedConfigActions<T>["saveConfig"];
  setMessagePathDropConfig?: (config: MessagePathDropConfig | undefined) => void;
};

/** getValueActionForValue */
export type PathState = {
  singleSlicePath: string;
  multiSlicePath: string;
  filterPath: string;
  value: unknown;
  structureItem: MessagePathStructureItem | undefined;
};

/** useSharedRawMessagesLogic */
export type UseSharedRawMessagesLogicResult = {
  topicRosPath: MessagePath | undefined;
  topic: PlayerTopic | undefined;
  rootStructureItem: MessagePathStructureItem | undefined;
  baseItem: ReturnType<typeof useMessageDataItem>[number] | undefined;
  diffItem: ReturnType<typeof useMessageDataItem>[number] | undefined;

  expansion: NodeExpansion | undefined;
  setExpansion: (
    expansion: NodeExpansion | ((old: NodeExpansion | undefined) => NodeExpansion),
  ) => void;
  nodes: Set<string>;
  canExpandAll: boolean;

  onTopicPathChange: (newTopicPath: string) => void;
  onDiffTopicPathChange: (newDiffTopicPath: string) => void;
  onToggleDiff: () => void;
  onToggleExpandAll: () => void;
  onLabelClick: (keypath: (string | number)[]) => void;
};

/** useRenderers */
export type UseValueRendererProps = {
  datatypes:
    | ReadonlyMap<
        string,
        {
          readonly name?: string | undefined;
          readonly definitions: readonly { readonly type: string; readonly name: string }[];
        }
      >
    | Map<
        string,
        {
          name?: string | undefined;
          definitions: readonly { readonly type: string; readonly name: string }[];
        }
      >;
  hoverObserverClassName: string;
  onTopicPathChange: (path: string) => void;
  openSiblingPanel: OpenSiblingPanel;
};

/** ValueRendererFunction 类型 */
export type ValueRendererFunction = (
  structureItem: MessagePathStructureItem | undefined,
  data: unknown[],
  queriedData: MessagePathDataItem[],
  label: string,
  itemValue: unknown,
  ...keyPath: (number | string)[]
) => React.ReactNode;

/** RenderDiffLabelFunction 类型 */
export type RenderDiffLabelFunction = (label: string, itemValue: unknown) => React.ReactNode;

/** diff Labels */
export const diffLabels = {
  ADDED: {
    labelText: "STUDIO_DIFF___ADDED",
    color: "#404047",
    backgroundColor: "#daffe7",
    invertedBackgroundColor: "#182924",
    indicator: "+",
  },
  DELETED: {
    labelText: "STUDIO_DIFF___DELETED",
    color: "#404047",
    backgroundColor: "#ffdee3",
    invertedBackgroundColor: "#3d2327",
    indicator: "-",
  },
  CHANGED: {
    labelText: "STUDIO_DIFF___CHANGED",
    color: "#eba800",
  },
  ID: { labelText: "STUDIO_DIFF___ID" },
} as const;
