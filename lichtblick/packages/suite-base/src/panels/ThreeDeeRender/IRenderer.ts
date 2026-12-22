// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import EventEmitter from "eventemitter3";
import * as THREE from "three";
import { DeepPartial } from "ts-essentials";

import { CameraModelsMap } from "@lichtblick/den/image/types";
import {
  Immutable,
  MessageEvent,
  ParameterValue,
  SettingsIcon,
  Topic,
  VariableValue,
} from "@lichtblick/suite";
import { PanelContextMenuItem } from "@lichtblick/suite-base/components/PanelContextMenu";
import {
  BuiltinPanelExtensionContext,
  DraggedMessagePath,
  MessagePathDropStatus,
} from "@lichtblick/suite-base/components/PanelExtensionAdapter";
import { HUDItemManager } from "@lichtblick/suite-base/panels/ThreeDeeRender/HUDItemManager";
import { ICameraHandler } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/ICameraHandler";
import IAnalytics from "@lichtblick/suite-base/services/IAnalytics";
import { LabelPool } from "@lichtblick/three-text";

import { HUDItem } from "./HUDItemManager";
import { Input } from "./Input";
import { MeshUpAxis, ModelCache } from "./ModelCache";
import { PickedRenderable } from "./Picker";
import { SceneExtension } from "./SceneExtension";
import { SettingsManager } from "./SettingsManager";
import { SharedGeometry } from "./SharedGeometry";
import type { BoardMode } from "./boardTopics";
import { CameraState } from "./camera";
import { InfoOverlayConfig } from "./infoOverlay";
import { DetailLevel } from "./lod";
import { LayerSettingsTransform } from "./renderables/FrameAxes";
import { MeasurementTool } from "./renderables/MeasurementTool";
import { PublishClickTool, PublishClickType } from "./renderables/PublishClickTool";
import { ColorModeSettings } from "./renderables/colorMode";
import { MarkerPool } from "./renderables/markers/MarkerPool";
import { CameraInfo, Quaternion, Vector3 } from "./ros";
import { BaseSettings, CustomLayerSettings, SelectEntry } from "./settings";
import { TransformTree } from "./transforms";
import { InterfaceMode } from "./types";

/** RendererEvents 类型 */
export type RendererEvents = {
  startFrame: (currentTime: bigint, renderer: IRenderer) => void;
  endFrame: (currentTime: bigint, renderer: IRenderer) => void;
  cameraMove: (renderer: IRenderer) => void;
  renderablesClicked: (
    selections: PickedRenderable[],
    cursorCoords: { x: number; y: number },
    renderer: IRenderer,
  ) => void;
  selectedRenderable: (selection: PickedRenderable | undefined, renderer: IRenderer) => void;
  renderableHovered: (
    selections: PickedRenderable[],
    cursorCoords: { x: number; y: number },
    renderer: IRenderer,
  ) => void;
  hoverMoved: (cursorCoords: { x: number; y: number }, renderer: IRenderer) => void;
  parametersChange: (
    parameters: ReadonlyMap<string, ParameterValue> | undefined,
    renderer: IRenderer,
  ) => void;
  /** Fired when structure of transform tree changes ie: new frame added/removed or frame assigned new parent */
  transformTreeUpdated: (renderer: IRenderer) => void;
  settingsTreeChange: (renderer: IRenderer) => void;
  configChange: (renderer: IRenderer) => void;
  schemaSubscriptionsChanged: (renderer: IRenderer) => void;
  topicSubscriptionsChanged: (renderer: IRenderer) => void;
  topicsChanged: (renderer: IRenderer) => void;
  resetViewChanged: (renderer: IRenderer) => void;
  resetAllFramesCursor: (renderer: IRenderer) => void;
  hudItemsChanged: (renderer: IRenderer) => void;
  clearPreloadBuffer: (renderer: IRenderer) => void;
  cameraInfoUpdated: (renderer: IRenderer) => void;
};

/** FollowMode 类型 */
export type FollowMode = "follow-pose" | "follow-position" | "follow-none";

/** 3D 面板观察相机模式。 */
export type CameraViewMode = "orbit" | "camera-frame";

/** ImageAnnotationSettings 设置 */
export type ImageAnnotationSettings = {
  visible: boolean;
};

/** Arguments that can be passed to renderer for local testing */
export type TestOptions = {
  /** Override default downloading behavior, used for Storybook */
  onDownloadImage?: (blob: Blob, fileName: string) => void;
  debugPicking?: boolean;
};

