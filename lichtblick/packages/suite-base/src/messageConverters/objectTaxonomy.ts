// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { prerelease, satisfies, valid } from "semver";

import { EM_TYPE_COLORS } from "./colors";
import type { Color, Obj } from "./markerHelpers";

export type ObjectTaxonomyVersion = "legacy" | "em-v2";

export type ObjectTaxonomyContext = {
  version: ObjectTaxonomyVersion;
  diagnostic?: "invalid" | "prerelease" | "unsupported";
  rawVersion?: string;
};

type ObjectTaxonomyRule = {
  range: string;
  version: ObjectTaxonomyVersion;
};

// 新主版本必须显式登记，不能无限期复用 v2 的数值语义。
const OBJECT_TAXONOMY_RULES: readonly ObjectTaxonomyRule[] = [
  { range: "<2.0.0", version: "legacy" },
  { range: ">=2.0.0 <3.0.0", version: "em-v2" },
];

const LEGACY_OBJECT_TYPE_NAMES: Record<number, string> = {
  0: "UNKNOWN",
  1: "UNKNOWN_MOVABLE",
  2: "UNKNOWN_UNMOVABLE",
  3: "PEDESTRIAN",
  4: "BICYCLE",
  5: "VEHICLE",
  6: "MAX_OBJECT_TYPE",
};

const EM_V2_OBJECT_TYPE_NAMES: Record<number, string> = {
  0: "UNKNOWN",
  1: "VEHICLE",
  2: "BICYCLE",
  3: "BARRIER",
  4: "SIGN",
  5: "PEDESTRIAN",
  6: "ANIMAL",
  7: "GROUND",
  8: "CURB",
  9: "VEGETATION",
  10: "TERRAIN",
  11: "GATE",
  12: "GENERAL_STATIC_OBSTACLE",
  13: "BUILDING",
  14: "POTHOLE",
  15: "SPEED_BUMP",
  16: "POLE",
  17: "UNKNOWN_MOVABLE",
  18: "UNKNOWN_UNMOVABLE",
};

const LEGACY_OBJECT_SUB_TYPE_NAMES: Record<number, string> = {
  0: "UNKNOWN",
  1: "UNKNOWN_MOVABLE",
  2: "UNKNOWN_UNMOVABLE",
  3: "CAR",
  4: "VAN",
  5: "TRUCK",
  6: "BUS",
  7: "CYCLIST",
  8: "MOTORCYCLIST",
  9: "TRICYCLIST",
  10: "PEDESTRIAN",
  11: "CONE",
  12: "CAT",
  13: "DOG",
  14: "CONE_DOWN",
  15: "SAFETY_TRI",
  16: "ARM_BAR",
  17: "VEGETATION",
  18: "FENCE",
  19: "BAR_CONE",
  20: "BAR_DELIN",
  21: "BAR_WATER",
  22: "BAR_BUCKET",
  23: "BAR_CEMENT",
  24: "BAR_STONE",
  25: "BAR_NO_PARKING_SIGN",
  26: "BAR_TEMPORARY_SIGN",
  27: "BAR_TRIANGLE",
  28: "BAR_WHEEL_STOPPER",
  29: "BAR_PARKING_LOCK",
  30: "VAN_MICRO",
  31: "VAN_MEDIUM",
  32: "GHOST",
  33: "PASS_OVER",
  34: "PASS_THROUGH",
  35: "REAL_OBSTACLE",
};

const EM_V2_OBJECT_SUB_TYPE_NAMES: Record<number, string> = {
  0: "UNKNOWN",
  1: "CAR",
  2: "LIGHT_TRUCK",
  3: "TOW_TRUCK",
  4: "TRAILER",
  5: "FREIGHT_HAULER",
  6: "ENGINEERING_TRUCK",
  7: "BUS",
  8: "FIRE_ENGINE",
  9: "MOTORCYCLE",
  10: "TRICYCLE",
  11: "TRAFFIC_CONE",
  12: "WATER_BARRIER",
  13: "CRASH_BARREL",
  14: "STONE_BOLLARD",
  15: "LANE_DIVIDER_POST",
  16: "OTHER_CONE",
  17: "SIGN",
  18: "WARNING_TRIANGLE",
  19: "PEDESTRIAN",
  20: "CART",
  21: "LARGE_ANIMAL",
  22: "SMALL_ANIMAL",
  23: "NONSTANDARD_VEHICLE",
  24: "GROUND",
  25: "CURB",
  26: "VEGETATION",
  27: "TERRAIN",
  28: "BARRIER",
  29: "GATE",
  30: "GENERAL_STATIC_OBSTACLE",
  31: "BUILDING",
  32: "POTHOLE",
  33: "SPEED_BUMP",
  34: "POLE",
};

