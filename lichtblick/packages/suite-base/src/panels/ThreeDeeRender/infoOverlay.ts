// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { t } from "i18next";
import * as _ from "lodash-es";

import { parseMessagePath } from "@lichtblick/message-path";
import { SettingsTreeAction, SettingsTreeNode } from "@lichtblick/suite";

export type InfoOverlayDisplayMode = "raw" | "enum" | "both";
export type InfoOverlayColorMode = "none" | "raw" | "enum" | "display";
export type InfoOverlayPosition = "top-left" | "top-center" | "top-right" | "bottom-right";

export type InfoOverlayRule = {
  color: string;
  value: string;
};

export type InfoOverlayItem = {
  colorMode: InfoOverlayColorMode;
  displayMode: InfoOverlayDisplayMode;
  fallbackColor: string;
  label: string;
  path: string;
  position?: InfoOverlayPosition;
  row: number;
  rules: InfoOverlayRule[];
  sectionTitle: string;
};

export type InfoOverlayConfig = {
  columns: number;
  fontSize: number;
  items: InfoOverlayItem[];
  position: InfoOverlayPosition;
  visible: boolean;
};

type InfoOverlayRuleInput = Partial<InfoOverlayRule> | undefined;
type InfoOverlayItemInput =
  | (Partial<Omit<InfoOverlayItem, "rules">> & {
      rules?: readonly InfoOverlayRuleInput[];
    })
  | undefined;
type InfoOverlayConfigInput = {
  columns?: number;
  fontSize?: number;
  items?: readonly InfoOverlayItemInput[];
  position?: InfoOverlayPosition;
  visible?: boolean;
};

const DEFAULT_RULE: InfoOverlayRule = {
  color: "#4fc3f7",
  value: "",
};

const DEFAULT_ITEM: InfoOverlayItem = {
  label: "",
  path: "",
  displayMode: "both",
  colorMode: "enum",
  fallbackColor: "#90a4ae",
  row: 1,
  rules: [],
  sectionTitle: "",
};

export const DEFAULT_INFO_OVERLAY_CONFIG: InfoOverlayConfig = {
  visible: false,
  position: "top-left",
  columns: 1,
  fontSize: 13,
  items: [_.cloneDeep(DEFAULT_ITEM)],
};

export function normalizeInfoOverlayConfig(
  config: InfoOverlayConfigInput | undefined,
): InfoOverlayConfig {
  return {
    visible: config?.visible ?? DEFAULT_INFO_OVERLAY_CONFIG.visible,
    position: config?.position ?? DEFAULT_INFO_OVERLAY_CONFIG.position,
    columns: Math.max(
      1,
      Math.min(6, Math.round(config?.columns ?? DEFAULT_INFO_OVERLAY_CONFIG.columns)),
    ),
    fontSize: Math.max(
      10,
      Math.min(24, Math.round(config?.fontSize ?? DEFAULT_INFO_OVERLAY_CONFIG.fontSize)),
    ),
    items:
      config?.items?.map((item) => ({
        label: item?.label ?? DEFAULT_ITEM.label,
        path: item?.path ?? DEFAULT_ITEM.path,
        displayMode: item?.displayMode ?? DEFAULT_ITEM.displayMode,
        colorMode: item?.colorMode ?? DEFAULT_ITEM.colorMode,
        fallbackColor: item?.fallbackColor ?? DEFAULT_ITEM.fallbackColor,
        position: item?.position,
        row: Math.max(1, Math.round(item?.row ?? DEFAULT_ITEM.row)),
        sectionTitle: item?.sectionTitle ?? DEFAULT_ITEM.sectionTitle,
        rules:
          item?.rules?.map((rule) => ({
            color: rule?.color ?? DEFAULT_RULE.color,
            value: rule?.value ?? DEFAULT_RULE.value,
          })) ?? [],
      })) ?? _.cloneDeep(DEFAULT_INFO_OVERLAY_CONFIG.items),
  };
}

