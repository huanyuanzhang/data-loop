// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

/** NetworkInterface 类型 */
export interface NetworkInterface {
  name: string;
  family: "IPv4" | "IPv6";
  internal: boolean;
  address: string;
  cidr?: string;
  mac: string;
  netmask: string;
}

/** 通过 Electron context bridge 暴露给渲染进程的 OS 能力集合。 */
export interface OsContext {
  // Node.js `process.platform` 原样透出，供前端做平台分支判断。
  platform: string;

  // 当前桌面应用进程号，主要用于诊断和日志定位。
  pid: number;

  // 读取宿主进程环境变量。
  getEnvVar: (envVar: string) => string | undefined;
  // 获取主机名。
  getHostname: () => string;
  // 枚举系统网络接口，供网络诊断或自动发现能力使用。
  getNetworkInterfaces: () => NetworkInterface[];
  // 返回应用版本号。
  getAppVersion: () => string;
}
