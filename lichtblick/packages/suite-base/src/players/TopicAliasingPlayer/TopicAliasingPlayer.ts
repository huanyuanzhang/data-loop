// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import * as _ from "lodash-es";

import { MutexLocked } from "@lichtblick/den/async";
import { Time } from "@lichtblick/rostime";
import { Immutable, Metadata, ParameterValue } from "@lichtblick/suite";
import { Asset } from "@lichtblick/suite-base/components/PanelExtensionAdapter";
import { GlobalVariables } from "@lichtblick/suite-base/hooks/useGlobalVariables";
import {
  AdvertiseOptions,
  Player,
  PlayerState,
  PublishPayload,
  SubscribePayload,
} from "@lichtblick/suite-base/players/types";

import { IStateProcessor } from "./IStateProcessor";
import { NoopStateProcessor } from "./NoopStateProcessor";
import {
  StateFactoryInput,
  StateProcessorFactory,
  TopicAliasFunctions,
} from "./StateProcessorFactory";
import { IteratorResult } from "../IterablePlayer/IIterableSource";

export type { TopicAliasFunctions };

/**
 * TopicAliasingPlayer 在底层 player 之上增加 topic 重命名能力。
 * 它既要重写对外暴露的 topics/messages，也要把订阅反向映射回真实输入 topic。
 */
export class TopicAliasingPlayer implements Player {
  readonly #player: Player;

  public readonly sendSocketMessage?: (message: string) => void;

  #inputs: Immutable<StateFactoryInput>;
  #aliasedSubscriptions: undefined | SubscribePayload[];
  #subscriptions: SubscribePayload[] = [];

  // 没有别名规则时直接透传，避免额外状态处理和重复 emit。
  #skipAliasing: boolean;

  #stateProcessorFactory: StateProcessorFactory = new StateProcessorFactory();
  #stateProcessor: IStateProcessor = new NoopStateProcessor();

  #lastPlayerState?: PlayerState;

  // 全局变量变化和底层 player 更新可能并发到来，这里强制串行 emit。
  #listener?: MutexLocked<(state: PlayerState) => Promise<void>>;

