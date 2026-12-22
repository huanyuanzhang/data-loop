// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import * as _ from "lodash-es";
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useLatest } from "react-use";
import { DeepPartial } from "ts-essentials";
import { useDebouncedCallback } from "use-debounce";

import Logger from "@lichtblick/log";
import { parseMessagePath } from "@lichtblick/message-path";
import { Time, toNanoSec, compare } from "@lichtblick/rostime";
import {
  Immutable,
  LayoutActions,
  MessageEvent,
  ParameterValue,
  RenderState,
  SettingsTreeAction,
  SettingsTreeNodes,
  Subscription,
  Topic,
} from "@lichtblick/suite";
import { AppSetting } from "@lichtblick/suite-base/AppSetting";
import { simpleGetMessagePathDataItems } from "@lichtblick/suite-base/components/MessagePathSyntax/simpleGetMessagePathDataItems";
import { useAnalytics } from "@lichtblick/suite-base/context/AnalyticsContext";
import { DEFAULT_SCENE_EXTENSION_CONFIG } from "@lichtblick/suite-base/panels/ThreeDeeRender/SceneExtensionConfig";
import {
  DEFAULT_FOLLOW_MODE,
  PANEL_STYLE,
} from "@lichtblick/suite-base/panels/ThreeDeeRender/constants";
import {
  getCustomGridLayerIds,
  getGridToolbarState,
} from "@lichtblick/suite-base/panels/ThreeDeeRender/gridToolbar";
import {
  getInfoOverlayFieldValue,
  normalizeInfoOverlayConfig,
} from "@lichtblick/suite-base/panels/ThreeDeeRender/infoOverlay";
import ThemeProvider from "@lichtblick/suite-base/theme/ThemeProvider";

import type { IRenderer, ImageModeConfig, RendererConfig, RendererSubscription } from "./IRenderer";
import type { Path } from "./LayerErrors";
import type { PickedRenderable } from "./Picker";
import { SELECTED_ID_VARIABLE } from "./Renderable";
import { Renderer } from "./Renderer";
import { RendererContext, useRendererEvent, useRendererProperty } from "./RendererContext";
import { RendererOverlay } from "./RendererOverlay";
import { useStyles } from "./ThreeDeeRender.style";
import {
  activeBoards,
  getBoardMode,
  isTopicEnabledForBoardMode,
  projectMessagesForBoard,
  resolveBoardTopic,
  resolveBoardTopics,
  resolveConfiguredTopic,
  subscribeBoardMode,
  switchBoardTopicVisibility,
} from "./boardTopics";
import { CameraState, DEFAULT_CAMERA_STATE } from "./camera";
import { MAX_TRANSFORM_MESSAGES } from "./constants";
import {
  EMPTY_LEGACY_OVERLAY_RUNTIME_STATE,
  buildLegacyInfoOverlayLines,
  getLegacyInfoOverlayTopics,
  getLegacyInfoOverlayColor,
  isLegacyInfoOverlayTopic,
  updateLegacyOverlayRuntimeState,
} from "./legacyInfoOverlay";
import {
  PublishRos1Datatypes,
  PublishRos2Datatypes,
  makePointMessage,
  makePoseEstimateMessage,
  makePoseMessage,
} from "./publish";
import type { LayerSettingsTransform } from "./renderables/FrameAxes";
import { PublishClickEventMap, PublishClickType } from "./renderables/PublishClickTool";
import { DEFAULT_PUBLISH_SETTINGS } from "./renderables/PublishSettings";
import { Shared3DPanelState, ThreeDeeRenderProps } from "./types";

const log = Logger.getLogger(__filename);
// requestAnimationFrame already coalesces duplicate requests. Keep time/transform-driven updates
// eligible for every display frame instead of imposing the previous ~15 Hz (66 ms) ceiling.
const TIME_DRIVEN_RENDER_MIN_INTERVAL_MS = 16;
const LEGACY_OVERLAY_SAMPLE_INTERVAL_NS = 20_000_000n;
const INFO_OVERLAY_RENDER_INTERVAL_MS = 100;

/**
 * 3D 面板 React 外壳。
 * 它负责把扩展上下文、持久化配置和播放态桥接到底层 Renderer。
 */
