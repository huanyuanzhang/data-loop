// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

export const CUSTOM_GRID_LAYER_ID = "foxglove.Grid";

type GridToolbarLayer = {
  readonly layerId?: string;
  readonly visible?: boolean;
};

export type GridToolbarState = {
  hasGrid: boolean;
  visible: boolean;
};

export function getCustomGridLayerIds(
  layers: Readonly<Record<string, GridToolbarLayer | undefined>>,
): string[] {
  return Object.entries(layers)
    .filter(([, layer]) => layer?.layerId === CUSTOM_GRID_LAYER_ID)
    .map(([instanceId]) => instanceId);
}

/** Derives the toolbar state for user-added Grid custom layers only. */
export function getGridToolbarState(
  layers: Readonly<Record<string, GridToolbarLayer | undefined>>,
): GridToolbarState {
  const gridLayerIds = getCustomGridLayerIds(layers);
  let visible = false;

  for (const instanceId of gridLayerIds) {
    const layer = layers[instanceId];
    // Custom Grid defaults to visible when an older layout omits this field.
    visible ||= layer?.visible !== false;
  }

  return { hasGrid: gridLayerIds.length > 0, visible };
}
