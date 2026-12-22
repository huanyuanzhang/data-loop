// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import type { Immutable as Im, MessageEvent } from "@lichtblick/suite";
import type { MessageBlock } from "@lichtblick/suite-base/players/types";

type BlockItem = { inputEvents: Im<MessageEvent[]>; aliased: Record<string, MessageEvent[]> };
type SparseArray<T> = (T | undefined)[];

/**
 * BlockTopicProcessor adds alias messages to blocks.
 *
 * It tries to keep referential stability for aliased messages by tracking input messages on the
 * original topic and storing aliased message arrays to return them if input messages are
 * unchanged.
 */
export class BlockTopicProcessor {
  #originalTopic: string;
  #aliases: Im<string[]>;

  #blocks: SparseArray<BlockItem> = [];

  public constructor(originalTopic: string, aliases: Im<string[]>) {
    this.#originalTopic = originalTopic;
    this.#aliases = aliases;
  }

  /**
   * Alias block and return aliased messages by topic. aliases and input messages
   * are stored so if block has already been aliased and is unchanged, then existing aliased
   * messages by topic are returned.
   */
  public aliasBlock(block: Im<MessageBlock>, index: number): Record<string, MessageEvent[]> {
    const inputEvents = block.messagesByTopic[this.#originalTopic];
    if (!inputEvents) {
      this.#blocks[index] = undefined;
      return {};
    }

    const existing = this.#blocks[index];
    if (existing?.inputEvents === inputEvents) {
      return existing.aliased;
    }

    const aliased: Record<string, MessageEvent[]> = {};
    for (const alias of this.#aliases) {
      aliased[alias] = inputEvents.map((event) => ({
        ...event,
        topic: alias,
      }));
    }

    // 保存 input events and aliased data
    this.#blocks[index] = {
      inputEvents,
      aliased,
    };

    return aliased;
  }
}