  public constructor(player: Player) {
    this.#player = player;
    if (player.sendSocketMessage) {
      this.sendSocketMessage = player.sendSocketMessage.bind(player);
    }
    this.#skipAliasing = true;
    this.#inputs = {
      aliasFunctions: [],
      topics: undefined,
      variables: {},
    };
  }

  public getMetadata(): ReadonlyArray<Readonly<Metadata>> {
    return this.#player.getMetadata?.() ?? Object.freeze([]);
  }

  public getBatchIterator(
    topic: string,
    options?: { start?: Time; end?: Time },
  ): AsyncIterableIterator<Readonly<IteratorResult>> | undefined {
    return this.#player.getBatchIterator(topic, options);
  }

  public setListener(listener: (playerState: PlayerState) => Promise<void>): void {
    this.#listener = new MutexLocked(listener);

    this.#player.setListener(async (state) => {
      await this.#onPlayerState(state);
    });
  }

  public setAliasFunctions(aliasFunctions: Immutable<TopicAliasFunctions>): void {
    this.#inputs = { ...this.#inputs, aliasFunctions };
    this.#skipAliasing = aliasFunctions.length === 0;
  }

  public close(): void {
    this.#player.close();
  }

  public setSubscriptions(subscriptions: SubscribePayload[]): void {
    this.#subscriptions = subscriptions;
    this.#aliasedSubscriptions = this.#stateProcessor.aliasSubscriptions(subscriptions);
    this.#player.setSubscriptions(this.#aliasedSubscriptions);
  }

  public setPublishers(publishers: AdvertiseOptions[]): void {
    this.#player.setPublishers(publishers);
  }

  public setParameter(key: string, value: ParameterValue): void {
    this.#player.setParameter(key, value);
  }

  public publish(request: PublishPayload): void {
    this.#player.publish(request);
  }

  public async callService(service: string, request: unknown): Promise<unknown> {
    return await this.#player.callService(service, request);
  }

  public startPlayback?(): void {
    this.#player.startPlayback?.();
  }

  public pausePlayback?(): void {
    this.#player.pausePlayback?.();
  }

  public seekPlayback?(time: Time): void {
    this.#player.seekPlayback?.(time);
  }

  public playUntil?(time: Time): void {
    if (this.#player.playUntil) {
      this.#player.playUntil(time);
      return;
    }
    this.#player.seekPlayback?.(time);
  }

  public setPlaybackSpeed?(speedFraction: number): void {
    this.#player.setPlaybackSpeed?.(speedFraction);
  }

  public setGlobalVariables(globalVariables: GlobalVariables): void {
    this.#player.setGlobalVariables(globalVariables);

    // 设置 this before lastPlayerstate skip below so we have global variables when
    // player state is provided later.
    this.#inputs = { ...this.#inputs, variables: globalVariables };

    // We can skip re-processing if we don't have any alias functions setup or we have not
    // had any player state provided yet. player state handler onPlayerState will handle alias
    // function processing when it is called.
    if (
      this.#skipAliasing ||
      this.#lastPlayerState == undefined ||
      this.#inputs.topics == undefined
    ) {
      return;
    }

    const stateProcessor = this.#stateProcessorFactory.buildStateProcessor(this.#inputs);

    // If we have new state processor, it means something about aliases has changed and we
    // need to re-process existing player state
    const shouldReprocess = stateProcessor !== this.#stateProcessor;
    this.#stateProcessor = stateProcessor;

    // If we have new processor we might also have new subscriptions for downstream
    if (shouldReprocess) {
      this.#resetSubscriptions();
    }

    // Re-process last player state if processor has changed since we might have new downstream topics
    // for panels to subscribe or get new re-mapped messages.
    //
    // Skip this if we are playing and allow next player state update to handle this to avoid
    // these emits interfering with player state updates. It does assume player is emitting
    // state relatively quickly when playing so new aliases are injected. If this assumption
    // changes this bail might need revisiting.
    if (shouldReprocess && this.#lastPlayerState.activeData?.isPlaying === false) {
      void this.#onPlayerState(this.#lastPlayerState);
    }
  }

  public async fetchAsset(uri: string): Promise<Asset> {
    if (this.#player.fetchAsset) {
      return await this.#player.fetchAsset(uri);
    }
    throw Error("Player does not support fetching assets");
  }

  async #onPlayerState(playerState: PlayerState) {
    // If we are already emitting player state, avoid emitting another one
    // This is guard against global variable emits
    if (this.#listener?.isLocked() === true) {
      return;
    }

    return await this.#listener?.runExclusive(async (listener) => {
      if (this.#skipAliasing) {
        await listener(playerState);
        return;
      }

      // player topics have changed so we need to re-build aliases because player topics
      // are input to alias functions.
      if (playerState.activeData?.topics !== this.#inputs.topics) {
        this.#inputs = { ...this.#inputs, topics: playerState.activeData?.topics };
        const stateProcessor = this.#stateProcessorFactory.buildStateProcessor(this.#inputs);

        // if state processor is changed, then we might need to re-process subscriptions since
        // we might now be able to produce new subscriptions
        if (this.#stateProcessor !== stateProcessor) {
          this.#stateProcessor = stateProcessor;
          this.#resetSubscriptions();
        }
      }

      // remember last player state so we can re-use it when global variables are set
      this.#lastPlayerState = playerState;

      // 处理 player state using latest aliases
      const newState = this.#stateProcessor.process(playerState, this.#subscriptions);
      await listener(newState);
    });
  }

  /**
   * Re-calculate subscriptions using latest state processor. If subscriptions have
   * changed then call setSubscriptions on wrapped player.
   */
  #resetSubscriptions() {
    const aliasedSubscriptions = this.#stateProcessor.aliasSubscriptions(this.#subscriptions);
    if (!_.isEqual(this.#aliasedSubscriptions, aliasedSubscriptions)) {
      this.#aliasedSubscriptions = aliasedSubscriptions;
      this.#player.setSubscriptions(aliasedSubscriptions);
    }
  }
}
