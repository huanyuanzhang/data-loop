// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import type { Time } from "@lichtblick/rostime";
import type { Color, Point2D } from "@lichtblick/suite-base/types/Messages";

/** PathKey 类型 */
export type PathKey = string | number;

/** CircleAnnotation 类型 */
export type CircleAnnotation = {
  type: "circle";
  stamp: Time;
  fillColor?: Color;
  outlineColor?: Color;
  radius: number;
  thickness: number;
  position: Point2D;
  messagePath: PathKey[];
};

/** PointsAnnotation 类型 */
export type PointsAnnotation = {
  type: "points";
  stamp: Time;
  style: "points" | "polygon" | "line_strip" | "line_list";
  points: readonly Point2D[];
  outlineColors: readonly Color[];
  outlineColor?: Color;
  thickness: number;
  fillColor?: Color;
  messagePath: PathKey[];
};

/** TextAnnotation 类型 */
export type TextAnnotation = {
  type: "text";
  stamp: Time;
  position: Point2D;
  text: string;
  textColor: Color;
  backgroundColor?: Color;
  fontSize: number;
  padding: number;
  messagePath: PathKey[];
};

/** Annotation 类型 */
export type Annotation = CircleAnnotation | PointsAnnotation | TextAnnotation;
