// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0
import { Time } from "@lichtblick/rostime";
import { Header } from "@lichtblick/suite-base/types/Messages";
import { OpenSiblingPanel, SaveConfig } from "@lichtblick/suite-base/types/panels";

/** DiagnosticStatusConfig 配置类型 */
export type DiagnosticStatusConfig = {
  selectedHardwareId?: string;
  selectedName?: string;
  splitFraction?: number;
  topicToRender: string;
  numericPrecision?: number;
  secondsUntilStale?: number;
};

/** DiagnosticStatusPanelProps 属性类型 */
export type DiagnosticStatusPanelProps = {
  config: DiagnosticStatusConfig;
  saveConfig: SaveConfig<DiagnosticStatusConfig>;
};

/** ToString 类型 */
export interface ToString {
  toString(): string;
}

/** DiagnosticId 类型 */
export type DiagnosticId = string & ToString;

/** KeyValue 类型 */
export type KeyValue = { key: string; value: string };

// diagnostic_msgs/DiagnosticStatus
/** DiagnosticStatusMessage 类型 */
export type DiagnosticStatusMessage = {
  name: string;
  hardware_id: string;
  level: number;
  message: string;
  values: KeyValue[];
};

/** DiagnosticInfo 信息类型 */
export type DiagnosticInfo = {
  status: DiagnosticStatusMessage;
  stamp: Time;
  id: DiagnosticId;
  displayName: string;
};

/** DiagnosticStatusArrayMsg 类型 */
export type DiagnosticStatusArrayMsg = {
  header: Header;
  status: DiagnosticStatusMessage[];
};

/** DiagnosticStatusProps 属性类型 */
export type DiagnosticStatusProps = {
  info: DiagnosticInfo;
  numericPrecision: number | undefined;
  onChangeSplitFraction: (arg0: number) => void;
  openSiblingPanel: OpenSiblingPanel;
  splitFraction: number | undefined;
  topicToRender: string;
};

/** FormattedKeyValue 类型 */
export type FormattedKeyValue = {
  key: string;
  keyHtml: { __html: string } | undefined;
  value: string;
  valueHtml: { __html: string } | undefined;
};

type DiagnosticNameSet = Set<string>;

/** UseAvailableDiagnosticResult 结果类型 */
export type UseAvailableDiagnosticResult = Map<string, DiagnosticNameSet>;
