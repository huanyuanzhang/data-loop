// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import * as _ from "lodash-es";

import { Time, toRFC3339String } from "@lichtblick/rostime";
import { LayoutID } from "@lichtblick/suite-base/context/CurrentLayoutContext";
import { parseTimeUrlString } from "@lichtblick/suite-base/util/time";

import { keyMap } from "./constants";

/** AppURLState 状态类型 */
export type AppURLState = {
  autoplay?: boolean;
  ds?: string;
  dsParams?: Record<string, string>;
  dsParamsArray?: Record<string, string[]>;
  layoutId?: LayoutID;
  loop?: boolean;
  time?: Time;
};

function parseBooleanURLParam(value: string | undefined): boolean | undefined {
  if (value == undefined) {
    return undefined;
  }

  switch (value.trim().toLowerCase()) {
    case "1":
    case "true":
    case "yes":
    case "on":
      return true;
    case "0":
    case "false":
    case "no":
    case "off":
      return false;
    default:
      return undefined;
  }
}

/**
 * Encodes app state in URL's query params.
 *
 * @param url base URL to encode params into.
 * @param urlState player state to encode.
 * @returns A url with all app state stored as query pararms.
 */
export function updateAppURLState(url: URL, urlState: AppURLState): URL {
  const newURL = new URL(url.href);

  if ("autoplay" in urlState) {
    if (urlState.autoplay == undefined) {
      newURL.searchParams.delete("autoplay");
    } else {
      newURL.searchParams.set("autoplay", String(urlState.autoplay));
    }
  }

  if ("loop" in urlState) {
    if (urlState.loop == undefined) {
      newURL.searchParams.delete("loop");
    } else {
      newURL.searchParams.set("loop", String(urlState.loop));
    }
  }

  if ("time" in urlState) {
    if (urlState.time) {
      newURL.searchParams.set("time", toRFC3339String(urlState.time));
    } else {
      newURL.searchParams.delete("time");
    }
  }

  if ("ds" in urlState) {
    if (urlState.ds) {
      newURL.searchParams.set("ds", urlState.ds);
    } else {
      newURL.searchParams.delete("ds");
    }
  }

  if (urlState.dsParams || urlState.dsParamsArray) {
    [...newURL.searchParams].forEach(([k]) => {
      if (k.startsWith("ds.")) {
        newURL.searchParams.delete(k);
      }
    });

    Object.entries(urlState.dsParams ?? {}).forEach(([k, v]) => {
      newURL.searchParams.append("ds." + (keyMap[k] ?? k), v);
    });
    Object.entries(urlState.dsParamsArray ?? {}).forEach(([k, v]) => {
      v.forEach((item: string) => {
        newURL.searchParams.append("ds." + (keyMap[k] ?? k), item);
      });
    });
  }

  newURL.searchParams.sort();

  return newURL;
}

/**
 * Tries to parse state url into one of types we know how to open.
 *
 * @param url URL to try to parse.
 * @returns Parsed URL type or undefined if url is not valid URL.
 * @throws 错误 if URL parsing fails.
 */
export function parseAppURLState(url: URL): AppURLState | undefined {
  const autoplay = parseBooleanURLParam(url.searchParams.get("autoplay") ?? undefined);
  const ds = url.searchParams.get("ds") ?? undefined;
  const loop = parseBooleanURLParam(url.searchParams.get("loop") ?? undefined);
  const timeString = url.searchParams.get("time");
  const time = parseTimeUrlString(timeString ?? undefined);
  const dsParams: Record<string, string> = {};
  url.searchParams.forEach((v, k) => {
    if (k && v && k.startsWith("ds.")) {
      const cleanKey = k.replace(/^ds./, "");
      if (dsParams[cleanKey] == undefined) {
        dsParams[cleanKey] = v;
      } else if (cleanKey === "url") {
        dsParams[cleanKey] = dsParams[cleanKey] + "," + v;
      } else {
        dsParams[cleanKey] = v;
      }
    }
  });

  const state: AppURLState = _.omitBy(
    {
      autoplay,
      time,
      ds,
      loop,
      dsParams: _.isEmpty(dsParams) ? undefined : dsParams,
    },
    _.isUndefined,
  );

  return _.isEmpty(state) ? undefined : state;
}

/**
 * Tries to parse app url state from window's current location.
 */
export function windowAppURLState(): AppURLState | undefined {
  if (typeof window === "undefined") {
    return undefined;
  }

  try {
    return parseAppURLState(new URL(window.location.href));
  } catch {
    return undefined;
  }
}
