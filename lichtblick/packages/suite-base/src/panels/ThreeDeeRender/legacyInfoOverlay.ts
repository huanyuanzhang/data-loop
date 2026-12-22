// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { MessageEvent } from "@lichtblick/suite";

import type { LegacyOverlayLine } from "./infoOverlay";

// 内置 overlay 字段级标色使用的颜色（与 C++ RViz overlay 的红色调对齐）
export const LEGACY_OVERLAY_COLOR_ERROR = "#ff0000";
export const LEGACY_OVERLAY_COLOR_WARNING = "#ff8000";

type Obj = Record<string, any>;
type PoseInfo = { s: number; theta: number; x: number; y: number };
type DeviationStatistics = {
  leftPositionError: number;
  meanPositionError: number;
  meanSpeedError: number;
  positionError: number;
  rightPositionError: number;
  speedError: number;
};
type PlanningErrorEntry = {
  label: string;
  value: bigint;
};

const RVIZ_USE_UTM_COORDINATE = false;
const DEVIATION_HISTORY_DISTANCE = 50;
const DEVIATION_SAMPLE_DISTANCE = 0.5 - 1e-10;
const LEAD_LOCAL_SHIFT_DISTANCE = 2.535;

export type LegacyOverlayRuntimeState = {
  allStats: DeviationStatistics;
  currentStats: DeviationStatistics;
  egoPoseHistory: PoseInfo[];
  lastLeadVehicle?: Obj;
  lastLeadVehicleTimestamp?: number;
  lastMatchedLeadSpeed?: number;
  lastLeadTimestamp?: number;
  lastLocalizationTimestamp?: number;
  // 上一条 localization 的 common_header.timestamp_sec，供 localization 行 pub delay 使用
  prevLocalizationTimestamp?: number;
  lastPlanningSpeedLimit: number;
  leadPoseHistory: PoseInfo[];
  positionSequenceNum: number;
  speedSequenceNum: number;
  lastTrafficLightTimestamp: number;
};

export const EMPTY_LEGACY_OVERLAY_RUNTIME_STATE: LegacyOverlayRuntimeState = {
  egoPoseHistory: [],
  leadPoseHistory: [],
  currentStats: {
    leftPositionError: 0,
    rightPositionError: 0,
    positionError: 0,
    meanPositionError: 0,
    speedError: 0,
    meanSpeedError: 0,
  },
  allStats: {
    leftPositionError: 0,
    rightPositionError: 0,
    positionError: 0,
    meanPositionError: 0,
    speedError: 0,
    meanSpeedError: 0,
  },
  positionSequenceNum: 0,
  speedSequenceNum: 0,
  lastPlanningSpeedLimit: 0,
  lastTrafficLightTimestamp: 0,
};

const PLANNING_ERROR_ENTRIES: readonly PlanningErrorEntry[] = [
  { value: 1n << 0n, label: "LocalizationLost" },
  { value: 1n << 1n, label: "LocalizationDelay" },
  { value: 1n << 2n, label: "BrakeInfoLost" },
  { value: 1n << 3n, label: "BrakeInfoDelay" },
  { value: 1n << 4n, label: "GearInfoLost" },
  { value: 1n << 5n, label: "GearInfoDelay" },
  { value: 1n << 6n, label: "SteerInfoLost" },
  { value: 1n << 7n, label: "SteerInfoDelay" },
  { value: 1n << 8n, label: "ThrottleInfoLost" },
  { value: 1n << 9n, label: "ThrottleInfoDelay" },
  { value: 1n << 10n, label: "VehicleSpeedInfoLost" },
  { value: 1n << 11n, label: "VehicleSpeedInfoDelay" },
  { value: 1n << 12n, label: "VehicleBodyInfoLost" },
  { value: 1n << 13n, label: "VehicleBodyInfoDelay" },
  { value: 1n << 14n, label: "EmLanesLost" },
  { value: 1n << 15n, label: "EmLanesDelay" },
  { value: 1n << 16n, label: "PredictionLost" },
  { value: 1n << 17n, label: "PredictionDelay" },
  { value: 1n << 18n, label: "TrailerDetectionLost" },
  { value: 1n << 19n, label: "TrailerDetectionDelay" },
  { value: 1n << 20n, label: "RoutingLost" },
  { value: 1n << 21n, label: "RoutingDelay" },
  { value: 1n << 22n, label: "LateralShiftDeciderFailed" },
  { value: 1n << 23n, label: "LaneBorrowDeciderFailed" },
  { value: 1n << 24n, label: "PathBoundDeciderFailed" },
  { value: 1n << 25n, label: "PathOptimizerFailed" },
  { value: 1n << 26n, label: "PathDeciderFailed" },
  { value: 1n << 27n, label: "STGraphDeciderFailed" },
  { value: 1n << 28n, label: "SpeedDeciderFailed" },
  { value: 1n << 29n, label: "SpeedOptimizerFailed" },
  { value: 1n << 30n, label: "ReferenceLineEmpty" },
  { value: 1n << 31n, label: "HasReferenceLineFailed" },
  { value: 1n << 32n, label: "ChassisInfoLost" },
  { value: 1n << 33n, label: "ChassisInfoDelay" },
  { value: 1n << 34n, label: "LeadVehiclesError" },
  { value: 1n << 35n, label: "LocalizationNotReady" },
  { value: 1n << 36n, label: "LocalizationGpsLost" },
  { value: 1n << 37n, label: "LocalizationInitializing" },
  { value: 1n << 38n, label: "LeadVehicleFromEMError" },
  { value: 1n << 39n, label: "LeadVehicleInPlnningError" },
  { value: 1n << 40n, label: "RegularPathOptimizerFailed" },
  { value: 1n << 41n, label: "OccLost" },
  { value: 1n << 42n, label: "OccDelay" },
  { value: 1n << 43n, label: "MultiCandiTrajOptimizerFailed" },
] as const;

export const INFO_OVERLAY_TOPIC_ALIASES = {
  chassis: "/__lichtblick/overlay/chassis",
  planning: "/__lichtblick/overlay/planning",
  control: "/__lichtblick/overlay/control",
  safetyControl: "/__lichtblick/overlay/safety_control",
  safetyMonitor: "/__lichtblick/overlay/safety_monitor",
  safetyGuardianAlarm: "/__lichtblick/overlay/safety_guardian_alarm",
  safetyGuardianControl: "/__lichtblick/overlay/safety_guardian_control",
} as const;

const CHASSIS_OVERLAY_SOURCES = [
  "/localization/output",
  "/data_interface/chassis/chassis_info",
  "/data_interface/chassis/vehicle_body",
  "/psc/state_output",
  "/perception/em/predictionleadervehicle",
  "/v2v/localization/output",
  "/sensorparam",
  "/perception/em/lanes",
  "/perception/nn/tlr",
  "/perception/nn/tan",
  "/perception/em/prediction",
] as const;

const PLANNING_OVERLAY_SOURCES = [
  "/pnc/planning",
  "/localization/output",
  "/perception/em/lanes",
] as const;

const CONTROL_OVERLAY_SOURCES = [
  "/pnc/control",
  "/localization/output",
  "/data_interface/chassis/chassis_info",
  "/data_interface/chassis/vehicle_body",
] as const;

const SAFETY_CONTROL_OVERLAY_SOURCES = ["/pnc/safety_control"] as const;
const SAFETY_MONITOR_OVERLAY_SOURCES = ["/pnc/safety_monitor"] as const;
const SAFETY_GUARDIAN_OVERLAY_SOURCES = ["/pnc/safety_guardian"] as const;

export const LEGACY_INFO_OVERLAY_SOURCES: Record<string, readonly string[]> = {
  [INFO_OVERLAY_TOPIC_ALIASES.chassis]: CHASSIS_OVERLAY_SOURCES,
  "/debug_tool/chassis_overlay": CHASSIS_OVERLAY_SOURCES,
  [INFO_OVERLAY_TOPIC_ALIASES.planning]: PLANNING_OVERLAY_SOURCES,
  "/debug_tool/planning_overlay": PLANNING_OVERLAY_SOURCES,
  [INFO_OVERLAY_TOPIC_ALIASES.control]: CONTROL_OVERLAY_SOURCES,
  "/debug_tool/control_overlay": CONTROL_OVERLAY_SOURCES,
  [INFO_OVERLAY_TOPIC_ALIASES.safetyControl]: SAFETY_CONTROL_OVERLAY_SOURCES,
  "/debug_tool/safety_control_overlay": SAFETY_CONTROL_OVERLAY_SOURCES,
  [INFO_OVERLAY_TOPIC_ALIASES.safetyMonitor]: SAFETY_MONITOR_OVERLAY_SOURCES,
  "/debug_tool/safety_monitor_overlay": SAFETY_MONITOR_OVERLAY_SOURCES,
  [INFO_OVERLAY_TOPIC_ALIASES.safetyGuardianAlarm]: SAFETY_GUARDIAN_OVERLAY_SOURCES,
  "/debug_tool/safety_guardian_alarm_overlay": SAFETY_GUARDIAN_OVERLAY_SOURCES,
  [INFO_OVERLAY_TOPIC_ALIASES.safetyGuardianControl]: SAFETY_GUARDIAN_OVERLAY_SOURCES,
  "/debug_tool/safety_guardian_control_overlay": SAFETY_GUARDIAN_OVERLAY_SOURCES,
};

export function isLegacyInfoOverlayTopic(topicName: string | undefined): boolean {
  return topicName != undefined && topicName in LEGACY_INFO_OVERLAY_SOURCES;
}

export function getLegacyInfoOverlayTopics(topicName: string | undefined): readonly string[] {
  return topicName != undefined && isLegacyInfoOverlayTopic(topicName)
    ? (LEGACY_INFO_OVERLAY_SOURCES[topicName] ?? [])
    : [];
}

function getMessage(
  topic: string,
  messagesByTopic: Readonly<Record<string, MessageEvent>>,
): Obj | undefined {
  return messagesByTopic[topic]?.message as Obj | undefined;
}

// frameNow 仅作为 localization 时间不可用时的兜底基准（Sensorparam DelayTime / 交通灯新鲜度）。
// pub delay 的时间基准已切换为数据内 localization 时间（消息 receiveTime 是播放器机器时间，
// 回放时会退化成解析耗时，不再作为基准）。
function getFrameNowSec(
  messagesByTopic: Readonly<Record<string, MessageEvent>>,
): number | undefined {
  let maxSec: number | undefined;
  for (const event of Object.values(messagesByTopic)) {
    const receiveSec = event.receiveTime.sec + event.receiveTime.nsec / 1e9;
    if (maxSec == undefined || receiveSec > maxSec) {
      maxSec = receiveSec;
    }
  }
  return maxSec;
}

