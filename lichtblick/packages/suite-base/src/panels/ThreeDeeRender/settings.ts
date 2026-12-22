// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import type { SettingsTreeField } from "@lichtblick/suite";

/** SelectEntry 类型 */
export type SelectEntry = { label: string; value: string };

/** TwoColors 类型 */
export type TwoColors = [string, string];
/** Vec3 类型 */
export type Vec3 = [number, number, number];

/**
 * Common settings for all persisted SceneExtension settings.
 */
export type BaseSettings = {
  /** Visibility for any associated scene renderables and settings tree nodes. */
  visible: boolean;
  /** If true, always use `currentTime` for pose updates. This means objects in a coordinate frame
   * will move as coordinate frame moves. */
  frameLocked?: boolean;
};

/** LayerSettingsEntity 类型 */
export type LayerSettingsEntity = BaseSettings & {
  showOutlines: boolean | undefined;
  color: string | undefined;
  selectedIdVariable: string | undefined;
};

/**
 * 设置 for "Custom Layer", user-added collection of one or more renderables such as Grid.
 */
export type CustomLayerSettings = BaseSettings & {
  /** An identifier for unique instance of layer. */
  instanceId: string;
  /** An identifier for type of layer, such as `"foxglove.Grid"`. */
  layerId: string;
  /** label to use for this layer in settings tree, under "Custom Layers". */
  label: string;
  /** 可选的value specifying order in custom layer list */
  order?: number;
};

/** PRECISION_DISTANCE 组件 */
export const PRECISION_DISTANCE = 3; // [1mm]
/** PRECISION_DEGREES 组件 */
export const PRECISION_DEGREES = 1;

/** field Size */
export function fieldSize(
  label: string,
  value: number | undefined,
  placeholder?: string | number,
): SettingsTreeField {
  return {
    label,
    input: "number",
    min: 0,
    step: 0.5,
    precision: PRECISION_DISTANCE,
    value,
    placeholder: String(placeholder),
  };
}

/** field Scale Vec3 */
export function fieldScaleVec3(label: string, value: Vec3): SettingsTreeField {
  return {
    label,
    input: "vec3",
    labels: ["X", "Y", "Z"],
    step: 0.5,
    precision: PRECISION_DISTANCE,
    value,
  };
}

/** field Line Width */
export function fieldLineWidth(
  label: string,
  value: number | undefined,
  placeholder?: string | number,
): SettingsTreeField {
  return {
    label,
    input: "number",
    min: 0,
    step: 0.005,
    precision: 4,
    value,
    placeholder: String(placeholder),
  };
}

/** field Gradient */
export function fieldGradient(label: string, value: TwoColors): SettingsTreeField {
  return { label, input: "gradient", value };
}
