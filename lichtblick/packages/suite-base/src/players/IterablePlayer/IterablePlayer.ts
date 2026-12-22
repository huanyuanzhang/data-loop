// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import assert from "assert";
import * as _ from "lodash-es";
import { v4 as uuidv4 } from "uuid";

import { debouncePromise } from "@lichtblick/den/async";
import { filterMap } from "@lichtblick/den/collection";
import Log from "@lichtblick/log";
import {
  Time,
  add,
  clampTime,
  compare,
  fromMillis,
  fromNanoSec,
  toRFC3339String,
  toString,
} from "@lichtblick/rostime";
import { Immutable, MessageEvent, Metadata, ParameterValue } from "@lichtblick/suite";
import { DeserializedSourceWrapper } from "@lichtblick/suite-base/players/IterablePlayer/DeserializedSourceWrapper";
import { DeserializingIterableSource } from "@lichtblick/suite-base/players/IterablePlayer/DeserializingIterableSource";
import { freezeMetadata } from "@lichtblick/suite-base/players/IterablePlayer/freezeMetadata";
import NoopMetricsCollector from "@lichtblick/suite-base/players/NoopMetricsCollector";
import PlayerAlertManager from "@lichtblick/suite-base/players/PlayerAlertManager";
import { subtractTimes } from "@lichtblick/suite-base/players/UserScriptPlayer/transformerWorker/typescript/userUtils/time";
import { PLAYER_CAPABILITIES } from "@lichtblick/suite-base/players/constants";
import { applySamplingGuardToSubscriptions } from "@lichtblick/suite-base/players/samplingGuard";
import {
  AdvertiseOptions,
  Player,
  PlayerMetricsCollectorInterface,
  PlayerPresence,
  PlayerState,
  PlayerStateActiveData,
  Progress,
  PublishPayload,
  SubscribePayload,
  Topic,
  TopicSelection,
  TopicStats,
} from "@lichtblick/suite-base/players/types";
import { HIGH_FREQUENCY_ALERT } from "@lichtblick/suite-base/players/utils/constants";
import { isTopicHighFrequency } from "@lichtblick/suite-base/players/utils/isTopicHighFrequency";
import { RosDatatypes } from "@lichtblick/suite-base/types/RosDatatypes";
import delay from "@lichtblick/suite-base/util/delay";
import { isDocumentHidden } from "@lichtblick/suite-base/util/isDocumentHidden";
import type { MessageTimeBasis } from "@lichtblick/suite-base/util/timePolicy";

import { BlockLoader, MEMORY_INFO_PRELOADED_MSGS } from "./BlockLoader";
import { BufferedIterableSource } from "./BufferedIterableSource";
import {
  IDeserializedIterableSource,
  ISerializedIterableSource,
  IteratorResult,
} from "./IIterableSource";

const log = Log.getLogger(__filename);
// Number of bytes that we aim to keep in the background preloaded-message cache.
// This cache holds deserialized message objects in addition to the foreground playback buffer
// and the serialized file cache. Keep the larger limit because large MCAP files may legitimately
// require more preload data; the limit is still explicit so preload cannot grow without bound.
const DEFAULT_CACHE_SIZE_BYTES = 2 * 1024 * 1024 * 1024;

// Amount to wait until panels have had chance to subscribe to topics before
// we start playback
const START_DELAY_MS = 100;

// 消息 are laid out in blocks with fixed number of milliseconds.
const MIN_MEM_CACHE_BLOCK_SIZE_NS = 0.1e9;

// Original comment from webviz:
// Preloading algorithms slow when there are too many blocks.
// Adaptive block sizing is simpler than using tree structure for immutable updates but
// less flexible, so we may want to move away from single-level block structure in future.
const MAX_BLOCKS = 100;

// Amount to seek into data source from start when loading player. purpose of this
// is to provide some initial data to subscribers.
const SEEK_ON_START_NS = BigInt(99 * 1e6);

const MEMORY_INFO_BUFFERED_MSGS = "Buffered messages";

const EMPTY_ARRAY = Object.freeze([]);
/** IterablePlayerOptions 选项类型 */
export type IterablePlayerOptions = {
  metricsCollector?: PlayerMetricsCollectorInterface;

  source: IDeserializedIterableSource | ISerializedIterableSource;

  // 可选的player name
  name?: string;

  // 可选的set of key/values to store with url handling
  urlParams?: Record<string, string | string[]>;

  // 源 identifier used in constructing state urls.
  sourceId: string;

  isSampleDataSource?: boolean;

  // 设置 to _false_ to disable preloading. (default: true)
  enablePreload?: boolean;

  // Max. time that messages will be buffered ahead for smoother playback. (default: 10sec)
  readAheadDuration?: Time;

  // Minimum buffer before delivering messages, independent of the read-ahead target.
  minReadAheadDuration?: Time;

  messageTimeBasis?: MessageTimeBasis;
};

type IterablePlayerState =
  | "preinit"
  | "initialize"
  | "start-play"
  | "idle"
  | "seek-backfill"
  | "play"
  | "close"
  | "reset-playback-iterator";

/**
 * IterablePlayer 是离线数据源的核心播放器实现。
 * 它围绕 IIterableSource 建立状态机，负责预加载、回放、seek/backfill 和状态发射。
 */