/** 设置 pertaining to Image mode */
export type ImageModeConfig = Partial<ColorModeSettings> & {
  /** Image topic to display */
  imageTopic?: string;
  /** Topic containing CameraCalibration or CameraInfo */
  calibrationTopic?: string;
  /** Annotation topicName -> settings, analogous to {@link RendererConfig.topics} */
  annotations?: Record<string, Partial<ImageAnnotationSettings> | undefined>;
  synchronize?: boolean;
  /** Rotation */
  rotation?: 0 | 90 | 180 | 270;
  brightness?: number;
  contrast?: number;
  flipHorizontal?: boolean;
  flipVertical?: boolean;
  /** Minimum (black) value for single-channel images */
  minValue?: number;
  /** Maximum (white) value for single-channel images */
  maxValue?: number;
};

/** RendererConfig 配置类型 */
export type RendererConfig = {
  /** Camera settings for currently rendering scene */
  cameraState: CameraState;
  /** Coordinate frameId of rendering frame */
  followTf: string | undefined;
  /** Camera follow mode */
  followMode: FollowMode;
  /** Observation camera mode. Missing values are treated as `orbit`. */
  cameraViewMode?: CameraViewMode;
  scene: {
    /** 显示 rendering metrics in DOM overlay */
    enableStats?: boolean;
    /** Background color override for scene, sent to `glClearColor()` */
    backgroundColor?: string;
    /* Scale factor to apply to all labels */
    labelScaleFactor?: number;
    /**
     * 全局覆盖 marker 文本标签的尺寸模式：
     * "auto"（默认）各标签按自身 scale_invariant；"screen" 全部屏幕固定；"world" 全部随相机缩放
     */
    labelScaleMode?: "auto" | "screen" | "world";
    /** "screen" 模式统一像素字号；未设置时原生屏幕标签保留自身字号，被强制转换的标签用默认值 */
    labelScreenFontSize?: number;
    /** "world" 模式统一世界字号（米）；未设置时原生世界标签保留自身字号，被强制转换的标签用默认值 */
    labelWorldFontSize?: number;
    /** Ignore <up_axis> tag in COLLADA files (matching rviz behavior) */
    ignoreColladaUpAxis?: boolean;
    meshUpAxis?: MeshUpAxis;
    transforms?: {
      /** Toggles translation and rotation offset controls for frames */
      editable?: boolean;
      /** Toggles visibility of frame axis labels */
      showLabel?: boolean;
      /** Size of frame axis labels */
      labelSize?: number;
      /** Size of coordinate frame axes */
      axisScale?: number;
      /** Width of connecting line between child and parent frames */
      lineWidth?: number;
      /** Color of connecting line between child and parent frames */
      lineColor?: string;
      /** 启用transform preloading */
      enablePreloading?: boolean;
      /** Maximum number of transform messages to keep when preloading (default: 10000) */
      maxPreloadMessages?: number;
    };
    /** 同步 camera with other 3d panels */
    syncCamera?: boolean;
    /** Toggles visibility of all topics */
    topicsVisible?: boolean;
    /** High-density field overlay rendered in the DOM above the 3D canvas */
    infoOverlay?: DeepPartial<InfoOverlayConfig>;
  };
  publish: {
    /** type of message to publish when clicking in scene */
    type: PublishClickType;
    /** topic on which to publish poses */
    poseTopic: string;
    /** topic on which to publish points */
    pointTopic: string;
    /** topic on which to publish pose estimates */
    poseEstimateTopic: string;
    /** X standard deviation to publish with poses */
    poseEstimateXDeviation: number;
    /** Y standard deviation to publish with poses */
    poseEstimateYDeviation: number;
    /** theta standard deviation to publish with poses */
    poseEstimateThetaDeviation: number;
  };
  /** frameId -> settings */
  transforms: Record<string, Partial<LayerSettingsTransform> | undefined>;
  /** topicName -> settings */
  topics: Record<string, Partial<BaseSettings> | undefined>;
  /** instanceId -> settings */
  layers: Record<string, Partial<CustomLayerSettings> | undefined>;

  /** 设置 pertaining to Image mode */
  imageMode: ImageModeConfig;
};

/** RendererSubscription 类型 */
export type RendererSubscription<T = unknown> = {
  /** Preload full history of topic messages as best effort */
  preload?: boolean;
  /** Deliver every current-frame message in order instead of sampling the latest message. */
  requiresAllMessages?: boolean;
  /**
   * 默认情况下， topic subscriptions are only created when topic visibility
   * has been toggled on by user in settings sidebar. Override this
   * behavior with custom shouldSubscribe callback. This callback will be
   * called whenever list of available topics changes or when any 3D panel
   * settings are changed.
   */
  shouldSubscribe?: (topic: string) => boolean;
  /** 回调 that will be fired for each matching incoming message */
  handler: (messageEvent: MessageEvent<T>) => void;
  /** 队列 of messages to be handled since last frame. Will be reassigned to new empty array each frame. */
  queue?: MessageEvent<T>[] | undefined;
  /** 可选的callback 调用 on `queue` to filter. 返回new queue. */
  filterQueue?: (queue: MessageEvent<T>[]) => MessageEvent<T>[];
};

