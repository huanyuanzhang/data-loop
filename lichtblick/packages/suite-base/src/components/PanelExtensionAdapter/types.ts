// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { MessageConverterAlert, PanelExtensionContext } from "@lichtblick/suite";
import { IteratorResult } from "@lichtblick/suite-base/players/IterablePlayer/IIterableSource";
import { Topic } from "@lichtblick/suite-base/players/types";
import { InstalledMessageConverter } from "@lichtblick/suite-base/types/messageConverters";

/**
 * An asset loaded from Studio's asset manager.
 */
export type Asset = {
  /** Asset URI, corresponds to URI with which asset was retrieved. */
  uri: string;
  /** Binary asset data. */
  data: Uint8Array;
  /** Asset type. */
  mediaType?: string;
};

/** DraggedMessagePath 类型 */
export type DraggedMessagePath = {
  /** full message path */
  path: string;
  /** schema name of top-level topic being dragged */
  rootSchemaName: string | undefined;
  /** True if path represents whole topic (no message path 组件). */
  isTopic: boolean;
  /** True if path represents primitive value inside message. */
  isLeaf: boolean;
  /** name of top-level topic being dragged */
  topicName: string;
};

/** MessagePathDropStatus 类型 */
export type MessagePathDropStatus = {
  /** True if panel would be able to accept this dragged message path. */
  canDrop: boolean;
  /**
   * 指示type of operation that would occur if this path were dropped. 用于change the
   * mouse cursor.
   */
  effect?: "replace" | "add";
  /**
   * A message to display to user indicating what will happen when path is dropped.
   */
  message?: string;
};

/** MessagePathDropConfig 配置类型 */
export type MessagePathDropConfig = {
  /** Called when user drags message paths over panel. */
  getDropStatus: (paths: readonly DraggedMessagePath[]) => MessagePathDropStatus;

  /** Called when user drops message paths on panel. */
  handleDrop: (paths: readonly DraggedMessagePath[]) => void;
};

/**
 * BuiltinPanelExtensionContext adds additional built-in only functionality to PanelExtensionContext.
 *
 * These are unstable internal interfaces still in development and not yet available to 3rd party
 * extensions.
 */
export type BuiltinPanelExtensionContext = {
  /**
   * 获取 asset from Studio's asset manager.
   *
   * asset manager will determine how to fetch asset. I.E. http(s) uris will use http requests
   * while other schemes may fall back to data source.
   *
   * @param uri URI identifying asset
   * @param options Addiotional options:
   *  - 可选的abort signal that allows to abort fetching of asset. 注意： this
   *    might not be supported by all fetching methods.
   *  - 可选的referenceUrl URL which may be used to resolve package:// URIs
   * @returns
   */
  unstable_fetchAsset: (
    uri: string,
    options?: { signal?: AbortSignal; referenceUrl?: string },
  ) => Promise<Asset>;

  /**
   * 更新configuration for message path drag & drop support. A value of `undefined`
   * indicates that panel does not accept any dragged message paths.
   */
  unstable_setMessagePathDropConfig: (config: MessagePathDropConfig | undefined) => void;
} & PanelExtensionContext;

/** MessageConverterAlertHandler 类型 */
export type MessageConverterAlertHandler = (
  converter: InstalledMessageConverter,
  alert: MessageConverterAlert,
  alertId?: string,
) => void;

/** CreateMessageRangeIteratorParams 参数类型 */
export type CreateMessageRangeIteratorParams = {
  topic: string;
  convertTo?: string;
  rawBatchIterator: AsyncIterableIterator<Readonly<IteratorResult>>;
  sortedTopics: readonly Topic[];
  messageConverters: readonly InstalledMessageConverter[];
  emitAlert?: MessageConverterAlertHandler;
};
