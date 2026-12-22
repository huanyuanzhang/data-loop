// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import * as _ from "lodash-es";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import { StoreApi, useStore } from "zustand";

import { useGuaranteedContext } from "@lichtblick/hooks";
import { Immutable } from "@lichtblick/suite";
import { AppSetting } from "@lichtblick/suite-base/AppSetting";
import { mergeSubscriptions } from "@lichtblick/suite-base/components/MessagePipeline/subscriptions";
import CurrentLayoutContext, {
  LayoutState,
} from "@lichtblick/suite-base/context/CurrentLayoutContext";
import { useAppConfigurationValue } from "@lichtblick/suite-base/hooks/useAppConfigurationValue";
import { GlobalVariables } from "@lichtblick/suite-base/hooks/useGlobalVariables";
import {
  Player,
  PlayerAlert,
  PlayerState,
  SubscribePayload,
} from "@lichtblick/suite-base/players/types";
import { getSensorParamsSubscriptions } from "@lichtblick/suite-base/util/sensorParams";

import MessageOrderTracker from "./MessageOrderTracker";
import EventTimeStatsTracker from "./EventTimeStatsTracker";
import { pauseFrameForPromises, FramePromise } from "./pauseFrameForPromise";
import {
  MessagePipelineInternalState,
  createMessagePipelineStore,
  defaultPlayerState,
} from "./store";
import { MessagePipelineContext } from "./types";

export type { MessagePipelineContext };

const EMPTY_GLOBAL_VARIABLES: GlobalVariables = Object.freeze({});

// exported only for MockMessagePipelineProvider
/** ContextInternal 组件 */
export const ContextInternal = createContext<StoreApi<MessagePipelineInternalState> | undefined>(
  undefined,
);

/**
 * useMessagePipelineGetter returns function to access current message pipeline context.
 * Commonly used in places where you want to access value from latest pipeline in useCallback hook
 * but don't want callback dependencies invalidated on ever change.
 *
 * @returns function to return current MessagePipelineContext
 */
export function useMessagePipelineGetter(): () => MessagePipelineContext {
  const store = useGuaranteedContext(ContextInternal);
  return useCallback(() => store.getState().public, [store]);
}

/** React Hook，消息 Pipeline */
export function useMessagePipeline<T>(selector: (arg0: MessagePipelineContext) => T): T {
  const store = useGuaranteedContext(ContextInternal);
  return useStore(
    store,
    useCallback((state) => selector(state.public), [selector]),
  );
}

/** React Hook，消息 Pipeline Subscribe */
export function useMessagePipelineSubscribe(): (
  fn: (state: MessagePipelineContext) => void,
) => () => void {
  const store = useGuaranteedContext(ContextInternal);

  return useCallback(
    (fn: (state: MessagePipelineContext) => void) => {
      return store.subscribe((state) => {
        fn(state.public);
      });
    },
    [store],
  );
}

type ProviderProps = {
  children: React.ReactNode;

  // 表示either lack of player, player that is currently being constructed, or a
  // valid player. MessagePipelineProvider is not responsible for building players, but it is
  // responsible for providing player state information downstream in context -- so this
  // information is passed in and merged with other player state.
  player?: Player;
};

const selectRenderDone = (state: MessagePipelineInternalState) => state.renderDone;
const selectSubscriptions = (state: MessagePipelineInternalState) => state.public.subscriptions;
const selectSortedTopics = (state: MessagePipelineInternalState) => state.public.sortedTopics;