/** AnyRendererSubscription 类型 */
export type AnyRendererSubscription = Immutable<
  | {
      type: "schema";
      schemaNames: Set<string>;
      // any is used here to allow storing heterogeneous arrays of subscriptions
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      subscription: RendererSubscription<any>;
    }
  | {
      type: "topic";
      topicName: string;
      // any is used here to allow storing heterogeneous arrays of subscriptions
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      subscription: RendererSubscription<any>;
    }
>;

/** InstancedLineMaterial 组件 */
export class InstancedLineMaterial extends THREE.LineBasicMaterial {
  public constructor(...args: ConstructorParameters<typeof THREE.LineBasicMaterial>) {
    super(...args);
    this.defines ??= {};
    this.defines.USE_INSTANCING = true;
  }
}

/** AddMessageEventOptions 选项类型 */
export type AddMessageEventOptions = {
  inBatch: boolean;
};

/** IRenderer 类型 */
export interface IRenderer extends EventEmitter<RendererEvents> {
  readonly boardMode: BoardMode;
  readonly interfaceMode: InterfaceMode;
  readonly gl: THREE.WebGLRenderer;
  readonly testOptions: TestOptions;
  customCameraModels: CameraModelsMap;
  maxLod: DetailLevel;
  config: Immutable<RendererConfig>;
  settings: SettingsManager;
  hud: HUDItemManager;
  debugPicking: boolean;
  // [{ name, datatype }]
  topics: ReadonlyArray<Topic> | undefined;
  // topicName -> { name, datatype }
  topicsByName: ReadonlyMap<string, Topic> | undefined;
  // parameterKey -> parameterValue
  parameters: ReadonlyMap<string, ParameterValue> | undefined;
  // variableName -> variableValue
  variables: ReadonlyMap<string, VariableValue>;
  // extensionId -> SceneExtension
  sceneExtensions: Map<string, SceneExtension>;
  // datatype -> Renderer订阅[]
  schemaSubscriptions: Map<string, RendererSubscription[]>;
  // topicName -> Renderer订阅[]
  topicSubscriptions: Map<string, RendererSubscription[]>;
  // layerId -> { action, handler }
  input: Input;
  readonly outlineMaterial: THREE.LineBasicMaterial;
  readonly instancedOutlineMaterial: InstancedLineMaterial;

  measurementTool: MeasurementTool;
  publishClickTool: PublishClickTool;

  /** only public for testing - prefer to use `getCameraState` instead */
  cameraHandler: ICameraHandler;

  // Are we connected to ROS data source? 规范化 coordinate frames if so by
  // stripping any leading "/" prefix. See `normalizeFrameId()` for details.
  ros: boolean;

  colorScheme: "dark" | "light";
  modelCache: ModelCache;
  transformTree: TransformTree;
  coordinateFrameList: SelectEntry[];
  currentTime: bigint;
  /** Coordinate frame that transforms are applied through to follow frame. Should be unchanging. */
  fixedFrameId: string | undefined;
  /**
   * frameId that we _want_ to follow and render in if it exists.
   */
  readonly followFrameId: string | undefined;
  /** Latest camera calibrations indexed by normalized frame id. */
  readonly cameraInfoByFrameId: ReadonlyMap<string, CameraInfo>;

  labelPool: LabelPool;
  markerPool: MarkerPool;
  sharedGeometry: SharedGeometry;

  /** 可选的analytics API to log events in Renderer or SceneExtensions */
  analytics?: IAnalytics;
  setAnalytics(analytics: IAnalytics): void;
  setBoardMode(mode: BoardMode): void;
  enableImageOnlySubscriptionMode: () => void;
  disableImageOnlySubscriptionMode: () => void;

  dispose(): void;
  cameraSyncError(): undefined | string;
  setCameraSyncError(error: undefined | string): void;
  getPixelRatio(): number;

  /**
   *
   * @param currentTime what renderer.currentTime will be set to
   */
  setCurrentTime(newTimeNs: bigint): void;

  /**
   * 更新renderer state according to seek delta. Handles clearing of future state and resetting of allFrames cursor if seeked backwards
   * Should be called after `setCurrentTime` as been called
   * @param oldTime used to determine if seeked backwards
   */
  handleSeek(oldTimeNs: bigint, allFrames?: readonly MessageEvent[]): void;