const LEGACY_NN_TYPE_NAMES: Record<number, string> = {
  0: "UNKNOWN",
  1: "UNKNOWN_MOVABLE",
  2: "UNKNOWN_UNMOVABLE",
  3: "PEDESTRIAN",
  4: "BICYCLE",
  5: "VEHICLE",
  6: "BARRIER",
};

// 部分旧链路将 detector raw class id 写入 Type.type；这一行为必须保持兼容。
const LEGACY_NN_OD_OBJECT_TYPE_NAMES: Record<number, string> = {
  0: "other_dontcare",
  1: "bicycle",
  2: "bikes_group_dontcare",
  3: "bus",
  4: "car",
  5: "crowd_dontcare",
  6: "electronic_car",
  7: "engineering_truck",
  8: "fire_engine",
  9: "heavy_truck",
  10: "light_truck",
  11: "motorcycle",
  12: "other_dontcare",
  13: "pedestrian",
  14: "scooter",
  15: "sign",
  16: "tow_truck",
  17: "traffic_cone",
  18: "trailer",
  19: "tricycle",
  20: "truck",
  21: "van",
  22: "vehicle_dontcare",
  23: "freight_hauler",
  24: "transporter",
  25: "other_dontcare",
  26: "other_dontcare",
  27: "other_dontcare",
  28: "other_dontcare",
  29: "other_dontcare",
};

type VisualCategory = keyof typeof EM_TYPE_COLORS;

function colorForCategory(category: VisualCategory): Color {
  return EM_TYPE_COLORS[category];
}

function legacyTypeCategory(type: number): VisualCategory {
  switch (type) {
    case 1:
      return "UNKNOWN_MOVABLE";
    case 2:
      return "UNKNOWN_UNMOVABLE";
    case 3:
      return "PEDESTRIAN";
    case 4:
      return "BICYCLE";
    case 5:
      return "VEHICLE";
    default:
      return "UNKNOWN";
  }
}

function legacySubTypeCategory(subType: number, fallbackType: number): VisualCategory {
  switch (subType) {
    case 0:
      return legacyTypeCategory(fallbackType);
    case 1:
      return "UNKNOWN_MOVABLE";
    case 2:
      return "UNKNOWN_UNMOVABLE";
    case 3:
    case 4:
    case 5:
    case 6:
    case 30:
    case 31:
      return "VEHICLE";
    case 7:
    case 8:
    case 9:
      return "BICYCLE";
    case 10:
      return "PEDESTRIAN";
    case 11:
    case 14:
    case 15:
      return "TRAFFICCONE";
    case 12:
    case 13:
      return "UNKNOWN_MOVABLE";
    case 16:
    case 17:
    case 18:
    case 19:
    case 20:
    case 21:
    case 22:
    case 23:
    case 24:
    case 25:
    case 26:
    case 27:
    case 28:
    case 29:
      return "UNKNOWN_UNMOVABLE";
    default:
      return legacyTypeCategory(fallbackType);
  }
}

function emV2TypeCategory(type: number): VisualCategory {
  switch (type) {
    case 1:
      return "VEHICLE";
    case 2:
      return "BICYCLE";
    case 5:
      return "PEDESTRIAN";
    case 6:
    case 17:
      return "UNKNOWN_MOVABLE";
    case 3:
    case 4:
    case 7:
    case 8:
    case 9:
    case 10:
    case 11:
    case 12:
    case 13:
    case 14:
    case 15:
    case 16:
    case 18:
      return "UNKNOWN_UNMOVABLE";
    default:
      return "UNKNOWN";
  }
}

