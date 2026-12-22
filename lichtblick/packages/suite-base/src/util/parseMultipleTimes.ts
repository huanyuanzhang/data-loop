// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { fromSec, Time } from "@lichtblick/rostime";
import { parseTimeStr } from "@lichtblick/suite-base/util/formatTime";

/** 解析Timestamp Str */
export const parseTimestampStr = (timeStr: string): Time | undefined => {
  if (!timeStr.trim()) {
    return undefined;
  } // Handle empty strings explicitly

  const timeNumber = Number(timeStr);

  if (!isNaN(timeNumber)) {
    // If input is number, assume it's Unix timestamp in seconds
    return fromSec(timeNumber);
  }

  return parseTimeStr(timeStr);
};