  /**
   * Clears:
   *  - Rendered objects (backfill is performed to ensure that they are regenerated with new messages from current frame)
   *  - 错误 in settings. 消息 that caused errors in past are cleared, but will be re-added if they are still causing errors when read in.
   *  - [可选] Transform tree. This should be set to true when seek to previous time is performed 为了flush potential future state to newly set time.
   *  - [可选] allFramesCursor. This is cursor that iterates through allFrames up to currentTime. It should be reset when seeking backwards to avoid keeping future state.
   * @param {Object} params - modifiers to clear operation
   * @param {boolean} params.clearTransforms - whether to clear transform tree. This should be set to true when seek to previous time is performed in order
   * order to flush potential future state to newly set time.
   * @param {boolean} params.resetAllFramesCursor - whether to reset cursor for allFrames array.
   */
  clear(args: { clearTransforms?: boolean; resetAllFramesCursor?: boolean }): void;

  /**
   * Iterates through allFrames and handles messages with receiveTime <= currentTime
   * @param allFrames - array of all preloaded messages
   * @returns {boolean} - whether allFramesCursor has been updated and new messages were read in
   */
  handleAllFramesMessages(allFrames?: readonly MessageEvent[]): boolean;

  updateConfig(updateHandler: (draft: RendererConfig) => void): void;

  addCustomLayerAction(options: {
    layerId: string;
    label: string;
    icon?: SettingsIcon;
    handler: (instanceId: string) => void;
  }): void;

  /** 启用or disable object selection mode */
  setPickingEnabled(enabled: boolean): void;

  /** 更新 color scheme and background color, rebuilding any materials as necessary */
  setColorScheme(colorScheme: "dark" | "light", backgroundColor: string | undefined): void;

  /** Update the list of topics and rebuild all settings nodes when the identity
   * of topics list changes */
  setTopics(topics: ReadonlyArray<Topic> | undefined): void;

  setParameters(parameters: Immutable<Map<string, ParameterValue>> | undefined): void;

  updateCustomLayersCount(): void;

  setCameraState(cameraState: CameraState): void;
  updateCameraInfo(cameraInfo: CameraInfo): void;

  setCustomCameraModels(newCameraModels: CameraModelsMap): void;

  getCameraState(): CameraState | undefined;

  /** 是否view has been modified and reset button should be shown (image mode only). */
  canResetView(): boolean;
  /** 重置 any manual view modifications (image mode only). */
  resetView(): void;

  setSelectedRenderable(selection: PickedRenderable | undefined): void;

  addMessageEvent(
    messageEvent: Readonly<MessageEvent>,
    options?: Partial<AddMessageEventOptions>,
  ): void;

  /**  设置 desired render/display frame, will render using fallback if id is undefined or frame does not exist */
  setFollowFrameId(frameId: string | undefined): void;

  /** Match the behavior of `tf::Transformer` by stripping leading slashes from
   * frame_ids. This preserves compatibility with earlier versions of ROS while
   * not breaking any current versions where:
   * > tf2 does not accept frame_ids starting with "/"
   * 源: <http://wiki.ros.org/tf2/Migration#tf_prefix_backwards_compatibility>
   */
  normalizeFrameId(frameId: string): string;

  addCoordinateFrame(frameId: string): void;

  // 创建 new transform and add it to renderer's TransformTree
  addTransform(
    parentFrameId: string,
    childFrameId: string,
    stamp: bigint,
    translation: Vector3,
    rotation: Quaternion,
    errorSettingsPath?: string[],
  ): void;

  removeTransform(childFrameId: string, parentFrameId: string, stamp: bigint): void;

  // 回调 handlers
  animationFrame: () => void;
  queueAnimationFrame: () => void;

  // Function to fetch asset from Studio's asset manager.
  fetchAsset: BuiltinPanelExtensionContext["unstable_fetchAsset"];

  /** 返回whether active scene extensions can handle MessagePaths being dropped */
  getDropStatus: (paths: readonly DraggedMessagePath[]) => MessagePathDropStatus;

  /** Handles MessagePaths being dropped into 3D panel. Allows scene extensions to update in response */
  handleDrop: (paths: readonly DraggedMessagePath[]) => void;

  /** 返回context menu items for active scene extensions. Takes Enqueue snackbar function for showing info that might result from option. */
  getContextMenuItems: () => PanelContextMenuItem[];

  /** Items to render in over-canvas Heads-up display*/
  hudItems: HUDItem[];

  displayTemporaryError?: (message: string) => void;
}