function emV2SubTypeCategory(subType: number, fallbackType: number): VisualCategory {
  switch (subType) {
    case 0:
      return emV2TypeCategory(fallbackType);
    case 1:
    case 2:
    case 3:
    case 4:
    case 5:
    case 6:
    case 7:
    case 8:
    case 20:
    case 23:
      return "VEHICLE";
    case 9:
    case 10:
      return "BICYCLE";
    case 11:
    case 16:
    case 18:
      return "TRAFFICCONE";
    case 19:
      return "PEDESTRIAN";
    case 21:
    case 22:
      return "UNKNOWN_MOVABLE";
    case 12:
    case 13:
    case 14:
    case 15:
    case 17:
    case 24:
    case 25:
    case 26:
    case 27:
    case 28:
    case 29:
    case 30:
    case 31:
    case 32:
    case 33:
    case 34:
      return "UNKNOWN_UNMOVABLE";
    default:
      return emV2TypeCategory(fallbackType);
  }
}

/** Resolve only the taxonomy rules that this frontend has explicitly registered. */
export function resolveObjectTaxonomy(commonHeader: unknown): ObjectTaxonomyContext {
  const rawVersion =
    commonHeader != undefined && typeof commonHeader === "object"
      ? (commonHeader as Obj).version
      : undefined;
  if (rawVersion == undefined || rawVersion === "") {
    return { version: "legacy" };
  }
  if (typeof rawVersion !== "string") {
    return { version: "legacy", diagnostic: "invalid", rawVersion: `non-string:${typeof rawVersion}` };
  }

  const normalizedVersion = valid(rawVersion);
  if (normalizedVersion == undefined) {
    return { version: "legacy", diagnostic: "invalid", rawVersion };
  }
  if (prerelease(normalizedVersion) != undefined) {
    return { version: "legacy", diagnostic: "prerelease", rawVersion };
  }
  const rule = OBJECT_TAXONOMY_RULES.find(({ range }) => satisfies(normalizedVersion, range));
  if (rule == undefined) {
    return { version: "legacy", diagnostic: "unsupported", rawVersion };
  }
  return { version: rule.version, rawVersion };
}

export function readEnumValue(raw: unknown, innerKey: string): number {
  if (typeof raw === "number") {
    return raw;
  }
  if (raw != undefined && typeof raw === "object") {
    const object = raw as Obj;
    const value = object[innerKey];
    if (typeof value === "number") {
      return value;
    }
    for (const fallback of Object.values(object)) {
      if (typeof fallback === "number") {
        return fallback;
      }
    }
  }
  return 0;
}

export function getObjectTypeName(type: number, taxonomy: ObjectTaxonomyContext): string {
  const names = taxonomy.version === "em-v2" ? EM_V2_OBJECT_TYPE_NAMES : LEGACY_OBJECT_TYPE_NAMES;
  return names[type] ?? `TYPE_${type}`;
}

export function getObjectSubTypeName(subType: number, taxonomy: ObjectTaxonomyContext): string {
  const names =
    taxonomy.version === "em-v2" ? EM_V2_OBJECT_SUB_TYPE_NAMES : LEGACY_OBJECT_SUB_TYPE_NAMES;
  return names[subType] ?? `SUB_${subType}`;
}

export function getLegacyObjectSubTypeName(subType: number): string {
  return getObjectSubTypeName(subType, { version: "legacy" });
}

export function getNnObjectTypeName(type: number, taxonomy: ObjectTaxonomyContext): string {
  if (taxonomy.version === "em-v2") {
    return getObjectSubTypeName(type, taxonomy);
  }
  return LEGACY_NN_OD_OBJECT_TYPE_NAMES[type] ?? LEGACY_NN_TYPE_NAMES[type] ?? `TYPE_${type}`;
}

export function colorForTaxonomyObstacle(
  type: number,
  subType: number,
  taxonomy: ObjectTaxonomyContext,
): Color {
  const category =
    taxonomy.version === "em-v2"
      ? emV2SubTypeCategory(subType, type)
      : legacySubTypeCategory(subType, type);
  return colorForCategory(category);
}
