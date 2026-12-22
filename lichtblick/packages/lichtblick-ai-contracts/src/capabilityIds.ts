// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

export const CAPABILITY_ID = {
  CAPABILITIES: "capabilities",
  APP_STATUS: "app.status",
  DATA_SOURCE_LIST: "data-source.list",
  DATA_SOURCE_STATUS: "data-source.status",
  DATA_SOURCE_CONNECT: "data-source.connect",
  TOPIC_LIST: "topic.list",
  TOPIC_SCHEMA: "topic.schema",
  TOPIC_SAMPLE: "topic.sample",
  TOPIC_LATEST: "topic.latest",
  TOPIC_QUERY_RANGE: "topic.query-range",
  TOPIC_AGGREGATE: "topic.aggregate",
  PLAYBACK_STATUS: "playback.status",
  PLAYBACK_SEEK: "playback.seek",
  LAYOUT_CREATE: "layout.create",
  LAYOUT_PLAN: "layout.plan",
  LAYOUT_VALIDATE: "layout.validate",
  LAYOUT_DIFF: "layout.diff",
  LAYOUT_APPLY_PLAN: "layout.apply-plan",
  PANEL_SETTINGS_SET: "panel.settings.set",
  DIAGNOSTICS_VISIBILITY_EXPLAIN: "diagnostics.visibility.explain",
} as const;

export type CapabilityId = (typeof CAPABILITY_ID)[keyof typeof CAPABILITY_ID];

export function isCapabilityId(value: string): value is CapabilityId {
  return (Object.values(CAPABILITY_ID) as string[]).includes(value);
}
