// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { Time } from "@lichtblick/rostime";
import {
  IIterableSource,
  Initialization,
  IteratorResult,
} from "@lichtblick/suite-base/players/IterablePlayer/IIterableSource";

/** MultiSource 类型 */
export type MultiSource =
  | { type: "files"; files: Blob[] }
  | { type: "urls"; urls: string[]; totalCacheSizeInBytes?: number };

/** IterableSourceConstructor 类型 */
export type IterableSourceConstructor<T extends IIterableSource, P> = new (args: P) => T;

/** InitMetadata 类型 */
export type InitMetadata = Initialization["metadata"];

/** InitTopicStatsMap 类型 */
export type InitTopicStatsMap = Initialization["topicStats"];

/** SourceWithTime 类型 */
export type SourceWithTime = {
  source: IIterableSource;
  startTime: Time;
  endTime: Time;
};

/** SequentialIteratorMergeOptions 选项类型 */
export type SequentialIteratorMergeOptions<T extends IteratorResult> = {
  value: T;
  iterator: AsyncIterableIterator<Readonly<IteratorResult>>;
};