export class IterablePlayer implements Player {
  #urlParams?: Record<string, string | string[]>;
  #name?: string;
  #nextState?: IterablePlayerState;
  #state: IterablePlayerState = "preinit";
  #runningState: boolean = false;

  #isPlaying: boolean = false;
  #listener?: (playerState: PlayerState) => Promise<void>;
  #speed: number = 1.0;
  #start?: Time;
  #end?: Time;
  #enablePreload = true;

  // 下一次 tick 从哪里开始读；每次读取后都会推进到本次结束时间之后 1ns。
  #lastTickMillis?: number;
  // This is "lastSeekTime" emitted in playerState. This indicates emit is due to seek.
  #lastSeekEmitTime: number = Date.now();

  #providerTopics: Topic[] = [];
  #providerTopicStats = new Map<string, TopicStats>();
  #providerDatatypes: RosDatatypes = new Map();

  #capabilities: string[] = [PLAYER_CAPABILITIES.setSpeed, PLAYER_CAPABILITIES.playbackControl];
  #profile: string | undefined;
  #metricsCollector: PlayerMetricsCollectorInterface;
  #subscriptions: SubscribePayload[] = [];
  #allTopics: TopicSelection = new Map();
  #preloadTopics: TopicSelection = new Map();

  #progress: Progress = {};
  #id: string = uuidv4();
  #messages: Immutable<MessageEvent[]> = [];
  #receivedBytes: number = 0;
  #hasError = false;
  #lastRangeMillis?: number;
  #lastMessageEvent?: MessageEvent;
  #lastStamp?: Time;
  #publishedTopics = new Map<string, Set<string>>();
  #seekTarget?: Time;
  #presence = PlayerPresence.INITIALIZING;

  // 缓存 currentTime 引用，避免下游依赖引用稳定性的 memo 因等值新对象失效。
  #currentTime?: Time;

  #alertManager = new PlayerAlertManager();

  #iterableSource: IDeserializedIterableSource | ISerializedIterableSource;
  #bufferedSource: IDeserializedIterableSource;
  // Buffering source implementation. We store reference to it here so we can access buffer information such as loaded ranges & memory size.
  #bufferImpl: BufferedIterableSource;
  #deserializingSource?: DeserializingIterableSource;

  // Some states register abort controller to signal they should abort
  #abort?: AbortController;

  // iterator for reading messages during playback
  #playbackIterator?: AsyncIterator<Readonly<IteratorResult>>;

  #blockLoader?: BlockLoader;
  #blockLoadingProcess?: Promise<void>;
  #documentHidden = isDocumentHidden();
  #visibilityChangeHandler?: () => void;

  #messageRangeSource?: IDeserializedIterableSource;
  #samplingEnabled: boolean = false;

  #queueEmitState: ReturnType<typeof debouncePromise>;

  readonly #sourceId: string;
  readonly #messageTimeBasis: MessageTimeBasis;

  #metadata: readonly Metadata[] = Object.freeze([]);

  #untilTime?: Time;

  /** Promise that resolves when player is closed. Only used for testing currently */
  public readonly isClosed: Promise<void>;
  #resolveIsClosed: () => void = () => {};

  public constructor(options: IterablePlayerOptions) {
    const {
      metricsCollector,
      urlParams,
      source,
      name,
      enablePreload,
      sourceId,
      readAheadDuration = { sec: 10, nsec: 0 },
      minReadAheadDuration,
      messageTimeBasis = "business",
    } = options;

    this.#iterableSource = source;
    if (source.sourceType === "deserialized") {
      this.#bufferImpl = new BufferedIterableSource(source);
      this.#bufferedSource = new DeserializedSourceWrapper(this.#bufferImpl);
    } else {
      const MEGABYTE_IN_BYTES = 1024 * 1024;
      const bufferInterface = new BufferedIterableSource(source, {
        readAheadDuration,
        minReadAheadDuration,
        maxCacheSizeBytes: 300 * MEGABYTE_IN_BYTES, // 300mb
      });
      this.#bufferImpl = bufferInterface;
      this.#deserializingSource = new DeserializingIterableSource(
        bufferInterface,
        messageTimeBasis,
      );
      this.#bufferedSource = this.#deserializingSource;
    }

    this.#name = name;
    this.#urlParams = urlParams;
    this.#metricsCollector = metricsCollector ?? new NoopMetricsCollector();
    this.#metricsCollector.playerConstructed();

    this.#enablePreload = enablePreload ?? true;
    this.#sourceId = sourceId;
    this.#messageTimeBasis = messageTimeBasis;

    this.isClosed = new Promise((resolveClose) => {
      this.#resolveIsClosed = resolveClose;
    });

    // 状态机分支和 block loader 都可能触发 emit，这里统一串行化发射，避免 listener 重入。
    this.#queueEmitState = debouncePromise(this.#emitStateImpl.bind(this));