function getMessageTimestampSec(message: Obj | undefined): number | undefined {
  // 对齐 C++ planning_debug_tool，仅读取 common_header.timestamp_sec。
  // 允许 timestamp_sec === 0：proto3 未设置时默认 0，C++ 直接显示 epoch 时间。
  const commonTimestamp = Number(message?.common_header?.timestamp_sec);
  if (Number.isFinite(commonTimestamp) && commonTimestamp >= 0) {
    return commonTimestamp;
  }
  return undefined;
}

function getSequenceNumber(message: Obj | undefined): string {
  // 对齐 C++ planning_debug_tool，一律读取 common_header.sequence_num。
  // 不设 fallback 链：proto3 未设置时默认 0，C++ 直接输出 0；
  // 前端 fallback 到 header.seq 会导致与 C++ 值不一致。
  const commonSeq = message?.common_header?.sequence_num;
  return formatString(commonSeq, "0");
}

// 对齐 C++ PredictionLeadVehicleCallback：只有 psm_state 存在时才挑选 lead vehicle，
// 且必须命中 id == 99990 + psm.self_state.vehicle_pos - 1 的那一条，否则视为没有 lead vehicle。
// 前端旧实现直接取 prediction_lead_vehicle[0]，在多车场景下会选错车，导致 Deviation 偏差全错。
function getLeadVehicleEntry(message: Obj | undefined, psmState: Obj | undefined): Obj | undefined {
  if (!message) {
    return;
  }
  if (!psmState) {
    return;
  }
  const entries = Array.isArray(message.prediction_lead_vehicle)
    ? (message.prediction_lead_vehicle as Obj[])
    : null;
  if (!entries) {
    return;
  }
  const vehiclePos = Number(psmState.self_state?.vehicle_pos ?? 0);
  const expectedId = 99990 + vehiclePos - 1;
  return entries.find((entry) => Number(entry?.id) === expectedId);
}