function addItem(overlay: InfoOverlayConfig, index?: number): void {
  const insertIndex = index ?? overlay.items.length;
  overlay.items.splice(insertIndex, 0, _.cloneDeep(DEFAULT_ITEM));
}

function addRule(item: InfoOverlayItem, index?: number): void {
  const insertIndex = index ?? item.rules.length;
  item.rules.splice(insertIndex, 0, _.cloneDeep(DEFAULT_RULE));
}

function moveArrayItem<T>(items: T[], fromIndex: number, toIndex: number): void {
  if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= items.length) {
    return;
  }
  const [item] = items.splice(fromIndex, 1);
  if (item == undefined) {
    return;
  }
  items.splice(Math.min(toIndex, items.length), 0, item);
}

function buildRuleNode(rule: InfoOverlayRule): SettingsTreeNode {
  return {
    label: rule.value.length > 0 ? rule.value : t("threeDee:overlayRule"),
    actions: [
      { type: "action", id: "delete-rule", label: t("threeDee:delete"), icon: "Delete" },
      { type: "action", id: "move-rule-up", label: t("threeDee:moveUp"), icon: "MoveUp" },
      { type: "action", id: "move-rule-down", label: t("threeDee:moveDown"), icon: "MoveDown" },
      { type: "action", id: "add-rule-above", label: t("threeDee:addRuleAbove"), icon: "Add" },
      { type: "action", id: "add-rule-below", label: t("threeDee:addRuleBelow"), icon: "Add" },
    ],
    fields: {
      value: {
        label: t("threeDee:matchValue"),
        input: "string",
        value: rule.value,
      },
      color: {
        label: t("threeDee:color"),
        input: "rgb",
        value: rule.color,
      },
    },
  };
}

function buildItemNode(item: InfoOverlayItem, index: number): SettingsTreeNode {
  const pathError =
    item.path.length > 0 && parseMessagePath(item.path) == undefined
      ? t("threeDee:invalidMessagePath")
      : undefined;

  const ruleChildren = Object.fromEntries(
    item.rules.map((rule, ruleIndex) => [ruleIndex.toString(), buildRuleNode(rule)]),
  );

  return {
    label:
      item.label.trim().length > 0
        ? item.label
        : item.path.trim().length > 0
          ? item.path
          : `${t("threeDee:overlayItem")} ${index + 1}`,
    actions: [
      { type: "action", id: "delete-item", label: t("threeDee:delete"), icon: "Delete" },
      { type: "action", id: "move-item-up", label: t("threeDee:moveUp"), icon: "MoveUp" },
      { type: "action", id: "move-item-down", label: t("threeDee:moveDown"), icon: "MoveDown" },
      { type: "action", id: "add-item-above", label: t("threeDee:addItemAbove"), icon: "Add" },
      { type: "action", id: "add-item-below", label: t("threeDee:addItemBelow"), icon: "Add" },
    ],
    fields: {
      label: {
        label: t("threeDee:label"),
        input: "string",
        value: item.label,
      },
      path: {
        label: t("threeDee:messagePath"),
        input: "messagepath",
        value: item.path,
        error: pathError,
      },
      sectionTitle: {
        label: t("threeDee:sectionTitle"),
        input: "string",
        value: item.sectionTitle,
      },
      row: {
        label: t("threeDee:row"),
        input: "number",
        min: 1,
        step: 1,
        precision: 0,
        value: item.row,
      },
      displayMode: {
        label: t("threeDee:displayMode"),
        input: "select",
        value: item.displayMode,
        options: [
          { label: t("threeDee:displayRaw"), value: "raw" },
          { label: t("threeDee:displayEnum"), value: "enum" },
          { label: t("threeDee:displayBoth"), value: "both" },
        ],
      },
      colorMode: {
        label: t("threeDee:colorBy"),
        input: "select",
        value: item.colorMode,
        options: [
          { label: t("threeDee:colorModeNone"), value: "none" },
          { label: t("threeDee:colorModeRawValue"), value: "raw" },
          { label: t("threeDee:colorModeEnumValue"), value: "enum" },
          { label: t("threeDee:colorModeDisplayValue"), value: "display" },
        ],
      },
      fallbackColor: {
        label: t("threeDee:fallbackColor"),
        input: "rgb",
        value: item.fallbackColor,
      },
    },
    children: {
      rules: {
        label: t("threeDee:colorRules"),
        actions: [{ type: "action", id: "add-rule", label: t("threeDee:addRule"), icon: "Add" }],
        children: ruleChildren,
      },
    },
  };
}