    if (typeof document !== "undefined") {
      this.#visibilityChangeHandler = () => {
        this.#documentHidden = isDocumentHidden();
        if (this.#documentHidden) {
          this.#blockLoader?.pauseLoading();
        } else {
          this.#blockLoader?.resumeLoading();
        }

        if (this.#documentHidden) {
          // Do not keep a second copy of the full-history cache while the page cannot render it.
          // The cache is rebuilt after the page becomes visible again.
          this.#progress = {
            fullyLoadedFractionRanges: [],
            memoryInfo: {
              ...this.#progress.memoryInfo,
              [MEMORY_INFO_BUFFERED_MSGS]: this.#bufferImpl.getCacheSize(),
              [MEMORY_INFO_PRELOADED_MSGS]: 0,
            },
          };
          this.#queueEmitState();
        }
      };
      document.addEventListener("visibilitychange", this.#visibilityChangeHandler);
    }
  }

  public setListener(listener: (playerState: PlayerState) => Promise<void>): void {
    if (this.#listener) {
      throw new Error("Cannot setListener again");
    }
    this.#listener = listener;
    this.#setState("initialize");
  }

  public startPlayback(): void {
    this.#startPlayImpl();
  }

  public playUntil(time: Time): void {
    this.#startPlayImpl({ untilTime: time });
  }

  #startPlayImpl(opt?: { untilTime: Time }): void {
    if (this.#isPlaying || this.#untilTime != undefined || !this.#start || !this.#end) {
      return;
    }

    if (opt?.untilTime) {
      if (this.#currentTime && compare(opt.untilTime, this.#currentTime) <= 0) {
        throw new Error("Invariant: playUntil time must be after the current time");
      }
      this.#untilTime = clampTime(opt.untilTime, this.#start, this.#end);
    }
    this.#isPlaying = true;

    // If we are idling we can start playing, if we have next state queued we let that state
    // finish and it will see that we should be playing
    if (this.#state === "idle" && (!this.#nextState || this.#nextState === "idle")) {
      this.#setState("play");
    } else {
      this.#queueEmitState(); // update isPlaying state to UI
    }
  }

  public pausePlayback(): void {
    if (!this.#isPlaying) {
      return;
    }
    // clear out last tick millis so we don't read huge chunk when we unpause
    this.#lastTickMillis = undefined;
    this.#isPlaying = false;
    this.#untilTime = undefined;
    this.#lastRangeMillis = undefined;
    if (this.#state === "play") {
      this.#setState("idle");
    } else {
      this.#queueEmitState(); // update isPlaying state to UI
    }
  }

  public setPlaybackSpeed(speed: number): void {
    this.#lastRangeMillis = undefined;
    this.#speed = speed;

    // 队列 event state update to update speed in player state to UI
    this.#queueEmitState();
  }

  public seekPlayback(time: Time): void {
    // Wait to perform seek until initialization is complete
    if (this.#state === "preinit" || this.#state === "initialize") {
      log.debug(`Ignoring seek, state=${this.#state}`);
      this.#seekTarget = time;
      return;
    }

    if (!this.#start || !this.#end) {
      throw new Error("invariant: initialized but no start/end set");
    }

    // Limit seek to within valid range
    const targetTime = clampTime(time, this.#start, this.#end);

    // We are already seeking to this time, no need to reset seeking
    if (this.#seekTarget && compare(this.#seekTarget, targetTime) === 0) {
      log.debug(`Ignoring seek, already seeking to this time`);
      return;
    }

    // We are already at this time, no need to reset seeking
    if (this.#currentTime && compare(this.#currentTime, targetTime) === 0) {
      log.debug(`Ignoring seek, already at this time`);
      return;
    }

    this.#seekTarget = targetTime;
    this.#untilTime = undefined;
    this.#lastTickMillis = undefined;
    this.#lastRangeMillis = undefined;

    this.#setState("seek-backfill");
  }

  public setSubscriptions(newSubscriptions: SubscribePayload[]): void {
    log.debug("set subscriptions", newSubscriptions);
    this.#subscriptions = applySamplingGuardToSubscriptions(newSubscriptions);
    this.#samplingEnabled = this.#subscriptions.some(
      (subscription) => subscription.samplingRequest?.mode === "latest-per-render-tick",
    );
    // Warn once when sampling is requested on deserialized source, where it is not supported.
    // Sampling (latest-per-render-tick) is only implemented for serialized sources via
    // DeserializingIterableSource. For deserialized sources all messages are yielded as-is.
    if (!this.#samplingEnabled && this.#deserializingSource == undefined) {
      log.debug(
        "latest-per-render-tick sampling is not supported for deserialized sources. Messages will be delivered without sampling.",
      );
    }
    if (!this.#samplingEnabled) {
      this.#deserializingSource?.setSamplingWindowEnd(undefined);
    }

    const allTopics: TopicSelection = new Map(
      this.#subscriptions.map((subscription) => [subscription.topic, subscription]),
    );
    const preloadTopics = new Map(
      filterMap(this.#subscriptions, (sub) =>
        sub.preloadType === "full" ? [sub.topic, sub] : undefined,
      ),
    );

    // If there are no changes to topics there's no reason to perform "seek" to trigger loading
    if (_.isEqual(allTopics, this.#allTopics) && _.isEqual(preloadTopics, this.#preloadTopics)) {
      return;
    }

    this.#allTopics = allTopics;
    this.#preloadTopics = preloadTopics;

    this.#blockLoader?.setTopics(this.#preloadTopics);

    // If player is playing, playing state will detect any 订阅 changes and adjust
    // iterators accordingly. 然而 if we are idle or already seeking then we need to manually
    // trigger backfill.
    if (
      this.#state === "idle" ||
      this.#state === "seek-backfill" ||
      this.#state === "play" ||
      this.#state === "start-play"
    ) {
      if (!this.#isPlaying && this.#currentTime) {
        this.#seekTarget ??= this.#currentTime;
        this.#untilTime = undefined;
        this.#lastTickMillis = undefined;
        this.#lastRangeMillis = undefined;

        // 触发seek backfill to load any missing messages and reset forward iterator
        this.#setState("seek-backfill");
      }
    }
  }

  public setPublishers(_publishers: AdvertiseOptions[]): void {
    // no-op
  }

  public getBatchIterator(
    topic: string,
    options?: { start?: Time; end?: Time },
  ): AsyncIterableIterator<Readonly<IteratorResult>> | undefined {
    const topicSelection = new Map([[topic, { topic }]]);
    return this.#messageRangeSource?.messageIterator({
      topics: topicSelection,
      consumptionType: "full",
      start: options?.start,
      end: options?.end,
    });
  }

  public setParameter(_key: string, _value: ParameterValue): void {
    throw new Error("Parameter editing is not supported by this data source");
  }

  public publish(_payload: PublishPayload): void {
    throw new Error("Publishing is not supported by this data source");
  }

  public async callService(): Promise<unknown> {
    throw new Error("Service calls are not supported by this data source");
  }

  public close(): void {
    this.#setState("close");
  }

  public setGlobalVariables(): void {
    // no-op
  }

  public getMetadata(): ReadonlyArray<Readonly<Metadata>> {
    return this.#metadata;
  }

  /** 请求 state to switch to newState */
  #setState(newState: IterablePlayerState) {
    // nothing should override closing player
    if (this.#nextState === "close") {
      return;
    }
    log.debug(`Set next state: ${newState}`);
    this.#nextState = newState;
    this.#abort?.abort();
    this.#abort = undefined;
    void this.#runState();
  }

  /**
   * Run requested state while there is state to run.
   *
   * Ensures that only one state is running at time.
   * */
  async #runState() {
    if (this.#runningState) {
      return;
    }

    this.#runningState = true;
    try {
      while (this.#nextState) {
        const state = (this.#state = this.#nextState);
        this.#nextState = undefined;

        log.debug(`Start state: ${state}`);

        // If we are going into state other than play or idle we throw away playback iterator since
        // we will need to make new one.
        if (state !== "idle" && state !== "play" && this.#playbackIterator) {
          log.debug("Ending playback iterator because next state is not IDLE or PLAY");
          await this.#playbackIterator.return?.();
          this.#playbackIterator = undefined;
        }

        switch (state) {
          case "preinit":
            this.#queueEmitState();
            break;
          case "initialize":
            await this.#stateInitialize();
            break;
          case "start-play":
            await this.#stateStartPlay();
            break;
          case "idle":
            await this.#stateIdle();
            break;
          case "seek-backfill":
            // We allow aborting requests when moving on to next state
            await this.#stateSeekBackfill();
            break;
          case "play":
            await this.#statePlay();
            break;
          case "close":
            await this.#stateClose();
            break;
          case "reset-playback-iterator":
            await this.#stateResetPlaybackIterator();
        }

        log.debug(`Done state ${state}`);
      }
    } catch (e: unknown) {
      const err = e as Error;
      log.error(err);
      this.#setError(err.message, err);
      this.#queueEmitState();
    } finally {
      this.#runningState = false;
    }
  }

  #setError(message: string, error?: Error): void {
    this.#hasError = true;
    this.#alertManager.addAlert("global-error", {
      severity: "error",
      message,
      error,
    });
    this.#isPlaying = false;
  }

  // 初始化source and player members
  async #stateInitialize(): Promise<void> {
    // emit state indicating start of initialization
    this.#queueEmitState();

    try {
      const initResult = await this.#bufferedSource.initialize();
      const {
        start,
        end,
        topics,
        profile,
        topicStats,
        alerts,
        publishersByTopic,
        datatypes,
        name,
        metadata,
      } = initResult;

      // Prior to initialization, seekTarget may have been set to out-of-bounds value
      // This brings value in bounds
      if (this.#seekTarget) {
        this.#seekTarget = clampTime(this.#seekTarget, start, end);
      }

      this.#metadata = metadata ?? [];

      // This freezing has to be done here, in main thread.
      // If it is done inside web worker, it will be serialized and deserialized
      // and will lose frozen attributes.
      freezeMetadata(this.#metadata);

      this.#profile = profile;
      this.#start = start;
      this.#currentTime = this.#seekTarget ?? start;
      this.#end = end;
      this.#publishedTopics = publishersByTopic;
      this.#providerDatatypes = datatypes;
      this.#name = name ?? this.#name;

      // Studio does not like duplicate topics or topics with different datatypes
      // 检查 for duplicates or for mismatched datatypes
      const uniqueTopics = new Map<string, Topic>();
      const duration = subtractTimes(this.#end, this.#start);
      this.#providerTopicStats = topicStats;
      let hasHighFrequencyTopic = false;

      for (const topic of topics) {
        const existingTopic = uniqueTopics.get(topic.name);
        if (existingTopic) {
          alerts.push({
            severity: "warn",
            message: `Inconsistent datatype for topic: ${topic.name}`,
            tip: `Topic ${topic.name} has messages with multiple datatypes: ${existingTopic.schemaName}, ${topic.schemaName}. This may result in errors during visualization.`,
          });
          continue;
        }
        uniqueTopics.set(topic.name, topic);

        if (!hasHighFrequencyTopic) {
          hasHighFrequencyTopic = isTopicHighFrequency({
            topicStats,
            topic,
            duration,
          });

          if (hasHighFrequencyTopic) {
            this.#alertManager.addAlert(HIGH_FREQUENCY_ALERT.id, {
              severity: HIGH_FREQUENCY_ALERT.severity,
              message: HIGH_FREQUENCY_ALERT.message,
              error: new Error(HIGH_FREQUENCY_ALERT.errorMessage),
            });
          }
        }
      }

      this.#providerTopics = Array.from(uniqueTopics.values());

      let idx = 0;
      for (const alert of alerts) {
        this.#alertManager.addAlert(`init-alert-${idx}`, alert);
        idx += 1;
      }

      if (this.#iterableSource.sourceType === "deserialized") {
        this.#messageRangeSource = this.#iterableSource;
      } else {
        this.#messageRangeSource = new DeserializingIterableSource(
          this.#iterableSource,
          this.#messageTimeBasis,
        );
        (this.#messageRangeSource as DeserializingIterableSource).initializeDeserializers(
          initResult,
        );
      }

      if (this.#enablePreload) {
        // --- setup block loader which loads messages for _full_ subscriptions in "background"
        try {
          let blockLoaderSource;
          if (this.#iterableSource.sourceType === "deserialized") {
            blockLoaderSource = this.#iterableSource;
          } else {
            blockLoaderSource = new DeserializingIterableSource(
              this.#iterableSource,
              this.#messageTimeBasis,
            );
            // We must not call initialize() here, as #iterableSource was already initialized above.
            blockLoaderSource.initializeDeserializers(initResult);
          }

          this.#blockLoader = new BlockLoader({
            cacheSizeBytes: DEFAULT_CACHE_SIZE_BYTES,
            source: blockLoaderSource,
            start: this.#start,
            end: this.#end,
            maxBlocks: MAX_BLOCKS,
            minBlockDurationNs: MIN_MEM_CACHE_BLOCK_SIZE_NS,
            alertManager: this.#alertManager,
          });
          if (this.#documentHidden) {
            this.#blockLoader.pauseLoading();
          }
        } catch (err: unknown) {
          log.error(err);

          const startStr = toRFC3339String(this.#start);
          const endStr = toRFC3339String(this.#end);

          this.#alertManager.addAlert("block-loader", {
            severity: "warn",
            message: "Failed to initialize message preloading",
            tip: `The start (${startStr}) and end (${endStr}) of your data is too far apart.`,
            error: err as Error,
          });
        }
      }

      this.#presence = PlayerPresence.PRESENT;
    } catch (error) {
      this.#setError(`Error initializing: ${error.message}`, error);
    }
    this.#queueEmitState();

    if (!this.#hasError && this.#start) {
      // Wait bit until panels have had chance to subscribe to topics before we start
      // playback.
      await delay(START_DELAY_MS);

      // Do not start the background full-history preload until the initial
      // foreground playback read has delivered the first window of messages.
      // Both paths share the serialized worker and its decompressor; starting
      // them together makes the cache progress move while the first frame is
      // still waiting behind the preload work.
      this.#blockLoader?.setTopics(this.#preloadTopics);

      this.#setState("start-play");
    }
  }

  async #resetPlaybackIterator() {
    if (!this.#currentTime) {
      throw new Error("Invariant: Tried to reset playback iterator with no current time.");
    }

    if (!this.#start) {
      throw new Error("Invariant: Tried to reset playback iterator with no start time.");
    }

    // When resetting iterator to start of source, we must not add 1 ns otherwise we
    // might skip messages whose timestamp is equal to source start time.
    const next =
      compare(this.#currentTime, this.#start) === 0
        ? this.#start
        : add(this.#currentTime, { sec: 0, nsec: 1 });

    log.debug("Ending previous iterator");
    await this.#playbackIterator?.return?.();

    // 设置 playIterator to seek time
    await this.#bufferImpl.stopProducer();
    this.#lastStamp = undefined;

    log.debug("Initializing forward iterator from", next);
    this.#playbackIterator = this.#bufferedSource.messageIterator({
      topics: this.#allTopics,
      start: next,
      consumptionType: "partial",
    });
  }

  async #stateResetPlaybackIterator() {
    if (!this.#currentTime) {
      throw new Error("Invariant: Tried to reset playback iterator with no current time.");
    }

    await this.#resetPlaybackIterator();
    this.#setState(this.#isPlaying ? "play" : "idle");
  }

  // Read small amount of data from data source with hope of producing message or two.
  // Without initial read, user would be looking at blank layout since no messages have yet
  // been delivered.
  async #stateStartPlay() {
    if (!this.#start || !this.#end) {
      throw new Error("Invariant: start and end must be set");
    }

    // If we have target seek time, seekPlayback function will take care of backfilling messages.
    if (this.#seekTarget) {
      this.#setState("seek-backfill");
      return;
    }

    const stopTime = clampTime(
      add(this.#start, fromNanoSec(SEEK_ON_START_NS)),
      this.#start,
      this.#end,
    );
    if (this.#samplingEnabled) {
      this.#deserializingSource?.setSamplingWindowEnd(stopTime);
    }

    log.debug(`Playing from ${toString(this.#start)} to ${toString(stopTime)}`);

    if (this.#playbackIterator) {
      throw new Error("Invariant. playbackIterator was already set");
    }

    log.debug("Initializing forward iterator from", this.#start);
    this.#playbackIterator = this.#bufferedSource.messageIterator({
      topics: this.#allTopics,
      start: this.#start,
      consumptionType: "partial",
    });

    this.#lastMessageEvent = undefined;
    this.#messages = [];

    const messageEvents: MessageEvent[] = [];

    // If we take too long to read data, we set player into BUFFERING presence. This
    // indicates that player is waiting to load more data.
    const tickTimeout = setTimeout(() => {
      this.#presence = PlayerPresence.BUFFERING;
      this.#queueEmitState();
    }, 100);

    try {
      for (;;) {
        const result = await this.#playbackIterator.next();
        if (result.done === true) {
          break;
        }
        const iterResult = result.value;
        // Bail if new state is requested while we are loading messages
        // This usually happens when seeking before initial load is complete
        if (this.#nextState) {
          return;
        }

        if (iterResult.type === "alert") {
          this.#alertManager.addAlert(`connid-${iterResult.connectionId}`, iterResult.alert);
          continue;
        }

        if (iterResult.type === "stamp" && compare(iterResult.stamp, stopTime) >= 0) {
          if (!this.#lastStamp || compare(iterResult.stamp, this.#lastStamp) > 0) {
            this.#lastStamp = iterResult.stamp;
          }
          break;
        }

        if (iterResult.type === "message-event") {
          // message is past tick end time, we need to save it for next tick
          if (compare(iterResult.msgEvent.receiveTime, stopTime) > 0) {
            this.#lastMessageEvent = iterResult.msgEvent;
            break;
          }

          messageEvents.push(iterResult.msgEvent);
        }
      }
    } finally {
      clearTimeout(tickTimeout);
    }

    this.#currentTime = stopTime;
    this.#messages = messageEvents;
    this.#presence = PlayerPresence.PRESENT;
    this.#queueEmitState();

    // Start full-history preload only after the initial foreground window is
    // ready. This keeps cache progress from competing with first-frame reads.
    this.#startBackgroundLoading();

    this.#setState("idle");
  }

  // 处理 seek request. seek is performed by requesting getBackfillMessages from source.
  // This provides last message on all subscribed topics.
  async #stateSeekBackfill() {
    if (!this.#start || !this.#end) {
      throw new Error("invariant: stateSeekBackfill prior to initialization");
    }

    if (!this.#seekTarget) {
      return;
    }

    // Ensure seek time is always within data source bounds
    const targetTime = clampTime(this.#seekTarget, this.#start, this.#end);

    this.#lastMessageEvent = undefined;

    // If backfill does not complete within 100 milliseconds, we emit with no messages to
    // indicate buffering. This provides feedback to user that we've acknowledged their seek
    // request but haven't loaded data.
    //
    // 注意： we explicitly avoid setting _lastSeekEmitTime so panels do not reset visualizations
    const seekAckTimeout = setTimeout(() => {
      this.#presence = PlayerPresence.BUFFERING;
      this.#messages = [];
      this.#currentTime = targetTime;
      this.#queueEmitState();
    }, 100);

    try {
      this.#abort = new AbortController();
      const messages = await this.#bufferedSource.getBackfillMessages({
        topics: this.#allTopics,
        time: targetTime,
        abortSignal: this.#abort.signal,
      });

      // We've successfully loaded messages and will emit those, no longer need ackTimeout
      clearTimeout(seekAckTimeout);

      if (this.#nextState) {
        return;
      }

      this.#messages = messages;
      this.#currentTime = targetTime;
      this.#lastSeekEmitTime = Date.now();
      this.#presence = PlayerPresence.PRESENT;
      this.#queueEmitState();
      this.#startBackgroundLoading();
      await this.#resetPlaybackIterator();
      this.#setState(this.#isPlaying ? "play" : "idle");
    } catch (e: unknown) {
      const err = e as Error;
      if (this.#nextState && err.name === "AbortError") {
        log.debug("Aborted backfill");
      } else {
        throw err;
      }
    } finally {
      // Unless next state is seek backfill, we clear seek target since we have finished seeking
      if (this.#nextState !== "seek-backfill") {
        this.#seekTarget = undefined;
      }
      clearTimeout(seekAckTimeout);
      this.#abort = undefined;
    }
  }

  /** 触发player state to registered listener */
  async #emitStateImpl() {
    if (!this.#listener) {
      return;
    }

    if (this.#hasError) {
      await this.#listener({
        name: this.#name,
        presence: PlayerPresence.ERROR,
        progress: {},
        capabilities: this.#capabilities,
        profile: this.#profile,
        playerId: this.#id,
        activeData: undefined,
        alerts: this.#alertManager.alerts(),
        urlState: {
          sourceId: this.#sourceId,
          parameters: this.#urlParams,
        },
      });
      return;
    }

    const messages = this.#messages;

    // After we emit messages we clear outgoing message array so we do not emit messages again
    // Use stable EMPTY_ARRAY so we don't keep emitting new messages reference as if messages have changed
    this.#messages = EMPTY_ARRAY;

    let activeData: PlayerStateActiveData | undefined;
    if (this.#start && this.#end && this.#currentTime) {
      activeData = {
        messages,
        totalBytesReceived: this.#receivedBytes,
        currentTime: this.#currentTime,
        startTime: this.#start,
        endTime: this.#end,
        isPlaying: this.#isPlaying,
        speed: this.#speed,
        lastSeekTime: this.#lastSeekEmitTime,
        topics: this.#providerTopics,
        topicStats: this.#providerTopicStats,
        datatypes: this.#providerDatatypes,
        publishedTopics: this.#publishedTopics,
      };
    }

    const data: PlayerState = {
      name: this.#name,
      presence: this.#presence,
      progress: this.#progress,
      capabilities: this.#capabilities,
      profile: this.#profile,
      playerId: this.#id,
      alerts: this.#alertManager.alerts(),
      activeData,
      urlState: {
        sourceId: this.#sourceId,
        parameters: this.#urlParams,
      },
    };

    await this.#listener(data);
  }

  /**
   * Run one tick loop by reading from message iterator "tick" worth of messages.
   * */
  async #tick(): Promise<void> {
    if (!this.#isPlaying) {
      return;
    }
    if (!this.#start || !this.#end) {
      throw new Error("Invariant: start & end should be set before tick()");
    }

    // compute how long of time range we want to read by taking into account
    // time since our last read and how fast we're currently playing back
    const tickTime = performance.now();
    const durationMillis =
      this.#lastTickMillis != undefined && this.#lastTickMillis !== 0
        ? tickTime - this.#lastTickMillis
        : 20;
    this.#lastTickMillis = tickTime;

    // Read at most 300ms worth of messages, otherwise things can get out of control if rendering
    // is very slow. 也, smooth over range that we request, 以便single slow frame won't
    // cause next frame to also be unnecessarily slow by increasing frame size.
    let rangeMillis = Math.min(durationMillis * this.#speed, 300);
    if (this.#lastRangeMillis != undefined) {
      rangeMillis = this.#lastRangeMillis * 0.9 + rangeMillis * 0.1;
    }
    this.#lastRangeMillis = rangeMillis;

    if (!this.#currentTime) {
      throw new Error("Invariant: Tried to play with no current time.");
    }

    // end time when we want to stop reading messages and emit state for tick
    // end time is inclusive.
    const targetTime = add(this.#currentTime, fromMillis(rangeMillis));
    const end: Time = clampTime(targetTime, this.#start, this.#untilTime ?? this.#end);
    if (this.#samplingEnabled) {
      this.#deserializingSource?.setSamplingWindowEnd(end);
    }

    // If lastStamp is available from previous tick we check stamp against our current
    // tick's end time. If this stamp is after our current tick's end time then we don't need to
    // read any messages and can shortcut rest of logic to set current time to tick
    // end time and queue emit.
    //
    // If we have lastStamp but it isn't after tick end, then we clear it and proceed with the
    // tick logic.
    if (this.#lastStamp) {
      if (compare(this.#lastStamp, end) >= 0) {
        // Wait for previous render frame to finish
        await this.#queueEmitState.currentPromise;

        this.#currentTime = end;
        this.#messages = [];
        this.#queueEmitState();
        if (this.#untilTime && compare(this.#currentTime, this.#untilTime) >= 0) {
          this.pausePlayback();
        }
        return;
      }

      this.#lastStamp = undefined;
    }

    const msgEvents: MessageEvent[] = [];

    // When ending previous tick, we might have already read message from iterator which
    // belongs to our tick. This logic brings that message into our current batch of message events.
    if (this.#lastMessageEvent) {
      // If last message we saw is still ahead of tick end time, we don't emit anything
      if (compare(this.#lastMessageEvent.receiveTime, end) > 0) {
        // Wait for previous render frame to finish
        await this.#queueEmitState.currentPromise;

        this.#currentTime = end;
        this.#messages = msgEvents;
        this.#queueEmitState();

        if (this.#untilTime && compare(this.#currentTime, this.#untilTime) >= 0) {
          this.pausePlayback();
        }
        return;
      }

      msgEvents.push(this.#lastMessageEvent);
      this.#lastMessageEvent = undefined;
    }

    // If we take too long to read tick data, we set player into BUFFERING presence. This
    // indicates that player is waiting to load more data. When tick finally finishes, we
    // clear this timeout.
    const tickTimeout = setTimeout(() => {
      this.#presence = PlayerPresence.BUFFERING;
      this.#queueEmitState();
    }, 500);

    try {
      // Read from iterator through end of tick time
      for (;;) {
        if (!this.#playbackIterator) {
          throw new Error("Invariant. this._playbackIterator is undefined.");
        }

        const result = await this.#playbackIterator.next();
        if (result.done === true || this.#nextState) {
          break;
        }
        const iterResult = result.value;

        if (iterResult.type === "alert") {
          this.#alertManager.addAlert(`connid-${iterResult.connectionId}`, iterResult.alert);
          continue;
        }

        if (iterResult.type === "stamp" && compare(iterResult.stamp, end) >= 0) {
          this.#lastStamp = iterResult.stamp;
          break;
        }

        if (iterResult.type === "message-event") {
          // message is past tick end time, we need to save it for next tick
          if (compare(iterResult.msgEvent.receiveTime, end) > 0) {
            this.#lastMessageEvent = iterResult.msgEvent;
            break;
          }

          msgEvents.push(iterResult.msgEvent);
        }
      }
    } finally {
      clearTimeout(tickTimeout);
    }

    // 设置 presence back to PRESENT since we are no longer buffering
    this.#presence = PlayerPresence.PRESENT;

    if (this.#nextState) {
      return;
    }

    // Wait on any active emit state to finish 作为this tick
    // Without waiting on emit state to finish we might drop messages since our emitState
    // might get debounced
    await this.#queueEmitState.currentPromise;

    this.#currentTime = end;
    this.#messages = msgEvents;
    this.#queueEmitState();

    // This tick has reached end of untilTime so we go back to pause
    if (this.#untilTime && compare(this.#currentTime, this.#untilTime) >= 0) {
      this.pausePlayback();
    }
  }

  async #stateIdle() {
    assert(this.#abort == undefined, "Invariant: some other abort controller exists");

    this.#isPlaying = false;
    this.#presence = PlayerPresence.PRESENT;

    // 设置 latest value of loaded ranges for next emit state
    this.#progress = {
      ...this.#progress,
      fullyLoadedFractionRanges: this.#bufferImpl.loadedRanges(),
      messageCache: this.#progress.messageCache,
    };

    const abort = (this.#abort = new AbortController());
    const aborted = new Promise((resolve) => {
      abort.signal.addEventListener("abort", resolve);
    });

    const rangeChangeHandler = () => {
      this.#progress = {
        fullyLoadedFractionRanges: this.#bufferImpl.loadedRanges(),
        messageCache: this.#progress.messageCache,
        memoryInfo: {
          ...this.#progress.memoryInfo,
          [MEMORY_INFO_BUFFERED_MSGS]: this.#bufferImpl.getCacheSize(),
        },
      };
      this.#queueEmitState();
    };

    // While idle, buffered source might still be loading and we still want to update downstream
    // with new ranges we've buffered. This event will update progress and queue state emits
    this.#bufferImpl.on("loadedRangesChange", rangeChangeHandler);

    this.#queueEmitState();
    await aborted;
    this.#bufferImpl.off("loadedRangesChange", rangeChangeHandler);
  }

  async #statePlay() {
    this.#presence = PlayerPresence.PRESENT;

    if (!this.#currentTime) {
      throw new Error("Invariant: currentTime not set before statePlay");
    }
    if (!this.#start || !this.#end) {
      throw new Error("Invariant: start & end should be set before statePlay");
    }

    // Track identity of allTopics, if this changes we need to reset our iterator to
    // 获取 new messages for new topics
    const allTopics = this.#allTopics;

    try {
      while (this.#isPlaying && !this.#hasError && !this.#nextState) {
        if (compare(this.#currentTime, this.#end) >= 0) {
          // Playback has ended. 重置 internal trackers for maintaining playback speed.
          this.#lastTickMillis = undefined;
          this.#lastRangeMillis = undefined;
          this.#lastStamp = undefined;
          this.#setState("idle");
          return;
        }

        const start = Date.now();

        await this.#tick();
        // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition, @typescript-eslint/strict-boolean-expressions
        if (this.#nextState) {
          return;
        }

        // 更新 with latest loaded ranges from buffered source
        // messageCache is updated separately by block loader events
        this.#progress = {
          fullyLoadedFractionRanges: this.#bufferImpl.loadedRanges(),
          messageCache: this.#progress.messageCache,
          memoryInfo: {
            ...this.#progress.memoryInfo,
            [MEMORY_INFO_BUFFERED_MSGS]: this.#bufferImpl.getCacheSize(),
          },
        };

        // If subscriptions changed, update to new subscriptions
        if (this.#allTopics !== allTopics) {
          // Discard any last message event since new iterator will repeat it
          this.#lastMessageEvent = undefined;

          // Bail playback and reset playback iterator when topics have changed so we can load
          // new topics
          this.#setState("reset-playback-iterator");
          return;
        }

        const time = Date.now() - start;
        // make sure we've slept at least 16 millis or so (aprox 1 frame)
        // to give UI some time to breathe and not burn in tight loop
        if (time < 16) {
          await delay(16 - time);
        }
      }
    } catch (e: unknown) {
      const err = e as Error;
      this.#setError(err.message, err);
      this.#queueEmitState();
    }
  }

  async #stateClose() {
    this.#isPlaying = false;

    if (this.#visibilityChangeHandler) {
      document.removeEventListener("visibilitychange", this.#visibilityChangeHandler);
      this.#visibilityChangeHandler = undefined;
    }

    await this.#blockLoader?.stopLoading();
    await this.#blockLoadingProcess;
    await this.#bufferImpl.terminate();
    await this.#playbackIterator?.return?.();
    this.#playbackIterator = undefined;
    await this.#iterableSource.terminate?.();
    this.#resolveIsClosed();
  }

  #startBackgroundLoading(): void {
    // A URL may open directly into seek-backfill instead of start-play.
    if (!this.#blockLoadingProcess) {
      this.#blockLoadingProcess = this.#startBlockLoading().catch((err: unknown) => {
        this.#setError((err as Error).message, err as Error);
      });
    }
  }

  async #startBlockLoading() {
    await this.#blockLoader?.startLoading({
      progress: async (progress) => {
        this.#progress = {
          fullyLoadedFractionRanges: this.#progress.fullyLoadedFractionRanges,
          messageCache: progress.messageCache,
          memoryInfo: {
            ...this.#progress.memoryInfo,
            ...progress.memoryInfo,
          },
        };
        // If we are in playback, we will let playback queue state updates
        if (this.#state === "play") {
          return;
        }

        this.#queueEmitState();
      },
    });
  }
}