export function ThreeDeeRender(props: Readonly<ThreeDeeRenderProps>): React.JSX.Element {
  const {
    context,
    interfaceMode,
    testOptions,
    customSceneExtensions,
    customCameraModels,
    enqueueSnackbarFromParent,
    logError,
  } = props;
  const {
    initialState,
    saveState,
    unstable_fetchAsset: fetchAsset,
    unstable_setMessagePathDropConfig: setMessagePathDropConfig,
  } = context;
  const analytics = useAnalytics();
  const boardMode = useSyncExternalStore(subscribeBoardMode, getBoardMode, getBoardMode);
  const boards = useMemo(() => activeBoards(boardMode), [boardMode]);
  const { classes } = useStyles();

  // 从扩展持久化状态恢复 renderer 配置，并在本地维护一份可增量更新的副本。
  const [config, setConfig] = useState<Immutable<RendererConfig>>(() => {
    const partialConfig = initialState as DeepPartial<RendererConfig> | undefined;

    // 初始化camera from default settings overlaid with persisted settings
    const cameraState: CameraState = _.merge(
      _.cloneDeep(DEFAULT_CAMERA_STATE),
      partialConfig?.cameraState,
    );
    const publish = _.merge(_.cloneDeep(DEFAULT_PUBLISH_SETTINGS), partialConfig?.publish);

    const transforms = (partialConfig?.transforms ?? {}) as Record<
      string,
      Partial<LayerSettingsTransform>
    >;

    return {
      cameraState,
      followMode: partialConfig?.followMode ?? DEFAULT_FOLLOW_MODE,
      // Keep this undefined for legacy layouts so CameraStateSettings can
      // distinguish an explicit persisted "orbit" choice from the legacy
      // default and still auto-enter camera view on the first camera-frame pick.
      cameraViewMode: partialConfig?.cameraViewMode,
      followTf: partialConfig?.followTf,
      scene: partialConfig?.scene ?? {},
      transforms,
      topics: partialConfig?.topics ?? {},
      layers: partialConfig?.layers ?? {},
      publish,
      // deep partial on config, makes gradient tuple type [string | undefined, string | undefined]
      // which is incompatible with `Partial<ColorModeSettings>`
      imageMode: (partialConfig?.imageMode ?? {}) as Partial<ImageModeConfig>,
    };
  });
  const configRef = useLatest(config);
  const { cameraState } = config;
  const backgroundColor = config.scene.backgroundColor;
  const infoOverlayConfig = useMemo(
    () => normalizeInfoOverlayConfig(config.scene.infoOverlay),
    [config.scene.infoOverlay],
  );
  const gridToolbarState = useMemo(() => getGridToolbarState(config.layers), [config.layers]);

  const [canvas, setCanvas] = useState<HTMLCanvasElement | ReactNull>(ReactNull);
  const [renderer, setRenderer] = useState<IRenderer | undefined>(undefined);
  const rendererRef = useRef<IRenderer | undefined>(undefined);

  const displayTemporaryError = useCallback(
    (errorString: string) => {
      if (enqueueSnackbarFromParent) {
        enqueueSnackbarFromParent(errorString, "error");
      }
    },
    [enqueueSnackbarFromParent],
  );

  useEffect(() => {
    // Renderer 生命周期和 canvas 绑定；React 只负责创建/销毁，不直接参与绘制。
    const newRenderer = canvas
      ? new Renderer({
          canvas,
          config: configRef.current,
          interfaceMode,
          fetchAsset,
          sceneExtensionConfig: _.merge(
            {},
            DEFAULT_SCENE_EXTENSION_CONFIG,
            customSceneExtensions ?? {},
          ),
          displayTemporaryError,
          testOptions,
          customCameraModels,
        })
      : undefined;
    setRenderer(newRenderer);
    rendererRef.current = newRenderer;
    return () => {
      rendererRef.current?.dispose();
      rendererRef.current = undefined;
    };
  }, [
    canvas,
    configRef,
    config.scene.transforms?.enablePreloading,
    customSceneExtensions,
    customCameraModels,
    interfaceMode,
    fetchAsset,
    testOptions,
    displayTemporaryError,
  ]);

  useEffect(() => {
    renderer?.setCustomCameraModels(customCameraModels);
  }, [renderer, customCameraModels]);

  useEffect(() => {
    if (renderer) {
      renderer.setAnalytics(analytics);
    }
  }, [renderer, analytics]);

  useEffect(() => {
    renderer?.setBoardMode(boardMode);
  }, [boardMode, renderer]);

  useEffect(() => {
    setConfig((prevConfig) => {
      const topics = switchBoardTopicVisibility(prevConfig.topics, boardMode);
      return _.isEqual(topics, prevConfig.topics) ? prevConfig : { ...prevConfig, topics };
    });
  }, [boardMode]);

  useEffect(() => {
    // 拖拽路径的判定完全委托给 renderer，这样 3D 和 image 模式共享同一套规则。
    setMessagePathDropConfig(
      renderer
        ? {
            getDropStatus: renderer.getDropStatus,
            handleDrop: renderer.handleDrop,
          }
        : undefined,
    );
  }, [setMessagePathDropConfig, renderer]);

  const [colorScheme, setColorScheme] = useState<"dark" | "light" | undefined>();
  const [timezone, setTimezone] = useState<string | undefined>();
  const [topics, setTopics] = useState<ReadonlyArray<Topic> | undefined>();
  const [parameters, setParameters] = useState<
    Immutable<Map<string, ParameterValue>> | undefined
  >();
  const [currentFrameMessages, setCurrentFrameMessages] = useState<
    ReadonlyArray<MessageEvent> | undefined
  >();
  const [currentTime, setCurrentTime] = useState<Time | undefined>();
  const [didSeek, setDidSeek] = useState<boolean>(false);
  const [sharedPanelState, setSharedPanelState] = useState<undefined | Shared3DPanelState>();
  const [allFrames, setAllFrames] = useState<readonly MessageEvent[] | undefined>(undefined);
  const [isLoadingTransforms, setIsLoadingTransforms] = useState<boolean>(false);
  const [loadedTransformCount, setLoadedTransformCount] = useState<number>(0);
  const [reloadPreloadTrigger, setReloadPreloadTrigger] = useState<number>(0);

  const renderRef = useRef({ needsRender: false });
  const lastTimeDrivenRenderAtRef = useRef(0);
  const [renderDone, setRenderDone] = useState<(() => void) | undefined>();
  const infoOverlayItems = useMemo(
    () =>
      infoOverlayConfig.items.map((item, index) => ({
        item,
        key: index.toString(),
        label: item.label.trim().length > 0 ? item.label : item.path,
        parsedPath: item.path.length > 0 ? parseMessagePath(item.path) : undefined,
      })),
    [infoOverlayConfig.items],
  );
  const infoOverlayMessagesByTopicRef = useRef<Record<string, MessageEvent>>({});
  const infoOverlayHistoryInitSignatureRef = useRef<string | undefined>();
  const infoOverlayBoardModeRef = useRef(boardMode);
  const lastLegacyOverlaySampleTimeRef = useRef<bigint | undefined>();
  const lastInfoOverlayRenderAtRef = useRef(0);
  const [infoOverlayDisplayTime, setInfoOverlayDisplayTime] = useState<Time | undefined>();
  const [infoOverlayRevision, setInfoOverlayRevision] = useState(0);
  const [legacyOverlayRuntimeStates, setLegacyOverlayRuntimeStates] = useState({
    main: EMPTY_LEGACY_OVERLAY_RUNTIME_STATE,
    slave: EMPTY_LEGACY_OVERLAY_RUNTIME_STATE,
  });
  const infoOverlayPathSignature = useMemo(
    () => infoOverlayItems.map((entry) => entry.item.path).join("\n"),
    [infoOverlayItems],
  );
  const canonicalLegacyOverlayTopics = useMemo(() => {
    const watchedTopics = new Set<string>();
    for (const entry of infoOverlayItems) {
      const topicName = entry.parsedPath?.topicName;
      if (topicName == undefined) {
        continue;
      }
      if (isLegacyInfoOverlayTopic(topicName)) {
        for (const sourceTopic of getLegacyInfoOverlayTopics(topicName)) {
          watchedTopics.add(sourceTopic);
        }
      }
    }
    return [...watchedTopics];
  }, [infoOverlayItems]);
  const watchedInfoOverlayTopics = useMemo(() => {
    const watchedTopics = new Set<string>();
    for (const entry of infoOverlayItems) {
      const topicName = entry.parsedPath?.topicName;
      if (topicName == undefined) {
        continue;
      }
      if (isLegacyInfoOverlayTopic(topicName)) {
        for (const sourceTopic of resolveBoardTopics(
          getLegacyInfoOverlayTopics(topicName),
          boardMode,
        )) {
          watchedTopics.add(sourceTopic);
        }
      } else {
        watchedTopics.add(resolveConfiguredTopic(topicName, boardMode));
      }
    }
    return watchedTopics;
  }, [boardMode, infoOverlayItems]);
  const normalizeSchemaName = useCallback((name: string | undefined): string | undefined => {
    // 统一 schema name 格式：将 "package/TypeName" 转为 "package.msg.TypeName"
    return name?.replace(/\//g, ".msg.");
  }, []);

  const infoOverlayTopicSchemas = useMemo(() => {
    const schemasByTopic = new Map<string, string | undefined>();
    for (const topic of topics ?? []) {
      schemasByTopic.set(topic.name, normalizeSchemaName(topic.schemaName));
    }
    return schemasByTopic;
  }, [topics, normalizeSchemaName]);

  const missingInfoOverlayTopicsByPath = useMemo(() => {
    if (topics == undefined) {
      return undefined;
    }

    const availableTopics = new Set(topics.map((topic) => topic.name));
    // 数据源 topic 列表可能滞后或未带 schema(如 /pnc/safety_guardian):
    // 只要消息真实到达,就视为可用,避免 overlay 误报"缺失 topic"。
    for (const message of currentFrameMessages ?? []) {
      availableTopics.add(message.topic);
    }
    for (const topicName of Object.keys(infoOverlayMessagesByTopicRef.current)) {
      availableTopics.add(topicName);
    }
    // infoOverlayRevision 仅在 rebuild(seek/初始加载)后递增,而那时 ref 已更新且
    // currentFrameMessages 引用可能不变,这里显式依赖它,确保重建后重算缺失状态。
    void infoOverlayRevision;
    const missingByPath = new Map<string, readonly string[]>();
    for (const entry of infoOverlayItems) {
      const topicName = entry.parsedPath?.topicName;
      if (topicName == undefined) {
        continue;
      }
      const dependentTopics = isLegacyInfoOverlayTopic(topicName)
        ? resolveBoardTopics(getLegacyInfoOverlayTopics(topicName), boardMode)
        : [resolveConfiguredTopic(topicName, boardMode)];
      const missingTopics = dependentTopics.filter(
        (dependentTopic) => !availableTopics.has(dependentTopic),
      );
      if (missingTopics.length > 0) {
        missingByPath.set(entry.item.path, missingTopics);
      }
    }
    return missingByPath;
  }, [boardMode, currentFrameMessages, infoOverlayItems, infoOverlayRevision, topics]);

  const isVisualizationConvertedMessage = useCallback((message: MessageEvent) => {
    const payload = message.message as Record<string, unknown> | undefined;
    return (
      message.schemaName === "visualization_msgs.msg.MarkerArray" ||
      message.schemaName === "visualization_msgs/MarkerArray" ||
      (payload != undefined && Array.isArray(payload.markers))
    );
  }, []);

  const schemaSubscriptions = useRendererProperty(
    "schemaSubscriptions",
    "schemaSubscriptionsChanged",
    () => new Map(),
    renderer,
  );
  const topicSubscriptions = useRendererProperty(
    "topicSubscriptions",
    "topicSubscriptionsChanged",
    () => new Map(),
    renderer,
  );

  // 相机移动既要回写本地配置，也可能同步给共享面板状态。
  useEffect(() => {
    const listener = () => {
      if (renderer) {
        const newCameraState = renderer.getCameraState();
        if (!newCameraState) {
          return;
        }
        // This needs to be before `setConfig` otherwise flickering will occur during
        // non-follow mode playback
        renderer.setCameraState(newCameraState);
        setConfig((prevConfig) => ({ ...prevConfig, cameraState: newCameraState }));

        if (config.scene.syncCamera === true) {
          context.setSharedPanelState({
            cameraState: newCameraState,
            followMode: config.followMode,
            followTf: renderer.followFrameId,
          });
        }
      }
    };
    renderer?.addListener("cameraMove", listener);
    return () => void renderer?.removeListener("cameraMove", listener);
  }, [config.scene.syncCamera, config.followMode, context, renderer?.followFrameId, renderer]);

  // 设置树 action 先交给 renderer 处理，再按需把副作用同步回 React/布局状态。
  const actionHandler = useCallback(
    (action: SettingsTreeAction) => {
      if (renderer) {
        const initialCameraState = renderer.getCameraState();
        renderer.settings.handleAction(action);
        const updatedCameraState = renderer.getCameraState();
        // Communicate camera changes from settings to global state if syncing.
        if (updatedCameraState !== initialCameraState && config.scene.syncCamera === true) {
          context.setSharedPanelState({
            cameraState: updatedCameraState,
            followMode: config.followMode,
            followTf: renderer.followFrameId,
          });
        }
      }
    },
    [config.followMode, config.scene.syncCamera, context, renderer],
  );

  // Maintain settings tree
  const [settingsTree, setSettingsTree] = useState<SettingsTreeNodes | undefined>(undefined);
  const updateSettingsTree = useCallback((curRenderer: IRenderer) => {
    setSettingsTree(curRenderer.settings.tree());
  }, []);
  useRendererEvent("settingsTreeChange", updateSettingsTree, renderer);

  // 保存 panel configuration when it changes
  const updateConfig = useCallback((curRenderer: IRenderer) => {
    setConfig(curRenderer.config);
  }, []);
  useRendererEvent("configChange", updateConfig, renderer);

  // Write to global variable when current selection changes
  const updateSelectedRenderable = useCallback(
    (selection: PickedRenderable | undefined) => {
      const id = selection?.renderable.idFromMessage();
      const customVariable = selection?.renderable.selectedIdVariable();
      if (customVariable) {
        context.setVariable(customVariable, id);
      }
      context.setVariable(SELECTED_ID_VARIABLE, id);
    },
    [context],
  );
  useRendererEvent("selectedRenderable", updateSelectedRenderable, renderer);

  // 清除 preloaded buffer when action button is clicked
  const handleClearPreloadBuffer = useCallback(() => {
    setAllFrames([]);
    setLoadedTransformCount(0);
    setIsLoadingTransforms(false);
    // 触发reload by incrementing trigger
    setReloadPreloadTrigger((prev) => prev + 1);
  }, []);
  useRendererEvent("clearPreloadBuffer", handleClearPreloadBuffer, renderer);

  // Log LayerErrors to PanelLogs
  const handleLayerErrorUpdate = useCallback(
    (path: Path, _errorId: string, errorMessage: string) => {
      if (logError != undefined) {
        const pathString = path.join(" > ");
        const fullMessage = `[${pathString}] ${errorMessage}`;
        logError(fullMessage);
      }
    },
    [logError],
  );

  // Subscribe to LayerErrors events
  useEffect(() => {
    if (!renderer?.settings.errors) {
      return;
    }

    const errors = renderer.settings.errors;
    errors.on("update", handleLayerErrorUpdate);

    return () => {
      errors.off("update", handleLayerErrorUpdate);
    };
  }, [renderer, handleLayerErrorUpdate]);

  const [focusedSettingsPath, setFocusedSettingsPath] = useState<undefined | readonly string[]>();

  const onShowTopicSettings = useCallback((topic: string) => {
    setFocusedSettingsPath(["topics", topic]);
  }, []);

  // Rebuild settings sidebar tree as needed
  useEffect(() => {
    context.updatePanelSettingsEditor({
      actionHandler,
      enableFilter: true,
      focusedPath: focusedSettingsPath,
      nodes: settingsTree ?? {},
    });
  }, [actionHandler, context, focusedSettingsPath, settingsTree]);

  // 更新 renderer's reference to `config` when it changes. 注意： this does *not*
  // automatically update settings tree.
  useEffect(() => {
    if (renderer) {
      renderer.config = config;
      renderRef.current.needsRender = true;
    }
  }, [config, renderer]);

  // 更新 renderer's reference to `topics` when it changes
  useEffect(() => {
    if (renderer) {
      renderer.setTopics(topics);
      renderRef.current.needsRender = true;
    }
  }, [topics, renderer]);

  // Tell renderer if we are connected to ROS data source
  useEffect(() => {
    if (renderer) {
      renderer.ros = context.dataSourceProfile === "ros1" || context.dataSourceProfile === "ros2";
    }
  }, [context.dataSourceProfile, renderer]);

  // 保存 panel settings whenever they change
  const throttledSave = useDebouncedCallback(
    (newConfig: Immutable<RendererConfig>) => {
      saveState(newConfig);
    },
    100,
    { leading: false, trailing: true, maxWait: 1000 },
  );

  useEffect(() => {
    throttledSave(config);
  }, [config, throttledSave]);

  // Keep default panel title up to date with selected image topic in image mode
  useEffect(() => {
    if (interfaceMode === "image") {
      context.setDefaultPanelTitle(config.imageMode.imageTopic);
    }
  }, [interfaceMode, context, config.imageMode.imageTopic]);

  // 构建 list of topics to subscribe to
  const [topicsToSubscribe, setTopicsToSubscribe] = useState<Subscription[] | undefined>(undefined);

  const prevFilteredTopics = useRef<Subscription[]>([]);

  // Only update when list of topics to preload changes
  // Reduce amount of calls to useLayoutEffect below
  const transformTopicsToPreload = useMemo(() => {
    if (!topicsToSubscribe) {
      return [];
    }

    const filteredTopics = topicsToSubscribe.filter((sub) => sub.preload === true);

    // Manual comparison for better performance than lodash.isEqual
    const areTopicsEqual = (current: Subscription[], filtered: Subscription[]): boolean => {
      if (current.length !== filtered.length) {
        return false;
      }
      for (let i = 0; i < current.length; i++) {
        const currentSub = current[i];
        const filteredSub = filtered[i];
        if (!currentSub || !filteredSub) {
          continue;
        }
        if (currentSub.topic !== filteredSub.topic) {
          return false;
        }
        if (currentSub.convertTo !== filteredSub.convertTo) {
          return false;
        }
      }
      return true;
    };

    if (areTopicsEqual(prevFilteredTopics.current, filteredTopics)) {
      return prevFilteredTopics.current;
    }

    prevFilteredTopics.current = filteredTopics;
    return filteredTopics;
  }, [topicsToSubscribe]);

  // Subscribe to eligible and enabled topics for range messages
  useLayoutEffect(() => {
    const transformTopics = transformTopicsToPreload;
    const isPreloadingEnabled = config.scene.transforms?.enablePreloading === true;
    const maxMessages: number =
      config.scene.transforms?.maxPreloadMessages ?? MAX_TRANSFORM_MESSAGES;

    // Exit if preloading is disabled
    if (!isPreloadingEnabled || transformTopics.length === 0) {
      setAllFrames([]);
      setIsLoadingTransforms(false);
      setLoadedTransformCount(0);
      return;
    }

    setIsLoadingTransforms(true);
    setLoadedTransformCount(0);

    const messageBuffer: MessageEvent[] = [];
    const unsubscriptions: (() => void)[] = [];
    const subscriptionPromises: Promise<void>[] = [];

    // Use ref to avoid closure issues in async loop
    const lastUpdateTimeRef = { current: 0 };
    const UPDATE_DEBOUNCE_MS = 50; // Update UI every 50ms during loading

    const updateAllFrames = (options?: { isComplete?: boolean }) => {
      if (messageBuffer.length === 0) {
        setIsLoadingTransforms(false);
        return;
      }

      // Sort and trim messages
      messageBuffer.sort((a, b) => compare(a.receiveTime, b.receiveTime));
      const trimmedMessages =
        messageBuffer.length > maxMessages ? messageBuffer.slice(0, maxMessages) : messageBuffer;

      setAllFrames([...trimmedMessages]);
      setLoadedTransformCount(trimmedMessages.length);
      setIsLoadingTransforms(options?.isComplete !== true);
    };

    for (const topic of transformTopics) {
      const promise = new Promise<void>((resolve) => {
        const unsubscribe = context.unstable_subscribeMessageRange({
          topic: topic.topic,
          convertTo: topic.convertTo,
          onNewRangeIterator: async (batchIterator) => {
            for await (const batch of batchIterator) {
              if (batch.length > 0) {
                messageBuffer.push(...batch);

                // Progressive update: update UI periodically during loading
                const now = Date.now();
                if (now - lastUpdateTimeRef.current > UPDATE_DEBOUNCE_MS) {
                  updateAllFrames();
                  lastUpdateTimeRef.current = now;
                }
              }
            }
            resolve();
          },
        });
        unsubscriptions.push(unsubscribe);
      });
      subscriptionPromises.push(promise);
    }

    // 最终 update after all topics complete
    void Promise.all(subscriptionPromises).then(() => {
      updateAllFrames({ isComplete: true });
    });

    return () => {
      for (const unsubscribe of unsubscriptions) {
        unsubscribe();
      }
    };
    // in this case context is static, we're just using it to subscribe
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    config.scene.transforms?.enablePreloading,
    config.scene.transforms?.maxPreloadMessages,
    transformTopicsToPreload,
    reloadPreloadTrigger,
  ]);

  // Establish connection to message pipeline with context.watch and context.onRender
  useLayoutEffect(() => {
    context.onRender = (renderState: Immutable<RenderState>, done) => {
      if (renderState.currentTime) {
        setCurrentTime(renderState.currentTime);
      }

      // 检查 if didSeek is set to true to reset preloadedMessageTime and
      // trigger state flush in Renderer
      if (renderState.didSeek === true) {
        setDidSeek(true);
      }

      // 设置 done callback into state variable to trigger 重新渲染
      setRenderDone(() => done);

      // Keep UI elements and renderer aware of current color scheme
      setColorScheme(renderState.colorScheme);
      if (renderState.appSettings) {
        const tz = renderState.appSettings.get(AppSetting.TIMEZONE);
        setTimezone(typeof tz === "string" ? tz : undefined);
      }

      // We may have new topics - since we are also watching for messages in
      // current frame, topics may not have changed
      setTopics(renderState.topics);

      setSharedPanelState(renderState.sharedPanelState as Shared3DPanelState);

      // Watch for any changes in map of observed parameters
      setParameters(renderState.parameters);
      // currentFrame has messages on subscribed topics since last render call
      setCurrentFrameMessages(renderState.currentFrame);
      setRenderDone(() => done);
    };

    context.watch("colorScheme");
    context.watch("allFrames");
    context.watch("currentFrame");
    context.watch("currentTime");
    context.watch("didSeek");
    context.watch("parameters");
    context.watch("sharedPanelState");
    context.watch("topics");
    context.watch("appSettings");
    context.subscribeAppSettings([AppSetting.TIMEZONE]);
  }, [context, renderer]);

  useEffect(() => {
    if (!topics) {
      setTopicsToSubscribe(undefined);
      return;
    }

    const newSubscriptions: Subscription[] = [];

    const addSubscription = (
      topic: Topic,
      rendererSubscription: RendererSubscription,
      convertTo?: string,
    ) => {
      if (!isTopicEnabledForBoardMode(topic.name, boardMode)) {
        return;
      }
      let shouldSubscribe = rendererSubscription.shouldSubscribe?.(topic.name);
      if (shouldSubscribe == undefined) {
        if (config.topics[topic.name]?.visible === true) {
          shouldSubscribe = true;
        } else if (config.imageMode.annotations?.[topic.name]?.visible === true) {
          shouldSubscribe = true;
        } else {
          shouldSubscribe = false;
        }
      }
      if (shouldSubscribe) {
        const sampling =
          rendererSubscription.preload === true || rendererSubscription.requiresAllMessages === true
            ? undefined
            : { mode: "latest-per-render-tick" as const };
        newSubscriptions.push({
          topic: topic.name,
          preload: rendererSubscription.preload,
          convertTo,
          sampling,
        });
      }
    };

    for (const topic of topics) {
      for (const rendererSubscription of topicSubscriptions.get(topic.name) ?? []) {
        addSubscription(topic, rendererSubscription);
      }
      for (const rendererSubscription of schemaSubscriptions.get(topic.schemaName) ?? []) {
        addSubscription(topic, rendererSubscription);
      }
      for (const schemaName of topic.convertibleTo ?? []) {
        for (const rendererSubscription of schemaSubscriptions.get(schemaName) ?? []) {
          addSubscription(topic, rendererSubscription, schemaName);
        }
      }
    }

    if (infoOverlayConfig.visible) {
      const legacyOverlayTopics = new Set<string>();
      const overlayTopicsLatestOnly = new Set<string>();
      for (const entry of infoOverlayItems) {
        const topicName = entry.parsedPath?.topicName;
        if (topicName == undefined) {
          continue;
        }
        if (isLegacyInfoOverlayTopic(topicName)) {
          for (const sourceTopic of resolveBoardTopics(
            getLegacyInfoOverlayTopics(topicName),
            boardMode,
          )) {
            legacyOverlayTopics.add(sourceTopic);
          }
        } else {
          overlayTopicsLatestOnly.add(resolveConfiguredTopic(topicName, boardMode));
        }
      }
      // Legacy overlays need every foreground message to maintain their rolling state, but do not
      // need the whole recording retained in allFrames. Omitting both `preload` and `sampling`
      // requests a partial subscription with all messages during normal playback and latest-message
      // seek backfill from the player.
      for (const topicName of legacyOverlayTopics) {
        newSubscriptions.push({
          topic: topicName,
        });
      }
      for (const topicName of overlayTopicsLatestOnly) {
        newSubscriptions.push({
          topic: topicName,
          sampling: { mode: "latest-per-render-tick" },
        });
      }
    }

    const subscriptionsByKey = new Map<string, Subscription>();
    for (const subscription of newSubscriptions) {
      const key = `${subscription.topic}:${subscription.convertTo ?? ""}:${subscription.preload === true ? "1" : "0"}`;
      const existing = subscriptionsByKey.get(key);
      if (
        existing == undefined ||
        (existing.sampling != undefined && subscription.sampling == undefined)
      ) {
        subscriptionsByKey.set(key, subscription);
      }
    }
    const dedupedSubscriptions = [...subscriptionsByKey.values()];

    // Sort list to make comparisons stable
    dedupedSubscriptions.sort((a, b) =>
      `${a.topic}:${a.convertTo ?? ""}`.localeCompare(`${b.topic}:${b.convertTo ?? ""}`),
    );
    setTopicsToSubscribe((prev) =>
      _.isEqual(prev, dedupedSubscriptions) ? prev : dedupedSubscriptions,
    );
  }, [
    topics,
    config.topics,
    // Need to update subscriptions when imagemode topics change
    // shouldSubscribe values will be re-evaluated
    config.imageMode.calibrationTopic,
    config.imageMode.imageTopic,
    schemaSubscriptions,
    topicSubscriptions,
    config.imageMode.annotations,
    // Need to update subscriptions when layers change as URDF layers might subscribe to topics
    // shouldSubscribe values will be re-evaluated
    config.layers,
    infoOverlayConfig.visible,
    infoOverlayItems,
    boardMode,
  ]);

  // Notify extension context when our 订阅 list changes
  useEffect(() => {
    if (!topicsToSubscribe) {
      return;
    }
    log.debug(`Subscribing to [${topicsToSubscribe.map((t) => JSON.stringify(t)).join(", ")}]`);
    context.subscribe(topicsToSubscribe);
  }, [context, topicsToSubscribe]);

  // Keep renderer parameters up to date
  useEffect(() => {
    if (renderer) {
      renderer.setParameters(parameters);
    }
  }, [parameters, renderer]);

  // Keep renderer currentTime up to date and handle seeking
  useEffect(() => {
    const newTimeNs = currentTime ? toNanoSec(currentTime) : undefined;

    /*
     * NOTE AROUND SEEK HANDLING
     * Seeking MUST be handled even if there is no change in current time.  When there is a subscription
     * change while paused, the player goes into `seek-backfill` which sets didSeek to true.
     *
     * We cannot early return here when there is no change in current time due to that, otherwise it would
     * handle seek next time the current time changes and clear the backfilled messages and transforms.
     */
    if (!renderer || newTimeNs == undefined) {
      return;
    }
    const oldTimeNs = renderer.currentTime;

    renderer.setCurrentTime(newTimeNs);
    if (oldTimeNs !== newTimeNs) {
      const now = performance.now();
      if (now - lastTimeDrivenRenderAtRef.current >= TIME_DRIVEN_RENDER_MIN_INTERVAL_MS) {
        renderRef.current.needsRender = true;
        lastTimeDrivenRenderAtRef.current = now;
      }
    }
    if (didSeek) {
      renderer.handleSeek(oldTimeNs, allFrames);
      renderRef.current.needsRender = true;
      lastTimeDrivenRenderAtRef.current = 0;
      setDidSeek(false);
    }
  }, [currentTime, renderer, didSeek, allFrames]);

  // Keep renderer colorScheme and backgroundColor up to date
  useEffect(() => {
    if (colorScheme && renderer) {
      renderer.setColorScheme(colorScheme, backgroundColor);
      renderRef.current.needsRender = true;
    }
  }, [backgroundColor, colorScheme, renderer]);

  // 处理 preloaded messages and render frame if new messages are available
  // Should be called before `messages` is handled
  useEffect(() => {
    // we want didseek to be handled by renderer first 以便transforms aren't cleared after cursor has been brought up
    if (!renderer || !currentTime) {
      return;
    }
    const newMessagesHandled = renderer.handleAllFramesMessages(allFrames);
    if (newMessagesHandled) {
      renderRef.current.needsRender = true;
    }
  }, [renderer, currentTime, allFrames]);

  // 处理 messages and render frame if new messages are available
  useEffect(() => {
    if (!renderer || !currentFrameMessages) {
      return;
    }

    for (const message of currentFrameMessages) {
      renderer.addMessageEvent(message);
    }

    renderRef.current.needsRender = true;
  }, [currentFrameMessages, renderer]);

  useEffect(() => {
    const boardModeChanged = infoOverlayBoardModeRef.current !== boardMode;
    const pathChanged = infoOverlayHistoryInitSignatureRef.current !== infoOverlayPathSignature;
    if (!boardModeChanged && !pathChanged && !didSeek) {
      return;
    }

    if (boardModeChanged) {
      infoOverlayBoardModeRef.current = boardMode;
    }
    // The player backfills the latest message for partial subscriptions after a seek or
    // subscription change. Clear cross-topic retained state first so messages from a future cursor
    // position or the previous board cannot leak into the new playback segment. Rolling Max/Mean
    // statistics intentionally restart here and then continue incrementally during forward play.
    infoOverlayMessagesByTopicRef.current = {};
    infoOverlayHistoryInitSignatureRef.current = infoOverlayPathSignature;
    lastLegacyOverlaySampleTimeRef.current = undefined;
    lastInfoOverlayRenderAtRef.current = performance.now();
    setInfoOverlayDisplayTime(currentTime);
    setInfoOverlayRevision((prev) => prev + 1);
    setLegacyOverlayRuntimeStates({
      main: EMPTY_LEGACY_OVERLAY_RUNTIME_STATE,
      slave: EMPTY_LEGACY_OVERLAY_RUNTIME_STATE,
    });
  }, [currentTime, didSeek, infoOverlayPathSignature, boardMode]);

  useEffect(() => {
    if (!infoOverlayConfig.visible || currentFrameMessages == undefined) {
      return;
    }

    let changed = false;
    const nextMessagesByTopic = { ...infoOverlayMessagesByTopicRef.current };
    for (const message of currentFrameMessages) {
      if (!watchedInfoOverlayTopics.has(message.topic)) {
        continue;
      }
      const expectedSchemaName = infoOverlayTopicSchemas.get(message.topic);
      // 同 rebuildLegacyOverlayStateFromHistory:topic 列表缺失时放宽 schema 校验,
      // 只要消息真实到达(且非 converter 产物)就存入最新消息缓存。
      if (
        expectedSchemaName != undefined &&
        normalizeSchemaName(message.schemaName) !== expectedSchemaName
      ) {
        continue;
      }
      if (isVisualizationConvertedMessage(message)) {
        continue;
      }
      nextMessagesByTopic[message.topic] = message;
      changed = true;
    }
    if (changed) {
      infoOverlayMessagesByTopicRef.current = nextMessagesByTopic;
    }
  }, [
    currentFrameMessages,
    infoOverlayConfig.visible,
    infoOverlayTopicSchemas,
    isVisualizationConvertedMessage,
    normalizeSchemaName,
    watchedInfoOverlayTopics,
  ]);

  useEffect(() => {
    if (!infoOverlayConfig.visible || currentTime == undefined || didSeek) {
      return;
    }
    const now = performance.now();
    if (now - lastInfoOverlayRenderAtRef.current < INFO_OVERLAY_RENDER_INTERVAL_MS) {
      return;
    }
    lastInfoOverlayRenderAtRef.current = now;
    setInfoOverlayDisplayTime(currentTime);
    setInfoOverlayRevision((prev) => prev + 1);

    const currentTimeNs = toNanoSec(currentTime);
    const previousSampleTimeNs = lastLegacyOverlaySampleTimeRef.current;
    if (previousSampleTimeNs === currentTimeNs) {
      return;
    }
    const initialSampleTimeNs = previousSampleTimeNs ?? currentTimeNs;
    let nextSampleTimeNs = initialSampleTimeNs;
    let sampleCount = 0;
    while (nextSampleTimeNs + LEGACY_OVERLAY_SAMPLE_INTERVAL_NS <= currentTimeNs) {
      nextSampleTimeNs += LEGACY_OVERLAY_SAMPLE_INTERVAL_NS;
      sampleCount++;
    }
    if (sampleCount === 0 && previousSampleTimeNs == undefined) {
      sampleCount = 1;
      nextSampleTimeNs = currentTimeNs;
    }
    if (sampleCount === 0) {
      return;
    }
    lastLegacyOverlaySampleTimeRef.current = nextSampleTimeNs;
    setLegacyOverlayRuntimeStates((prev) => {
      const next = { ...prev };
      for (let index = 0; index < sampleCount; index++) {
        for (const board of boards) {
          next[board] = updateLegacyOverlayRuntimeState(
            next[board],
            projectMessagesForBoard(
              infoOverlayMessagesByTopicRef.current,
              canonicalLegacyOverlayTopics,
              board,
            ),
          );
        }
      }
      return next;
    });
  }, [boards, canonicalLegacyOverlayTopics, currentTime, didSeek, infoOverlayConfig.visible]);

  const infoOverlayValues = useMemo(() => {
    // Messages are cached in a ref; the revision is the explicit invalidation signal.
    void infoOverlayRevision;
    return infoOverlayConfig.visible
      ? infoOverlayItems
          .filter((entry) => entry.label.trim().length > 0 || entry.item.path.trim().length > 0)
          .flatMap((entry) => {
            const topicName = entry.parsedPath?.topicName;
            if (isLegacyInfoOverlayTopic(topicName)) {
              const legacyTopicName = topicName!;
              return boards.flatMap((board) => {
                const canonicalTopics = getLegacyInfoOverlayTopics(legacyTopicName);
                const hasBoardSpecificData = canonicalTopics.some((canonicalTopic) => {
                  const sourceTopic = resolveBoardTopic(canonicalTopic, board);
                  return (
                    sourceTopic != undefined &&
                    sourceTopic !== canonicalTopic &&
                    infoOverlayMessagesByTopicRef.current[sourceTopic] != undefined
                  );
                });
                if (board === "slave" && !hasBoardSpecificData) {
                  return [];
                }
                const boardMessages = projectMessagesForBoard(
                  infoOverlayMessagesByTopicRef.current,
                  canonicalTopics,
                  board,
                );
                const legacyValue = buildLegacyInfoOverlayLines(
                  legacyTopicName,
                  boardMessages,
                  legacyOverlayRuntimeStates[board],
                  infoOverlayDisplayTime != undefined
                    ? infoOverlayDisplayTime.sec + infoOverlayDisplayTime.nsec / 1e9
                    : undefined,
                );
                const missingTopics = resolveBoardTopics(canonicalTopics, board).filter(
                  (sourceTopic) => infoOverlayMessagesByTopicRef.current[sourceTopic] == undefined,
                );
                return [
                  {
                    color:
                      getLegacyInfoOverlayColor(legacyTopicName, boardMessages) ??
                      entry.item.fallbackColor,
                    label: entry.label,
                    legacyValue,
                    missingTopics: missingTopics.length > 0 ? missingTopics : undefined,
                    path: `${entry.item.path}:${board}`,
                    position: entry.item.position,
                    row: entry.item.row,
                    sectionTitle: entry.item.sectionTitle,
                    value: legacyValue?.map((line) => line.text).join("\n") ?? "—",
                  },
                ];
              });
            }

            const sourceTopic =
              topicName != undefined ? resolveConfiguredTopic(topicName, boardMode) : undefined;
            const message =
              sourceTopic != undefined
                ? infoOverlayMessagesByTopicRef.current[sourceTopic]
                : undefined;
            const resolvedPath =
              entry.parsedPath != undefined && sourceTopic != undefined
                ? {
                    ...entry.parsedPath,
                    topicName: sourceTopic,
                    topicNameRepr: sourceTopic,
                  }
                : entry.parsedPath;
            const queriedData =
              resolvedPath != undefined && message != undefined
                ? simpleGetMessagePathDataItems(message, resolvedPath).map((value) => ({
                    value,
                  }))
                : undefined;

            return [
              getInfoOverlayFieldValue({
                item: entry.item,
                label: entry.label,
                missingTopics: missingInfoOverlayTopicsByPath?.get(entry.item.path),
                queriedData,
              }),
            ];
          })
      : [];
  }, [
    boardMode,
    infoOverlayConfig.visible,
    infoOverlayItems,
    infoOverlayRevision,
    legacyOverlayRuntimeStates,
    infoOverlayDisplayTime,
    missingInfoOverlayTopicsByPath,
    boards,
  ]);

  // 更新 renderer when camera moves
  useEffect(() => {
    if (!_.isEqual(cameraState, renderer?.getCameraState())) {
      renderer?.setCameraState(cameraState);
      renderRef.current.needsRender = true;
    }
  }, [cameraState, renderer]);

  // 同步 camera with shared state, if enabled.
  useEffect(() => {
    if (!renderer || sharedPanelState == undefined || config.scene.syncCamera !== true) {
      return;
    }

    if (sharedPanelState.followMode !== config.followMode) {
      renderer.setCameraSyncError(
        `Follow mode must be ${sharedPanelState.followMode} to sync camera.`,
      );
    } else if (sharedPanelState.followTf !== renderer.followFrameId) {
      renderer.setCameraSyncError(
        `Display frame must be ${sharedPanelState.followTf} to sync camera.`,
      );
    } else {
      const newCameraState = sharedPanelState.cameraState;
      renderer.setCameraState(newCameraState);
      renderRef.current.needsRender = true;
      setConfig((prevConfig) => ({
        ...prevConfig,
        cameraState: newCameraState,
      }));
      renderer.setCameraSyncError(undefined);
    }
  }, [
    config.scene.syncCamera,
    config.followMode,
    renderer,
    renderer?.followFrameId,
    sharedPanelState,
  ]);

  // 渲染 new frame if requested
  useEffect(() => {
    if (renderer && renderRef.current.needsRender) {
      renderer.queueAnimationFrame();
      renderRef.current.needsRender = false;
    }
  });

  // Invoke done callback once render is complete
  useEffect(() => {
    renderDone?.();
  }, [renderDone]);

  // 创建 useCallback wrapper for adding new panel to layout, used to open the
  // "Raw 消息" panel from object inspector
  const addPanel = useCallback(
    (params: Parameters<LayoutActions["addPanel"]>[0]) => {
      context.layout.addPanel(params);
    },
    [context.layout],
  );

  const [measureActive, setMeasureActive] = useState(false);
  useEffect(() => {
    const onStart = () => {
      setMeasureActive(true);
    };
    const onEnd = () => {
      setMeasureActive(false);
    };
    renderer?.measurementTool.addEventListener("foxglove.measure-start", onStart);
    renderer?.measurementTool.addEventListener("foxglove.measure-end", onEnd);
    return () => {
      renderer?.measurementTool.removeEventListener("foxglove.measure-start", onStart);
      renderer?.measurementTool.removeEventListener("foxglove.measure-end", onEnd);
    };
  }, [renderer?.measurementTool]);

  const onClickMeasure = useCallback(() => {
    if (measureActive) {
      renderer?.measurementTool.stopMeasuring();
    } else {
      renderer?.measurementTool.startMeasuring();
      renderer?.publishClickTool.stop();
    }
  }, [measureActive, renderer]);

  const [publishActive, setPublishActive] = useState(false);
  useEffect(() => {
    if (renderer?.publishClickTool.publishClickType !== config.publish.type) {
      renderer?.publishClickTool.setPublishClickType(config.publish.type);
      // stop if we changed types while publish action was already in progress
      renderer?.publishClickTool.stop();
    }
  }, [config.publish.type, renderer]);

  const publishTopics = useMemo(() => {
    return {
      goal: config.publish.poseTopic,
      point: config.publish.pointTopic,
      pose: config.publish.poseEstimateTopic,
    };
  }, [config.publish.poseTopic, config.publish.pointTopic, config.publish.poseEstimateTopic]);

  useEffect(() => {
    const datatypes =
      context.dataSourceProfile === "ros2" ? PublishRos2Datatypes : PublishRos1Datatypes;
    context.advertise?.(publishTopics.goal, "geometry_msgs/PoseStamped", { datatypes });
    context.advertise?.(publishTopics.point, "geometry_msgs/PointStamped", { datatypes });
    context.advertise?.(publishTopics.pose, "geometry_msgs/PoseWithCovarianceStamped", {
      datatypes,
    });

    return () => {
      context.unadvertise?.(publishTopics.goal);
      context.unadvertise?.(publishTopics.point);
      context.unadvertise?.(publishTopics.pose);
    };
  }, [publishTopics, context, context.dataSourceProfile]);

  const latestPublishConfig = useLatest(config.publish);

  useEffect(() => {
    const onStart = () => {
      setPublishActive(true);
    };
    const onSubmit = (event: PublishClickEventMap["foxglove.publish-submit"]) => {
      const frameId = renderer?.followFrameId;
      if (frameId == undefined) {
        log.warn("Unable to publish, renderFrameId is not set");
        return;
      }
      if (!context.publish) {
        log.error("Data source does not support publishing");
        return;
      }
      if (context.dataSourceProfile !== "ros1" && context.dataSourceProfile !== "ros2") {
        log.warn("Publishing is only supported in ros1 and ros2");
        return;
      }

      try {
        switch (event.publishClickType) {
          case "point": {
            const message = makePointMessage(event.point, frameId);
            context.publish(publishTopics.point, message);
            break;
          }
          case "pose": {
            const message = makePoseMessage(event.pose, frameId);
            context.publish(publishTopics.goal, message);
            break;
          }
          case "pose_estimate": {
            const message = makePoseEstimateMessage(
              event.pose,
              frameId,
              latestPublishConfig.current.poseEstimateXDeviation,
              latestPublishConfig.current.poseEstimateYDeviation,
              latestPublishConfig.current.poseEstimateThetaDeviation,
            );
            context.publish(publishTopics.pose, message);
            break;
          }
        }
      } catch (error) {
        log.info(error);
      }
    };
    const onEnd = () => {
      setPublishActive(false);
    };
    renderer?.publishClickTool.addEventListener("foxglove.publish-start", onStart);
    renderer?.publishClickTool.addEventListener("foxglove.publish-submit", onSubmit);
    renderer?.publishClickTool.addEventListener("foxglove.publish-end", onEnd);
    return () => {
      renderer?.publishClickTool.removeEventListener("foxglove.publish-start", onStart);
      renderer?.publishClickTool.removeEventListener("foxglove.publish-submit", onSubmit);
      renderer?.publishClickTool.removeEventListener("foxglove.publish-end", onEnd);
    };
  }, [
    context,
    latestPublishConfig,
    publishTopics,
    renderer?.followFrameId,
    renderer?.publishClickTool,
  ]);

  const onClickPublish = useCallback(() => {
    if (publishActive) {
      renderer?.publishClickTool.stop();
    } else {
      renderer?.publishClickTool.start();
      renderer?.measurementTool.stopMeasuring();
    }
  }, [publishActive, renderer]);

  const onTogglePerspective = useCallback(() => {
    const currentState = renderer?.getCameraState()?.perspective ?? false;
    actionHandler({
      action: "update",
      payload: {
        input: "boolean",
        path: ["cameraState", "perspective"],
        value: !currentState,
      },
    });
  }, [actionHandler, renderer]);

  const onToggleInfoOverlay = useCallback(() => {
    actionHandler({
      action: "update",
      payload: {
        input: "boolean",
        path: ["scene", "infoOverlay", "visible"],
        value: !infoOverlayConfig.visible,
      },
    });
  }, [actionHandler, infoOverlayConfig.visible]);

  const onToggleGrid = useCallback(() => {
    for (const instanceId of getCustomGridLayerIds(config.layers)) {
      actionHandler({
        action: "update",
        payload: {
          input: "boolean",
          path: ["layers", instanceId, "visible"],
          value: !gridToolbarState.visible,
        },
      });
    }
  }, [actionHandler, config.layers, gridToolbarState.visible]);

  const onChangePublishClickType = useCallback(
    (type: PublishClickType) => {
      renderer?.publishClickTool.setPublishClickType(type);
      renderer?.publishClickTool.start();
    },
    [renderer],
  );

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      if (event.key === "3" && !(event.metaKey || event.ctrlKey)) {
        onTogglePerspective();
        event.stopPropagation();
        event.preventDefault();
      }
    },
    [onTogglePerspective],
  );

  // 3d panel only supports publishing to ros1 and ros2 data sources
  const isRosDataSource =
    context.dataSourceProfile === "ros1" || context.dataSourceProfile === "ros2";
  const canPublish = context.publish != undefined && isRosDataSource;

  return (
    <ThemeProvider isDark={colorScheme === "dark"}>
      <div style={PANEL_STYLE} onKeyDown={onKeyDown}>
        <canvas
          ref={setCanvas}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            ...((measureActive || publishActive) && { cursor: "crosshair" }),
          }}
        />
        {isLoadingTransforms && config.scene.enableStats === true && (
          <div className={classes.loadingTransforms}>
            Loading transforms: {loadedTransformCount.toLocaleString()}{" "}
            {loadedTransformCount >=
            (config.scene.transforms?.maxPreloadMessages ?? MAX_TRANSFORM_MESSAGES)
              ? `(max ${(config.scene.transforms?.maxPreloadMessages ?? MAX_TRANSFORM_MESSAGES).toLocaleString()})`
              : "messages"}
          </div>
        )}
        <RendererContext.Provider value={renderer}>
          <RendererOverlay
            interfaceMode={interfaceMode}
            canvas={canvas}
            addPanel={addPanel}
            enableStats={config.scene.enableStats ?? false}
            perspective={config.cameraState.perspective}
            onTogglePerspective={onTogglePerspective}
            measureActive={measureActive}
            onClickMeasure={onClickMeasure}
            canPublish={canPublish}
            publishActive={publishActive}
            onClickPublish={onClickPublish}
            onShowTopicSettings={onShowTopicSettings}
            onToggleGrid={onToggleGrid}
            onToggleInfoOverlay={onToggleInfoOverlay}
            publishClickType={renderer?.publishClickTool.publishClickType ?? "point"}
            onChangePublishClickType={onChangePublishClickType}
            timezone={timezone}
            infoOverlay={infoOverlayConfig}
            infoOverlayValues={infoOverlayValues}
            hasGrid={gridToolbarState.hasGrid}
            gridVisible={gridToolbarState.visible}
          />
        </RendererContext.Provider>
      </div>
    </ThemeProvider>
  );
}