export function buildInfoOverlaySettings(overlay: InfoOverlayConfig): SettingsTreeNode {
  return {
    label: t("threeDee:infoOverlay"),
    actions: [{ type: "action", id: "reset-info-overlay", label: t("threeDee:reset") }],
    defaultExpansionState: "collapsed",
    fields: {
      visible: {
        label: t("threeDee:visible"),
        input: "boolean",
        value: overlay.visible,
      },
      position: {
        label: t("threeDee:position"),
        input: "select",
        value: overlay.position,
        options: [
          { label: t("threeDee:topLeft"), value: "top-left" },
          { label: t("threeDee:topCenter"), value: "top-center" },
          { label: t("threeDee:topRight"), value: "top-right" },
          { label: t("threeDee:bottomRight"), value: "bottom-right" },
        ],
      },
      columns: {
        label: t("threeDee:overlayColumns"),
        input: "number",
        min: 1,
        max: 6,
        step: 1,
        precision: 0,
        value: overlay.columns,
      },
      fontSize: {
        label: t("threeDee:fontSize"),
        input: "number",
        min: 10,
        max: 24,
        step: 1,
        precision: 0,
        value: overlay.fontSize,
      },
    },
    children: {
      items: {
        label: t("threeDee:overlayItems"),
        actions: [{ type: "action", id: "add-item", label: t("threeDee:addItem"), icon: "Add" }],
        children: Object.fromEntries(
          overlay.items.map((item, index) => [index.toString(), buildItemNode(item, index)]),
        ),
      },
    },
  };
}

function getNodeIndex(path: readonly string[], position: number): number | undefined {
  const segment = path[position];
  if (segment == undefined) {
    return;
  }
  const index = Number(segment);
  return Number.isFinite(index) ? index : undefined;
}

export function applyInfoOverlaySettingsAction(
  overlay: InfoOverlayConfig,
  action: SettingsTreeAction,
): boolean {
  const path = action.payload.path;
  if (path[0] !== "scene" || path[1] !== "infoOverlay") {
    return false;
  }

  if (action.action === "update") {
    const targetPath = path.slice(2);
    _.set(overlay, targetPath, action.payload.value);
    return true;
  }

  if (action.action !== "perform-node-action") {
    return false;
  }

  const itemIndex = getNodeIndex(path, 3);
  const ruleIndex = getNodeIndex(path, 5);

  switch (action.payload.id) {
    case "reset-info-overlay":
      Object.assign(overlay, _.cloneDeep(DEFAULT_INFO_OVERLAY_CONFIG));
      return true;
    case "add-item":
      addItem(overlay);
      return true;
    case "add-item-above":
      addItem(overlay, itemIndex);
      return true;
    case "add-item-below":
      addItem(overlay, itemIndex == undefined ? undefined : itemIndex + 1);
      return true;
    case "delete-item":
      if (itemIndex != undefined) {
        overlay.items.splice(itemIndex, 1);
      }
      if (overlay.items.length === 0) {
        addItem(overlay);
      }
      return true;
    case "move-item-up":
      if (itemIndex != undefined) {
        moveArrayItem(overlay.items, itemIndex, itemIndex - 1);
      }
      return true;
    case "move-item-down":
      if (itemIndex != undefined) {
        moveArrayItem(overlay.items, itemIndex, itemIndex + 1);
      }
      return true;
    case "add-rule":
      if (itemIndex != undefined) {
        addRule(overlay.items[itemIndex]!);
      }
      return true;
    case "add-rule-above":
      if (itemIndex != undefined && ruleIndex != undefined) {
        addRule(overlay.items[itemIndex]!, ruleIndex);
      }
      return true;
    case "add-rule-below":
      if (itemIndex != undefined && ruleIndex != undefined) {
        addRule(overlay.items[itemIndex]!, ruleIndex + 1);
      }
      return true;
    case "delete-rule":
      if (itemIndex != undefined && ruleIndex != undefined) {
        overlay.items[itemIndex]!.rules.splice(ruleIndex, 1);
      }
      return true;
    case "move-rule-up":
      if (itemIndex != undefined && ruleIndex != undefined) {
        moveArrayItem(overlay.items[itemIndex]!.rules, ruleIndex, ruleIndex - 1);
      }
      return true;
    case "move-rule-down":
      if (itemIndex != undefined && ruleIndex != undefined) {
        moveArrayItem(overlay.items[itemIndex]!.rules, ruleIndex, ruleIndex + 1);
      }
      return true;
    default:
      return false;
  }
}