/** MessagePipelineProvider React 组件 */
export function MessagePipelineProvider({ children, player }: ProviderProps): React.ReactElement {
  const promisesToWaitForRef = useRef<FramePromise[]>([]);

  // 播放器切换时重建 store，丢弃旧管线状态并重新创建函数引用，避免持有前一个播放器的残留状态
  // Workspace 会在播放器变化时重挂载所有面板，因此这里清空订阅/发布器是可接受的
  const store = useMemo(() => {
    return createMessagePipelineStore({ promisesToWaitForRef, initialPlayer: player });
  }, [player]);

  const subscriptions = useStore(store, selectSubscriptions);
  const sortedTopics = useStore(store, selectSortedTopics);
  const builtinSubscriptions = useMemo(
    () => getSensorParamsSubscriptions(sortedTopics),
    [sortedTopics],
  );
  const playerSubscriptions = useMemo(
    () => mergeSubscriptions([...subscriptions, ...builtinSubscriptions]),
    [builtinSubscriptions, subscriptions],
  );

  // 对订阅更新做 0ms debounce，把一轮内多次 subscribe 合并成一次，减少无效拉取
  const debouncedPlayerSetSubscriptions = useMemo(() => {
    return _.debounce((subs: Immutable<SubscribePayload[]>) => {
      player?.setSubscriptions(subs);
    });
  }, [player]);

  // when unmounting or changing debounce function cancel any pending debounce
  useEffect(() => {
    return () => {
      debouncedPlayerSetSubscriptions.cancel();
    };
  }, [debouncedPlayerSetSubscriptions]);

  useEffect(
    () => debouncedPlayerSetSubscriptions(playerSubscriptions),
    [debouncedPlayerSetSubscriptions, playerSubscriptions],
  );

  // Slow down message pipeline framerate to given FPS if it is set to less than 60
  const [messageRate] = useAppConfigurationValue<number>(AppSetting.MESSAGE_RATE);

  // Tell listener layout has completed
  const renderDone = useStore(store, selectRenderDone);
  useLayoutEffect(() => {
    renderDone?.();
  }, [renderDone]);

  const msPerFrameRef = useRef<number>(16);
  msPerFrameRef.current = 1000 / (messageRate ?? 60);

  // 直接监听布局上下文里的全局变量变化，避免因为变量更新而让整个 provider 重新渲染
  const currentLayoutContext = useContext(CurrentLayoutContext);

  useEffect(() => {
    // Track last global variables we've received in layout 选择器 so we can avoid setting
    // variables on player unless they have changed because we don't want to tell player about
    // new variables when there aren't any and make it potentially do work.
    let lastGlobalVariablesInstance: GlobalVariables | undefined =
      currentLayoutContext?.actions.getCurrentLayoutState().selectedLayout?.data?.globalVariables ??
      EMPTY_GLOBAL_VARIABLES;

    player?.setGlobalVariables(lastGlobalVariablesInstance);

    const onLayoutStateUpdate = (state: LayoutState) => {
      const globalVariables = state.selectedLayout?.data?.globalVariables ?? EMPTY_GLOBAL_VARIABLES;
      if (globalVariables !== lastGlobalVariablesInstance) {
        lastGlobalVariablesInstance = globalVariables;
        player?.setGlobalVariables(globalVariables);
      }
    };

    currentLayoutContext?.addLayoutStateListener(onLayoutStateUpdate);
    return () => {
      currentLayoutContext?.removeLayoutStateListener(onLayoutStateUpdate);
    };
  }, [currentLayoutContext, player]);

  useEffect(() => {
    const dispatch = store.getState().dispatch;
    if (!player) {
      // When there is no player, set player state to default to go back to state where we
      // indicate player is not present.
      dispatch({
        type: "update-player-state",
        playerState: defaultPlayerState(),
        renderDone: undefined,
      });
      return;
    }

    const { listener, cleanupListener } = createPlayerListener({
      msPerFrameRef,
      promisesToWaitForRef,
      store,
    });
    player.setListener(listener);
    return () => {
      cleanupListener();
      player.close();
      dispatch({
        type: "update-player-state",
        playerState: defaultPlayerState(),
        renderDone: undefined,
      });
    };
  }, [player, store]);

  return <ContextInternal.Provider value={store}>{children}</ContextInternal.Provider>;
}

// Given PlayerState and PlayerAlert array, add alerts to any existing player alerts
function concatAlerts(origState: PlayerState, alerts: PlayerAlert[]): PlayerState {
  if (alerts.length === 0) {
    return origState;
  }

  return {
    ...origState,
    alerts: alerts.concat(origState.alerts ?? []),
  };
}

