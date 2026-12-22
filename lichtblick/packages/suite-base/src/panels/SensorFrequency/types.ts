// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

export type SensorFrequencyConfig = {
  windowSec: number;
  maxSamples: number;
};

export const DEFAULT_SENSOR_FREQUENCY_CONFIG: SensorFrequencyConfig = {
  windowSec: 5,
  maxSamples: 240,
};