// 内置 legacy overlay（chassis/planning/control 等）按行输出，每行可独立着色。
export type LegacyOverlayLine = {
  text: string;
  color?: string;
};

export type InfoOverlayFieldValue = {
  color: string;
  label: string;
  path: string;
  // 内置 legacy overlay 的行级内容（带色）；普通 message path item 不设置。
  legacyValue?: readonly LegacyOverlayLine[];
  missingTopics?: readonly string[];
  position?: InfoOverlayPosition;
  row: number;
  sectionTitle: string;
  value: string;
};

function stringifyValue(value: unknown): string {
  if (value == undefined) {
    return "undefined";
  }
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return String(value);
  }
  try {
    const serialized = JSON.stringify(value);
    return serialized ?? Object.prototype.toString.call(value);
  } catch {
    return Object.prototype.toString.call(value);
  }
}

function getDisplayPart(
  rawValue: string,
  enumValue: string | undefined,
  displayMode: InfoOverlayDisplayMode,
): string {
  switch (displayMode) {
    case "raw":
      return rawValue;
    case "enum":
      return enumValue ?? rawValue;
    case "both":
      return enumValue != undefined && enumValue !== rawValue
        ? `${enumValue} (${rawValue})`
        : rawValue;
  }
}

function getMatchValue(
  rawValue: string,
  enumValue: string | undefined,
  displayValue: string,
  colorMode: InfoOverlayColorMode,
): string | undefined {
  switch (colorMode) {
    case "none":
      return undefined;
    case "raw":
      return rawValue;
    case "enum":
      return enumValue;
    case "display":
      return displayValue;
  }
}

export function getInfoOverlayFieldValue(args: {
  item: InfoOverlayItem;
  label: string;
  missingTopics?: readonly string[];
  queriedData:
    | {
        constantName?: string;
        value: unknown;
      }[]
    | undefined;
}): InfoOverlayFieldValue {
  const { item, label, missingTopics, queriedData } = args;
  if (!queriedData || queriedData.length === 0) {
    return {
      label,
      path: item.path,
      missingTopics,
      position: item.position,
      row: item.row,
      sectionTitle: item.sectionTitle,
      value: "—",
      color: item.fallbackColor,
    };
  }

  const displayParts = queriedData.map((entry) => {
    const rawValue = stringifyValue(entry.value);
    const displayValue = getDisplayPart(rawValue, entry.constantName, item.displayMode);
    return {
      displayValue,
      matchValue: getMatchValue(rawValue, entry.constantName, displayValue, item.colorMode),
    };
  });

  const value = displayParts.map((part) => part.displayValue).join(", ");
  const matchValue = displayParts
    .map((part) => part.matchValue)
    .filter((part): part is string => part != undefined && part.length > 0)
    .join(", ");
  const matchingRule = item.rules.find((rule) => rule.value === matchValue);

  return {
    label,
    path: item.path,
    missingTopics,
    position: item.position,
    row: item.row,
    sectionTitle: item.sectionTitle,
    value,
    color: matchingRule?.color ?? item.fallbackColor,
  };
}