/**
 * creation of player listener is extracted as separate function to prevent memory leaks.
 * When multiple closures are created inside of outer function, V8 allocates one "context" object
 * to be shared by all inner closures, holding shared variables they access. As long as any
 * of inner closures are still alive, context and **all** shared variables stay alive.
 *
 * In case of MessagePipelineProvider, when `listener` closure was created directly inside
 * useEffect above, it would end up retaining shared context that also retained player
 * `state` variable returned by `usePlayerState()`, even though listener closure didn't actually
 * use it. In particular, each time new player was created in useEffect, this caused it to
 * retain old player's state (via listener closure), creating "linked list" effect that
 * caused last state produced by each player (and therefore also its preloaded message blocks)
 * to be retained indefinitely as new data sources were swapped in.
 *
 * To avoid this problem, we extract closure creation into module-level function where it
 * won't see variables from outer scopes that are potentially retained in shared context due to
 * their use in other closures.
 *
 * This type of leak is discussed at:
 * - https://bugs.chromium.org/p/chromium/issues/detail?id=315190
 * - http://point.davidglasser.net/2013/06/27/surprising-javascript-memory-leak.html
 * - https://stackoverflow.com/questions/53985411/understanding-javascript-closure-variable-capture-in-v8
 */
function createPlayerListener(args: {
  msPerFrameRef: React.MutableRefObject<number>;
  promisesToWaitForRef: React.MutableRefObject<FramePromise[]>;
  store: StoreApi<MessagePipelineInternalState>;
}): {
  listener: (state: PlayerState) => Promise<void>;
  cleanupListener: () => void;
} {
  const { msPerFrameRef, promisesToWaitForRef, store } = args;
  const updateState = store.getState().dispatch;
  const messageOrderTracker = new MessageOrderTracker();
  const eventTimeStatsTracker = new EventTimeStatsTracker();
  let closed = false;
  let prevPlayerId: string | undefined;
  let resolveFn: undefined | (() => void);
  const listener = async (listenerPlayerState: PlayerState) => {
    if (closed) {
      return;
    }

    if (resolveFn) {
      throw new Error("New playerState was emitted before last playerState was rendered.");
    }

    // check for any out-of-order or out-of-sync messages
    const alerts = messageOrderTracker.update(listenerPlayerState);
    const { stats: eventTimeStats, alerts: eventTimeAlerts } =
      eventTimeStatsTracker.update(listenerPlayerState);
    const newPlayerState = concatAlerts(listenerPlayerState, eventTimeAlerts.concat(alerts));

    const promise = new Promise<void>((resolve) => {
      resolveFn = () => {
        resolveFn = undefined;
        resolve();
      };
    });

    // Track when we start state update. This will pair when layout effect calls renderDone.
    const start = Date.now();

    // 渲染 done is invoked by layout effect once 组件 has rendered.
    // After 组件 renders, we kick off animation frame to give panels one
    // animation frame to invoke pause.
    let called = false;
    function renderDone() {
      if (called) {
        return;
      }
      called = true;

      // 计算 how much time remains before this frame is done
      const delta = Date.now() - start;
      const frameTime = Math.max(0, msPerFrameRef.current - delta);

      // Panels have remaining frame time to invoke pause
      setTimeout(async () => {
        if (closed) {
          return;
        }

        const promisesToWaitFor = promisesToWaitForRef.current;
        if (promisesToWaitFor.length > 0) {
          promisesToWaitForRef.current = [];
          await pauseFrameForPromises(promisesToWaitFor);
        }

        if (!resolveFn) {
          return;
        }
        resolveFn();
      }, frameTime);
    }

    if (prevPlayerId != undefined && listenerPlayerState.playerId !== prevPlayerId) {
      store.getState().reset();
    }
    prevPlayerId = listenerPlayerState.playerId;

    updateState({
      type: "update-player-state",
      playerState: newPlayerState,
      eventTimeStats,
      renderDone,
    });

    await promise;
  };
  return {
    listener,
    cleanupListener() {
      closed = true;
      resolveFn = undefined;
    },
  };
}
