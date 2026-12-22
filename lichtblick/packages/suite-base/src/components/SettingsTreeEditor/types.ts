// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0
import { Immutable } from "immer";

import {
  SettingsTree,
  SettingsTreeAction,
  SettingsTreeField,
  SettingsTreeNode,
  SettingsTreeNodeAction,
} from "@lichtblick/suite";

/** NodeActionsMenuProps 属性类型 */
export type NodeActionsMenuProps = {
  actions: readonly SettingsTreeNodeAction[];
  onSelectAction: (actionId: string) => void;
};

/** NodeEditorProps 属性类型 */
export type NodeEditorProps = {
  actionHandler: (action: SettingsTreeAction) => void;
  defaultOpen?: boolean;
  filter?: string;
  focusedPath?: readonly string[];
  path: readonly string[];
  settings?: Immutable<SettingsTreeNode>;
};

/** SelectVisibilityFilterValue 类型 */
export type SelectVisibilityFilterValue = "all" | "visible" | "invisible";

/** FieldEditorProps 属性类型 */
export type FieldEditorProps = {
  actionHandler: (action: SettingsTreeAction) => void;
  field: Immutable<SettingsTreeField>;
  path: readonly string[];
};

/** SettingsTreeEditorProps 属性类型 */
export type SettingsTreeEditorProps = {
  variant: "panel" | "log";
  settings: Immutable<SettingsTree>;
};

/** DragItem 类型 */
export type DragItem = {
  path: readonly string[];
};

/** NodeEditorState 状态类型 */
export type NodeEditorState = {
  editing: boolean;
  focusedPath: undefined | readonly string[];
  open: boolean;
  visibilityFilter: SelectVisibilityFilterValue;
};
