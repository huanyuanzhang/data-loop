// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { Map, LatLngBounds } from "leaflet";

import { MessageEvent } from "@lichtblick/suite-base/players/types";
import { FoxgloveMessages } from "@lichtblick/suite-base/types/FoxgloveMessages";

/** Point 类型 */
export type Point = {
  lat: number;
  lon: number;
};

/** Matrix3x3 类型 */
export type Matrix3x3 = [number, number, number, number, number, number, number, number, number];

// https://docs.ros.org/en/api/sensor_msgs/html/msg/NavSatFix.html

/** NavSatFixPositionCovarianceType 枚举 */
export enum NavSatFixPositionCovarianceType {
  COVARIANCE_TYPE_UNKNOWN = 0,
  COVARIANCE_TYPE_APPROXIMATED = 1,
  COVARIANCE_TYPE_DIAGONAL_KNOWN = 2,
  COVARIANCE_TYPE_KNOWN = 3,
}

/** NavSatFixStatus 枚举 */
export enum NavSatFixStatus {
  STATUS_NO_FIX = -1, // unable to fix position
  STATUS_FIX = 0, // unaugmented fix
  STATUS_SBAS_FIX = 1, // with satellite-based augmentation
  STATUS_GBAS_FIX = 2, // with ground-based augmentation
}

// Bits defining which Global Navigation Satellite System signals were
// used by receiver.
/** NavSatFixService 枚举 */
export enum NavSatFixService {
  SERVICE_GPS = 1,
  SERVICE_GLONASS = 2,
  SERVICE_COMPASS = 4, // includes BeiDou.
  SERVICE_GALILEO = 8,
}

/** NavSatFixMsg 类型 */
export type NavSatFixMsg = {
  latitude: number;
  longitude: number;
  altitude?: number;
  status?: { status: NavSatFixStatus; service: NavSatFixService };
  position_covariance?: Matrix3x3;
  position_covariance_type?: NavSatFixPositionCovarianceType;
};

/** MapPanelMessage 类型 */
export type MapPanelMessage =
  | MessageEvent<FoxgloveMessages["foxglove.GeoJSON"]>
  | MessageEvent<NavSatFixMsg>;

/** FilteredPointLayerArgs 类型 */
export type FilteredPointLayerArgs = {
  map: Map;
  bounds: LatLngBounds;
  color: string;
  hoverColor: string;
  showAccuracy?: boolean;
  navSatMessageEvents: readonly MessageEvent<NavSatFixMsg>[];
  onHover?: (event: MessageEvent<NavSatFixMsg> | undefined) => void;
  onClick?: (event: MessageEvent<NavSatFixMsg>) => void;
};
