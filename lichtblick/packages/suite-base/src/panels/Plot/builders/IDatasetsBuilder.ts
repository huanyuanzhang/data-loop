// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { Opaque } from "ts-essentials";

import { MessagePath } from "@lichtblick/message-path";
import type { Immutable, Time, MessageEvent } from "@lichtblick/suite";
import type { Bounds1D } from "@lichtblick/suite-base/components/TimeBasedChart/types";
import type { PlayerState } from "@lichtblick/suite-base/players/types";
import { TimestampMethod } from "@lichtblick/suite-base/util/time";

import type { Dataset } from "../types";
import { OriginalValue } from "../utils/datum";

type CsvDatum = {
  x: number;
  y: number;
  receiveTime: Time;
  headerStamp?: Time;
  value: OriginalValue;
};

type Size = { width: number; height: number };

/**
 * Identifier used to determine whether previous data can be reused when config changes.
 * Compare with deep equality.
 */
export type SeriesConfigKey = Opaque<string, "series-config-key">;

/** SeriesItem 类型 */
export type SeriesItem = {
  key: SeriesConfigKey;
  /** original index of this series in config.paths */
  configIndex: number;
  messagePath: string;
  parsed: MessagePath;
  convertTo?: string;
  color: string;
  /** Used for points when lines are also shown to provide extra contrast */
  contrastColor: string;
  timestampMethod: TimestampMethod;
  showLine: boolean;
  lineSize: number;
  enabled: boolean;
};

/** Viewport 类型 */
export type Viewport = {
  /**
   * data bounds of viewport. bounds hint which data will be visible to user. When
   * undefined, assumes that all data is visible in viewport.
   */
  bounds: {
    x?: Partial<Bounds1D>;
    y?: Partial<Bounds1D>;
  };
  /** pixel size of viewport */
  size: Size;
};

/** CsvDataset 类型 */
export type CsvDataset = {
  label: string;
  data: CsvDatum[];
};

/** GetViewportDatasetsResult 结果类型 */
export type GetViewportDatasetsResult = {
  /**
   * Indices correspond to original indices of series in `config.paths`. Array may be sparse if
   * series are invalid (parsing fails) or if they are disabled.
   */
  datasetsByConfigIndex: readonly (Dataset | undefined)[];
  pathsWithMismatchedDataLengths: ReadonlySet<string>;
};

/** HandlePlayerStateResult 结果类型 */
export type HandlePlayerStateResult = {
  /**
   * x-axis range of dataset if it is known.
   *
   * 设置 range to undefined indicates builder does not know range or does not want
   * to impose specific range.
   */
  range?: Immutable<Bounds1D>;
  /** True if datasets were changed (i.e. builder extracted new data from state) */
  datasetsChanged: boolean;
};

/**
 * IDatasetBuilder defines methods for updating building dataset.
 *
 * Dataset updates (via new player state, and config) are synchronous and callers do not expect
 * to wait on any Promise. While getting viewport datasets and csv data are async to allow them
 * to happen on worker.
 */
interface IDatasetsBuilder {
  handlePlayerState(state: Immutable<PlayerState>): HandlePlayerStateResult | undefined;

  /**
   * builder can provide implementation of this method to incrementally accumulate full
   * message history delivered via `subscribeMessageRange`. Each call provides batch of messages
   * for single topic, together with `startTime` used to compute relative x-axis offsets.
   *
   * When `options.isReset` is true builder should discard any previously accumulated data for
   * that topic before processing new batch, signalling start of fresh range 订阅
   * (e.g. after seek). Subsequent calls with `isReset: false` append to existing data.
   */
  handleMessageRange?(
    messages: Immutable<MessageEvent[]>,
    options: { isReset: boolean },
    startTime?: Immutable<Time>,
  ): void;

  setSeries(series: Immutable<SeriesItem[]>): void;

  /**
   * 可选: return x-axis topic name if this builder uses separate x-axis topic
   * (e.g. custom x-axis mode). coordinator will subscribe to this topic 此外to
   * y-series topics 以便handleMessageRange receives batches for it.
   */
  getXTopic?(): { topic: string; convertTo?: string } | undefined;

  getViewportDatasets(viewport: Immutable<Viewport>): Promise<GetViewportDatasetsResult>;

  getCsvData(): Promise<CsvDataset[]>;
}

export type { IDatasetsBuilder };