function formatTimestamp(timestampSec: number | undefined): string {
  if (timestampSec == undefined || !Number.isFinite(timestampSec)) {
    return "—";
  }
  const date = new Date(timestampSec * 1000);
  const pad = (value: number, length = 2) => value.toString().padStart(length, "0");
  return (
    [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join("-") +
    "_" +
    [pad(date.getHours()), pad(date.getMinutes()), pad(date.getSeconds())].join(":") +
    "." +
    pad(date.getMilliseconds(), 3)
  );
}

function formatPubDelay(
  timestampSec: number | undefined,
  referenceNowSec: number | undefined,
): string {
  if (timestampSec == undefined || referenceNowSec == undefined) {
    return "—";
  }
  return `${Math.round((referenceNowSec - timestampSec) * 1000)}ms`;
}

function formatFixed(value: unknown, digits = 2): string {
  const num = typeof value === "boolean" ? (value ? 1 : 0) : Number(value ?? 0);
  return Number.isFinite(num) ? num.toFixed(digits) : (0).toFixed(digits);
}

function formatInt(value: unknown): string {
  // 对齐 C++ int() 强转，截断浮点数为整数
  const num = Number(value);
  return Number.isFinite(num) ? String(Math.trunc(num)) : "0";
}

function formatBool(value: unknown): string {
  return Boolean(value) ? "true" : "false";
}

function formatString(value: unknown, fallback = "—"): string {
  if (typeof value === "string" && value.length > 0) {
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  // protobuf uint64/int64 在 JS 里会被解码成 BigInt，必须单独处理，否则会回落到 fallback。
  if (typeof value === "bigint") {
    return value.toString();
  }
  return fallback;
}

function getPlanningScenarioName(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  switch (Number(value)) {
    case 0:
      return "LANE_FOLLOW";
    case 1:
      return "EMERGENCY_PULL_OVER";
    case 2:
      return "EMERGENCY_STOP";
    case 3:
      return "RAMP";
    case 4:
      return "PLATOON";
    case 5:
      return "VEHICLE_FOLLOW";
    case 6:
      return "PLATOON_TOLL_GATE";
    default:
      return formatString(value, "UNKNOWN");
  }
}

function getPlanningStageName(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  switch (Number(value)) {
    case 0:
      return "NO_STAGE";
    case 1:
      return "LANE_FOLLOW_DEFAULT_STAGE";
    case 2:
      return "RAMP_DEFAULT_STAGE";
    case 3:
      return "PLATOON_FOLLOW_STAGE";
    case 4:
      return "PLATOON_AUTONOMOUS_FOLLOW_STAGE";
    case 5:
      return "VEHICLE_FOLLOW_STAGE";
    case 6:
      return "EMERGENCY_PULL_OVER_LANE_CHANGE";
    case 7:
      return "EMERGENCY_PULL_OVER_SLOW_DOWN";
    case 8:
      return "EMERGENCY_PULL_OVER_APPROACH";
    case 9:
      return "EMERGENCY_PULL_OVER_STANDBY";
    case 10:
      return "EMERGENCY_STOP_RECENTER";
    case 11:
      return "EMERGENCY_STOP_APPROACH";
    case 12:
      return "EMERGENCY_STOP_STANDBY";
    case 13:
      return "TOLL_GATE_CREEP_STAGE";
    case 14:
      return "TOLL_GATE_STOP_STAGE";
    case 20:
      return "EMERGENCY_PULL_OVER_LANE_CHANGE";
    case 21:
      return "EMERGENCY_PULL_OVER_SLOW_DOWN";
    case 22:
      return "EMERGENCY_PULL_OVER_APPROACH";
    case 23:
      return "EMERGENCY_PULL_OVER_STANDBY";
    case 30:
      return "EMERGENCY_STOP_RECENTER";
    case 31:
      return "EMERGENCY_STOP_APPROACH";
    case 32:
      return "EMERGENCY_STOP_STANDBY";
    case 33:
      return "TOLL_GATE_CREEP_STAGE";
    case 34:
      return "TOLL_GATE_STOP_STAGE";
    default:
      return formatString(value, "UNKNOWN");
  }
}

function getPlanningTrajectoryName(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  switch (Number(value)) {
    case 0:
      return "NORMAL";
    case 1:
      return "PATH_FALLBACK";
    case 2:
      return "SPEED_FALLBACK";
    case 3:
      return "TRAJECTORY_FALLBACK";
    default:
      return formatString(value, "UNKNOWN");
  }
}

function getTurnSignalName(value: unknown): string {
  switch (Number(value)) {
    case 0:
      return "TURN_NONE";
    case 1:
      return "TURN_LEFT";
    case 2:
      return "TURN_RIGHT";
    default:
      return formatString(value, "UNKNOWN");
  }
}

function getIptsFuncModeReqName(value: unknown): string {
  switch (Number(value)) {
    case 0:
      return "0-NULL";
    case 1:
      return "1-LANE_CRUISE";
    case 2:
      return "2-TRAJECTORY_FOLLOW";
    default:
      return formatString(value, "UNKNOWN");
  }
}

// chassis_msgs/VehicleBodyInfo.proto HnpStatus（实测确认为该套枚举，非 ICAKey.HnpWorkStatus）
function getHnpWorkStatusName(value: unknown): string {
  switch (Number(value)) {
    case 0:
      return "HNP_OFF";
    case 1:
      return "HNP_REJECT";
    case 2:
      return "HNP_READY";
    case 3:
      return "HNP_CONTROL";
    case 4:
      return "HNP_MRM_1";
    case 5:
      return "HNP_MRM_2";
    case 6:
      return "HNP_MRM_3";
    case 7:
      return "HNP_FAILURE";
    default:
      return "HNP_UNKNOWN";
  }
}

function getHnpWorkStatusColor(value: unknown): string | undefined {
  const status = Number(value);
  if (status === 1 || status === 7) {
    return LEGACY_OVERLAY_COLOR_ERROR;
  }
  if (status >= 4 && status <= 6) {
    return LEGACY_OVERLAY_COLOR_WARNING;
  }
  return undefined;
}

function getTrafficLightColorName(value: unknown): string {
  switch (Number(value)) {
    case 0:
      return "RED";
    case 1:
      return "GREEN";
    case 2:
      return "YELLOW";
    default:
      return "UNKNOWN";
  }
}

function getLeadTurnSignalName(lightInfo: Obj | undefined): string {
  if (lightInfo?.left_turnlight_status && lightInfo?.right_turnlight_status) {
    return "Both";
  }
  if (lightInfo?.left_turnlight_status) {
    return "Left";
  }
  if (lightInfo?.right_turnlight_status) {
    return "Right";
  }
  return "None";
}

function getLeadTrailerStatusName(value: unknown): string {
  switch (Number(value)) {
    case 0:
      return "invalid";
    case 1:
      return "joined";
    case 2:
      return "not joined";
    default:
      return formatString(value, "unknown");
  }
}

function getPredictionManeuverName(value: unknown): string {
  switch (Number(value)) {
    case 0:
      return "UNKNOWN";
    case 1:
      return "STATIONARY";
    case 2:
      return "MOVING";
    case 3:
      return "LEFT_CHANGE";
    case 4:
      return "STRAIGHT";
    case 5:
      return "RIGHT_CHANGE";
    default:
      return formatString(value, "UNKNOWN");
  }
}

function getPlanningIptsFunctionModeName(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  switch (Number(value)) {
    case 0:
      return "NULL";
    case 1:
      return "LANE_CRUISE";
    case 2:
      return "PLATOON_FOLLOW";
    case 3:
      return "VEHICLE_FOLLOW";
    case 4:
      return "MRC";
    default:
      return formatString(value, "UNKNOWN");
  }
}

function getPlanningPatternName(patternType: unknown, platooningMode: unknown): string {
  const isPlatooning = patternType === "PLATOONING" || Number(patternType) === 1;
  if (patternType === "L2_PLUS" || Number(patternType) === 2) {
    return "L2_PLUS";
  }
  if (!isPlatooning) {
    return typeof patternType === "string" ? patternType : "Autonomy";
  }
  if (typeof platooningMode === "string") {
    return `Platoon - ${platooningMode}`;
  }
  switch (Number(platooningMode)) {
    case 0:
      return "Platoon - FOLLOW_MODE";
    case 1:
      return "Platoon - AUTONOMY_MODE";
    case 2:
      return "Platoon - EMERGENCY_MODE";
    case 3:
      return "Platoon - TAIL_JOINING";
    case 4:
      return "Platoon - MID_JOINING";
    case 5:
      return "Platoon - EXTERNAL_JOINING";
    case 6:
      return "Platoon - TAIL_DEPARTURE";
    case 7:
      return "Platoon - MID_DEPARTURE";
    default:
      return "Platoon";
  }
}

function getLateralShiftDirectionName(value: unknown): string {
  switch (Number(value)) {
    case 0:
      return "NONE";
    case 1:
      return "LEFT";
    case 2:
      return "RIGHT";
    default:
      return "NONE";
  }
}

function getLaneChangeStatusName(value: unknown): string {
  if (value == undefined) {
    return "LANE_FOLLOW";
  }
  if (typeof value === "string") {
    return value;
  }
  switch (Number(value)) {
    case 0:
      return "LANE_FOLLOW";
    case 2:
      return "LANE_CHANGE_PREPARE";
    case 3:
      return "LANE_CHANGE";
    default:
      return formatString(value, "UNKNOWN");
  }
}

function getLaneBorrowStatusName(value: unknown): string {
  if (value == undefined) {
    return "NONE";
  }
  if (typeof value === "string") {
    return value;
  }
  switch (Number(value)) {
    case 0:
      return "NONE";
    case 2:
      return "LEFT";
    case 3:
      return "RIGHT";
    default:
      return formatString(value, "UNKNOWN");
  }
}

function getEpbRequestName(value: unknown): string {
  switch (Number(value)) {
    case 1:
      return "TRUE";
    case 2:
      return "FALSE";
    default:
      return "INVALID";
  }
}

// epb_request: 1=TRUE→红，2=FALSE→正常，其余(含 0/未设置)→INVALID 橙
function getPlanningEpbRequestColor(value: unknown): string | undefined {
  switch (Number(value)) {
    case 1:
      return LEGACY_OVERLAY_COLOR_ERROR;
    case 2:
      return undefined;
    default:
      return LEGACY_OVERLAY_COLOR_WARNING;
  }
}

// 编队 inter dist（front_bumper_distance，m）：过近 <4m 红，过远 >30m 橙，缺失不判定
function getPlatoonInterDistColor(value: unknown): string | undefined {
  const dist = Number(value);
  if (value == undefined || !Number.isFinite(dist)) {
    return undefined;
  }
  if (dist < 4) {
    return LEGACY_OVERLAY_COLOR_ERROR;
  }
  if (dist > 30) {
    return LEGACY_OVERLAY_COLOR_WARNING;
  }
  return undefined;
}

function getHornRequestName(value: unknown): string {
  switch (Number(value)) {
    case 0:
      return "NONE";
    case 1:
      return "ELECTRIC";
    case 2:
      return "AIR";
    default:
      return formatString(value, "UNKNOWN");
  }
}

function getPlanningErrorCodeName(value: unknown): string {
  if (typeof value === "string" && value.length > 0) {
    return value;
  }
  const bigintSource =
    typeof value === "number" ||
    typeof value === "bigint" ||
    typeof value === "boolean" ||
    typeof value === "string"
      ? value
      : 0;
  let mask: bigint;
  try {
    mask = BigInt(bigintSource);
  } catch {
    return formatString(value, "0");
  }
  if (mask === 0n) {
    return "0";
  }
  const labels = PLANNING_ERROR_ENTRIES.filter((entry) => (mask & entry.value) !== 0n).map(
    (entry) => entry.label,
  );
  return labels.length > 0 ? labels.join(" | ") : mask.toString();
}

// planning error_code 位掩码：非 0 即视为错误（红），不做弱/强区分——
// 用户期望"error code 存在就是红色"，路由丢失（RoutingLost）等常态位也保持红。
function getPlanningErrorCodeColor(value: unknown): string | undefined {
  const bigintSource =
    typeof value === "number" ||
    typeof value === "bigint" ||
    typeof value === "boolean" ||
    typeof value === "string"
      ? value
      : 0;
  let mask: bigint;
  try {
    mask = BigInt(bigintSource);
  } catch {
    return undefined;
  }
  return mask === 0n ? undefined : LEGACY_OVERLAY_COLOR_ERROR;
}

function getPsmStateName(value: unknown): string {
  const num = Number(value);
  const names = [
    "OFF",
    "REJECT",
    "READY",
    "LEADER_JOIN_INVITATION",
    "LEADER_JOIN_COMMAND",
    "LEADER_JOIN_COMPLETE",
    "LEADER_PLATOONING",
    "LEADER_JOIN_FAILURE",
    "LEADER_LEAVE_MANOEUVRE",
    "LEADER_LEAVE_OPERATION",
    "LEADER_LEAVE_FAILURE",
    "FOLLOW_JOIN_OPERATION",
    "FOLLOW_JOIN_MANOEUVRE",
    "FOLLOW_PLATOONING",
    "FOLLOW_JOIN_FAILURE",
    "FOLLOW_LEAVE_MANOEUVRE",
    "FOLLOW_LEAVE_OPERATION",
    "FOLLOW_LEAVE_FAILURE",
    "FAILURE",
  ];
  return names[num] ?? formatString(value, "UNKNOWN");
}

function cloneStats(stats: DeviationStatistics): DeviationStatistics {
  return { ...stats };
}

function normalizeAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

function deviationStatsEqual(a: DeviationStatistics, b: DeviationStatistics): boolean {
  return (
    a.leftPositionError === b.leftPositionError &&
    a.meanPositionError === b.meanPositionError &&
    a.meanSpeedError === b.meanSpeedError &&
    a.positionError === b.positionError &&
    a.rightPositionError === b.rightPositionError &&
    a.speedError === b.speedError
  );
}

function isPoseValid(pose: { x: number; y: number } | undefined): boolean {
  return pose != undefined && (Math.abs(pose.x) > 1e-10 || Math.abs(pose.y) > 1e-10);
}

function transformVehicleToLocalCoord(
  xVeh: number,
  yVeh: number,
  thetaVeh: number,
  xLoc: number,
  yLoc: number,
  thetaLoc: number,
): { theta: number; x: number; y: number } {
  const xOffset = xLoc * Math.cos(thetaVeh) - yLoc * Math.sin(thetaVeh);
  const yOffset = yLoc * Math.cos(thetaVeh) + xLoc * Math.sin(thetaVeh);
  return {
    x: xVeh + xOffset,
    y: yVeh + yOffset,
    theta: normalizeAngle(thetaLoc + thetaVeh),
  };
}

function appendPose(
  history: PoseInfo[],
  pose: Omit<PoseInfo, "s">,
  trimOnAppend: boolean,
): PoseInfo[] {
  const last = history[history.length - 1];
  const s = last == undefined ? 0 : last.s + Math.hypot(pose.x - last.x, pose.y - last.y);
  if (last != undefined && s - last.s <= DEVIATION_SAMPLE_DISTANCE) {
    return history;
  }
  const next = [...history, { ...pose, s }];
  if (!trimOnAppend || next.length === 1) {
    return next;
  }
  const latest = next[next.length - 1]!;
  if (latest.s <= DEVIATION_HISTORY_DISTANCE + 1e-10) {
    return next;
  }
  const trimBeforeS = latest.s - DEVIATION_HISTORY_DISTANCE;
  const trimIndex = next.findIndex((item) => item.s >= trimBeforeS - 1e-10);
  const trimmed = trimIndex <= 0 ? next : next.slice(trimIndex);
  const offset = trimmed[0]?.s ?? 0;
  return trimmed.map((item) => ({ ...item, s: item.s - offset }));
}

function trimLeadPoseHistory(history: readonly PoseInfo[], nearestIndex: number): PoseInfo[] {
  const nearestPoint = history[nearestIndex];
  if (!nearestPoint || nearestPoint.s <= DEVIATION_HISTORY_DISTANCE + 1e-10) {
    return history as PoseInfo[];
  }
  const trimBeforeS = nearestPoint.s - DEVIATION_HISTORY_DISTANCE;
  const trimIndex = history.findIndex((item) => item.s >= trimBeforeS - 1e-10);
  const trimmed = trimIndex <= 0 ? history : history.slice(trimIndex);
  const offset = trimmed[0]?.s ?? 0;
  return trimmed.map((item) => ({ ...item, s: item.s - offset }));
}

function getEgoPose(
  localization: Obj | undefined,
): { theta: number; x: number; y: number } | undefined {
  if (!localization) {
    return;
  }
  if (RVIZ_USE_UTM_COORDINATE) {
    return {
      x: Number(localization.global_localize_result?.global_level?.mercator_x ?? 0),
      y: Number(localization.global_localize_result?.global_level?.mercator_y ?? 0),
      theta: Number(localization.global_localize_result?.global_level?.yaw ?? 0) + Math.PI / 2,
    };
  }
  return {
    x: Number(localization.local_localize_result?.position?.x ?? 0),
    y: Number(localization.local_localize_result?.position?.y ?? 0),
    theta: Number(localization.local_localize_result?.euler_ypr?.x ?? 0),
  };
}

function findNearestIndex(history: readonly PoseInfo[], x: number, y: number): number {
  let nearestIndex = 0;
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (const [index, point] of history.entries()) {
    const distance = Math.hypot(point.x - x, point.y - y);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearestIndex = index;
    }
  }
  return nearestIndex;
}

function findMatchPoint(history: readonly PoseInfo[], x: number, y: number): PoseInfo | undefined {
  if (history.length === 0) {
    return;
  }
  const nearestIndex = findNearestIndex(history, x, y);
  const startIndex = nearestIndex === 0 ? nearestIndex : nearestIndex - 1;
  const endIndex = nearestIndex + 1 >= history.length ? nearestIndex : nearestIndex + 1;
  const start = history[startIndex]!;
  const end = history[endIndex]!;
  if (startIndex === endIndex) {
    return start;
  }
  const v0x = x - start.x;
  const v0y = y - start.y;
  const v1x = end.x - start.x;
  const v1y = end.y - start.y;
  const v1Norm = Math.hypot(v1x, v1y);
  if (v1Norm === 0) {
    return start;
  }
  const deltaS = (v0x * v1x + v0y * v1y) / v1Norm;
  const denom = end.s - start.s;
  const ratio = denom === 0 ? 0 : deltaS / denom;
  return {
    x: (1 - ratio) * start.x + ratio * end.x,
    y: (1 - ratio) * start.y + ratio * end.y,
    theta: (1 - ratio) * start.theta + ratio * end.theta,
    s: (1 - ratio) * start.s + ratio * end.s,
  };
}

function getLeadPose(
  leadVehiclesMessage: Obj | undefined,
  psmState: Obj | undefined,
): { theta: number; x: number; y: number } | undefined {
  const leadVehicle = getLeadVehicleEntry(leadVehiclesMessage, psmState);
  if (!leadVehicle) {
    return;
  }
  const trajectories = Array.isArray(leadVehicle.prediction_obstacle?.prediction_trajectory)
    ? leadVehicle.prediction_obstacle.prediction_trajectory
    : [];
  const firstTrajectory = trajectories[0];
  const firstPoint = Array.isArray(firstTrajectory?.trajectory)
    ? firstTrajectory.trajectory[0]
    : undefined;
  if (!firstPoint?.path_point) {
    return;
  }
  let pose = {
    x: Number(firstPoint.path_point.x ?? 0),
    y: Number(firstPoint.path_point.y ?? 0),
    theta: Number(firstPoint.path_point.theta ?? 0),
  };
  if (RVIZ_USE_UTM_COORDINATE) {
    return pose;
  }
  const leadLocalization = leadVehiclesMessage?.local_localize_state;
  if (!leadLocalization) {
    return;
  }
  pose = transformVehicleToLocalCoord(
    Number(leadLocalization.x ?? 0),
    Number(leadLocalization.y ?? 0),
    Number(leadLocalization.theta ?? 0),
    pose.x,
    pose.y,
    pose.theta,
  );
  const obstacle = leadVehicle.prediction_obstacle?.perception_obstacle;
  const messageSource = Number(obstacle?.message_source ?? 0);
  const obstacleId = Number(obstacle?.id ?? 0);
  const towing = Number(leadVehicle.pred_v2v_hmi_veh_conf?.towing ?? 0);
  if ((messageSource === 2 || (messageSource === 1 && obstacleId === 0)) && towing !== 2) {
    return {
      x: pose.x + LEAD_LOCAL_SHIFT_DISTANCE * Math.cos(pose.theta),
      y: pose.y + LEAD_LOCAL_SHIFT_DISTANCE * Math.sin(pose.theta),
      theta: pose.theta,
    };
  }
  return pose;
}

export function updateLegacyOverlayRuntimeState(
  prev: LegacyOverlayRuntimeState,
  messagesByTopic: Readonly<Record<string, MessageEvent>>,
): LegacyOverlayRuntimeState {
  const localization = getMessage("/localization/output", messagesByTopic);
  const planning = getMessage("/pnc/planning", messagesByTopic);
  const emLanes = getMessage("/perception/em/lanes", messagesByTopic);
  const leadVehiclesMessage = getMessage("/perception/em/predictionleadervehicle", messagesByTopic);
  const psmState = getMessage("/psc/state_output", messagesByTopic);
  const leadVehicle = getLeadVehicleEntry(leadVehiclesMessage, psmState);

  // 更新交通灯时间戳（不依赖 localization）
  let next: LegacyOverlayRuntimeState = { ...prev };
  const trafficLights = getMessage("/perception/nn/tlr", messagesByTopic);
  if (trafficLights) {
    const tlTimestamp = getMessageTimestampSec(trafficLights) ?? 0;
    if (tlTimestamp > 0) {
      next.lastTrafficLightTimestamp = tlTimestamp;
    }
  }
  if (planning && emLanes) {
    const laneInfo = Array.isArray(emLanes.lane_info) ? (emLanes.lane_info as Obj[]) : [];
    const currentLane = laneInfo.find((lane) => lane?.lane_id === planning.lane_id);
    if (currentLane?.max_speed_limit != undefined) {
      next.lastPlanningSpeedLimit = Number(currentLane.max_speed_limit ?? 0);
    }
  }

  if (!localization) {
    return next.lastTrafficLightTimestamp === prev.lastTrafficLightTimestamp &&
      next.lastPlanningSpeedLimit === prev.lastPlanningSpeedLimit
      ? prev
      : next;
  }

  next = {
    ...next,
    ...prev,
    egoPoseHistory: prev.egoPoseHistory,
    leadPoseHistory: prev.leadPoseHistory,
    currentStats: cloneStats(prev.currentStats),
    allStats: cloneStats(prev.allStats),
  };

  const localizationTimestamp = getMessageTimestampSec(localization) ?? 0;
  const egoPose = getEgoPose(localization);
  if (
    egoPose &&
    isPoseValid(egoPose) &&
    Number.isFinite(localizationTimestamp) &&
    localizationTimestamp > 0 &&
    localizationTimestamp !== prev.lastLocalizationTimestamp
  ) {
    next = {
      ...next,
      prevLocalizationTimestamp: prev.lastLocalizationTimestamp,
      lastLocalizationTimestamp: localizationTimestamp,
      egoPoseHistory: appendPose(next.egoPoseHistory, egoPose, true),
    };
  }

  const leadTimestamp = getMessageTimestampSec(leadVehiclesMessage) ?? 0;
  const leadPose = getLeadPose(leadVehiclesMessage, psmState);
  // 不用 ?? 0：数据缺失时保留 undefined，避免用"假设停车"的 0 污染统计
  const matchedLeadSpeed = leadVehicle
    ? Number(leadVehicle.prediction_obstacle?.perception_obstacle?.velocity?.x)
    : undefined;
  let leadPoseHistory = next.leadPoseHistory;
  if (
    leadPose &&
    Number.isFinite(leadTimestamp) &&
    leadTimestamp > 0 &&
    leadTimestamp !== prev.lastLeadTimestamp
  ) {
    leadPoseHistory = appendPose(leadPoseHistory, leadPose, false);
  }

  if (matchedLeadSpeed != undefined && Number.isFinite(matchedLeadSpeed)) {
    next.lastMatchedLeadSpeed = matchedLeadSpeed;
  }
  if (leadVehicle && Number.isFinite(leadTimestamp) && leadTimestamp > 0) {
    next.lastLeadVehicle = leadVehicle;
    next.lastLeadVehicleTimestamp = leadTimestamp;
  }

  if (!leadVehicle) {
    if (next.lastMatchedLeadSpeed != undefined && Number.isFinite(next.lastMatchedLeadSpeed)) {
      const egoSpeed = Number(localization.local_localize_result?.velocity_in_vehicle?.x ?? 0);
      const speedError = egoSpeed - next.lastMatchedLeadSpeed;
      const nextSpeedSequence = prev.speedSequenceNum + 1;
      next.currentStats.speedError = speedError;
      next.allStats.speedError =
        Math.abs(prev.allStats.speedError) > Math.abs(speedError)
          ? prev.allStats.speedError
          : speedError;
      next.allStats.meanSpeedError =
        (prev.allStats.meanSpeedError * prev.speedSequenceNum + Math.abs(speedError)) /
        nextSpeedSequence;
      next.speedSequenceNum = nextSpeedSequence;
    }
    if (next.leadPoseHistory.length > 0 || next.lastLeadTimestamp != undefined) {
      next = {
        ...next,
        leadPoseHistory: [],
        lastLeadTimestamp: undefined,
      };
    }
    return next.egoPoseHistory === prev.egoPoseHistory &&
      next.lastLeadVehicle === prev.lastLeadVehicle &&
      next.lastLeadVehicleTimestamp === prev.lastLeadVehicleTimestamp &&
      next.leadPoseHistory === prev.leadPoseHistory &&
      next.lastLeadTimestamp === prev.lastLeadTimestamp &&
      next.lastLocalizationTimestamp === prev.lastLocalizationTimestamp &&
      next.prevLocalizationTimestamp === prev.prevLocalizationTimestamp &&
      next.lastPlanningSpeedLimit === prev.lastPlanningSpeedLimit &&
      next.lastTrafficLightTimestamp === prev.lastTrafficLightTimestamp &&
      deviationStatsEqual(next.currentStats, prev.currentStats) &&
      deviationStatsEqual(next.allStats, prev.allStats)
      ? prev
      : next;
  }

  if (
    leadPose &&
    isPoseValid(leadPose) &&
    Number.isFinite(leadTimestamp) &&
    leadTimestamp > 0 &&
    leadTimestamp !== prev.lastLeadTimestamp
  ) {
    next = {
      ...next,
      lastLeadTimestamp: leadTimestamp,
      leadPoseHistory,
    };
  }

  // 优先用当前领航车速度，数据缺失时回退到上次有效值（对齐 C++：lead_vehicle_ 无效时不更新统计）
  const effectiveLeadSpeed =
    matchedLeadSpeed != undefined && Number.isFinite(matchedLeadSpeed)
      ? matchedLeadSpeed
      : next.lastMatchedLeadSpeed;
  if (effectiveLeadSpeed != undefined && Number.isFinite(effectiveLeadSpeed)) {
    const egoSpeed = Number(localization.local_localize_result?.velocity_in_vehicle?.x ?? 0);
    const speedError = egoSpeed - effectiveLeadSpeed;
    const nextSpeedSequence = prev.speedSequenceNum + 1;
    next.currentStats.speedError = speedError;
    next.allStats.speedError =
      Math.abs(prev.allStats.speedError) > Math.abs(speedError)
        ? prev.allStats.speedError
        : speedError;
    next.allStats.meanSpeedError =
      (prev.allStats.meanSpeedError * prev.speedSequenceNum + Math.abs(speedError)) /
      nextSpeedSequence;
    next.speedSequenceNum = nextSpeedSequence;
  }

  if (!isPoseValid(egoPose) || next.leadPoseHistory.length === 0) {
    return next.egoPoseHistory === prev.egoPoseHistory &&
      next.lastLeadVehicle === prev.lastLeadVehicle &&
      next.lastLeadVehicleTimestamp === prev.lastLeadVehicleTimestamp &&
      next.leadPoseHistory === prev.leadPoseHistory &&
      next.lastLeadTimestamp === prev.lastLeadTimestamp &&
      next.lastLocalizationTimestamp === prev.lastLocalizationTimestamp &&
      next.prevLocalizationTimestamp === prev.prevLocalizationTimestamp &&
      next.speedSequenceNum === prev.speedSequenceNum &&
      next.lastPlanningSpeedLimit === prev.lastPlanningSpeedLimit &&
      next.lastTrafficLightTimestamp === prev.lastTrafficLightTimestamp &&
      deviationStatsEqual(next.currentStats, prev.currentStats) &&
      deviationStatsEqual(next.allStats, prev.allStats)
      ? prev
      : next;
  }
  const confirmedEgoPose = egoPose!;

  const nearestIndex = findNearestIndex(
    next.leadPoseHistory,
    confirmedEgoPose.x,
    confirmedEgoPose.y,
  );
  const trimmedLeadPoseHistory = trimLeadPoseHistory(next.leadPoseHistory, nearestIndex);
  if (trimmedLeadPoseHistory !== next.leadPoseHistory) {
    next = {
      ...next,
      leadPoseHistory: trimmedLeadPoseHistory,
    };
  }

  const matchPoint = findMatchPoint(next.leadPoseHistory, confirmedEgoPose.x, confirmedEgoPose.y);
  if (!matchPoint) {
    return next.egoPoseHistory === prev.egoPoseHistory &&
      next.lastLeadVehicle === prev.lastLeadVehicle &&
      next.lastLeadVehicleTimestamp === prev.lastLeadVehicleTimestamp &&
      next.leadPoseHistory === prev.leadPoseHistory &&
      next.lastLeadTimestamp === prev.lastLeadTimestamp &&
      next.lastLocalizationTimestamp === prev.lastLocalizationTimestamp &&
      next.prevLocalizationTimestamp === prev.prevLocalizationTimestamp &&
      next.speedSequenceNum === prev.speedSequenceNum &&
      next.lastPlanningSpeedLimit === prev.lastPlanningSpeedLimit &&
      next.lastTrafficLightTimestamp === prev.lastTrafficLightTimestamp &&
      deviationStatsEqual(next.currentStats, prev.currentStats) &&
      deviationStatsEqual(next.allStats, prev.allStats)
      ? prev
      : next;
  }

  const dx = confirmedEgoPose.x - matchPoint.x;
  const dy = confirmedEgoPose.y - matchPoint.y;
  let positionError = Math.hypot(dx, dy);
  const unsignedPositionError = positionError;
  const cross = dy * Math.cos(matchPoint.theta) - dx * Math.sin(matchPoint.theta);
  positionError = (cross > 0 ? 1 : -1) * positionError;
  // 对齐 C++ DataStatistics()：local 坐标模式下 theta_1_ 固定为 0，
  // projectedS 不使用 local_localize_result.euler_ypr.x。
  const projectedSHeading = RVIZ_USE_UTM_COORDINATE ? confirmedEgoPose.theta : 0;
  const projectedS =
    matchPoint.s + unsignedPositionError * Math.cos(projectedSHeading - matchPoint.theta);
  const leadFirst = next.leadPoseHistory[0];
  const leadLast = next.leadPoseHistory[next.leadPoseHistory.length - 1];
  if (leadFirst && leadLast && (projectedS < leadFirst.s - 0.5 || projectedS > leadLast.s + 0.5)) {
    return next.egoPoseHistory === prev.egoPoseHistory &&
      next.lastLeadVehicle === prev.lastLeadVehicle &&
      next.lastLeadVehicleTimestamp === prev.lastLeadVehicleTimestamp &&
      next.leadPoseHistory === prev.leadPoseHistory &&
      next.lastLeadTimestamp === prev.lastLeadTimestamp &&
      next.lastLocalizationTimestamp === prev.lastLocalizationTimestamp &&
      next.prevLocalizationTimestamp === prev.prevLocalizationTimestamp &&
      next.speedSequenceNum === prev.speedSequenceNum &&
      next.lastPlanningSpeedLimit === prev.lastPlanningSpeedLimit &&
      next.lastTrafficLightTimestamp === prev.lastTrafficLightTimestamp &&
      deviationStatsEqual(next.currentStats, prev.currentStats) &&
      deviationStatsEqual(next.allStats, prev.allStats)
      ? prev
      : next;
  }

  next.currentStats.positionError = positionError;
  next.currentStats.leftPositionError = positionError > 0 ? positionError : 0;
  next.currentStats.rightPositionError = positionError > 0 ? 0 : positionError;
  next.allStats.positionError =
    Math.abs(prev.allStats.positionError) > Math.abs(positionError)
      ? prev.allStats.positionError
      : positionError;
  next.allStats.leftPositionError =
    positionError > 0 && Math.abs(positionError) > Math.abs(prev.allStats.leftPositionError)
      ? positionError
      : prev.allStats.leftPositionError;
  next.allStats.rightPositionError =
    positionError < 0 && Math.abs(positionError) > Math.abs(prev.allStats.rightPositionError)
      ? positionError
      : prev.allStats.rightPositionError;
  const nextPositionSequence = prev.positionSequenceNum + 1;
  next.allStats.meanPositionError =
    (prev.allStats.meanPositionError * prev.positionSequenceNum + Math.abs(positionError)) /
    nextPositionSequence;
  next.positionSequenceNum = nextPositionSequence;
  return next.egoPoseHistory === prev.egoPoseHistory &&
    next.lastLeadVehicle === prev.lastLeadVehicle &&
    next.lastLeadVehicleTimestamp === prev.lastLeadVehicleTimestamp &&
    next.leadPoseHistory === prev.leadPoseHistory &&
    next.lastLeadTimestamp === prev.lastLeadTimestamp &&
    next.lastLocalizationTimestamp === prev.lastLocalizationTimestamp &&
    next.prevLocalizationTimestamp === prev.prevLocalizationTimestamp &&
    next.lastPlanningSpeedLimit === prev.lastPlanningSpeedLimit &&
    next.positionSequenceNum === prev.positionSequenceNum &&
    next.speedSequenceNum === prev.speedSequenceNum &&
    next.lastTrafficLightTimestamp === prev.lastTrafficLightTimestamp &&
    deviationStatsEqual(next.currentStats, prev.currentStats) &&
    deviationStatsEqual(next.allStats, prev.allStats)
    ? prev
    : next;
}

function buildControlOverlay(
  messagesByTopic: Readonly<Record<string, MessageEvent>>,
): LegacyOverlayLine[] | undefined {
  const control = getMessage("/pnc/control", messagesByTopic);
  if (!control) {
    return;
  }
  const localization = getMessage("/localization/output", messagesByTopic);
  const chassisInfo = getMessage("/data_interface/chassis/chassis_info", messagesByTopic);
  const vehicleBody = getMessage("/data_interface/chassis/vehicle_body", messagesByTopic);
  const yawRate =
    Number(localization?.local_localize_result?.angular_velocity_in_vehicle?.z ?? 0) * 57.3;
  const pitch = Number(localization?.local_localize_result?.euler_ypr?.y ?? 0) * 57.3;
  const debug = control.debug ?? {};
  const slDebug = debug.mpc_sl_debug ?? {};
  // pub delay 基准：最近一条 localization 的数据内时间；缺失时显示 —
  const referenceNowSec = getMessageTimestampSec(localization);

  const longitudinalDebug = debug.longitudinal_debug ?? {};
  const gearMap: Record<number, string> = { 1: "P", 2: "R", 3: "N", 4: "D" };

  const controlAccel = Number(control.acceleration ?? 0);
  const parkingBrakeEngaged = Number(control.parking_brake) === 1;
  // 转角口径：>70° 视为大转角问题（用户确认）；steering_actual 为 rad，前端换算为 deg（C++ 未换算是 bug）
  const steeringDeg = Number(control.steering ?? 0);
  const steeringActualDeg = (Number(chassisInfo?.steer_angle_actual ?? 0) * 180) / Math.PI;
  const steeringOffsetDeg = Number(debug.lateral_debug?.steering_offset ?? 0);
  // 方向盘零点偏移 >3° 提示需重新标零
  const steeringOffsetColor =
    Math.abs(steeringOffsetDeg) > 3 ? LEGACY_OVERLAY_COLOR_ERROR : undefined;
  // control 估计质量与底盘 EBS 质量差 >5000kg 视为有问题
  const massDelta =
    vehicleBody != undefined
      ? Math.abs(Number(control.vehicle_mass ?? 0) - Number(vehicleBody.vehicle_mass_kg ?? 0))
      : undefined;
  const massColor =
    massDelta != undefined && massDelta > 5000 ? LEGACY_OVERLAY_COLOR_ERROR : undefined;

  return [
    {
      text: `control timestamp: ${formatTimestamp(getMessageTimestampSec(control))} (pub delay: ${formatPubDelay(getMessageTimestampSec(control), referenceNowSec)})`,
    },
    { text: `wheel_torque: ${formatFixed(control.wheel_torque)} N·m` },
    chassisInfo
      ? { text: `wheel_torque_actual: ${formatFixed(chassisInfo.motor_torque_actual)} N·m` }
      : undefined,
    {
      text: `accelerate: ${formatFixed(control.acceleration)} m/s2`,
      color: controlAccel < 0 ? LEGACY_OVERLAY_COLOR_WARNING : undefined,
    },
    { text: `decelerate: ${formatFixed(control.decelerate)} m/s2` },
    { text: `compensating dec: ${formatFixed(longitudinalDebug.acc_after_phase_two)} m/s2` },
    {
      text: `compensating brake: ${formatBool(Number(longitudinalDebug.acc_after_phase_one) === 1)}`,
    },
    {
      text: `EPB brake: ${formatBool(parkingBrakeEngaged)}`,
      color: parkingBrakeEngaged ? LEGACY_OVERLAY_COLOR_ERROR : undefined,
    },
    { text: `yawrate: ${formatFixed(yawRate)} °` },
    {
      text: `standstill brake: ${formatBool(control.standstill_brake)}`,
      color: control.standstill_brake ? LEGACY_OVERLAY_COLOR_WARNING : undefined,
    },
    {
      text: `emergency brake: ${formatBool(control.emergency_brake_flag)}`,
      color: control.emergency_brake_flag ? LEGACY_OVERLAY_COLOR_ERROR : undefined,
    },
    { text: `pitch: ${formatFixed(pitch)} °` },
    { text: `gear cmd: ${gearMap[Number(control.gear_position)] ?? "unknown"}` },
    {
      text: `steering: ${formatFixed(control.steering)} °`,
      color: Math.abs(steeringDeg) > 70 ? LEGACY_OVERLAY_COLOR_ERROR : undefined,
    },
    chassisInfo
      ? {
          text: `steering_actual: ${formatFixed(steeringActualDeg)} °`,
          color: Math.abs(steeringActualDeg) > 70 ? LEGACY_OVERLAY_COLOR_ERROR : undefined,
        }
      : undefined,
    {
      text: `steering offset: ${formatFixed(debug.lateral_debug?.steering_offset)} °`,
      color: steeringOffsetColor,
    },
    {
      text: `estimated mass: ${formatFixed(control.vehicle_mass)} kg`,
      color: massColor,
    },
    {
      text: `estimated mass(ebs): ${formatFixed(vehicleBody?.vehicle_mass_kg)} kg`,
      color: massColor,
    },
    { text: `sl lon err: ${formatFixed(slDebug.mpc_s_error)} m` },
    { text: `lateral err: ${formatFixed(slDebug.mpc_l_error)} m` },
    { text: `speed err: ${formatFixed(slDebug.speed_error)} m/s` },
    { text: `heading err: ${formatFixed(Number(slDebug.heading_error ?? 0) * 57.3)} °` },
    { text: `matched kappa: ${formatFixed(slDebug.matched_point?.path_point?.kappa, 6)}` },
    { text: `matched acc: ${formatFixed(slDebug.matched_point?.a)} m/s2` },
    { text: `solver status: ${formatString(slDebug.solve_status, "0")}` },
    {
      text: `error_code: ${formatString(control.error_code, "0")}`,
      color: Number(control.error_code) !== 0 ? LEGACY_OVERLAY_COLOR_ERROR : undefined,
    },
    { text: `sequence number: ${getSequenceNumber(control)}` },
    { text: `Version: ${formatString(control.common_header?.version, "")}` },
  ].filter((line): line is LegacyOverlayLine => line != undefined);
}

function buildPlanningOverlay(
  messagesByTopic: Readonly<Record<string, MessageEvent>>,
  runtimeState: LegacyOverlayRuntimeState,
): LegacyOverlayLine[] | undefined {
  const planning = getMessage("/pnc/planning", messagesByTopic);
  if (!planning) {
    return;
  }
  const localization = getMessage("/localization/output", messagesByTopic);
  const maxSpeedLimit = runtimeState.lastPlanningSpeedLimit;
  // pub delay 基准：最近一条 localization 的数据内时间；缺失时显示 —
  const referenceNowSec = getMessageTimestampSec(localization);
  const obstacleDecision = Array.isArray(planning.obstalce_decision)
    ? planning.obstalce_decision[0]
    : undefined;
  const vehicleSpeed = Number(localization?.local_localize_result?.velocity_in_vehicle?.x ?? 0);
  const thw = 2.8;
  const safeDistance = 10.0;
  let obstacleText = "target_obstacle id: None, x: None, type: None";
  if (obstacleDecision) {
    const decisionType = Number(obstacleDecision.decision_type ?? 0);
    const baseX = Number(obstacleDecision.fence_point?.x ?? 0);
    const extra = vehicleSpeed * thw + safeDistance;
    const distance =
      decisionType === 4
        ? baseX - extra
        : decisionType === 1
          ? baseX + safeDistance
          : baseX + extra;
    const typeMap = ["ignore", "stop", "follow", "yield", "overtake", "nudge"];
    obstacleText = `target_obs_id: ${formatString(obstacleDecision.id, "0")}, x: ${formatFixed(distance, 2)}, type: ${typeMap[decisionType] ?? "ignore"}`;
  }

  const isPlatoon = planning.pattern_type === "PLATOONING" || Number(planning.pattern_type) === 1;
  const platoonStatus = planning.join_platoon_status;
  const planningLabel = getPlanningPatternName(planning.pattern_type, planning.platooning_mode);

  const iptsMode = Number(planning.ipts_function_mode ?? 0);
  return [
    {
      text: `IPTS_function_mode: ${getPlanningIptsFunctionModeName(planning.ipts_function_mode)}`,
      // NULL(0)→红，MRC(4)→橙，其余正常
      color:
        iptsMode === 0
          ? LEGACY_OVERLAY_COLOR_ERROR
          : iptsMode === 4
            ? LEGACY_OVERLAY_COLOR_WARNING
            : undefined,
    },
    { text: `Planning: ${planningLabel}` },
    {
      text: `timestamp: ${formatTimestamp(getMessageTimestampSec(planning))} (pub delay: ${formatPubDelay(getMessageTimestampSec(planning), referenceNowSec)})`,
    },
    ...(isPlatoon && platoonStatus
      ? [
          {
            text: `THW: ${formatFixed(platoonStatus.time_headway, 1)}s , speed diff: ${formatFixed(platoonStatus.speed_difference, 1)}kph , inter dist: ${formatFixed(platoonStatus.front_bumper_distance, 1)}m`,
            // inter dist = join_platoon_status.front_bumper_distance（前保险杠间距，m）：
            // 过近 <4m 红（追尾风险），过远 >30m 橙（队距过大）；字段缺失时不着色
            color: getPlatoonInterDistColor(platoonStatus.front_bumper_distance),
          },
          {
            text: `${platoonStatus.is_in_same_lane ? "In Same Lane" : "Not In Same Lane"} , ${platoonStatus.has_blocking_obstacles ? "Blocked" : "Not Blocked"}`,
          },
        ]
      : []),
    { text: `scenario_type: ${getPlanningScenarioName(planning.scenario_type)}` },
    { text: `stage_type: ${getPlanningStageName(planning.stage_type)}` },
    { text: `trajectory_type: ${getPlanningTrajectoryName(planning.trajectory_type)}` },
    {
      text: `target_lane_id: ${formatString(planning.target_lane_id, "0")},   ego lane_id: ${formatString(planning.lane_id, "0")}`,
    },
    {
      text: `is_replan: ${formatBool(planning.is_replan)},    ${formatString(planning.replan_reason, "")}`,
    },
    {
      text: `lat_shift id: ${formatString(planning.lateral_shift_obstacle?.id, "")} dir: ${getLateralShiftDirectionName(planning.lateral_shift_obstacle?.direction)} dis: ${formatFixed(planning.lateral_shift_obstacle?.distance)}`,
      // direction 非 NONE（正在横向避让）→ 橙
      color:
        Number(planning.lateral_shift_obstacle?.direction ?? 0) !== 0
          ? LEGACY_OVERLAY_COLOR_WARNING
          : undefined,
    },
    {
      text: `lane_change status: ${getLaneChangeStatusName(planning.lane_change_status?.status)} path_id: ${formatString(planning.lane_change_status?.path_id, "0")}`,
    },
    {
      text: `lane_borrow_status: ${getLaneBorrowStatusName(planning.lane_borrow_status?.side_pass_direction)}, Nudge Obtacle: ${formatString(planning.lane_borrow_status?.front_static_obstacle_id, "0")}`,
    },
    {
      text: `turn_signal: ${getTurnSignalName(planning.turn_signal)},    emergency_light: ${Boolean(planning.emergency_light) ? "TRUE" : "FALSE"}`,
      color: planning.emergency_light ? LEGACY_OVERLAY_COLOR_WARNING : undefined,
    },
    {
      text: `EPB: ${getEpbRequestName(planning.epb_request)}, HORN: ${getHornRequestName(planning.horn_request)}`,
      // epb_request 1=TRUE 红，2=FALSE 正常，其余 INVALID 橙
      color: getPlanningEpbRequestColor(planning.epb_request),
    },
    {
      text: `temporary_stop_request: ${formatBool(planning.temporary_stop_request)}`,
      color: planning.temporary_stop_request ? LEGACY_OVERLAY_COLOR_WARNING : undefined,
    },
    {
      text: `collision_risk: ${formatBool(planning.collision_risk)}`,
      color: planning.collision_risk ? LEGACY_OVERLAY_COLOR_ERROR : undefined,
    },
    {
      text: `target_speed: ${formatFixed(planning.target_speed)} (${formatFixed(Number(planning.target_speed ?? 0) * 3.6, 0)}km/h) limit_speed: ${formatFixed(maxSpeedLimit, 0)} km/h`,
    },
    { text: obstacleText },
    { text: `min_stop_distance: ${formatFixed(planning.min_stop_distance)} m` },
    planning.estop?.is_estop
      ? {
          text: `is_estop: true, reason: ${formatString(planning.estop.reason, "")}`,
          color: LEGACY_OVERLAY_COLOR_ERROR,
        }
      : undefined,
    { text: `Version: ${formatString(planning.common_header?.version, "")}` },
    {
      text: `error_code: ${getPlanningErrorCodeName(planning.error_code)}`,
      color: getPlanningErrorCodeColor(planning.error_code),
    },
  ].filter((line): line is LegacyOverlayLine => line != undefined);
}

function buildSafetyOverlay(
  topic: "/pnc/safety_control" | "/pnc/safety_monitor",
  messagesByTopic: Readonly<Record<string, MessageEvent>>,
): LegacyOverlayLine[] | undefined {
  const safety = getMessage(topic, messagesByTopic);
  if (!safety) {
    return;
  }
  const lines: LegacyOverlayLine[] = [
    ...(topic === "/pnc/safety_control" ? [{ text: "SafetyControlInfo:" }] : []),
    { text: `risk_type: ${formatString(safety.risk_type, "0")}` },
    { text: `risk_level: ${formatString(safety.risk_level, "0")}` },
  ];
  if (topic === "/pnc/safety_control") {
    lines.push({
      text: `emergency_brake_required: ${formatFixed(safety.emergency_brake_required)}`,
    });
    lines.push({ text: `decelerate: ${formatFixed(safety.decelerate)} m/s2` });
    lines.push({
      text: `emergency_steer_required: ${formatFixed(safety.emergency_steering_required)}`,
    });
    lines.push({ text: `steering_angle_deg: ${formatFixed(safety.steering)}` });
  }
  lines.push({ text: `sequence number: ${formatString(safety.header?.seq, "0")}` });
  lines.push({ text: `error_code: ${formatString(safety.error_code, "0")}` });
  if (topic === "/pnc/safety_control") {
    const scDebug = safety.safety_control_debug;
    lines.push({ text: `obs id: ${formatString(scDebug?.target_obstacle_id, "0")}` });
    lines.push({ text: `obs distance: ${formatFixed(scDebug?.current_distance)}` });
    lines.push({ text: `d_min: ${formatFixed(scDebug?.d_min)}` });
    lines.push({ text: `ltcp_obs_x: ${formatFixed(scDebug?.reserved_8)}` });
    lines.push({ text: `ltcp_obs_y: ${formatFixed(scDebug?.reserved_9)}` });
    lines.push({
      text: `aes_lon_distance_buffer: ${formatFixed(scDebug?.aes_lon_distance_buffer)}`,
    });
    lines.push({
      text: `aes_lat_distance_buffer: ${formatFixed(scDebug?.aes_lat_distance_buffer)}`,
    });
    lines.push({
      text: `aeb_lon_distance_buffer: ${formatFixed(scDebug?.aeb_lon_distance_buffer)}`,
    });
  }
  return lines;
}

// ── Safety Guardian Overlay ────────────────────────────────────────────────
// safety_guardian_msgs.msg.SafetyGuardian → 两列独立卡片（对齐 /pnc/safety_guardian）：
// 「Safety Guardian 报警」列只保留激活字段，「Safety Guardian 控制」列 = control 字段。
// 每列一个 overlay item，均为单列多行文本。

const SAFETY_GUARDIAN_CONTROL_FIELDS = [
  "emergency_brake_required",
  "emergency_steering_required",
  "decelerate",
  "steering",
] as const;

const SAFETY_GUARDIAN_COLOR_NORMAL = "#90a4ae";
const SAFETY_GUARDIAN_COLOR_ALARM = "#ff8000";
const SAFETY_GUARDIAN_COLOR_EMERGENCY = "#ff0000";

function formatGuardianFlag(value: unknown): string {
  return value === true || value === 1 ? "1" : "0";
}

function isGuardianAlarmActive(value: unknown): boolean {
  return value === true || value === 1;
}

function formatGuardianControlValue(value: unknown): string {
  return typeof value === "boolean" ? formatGuardianFlag(value) : formatFixed(value);
}

function buildSafetyGuardianAlarmOverlay(
  messagesByTopic: Readonly<Record<string, MessageEvent>>,
): LegacyOverlayLine[] | undefined {
  const guardian = getMessage("/pnc/safety_guardian", messagesByTopic);
  if (!guardian) {
    return;
  }
  const alarms = (guardian.alarms as Obj | undefined) ?? {};
  const activeAlarms = Object.entries(alarms)
    .filter(([, value]) => isGuardianAlarmActive(value))
    .map(([name]) => ({ text: `${name}: 1` }));
  return activeAlarms.length > 0 ? activeAlarms : [{ text: "没有激活项" }];
}

function buildSafetyGuardianControlOverlay(
  messagesByTopic: Readonly<Record<string, MessageEvent>>,
): LegacyOverlayLine[] | undefined {
  const guardian = getMessage("/pnc/safety_guardian", messagesByTopic);
  if (!guardian) {
    return;
  }
  const control = (guardian.control as Obj | undefined) ?? {};
  return SAFETY_GUARDIAN_CONTROL_FIELDS.map((name) => ({
    text: `${name}: ${formatGuardianControlValue(control[name])}`,
  }));
}

export function getLegacyInfoOverlayColor(
  topicName: string,
  messagesByTopic: Readonly<Record<string, MessageEvent>>,
): string | undefined {
  const safetyTopic =
    topicName === INFO_OVERLAY_TOPIC_ALIASES.safetyControl ||
    topicName === "/debug_tool/safety_control_overlay"
      ? "/pnc/safety_control"
      : topicName === INFO_OVERLAY_TOPIC_ALIASES.safetyMonitor ||
          topicName === "/debug_tool/safety_monitor_overlay"
        ? "/pnc/safety_monitor"
        : topicName === INFO_OVERLAY_TOPIC_ALIASES.safetyGuardianAlarm ||
            topicName === "/debug_tool/safety_guardian_alarm_overlay" ||
            topicName === INFO_OVERLAY_TOPIC_ALIASES.safetyGuardianControl ||
            topicName === "/debug_tool/safety_guardian_control_overlay"
          ? "/pnc/safety_guardian"
          : undefined;
  if (safetyTopic == undefined) {
    return undefined;
  }

  const safety = getMessage(safetyTopic, messagesByTopic);
  if (safety == undefined) {
    return undefined;
  }

  // safety_guardian_msgs.msg.SafetyGuardian：报警列/控制列两张卡片共用同一颜色规则。
  // 紧急制动/转向请求优先于普通报警，红色 > 橙色 > 默认灰色。
  if (safetyTopic === "/pnc/safety_guardian") {
    const control = safety.control as Obj | undefined;
    if (
      Boolean(control?.emergency_brake_required) ||
      Boolean(control?.emergency_steering_required)
    ) {
      return SAFETY_GUARDIAN_COLOR_EMERGENCY;
    }
    const alarms = safety.alarms as Obj | undefined;
    if (Object.values(alarms ?? {}).some(isGuardianAlarmActive)) {
      return SAFETY_GUARDIAN_COLOR_ALARM;
    }
    return SAFETY_GUARDIAN_COLOR_NORMAL;
  }

  const riskLevel = safety.risk_level ?? 0;
  const isTriggered =
    typeof riskLevel === "string"
      ? riskLevel !== "NO_RISK" && riskLevel !== "SAFE"
      : Number(riskLevel) > 0;
  if (safetyTopic === "/pnc/safety_control") {
    return isTriggered ? "#ff0000" : "#90a4ae";
  }
  return isTriggered ? "#ff8000" : "#90a4ae";
}

function buildChassisOverlay(
  messagesByTopic: Readonly<Record<string, MessageEvent>>,
  runtimeState: LegacyOverlayRuntimeState,
  currentTimeSec?: number,
): LegacyOverlayLine[] | undefined {
  const localization = getMessage("/localization/output", messagesByTopic);
  if (!localization) {
    return;
  }

  const vehicleBody = getMessage("/data_interface/chassis/vehicle_body", messagesByTopic);
  const psm = getMessage("/psc/state_output", messagesByTopic);
  const leadVehicleMessage = getMessage("/perception/em/predictionleadervehicle", messagesByTopic);
  const leadVehicle = getLeadVehicleEntry(leadVehicleMessage, psm);
  const displayLeadVehicle = leadVehicle ?? runtimeState.lastLeadVehicle;
  const displayLeadVehicleTimestamp =
    leadVehicle != undefined
      ? getMessageTimestampSec(leadVehicleMessage)
      : runtimeState.lastLeadVehicleTimestamp;
  const v2vLead = getMessage("/v2v/localization/output", messagesByTopic);
  const sensorParam = getMessage("/sensorparam", messagesByTopic);
  const emLanes = getMessage("/perception/em/lanes", messagesByTopic);
  const prediction = getMessage("/perception/em/prediction", messagesByTopic);
  const trafficLights = getMessage("/perception/nn/tlr", messagesByTopic);
  const tollAccess = getMessage("/perception/nn/tan", messagesByTopic);
  const frameNow = getFrameNowSec(messagesByTopic) ?? 0;
  // pub delay / 新鲜度统一以数据内时间为准：最新 localization 的 timestamp_sec；
  // 缺失时回退 currentTimeSec ?? frameNow（见"pub delay 时间基准"需求记录）
  const localizationNowSec = getMessageTimestampSec(localization);
  const overlayNowSec = localizationNowSec ?? currentTimeSec ?? frameNow;
  const accel = Number(localization.local_localize_result?.linear_acceleration_in_vehicle?.x ?? 0);
  const localizationSpeedLine = `v: ${formatFixed(localization.local_localize_result?.velocity_in_vehicle?.x)} m/s (${formatFixed(Number(localization.local_localize_result?.velocity_in_vehicle?.x ?? 0) * 3.6, 0)} km/h), a: ${formatFixed(accel)} m/s2`;

  const lines: LegacyOverlayLine[] = [
    { text: "Localization:" },
    { text: `timestamp: ${formatTimestamp(getMessageTimestampSec(localization))}` },
    {
      text: ` (pub delay: ${formatPubDelay(
        getMessageTimestampSec(localization),
        runtimeState.prevLocalizationTimestamp,
      )})`,
    },
    {
      text: `lane_id: ${formatString(localization.global_localize_result?.lane_level?.lane_id, "0")}`,
    },
    {
      text: `lon: ${formatFixed(localization.global_localize_result?.global_level?.longitude, 6)}, lat: ${formatFixed(localization.global_localize_result?.global_level?.latitude, 6)}`,
    },
    {
      text: `local ( ${formatFixed(localization.local_localize_result?.position?.x)}, ${formatFixed(localization.local_localize_result?.position?.y)}, ${formatFixed(localization.local_localize_result?.euler_ypr?.x)} )`,
    },
    {
      text: `UTM ( ${formatFixed(localization.global_localize_result?.global_level?.mercator_x)}, ${formatFixed(localization.global_localize_result?.global_level?.mercator_y)}, ${formatFixed(Number(localization.global_localize_result?.global_level?.yaw ?? 0) + Math.PI / 2)} )`,
    },
    {
      text: `global state: ${formatInt(localization.global_localize_state)}`,
      // AHRS 枚举（LocalizeOutput.proto）：仅 10 为定位就绪态，其余一律标橙
      color:
        Number(localization.global_localize_state) !== 10
          ? LEGACY_OVERLAY_COLOR_WARNING
          : undefined,
    },
    {
      text: `prediction error_code: ${formatInt(prediction?.error_code)}`,
      color: Number(prediction?.error_code) !== 0 ? LEGACY_OVERLAY_COLOR_ERROR : undefined,
    },
    {
      text: localizationSpeedLine,
      color: accel < 0 ? LEGACY_OVERLAY_COLOR_WARNING : undefined,
    },
  ];

  if (vehicleBody) {
    lines.push({
      text: `trailer status: ${vehicleBody.is_trailer_jointed ? "jointed" : "no jointed"}`,
    });
    const hnpStatus = Number(vehicleBody.hnp_work_status ?? 0);
    lines.push({
      text: `HNP status: ${formatInt(vehicleBody.hnp_work_status)} (${getHnpWorkStatusName(hnpStatus)})`,
      // REJECT/FAILURE 红，MRM_1~3 橙，OFF/READY/CONTROL 正常
      color: getHnpWorkStatusColor(hnpStatus),
    });
    lines.push({
      text: `IptsFuncModeReq: ${getIptsFuncModeReqName(vehicleBody.leader_vehicle_mode_req)}`,
    });
  }

  if (psm) {
    lines.push({ text: "" });
    lines.push({ text: `PSM State: ${getPsmStateName(psm.self_state?.psm_state)}` });
    lines.push({ text: `Vehicle ID: ${formatString(psm.self_state?.vehicle_id, "")}` });
    lines.push({
      text: `Target speed: ${formatFixed(psm.target_speed, 0)}km/h, THW: ${formatFixed(psm.target_time_headway, 1)}s`,
    });
    lines.push({ text: `PSM timestamp: ${formatTimestamp(getMessageTimestampSec(psm))}` });
  }

  if (displayLeadVehicle || v2vLead) {
    lines.push({ text: "" });
    lines.push({
      text: `Lead Vehicle Info (${displayLeadVehicle ? "Predicition" : "V2V-Localize"})`,
    });
    if (displayLeadVehicle) {
      const obstacle = displayLeadVehicle.prediction_obstacle?.perception_obstacle ?? {};
      const speed = Math.hypot(
        Number(obstacle.velocity?.x ?? 0),
        Number(obstacle.velocity?.y ?? 0),
      );
      const trajectories = Array.isArray(
        displayLeadVehicle.prediction_obstacle?.prediction_trajectory,
      )
        ? displayLeadVehicle.prediction_obstacle.prediction_trajectory
        : [];
      const firstTrajectory = trajectories[0];
      const firstPoint = Array.isArray(firstTrajectory?.trajectory)
        ? firstTrajectory.trajectory[0]
        : undefined;
      lines.push({ text: `timestamp: ${formatTimestamp(displayLeadVehicleTimestamp)}` });
      if (firstPoint?.path_point) {
        lines.push({
          text: `local ( ${formatFixed(displayLeadVehicle.local_localize_state?.x)}, ${formatFixed(displayLeadVehicle.local_localize_state?.y)}, ${formatFixed(displayLeadVehicle.local_localize_state?.theta)} )`,
        });
        lines.push({
          text: `UTM ( ${formatFixed(firstPoint.path_point.x)}, ${formatFixed(firstPoint.path_point.y)}, ${formatFixed(firstPoint.path_point.theta)} )`,
        });
      }
      const leadAccel = Number(obstacle.v2v_chassis_acceleration ?? 0);
      lines.push({
        text: `v: ${formatFixed(speed)} m/s (${formatFixed(speed * 3.6, 0)} km/h), a: ${formatFixed(leadAccel)} m/s2`,
        color: leadAccel < 0 ? LEGACY_OVERLAY_COLOR_WARNING : undefined,
      });
      lines.push({
        text: `motor_torque_actual: ${formatFixed(displayLeadVehicle.chassis_info?.motor_torque_actual)} Nm`,
      });
      lines.push({ text: `message source: ${formatInt(obstacle.message_source)}` });
      lines.push({
        text: `TurnSignal: ${getLeadTurnSignalName(displayLeadVehicle.veh_body_info?.light_info)}, Trailer: ${getLeadTrailerStatusName(displayLeadVehicle.pred_v2v_hmi_veh_conf?.towing)}`,
      });
      lines.push({
        text: `Maneuver: ${getPredictionManeuverName(firstTrajectory?.maneuver_type)}`,
      });
      if (v2vLead) {
        lines.push({
          text: `global state: ${formatInt(v2vLead.global_localize_state)}`,
          // 与自车同规则：AHRS 枚举仅 10(FUSE_ALL_GOOD) 为就绪态
          color:
            Number(v2vLead.global_localize_state) !== 10 ? LEGACY_OVERLAY_COLOR_WARNING : undefined,
        });
      }
    } else if (v2vLead) {
      lines.push({ text: `timestamp: ${formatTimestamp(getMessageTimestampSec(v2vLead))}` });
      lines.push({
        text: `local ( ${formatFixed(v2vLead.local_localize_result?.position?.x)}, ${formatFixed(v2vLead.local_localize_result?.position?.y)}, ${formatFixed(v2vLead.local_localize_result?.euler_ypr?.x)} )`,
      });
      lines.push({
        text: `UTM ( ${formatFixed(v2vLead.global_localize_result?.global_level?.mercator_x)}, ${formatFixed(v2vLead.global_localize_result?.global_level?.mercator_y)}, ${formatFixed(Number(v2vLead.global_localize_result?.global_level?.yaw ?? 0) + Math.PI / 2)} )`,
      });
      const v2vLeadAccel = Number(
        v2vLead.local_localize_result?.linear_acceleration_in_vehicle?.x ?? 0,
      );
      lines.push({
        text: `v: ${formatFixed(v2vLead.local_localize_result?.velocity_in_vehicle?.x)} m/s (${formatFixed(Number(v2vLead.local_localize_result?.velocity_in_vehicle?.x ?? 0) * 3.6, 0)} km/h), a: ${formatFixed(v2vLeadAccel)} m/s2`,
        color: v2vLeadAccel < 0 ? LEGACY_OVERLAY_COLOR_WARNING : undefined,
      });
    }
  }

  const sensorHeaderTimestampSec = Number(sensorParam?.header?.timestamp_sec);
  const sensorDelaySec =
    sensorParam != undefined && Number.isFinite(sensorHeaderTimestampSec)
      ? overlayNowSec - sensorHeaderTimestampSec
      : undefined;
  lines.push({ text: "" });
  lines.push({ text: "Deviation Statistics:" });
  lines.push({ text: "All Time:" });
  lines.push({
    text: `....Max Pose: ${formatFixed(runtimeState.allStats.positionError)}m, (Left: ${formatFixed(
      runtimeState.allStats.leftPositionError,
    )}, Right: ${formatFixed(runtimeState.allStats.rightPositionError)}), Mean Pose: ${formatFixed(
      runtimeState.allStats.meanPositionError,
    )}m`,
  });
  lines.push({
    text: `....Max Speed: ${formatFixed(runtimeState.allStats.speedError)}m/s, Mean Speed: ${formatFixed(
      runtimeState.allStats.meanSpeedError,
    )}m/s`,
  });
  lines.push({ text: "Current Time:" });
  lines.push({
    text: `....Pose: ${formatFixed(runtimeState.currentStats.positionError)}m, Speed: ${formatFixed(
      runtimeState.currentStats.speedError,
    )}m/s`,
  });
  lines.push({ text: "" });
  if (sensorParam) {
    const carId = formatString(sensorParam.car_id, "");
    lines.push({
      text:
        sensorDelaySec != undefined
          ? `Sensorparam: ${carId}, DelayTime: ${formatFixed(sensorDelaySec, 2)}s.`
          : `Sensorparam: ${carId}, DelayTime: —`,
    });
  } else {
    lines.push({
      text: "Sensorparam: Lost!",
      color: LEGACY_OVERLAY_COLOR_WARNING,
    });
  }
  const emLaneSource = String(emLanes?.common_header?.common_frame_id ?? "");
  const emLaneTimestampSec = getMessageTimestampSec(emLanes);
  const emLaneFrozen =
    emLanes != undefined &&
    emLaneTimestampSec != undefined &&
    overlayNowSec - emLaneTimestampSec > 1.0;
  lines.push({
    text: `Emlane source: ${formatString(emLanes?.common_header?.common_frame_id, "")}, quality: ${formatString(emLanes?.common_header?.sequence_num, "0")}`,
    // quality 冻结（>1s 无新消息）红优先；source 非 hdmap 橙
    color: emLaneFrozen
      ? LEGACY_OVERLAY_COLOR_ERROR
      : emLanes != undefined && emLaneSource !== "hdmap"
        ? LEGACY_OVERLAY_COLOR_WARNING
        : undefined,
  });
  lines.push({ text: "" });
  lines.push({ text: "Traffic_light:" });
  if (
    Array.isArray(trafficLights?.objects) &&
    trafficLights.objects.length > 0 &&
    runtimeState.lastTrafficLightTimestamp > 0 &&
    overlayNowSec - runtimeState.lastTrafficLightTimestamp < 0.5
  ) {
    for (const light of trafficLights.objects) {
      lines.push({
        text: `Color: ${getTrafficLightColorName(light?.type?.type)}, lane_ids: ${formatString(light?.box3d?.version, "")}`,
      });
    }
  } else {
    lines.push({ text: "Color: Loss" });
  }
  const tollAccessTimestamp = getMessageTimestampSec(tollAccess);
  if (
    tollAccess?.toll_gate &&
    tollAccessTimestamp != undefined &&
    overlayNowSec - tollAccessTimestamp < 1.0
  ) {
    lines.push({ text: "" });
    lines.push({
      text: `Toll gate info, in_plaza: ${formatString(tollAccess.toll_gate.in_plaza, "0")}, in_lane: ${formatString(tollAccess.toll_gate.in_lane, "0")}`,
    });
    lines.push({
      text: `barrier arm visible: ${formatString(tollAccess.toll_gate.barrier_arm_visible, "0")}, barrier_arm_raised: ${formatString(tollAccess.toll_gate.barrier_arm_raised, "0")}`,
    });
  }
  return lines;
}

// 返回按行组织的 legacy overlay 内容，每行可独立着色（chassis/planning/control 带色，
// safety 系列无行级色，整卡颜色仍由 getLegacyInfoOverlayColor 决定）。
export function buildLegacyInfoOverlayLines(
  topicName: string,
  messagesByTopic: Readonly<Record<string, MessageEvent>>,
  runtimeState: LegacyOverlayRuntimeState,
  currentTimeSec?: number,
): LegacyOverlayLine[] | undefined {
  switch (topicName) {
    case INFO_OVERLAY_TOPIC_ALIASES.chassis:
    case "/debug_tool/chassis_overlay":
      return buildChassisOverlay(messagesByTopic, runtimeState, currentTimeSec);
    case INFO_OVERLAY_TOPIC_ALIASES.planning:
    case "/debug_tool/planning_overlay":
      return buildPlanningOverlay(messagesByTopic, runtimeState);
    case INFO_OVERLAY_TOPIC_ALIASES.control:
    case "/debug_tool/control_overlay":
      return buildControlOverlay(messagesByTopic);
    case INFO_OVERLAY_TOPIC_ALIASES.safetyControl:
    case "/debug_tool/safety_control_overlay":
      return buildSafetyOverlay("/pnc/safety_control", messagesByTopic);
    case INFO_OVERLAY_TOPIC_ALIASES.safetyMonitor:
    case "/debug_tool/safety_monitor_overlay":
      return buildSafetyOverlay("/pnc/safety_monitor", messagesByTopic);
    case INFO_OVERLAY_TOPIC_ALIASES.safetyGuardianAlarm:
    case "/debug_tool/safety_guardian_alarm_overlay":
      return buildSafetyGuardianAlarmOverlay(messagesByTopic);
    case INFO_OVERLAY_TOPIC_ALIASES.safetyGuardianControl:
    case "/debug_tool/safety_guardian_control_overlay":
      return buildSafetyGuardianControlOverlay(messagesByTopic);
    default:
      return undefined;
  }
}

export function buildLegacyInfoOverlayValue(
  topicName: string,
  messagesByTopic: Readonly<Record<string, MessageEvent>>,
  runtimeState: LegacyOverlayRuntimeState,
  currentTimeSec?: number,
): string | undefined {
  return buildLegacyInfoOverlayLines(topicName, messagesByTopic, runtimeState, currentTimeSec)
    ?.map((line) => line.text)
    .join("\n");
}
