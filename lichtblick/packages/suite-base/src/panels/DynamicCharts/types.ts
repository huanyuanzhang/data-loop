// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

export type DynamicChartsConfig = {
  topicPath: string;
  chartHeight: number;
  maxChartsPerRow: number;
  showPolygons: boolean;
};

export const DEFAULT_DYNAMIC_CHARTS_CONFIG: DynamicChartsConfig = {
  topicPath: "",
  chartHeight: 300,
  maxChartsPerRow: 3,
  showPolygons: true,
};
