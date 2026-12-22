// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { CompressedImage, RawImage } from "@foxglove/schemas";
import { t } from "i18next";

import { filterMap } from "@lichtblick/den/collection";
import { selectCameraModel } from "@lichtblick/den/image";
import { CameraModelsMap } from "@lichtblick/den/image/types";
import Logger from "@lichtblick/log";
import { toNanoSec } from "@lichtblick/rostime";
import { SettingsTreeAction, SettingsTreeFields } from "@lichtblick/suite";
import { ALL_SUPPORTED_IMAGE_SCHEMAS } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/ImageMode/constants";
import { getEffectiveEventTimeNs } from "@lichtblick/suite-base/util/messageTime";

import {
  IMAGE_RENDERABLE_DEFAULT_SETTINGS,
  ImageRenderable,
  ImageUserData,
} from "./Images/ImageRenderable";
import { ALL_CAMERA_INFO_SCHEMAS, AnyImage, CompressedVideo } from "./Images/ImageTypes";
import {
  normalizeCompressedImage,
  normalizeCompressedVideo,
  normalizeRawImage,
  normalizeRosCompressedImage,
  normalizeRosImage,
} from "./Images/imageNormalizers";
import { getTopicMatchPrefix, sortPrefixMatchesToFront } from "./Images/topicPrefixMatching";
import { preserveVideoFrameSequence } from "./Images/videoFrameQueue";
import { cameraInfosEqual, normalizeCameraInfo } from "./projections";
import type { AnyRendererSubscription, IRenderer } from "../IRenderer";
import { PartialMessageEvent, SceneExtension } from "../SceneExtension";
import { SettingsTreeEntry } from "../SettingsManager";
import {
  CAMERA_CALIBRATION_DATATYPES,
  COMPRESSED_IMAGE_DATATYPES,
  COMPRESSED_VIDEO_DATATYPES,
  RAW_IMAGE_DATATYPES,
} from "../foxglove";
import {
  CAMERA_INFO_DATATYPES,
  CameraInfo,
  COMPRESSED_IMAGE_DATATYPES as ROS_COMPRESSED_IMAGE_DATATYPES,
  IMAGE_DATATYPES as ROS_IMAGE_DATATYPES,
  CompressedImage as RosCompressedImage,
  Image as RosImage,
} from "../ros";
import { BaseSettings, PRECISION_DISTANCE } from "../settings";
import { topicIsConvertibleToSchema } from "../topicIsConvertibleToSchema";
import { AnyFrameId, makePose } from "../transforms";

const log = Logger.getLogger(__filename);
void log;

/** LayerSettingsImage 类型 */
export type LayerSettingsImage = BaseSettings & {
  cameraInfoTopic: string | undefined;
  distance: number;
  planarProjectionFactor: number;
  renderMode?: "default" | "plane";
  projectionFrame?: string;
  projectionHeight?: number;
  projectionDistance?: number;
  color: string;
};

const DEFAULT_BITMAP_WIDTH = 512;
const NO_CAMERA_INFO_ERR = "NoCameraInfo";
const CAMERA_MODEL = "CameraModel";
const PLANE_PROJECTION_ERR = "PlaneProjection";

type CalibrationSnapshot = {
  cameraInfo: CameraInfo;
  messageTime: bigint;
  receiveTime: bigint;
};

type DecodedImageSnapshot = {
  messageTime: bigint;
  receiveTime: bigint;
};

/** Images 组件 */
export class Images extends SceneExtension<ImageRenderable> {
  public static extensionId = "foxglove.Images";
  /* All known camera info topics */
  #cameraInfoTopics = new Set<string>();

  /**
   * 映射of camera info topic name -> normalized CameraInfo message
   *
   * This stores last camera info message on each topic so it can be applied when rendering image
   */
  #cameraInfoByTopic = new Map<string, CalibrationSnapshot>();
  #decodedImages = new Map<string, DecodedImageSnapshot>();

  public customCameraModels: CameraModelsMap;

  protected supportedImageSchemas = ALL_SUPPORTED_IMAGE_SCHEMAS;

  public constructor(renderer: IRenderer, name: string = Images.extensionId) {
    super(name, renderer);
    this.customCameraModels = renderer.customCameraModels;
    this.renderer.on("topicsChanged", this.#handleTopicsChanged);
    this.renderer.on("transformTreeUpdated", this.#handleTransformTreeUpdated);
    this.#handleTopicsChanged();
  }

  public override dispose(): void {
    this.renderer.off("topicsChanged", this.#handleTopicsChanged);
    this.renderer.off("transformTreeUpdated", this.#handleTransformTreeUpdated);
    this.#cameraInfoByTopic.clear();
    this.#decodedImages.clear();
    super.dispose();
  }

  public override removeAllRenderables(): void {
    this.#cameraInfoByTopic.clear();
    this.#decodedImages.clear();
    super.removeAllRenderables();
  }

  #handleTransformTreeUpdated = (): void => {
    this.updateSettingsTree();
  };

  public override getSubscriptions(): readonly AnyRendererSubscription[] {
    return [
      {
        type: "schema",
        schemaNames: ALL_CAMERA_INFO_SCHEMAS,
        subscription: {
          handler: this.#handleCameraInfo,
          shouldSubscribe: this.#cameraInfoShouldSubscribe,
        },
      },
      {
        type: "schema",
        schemaNames: ROS_IMAGE_DATATYPES,
        subscription: {
          handler: this.#handleRosRawImage,
          requiresAllMessages: true,
          filterQueue: preserveVideoFrameSequence,
        },
      },
      {
        type: "schema",
        schemaNames: ROS_COMPRESSED_IMAGE_DATATYPES,
        subscription: {
          handler: this.#handleRosCompressedImage,
          requiresAllMessages: true,
          filterQueue: preserveVideoFrameSequence,
        },
      },
      {
        type: "schema",
        schemaNames: RAW_IMAGE_DATATYPES,
        subscription: {
          handler: this.#handleRawImage,
          requiresAllMessages: true,
          filterQueue: preserveVideoFrameSequence,
        },
      },
      {
        type: "schema",
        schemaNames: COMPRESSED_IMAGE_DATATYPES,
        subscription: {
          handler: this.#handleCompressedImage,
          requiresAllMessages: true,
          filterQueue: preserveVideoFrameSequence,
        },
      },
      {
        type: "schema",
        schemaNames: COMPRESSED_VIDEO_DATATYPES,
        subscription: {
          handler: this.#handleCompressedVideo,
          requiresAllMessages: true,
          filterQueue: preserveVideoFrameSequence,
        },
      },
    ];
  }

  /**
   * 更新 cameraInfoTopics cache with latest set of camera info messages
   */
  #handleTopicsChanged = () => {
    this.#cameraInfoTopics = new Set();
    for (const topic of this.renderer.topics ?? []) {
      if (
        topicIsConvertibleToSchema(topic, CAMERA_INFO_DATATYPES) ||
        topicIsConvertibleToSchema(topic, CAMERA_CALIBRATION_DATATYPES) ||
        topicIsConvertibleToSchema(topic, ALL_CAMERA_INFO_SCHEMAS)
      ) {
        this.#cameraInfoTopics.add(topic.name);
      }
    }
    for (const topic of this.#cameraInfoByTopic.keys()) {
      if (!this.#cameraInfoTopics.has(topic)) {
        this.#cameraInfoByTopic.delete(topic);
      }
    }
  };

  public override settingsNodes(): SettingsTreeEntry[] {
    const configTopics = this.renderer.config.topics;
    const handler = this.handleSettingsAction;
    const entries: SettingsTreeEntry[] = [];
    for (const topic of this.renderer.topics ?? []) {
      if (!topicIsConvertibleToSchema(topic, this.supportedImageSchemas)) {
        continue;
      }
      const imageTopic = topic.name;
      const config = (configTopics[imageTopic] ?? {}) as Partial<LayerSettingsImage>;

      // 构建 list of all matching CameraInfo topics
      const cameraInfoOptions = Array.from(this.#cameraInfoTopics, (topicName) => ({
        label: topicName,
        value: topicName,
      }));
      cameraInfoOptions.sort();
      sortPrefixMatchesToFront(cameraInfoOptions, imageTopic, (option) => option.value);

      const fields: SettingsTreeFields = {
        cameraInfoTopic: {
          label: t("threeDee:cameraInfo"),
          input: "select",
          options: cameraInfoOptions,
          value: config.cameraInfoTopic,
        },
        renderMode: {
          label: t("threeDee:imageRenderMode"),
          input: "select",
          options: [
            { label: t("threeDee:imageRenderModeDefault"), value: "default" },
            { label: t("threeDee:imageRenderModePlane"), value: "plane" },
          ],
          value: config.renderMode ?? "default",
        },
        distance: {
          label: t("threeDee:distance"),
          input: "number",
          placeholder: String(IMAGE_RENDERABLE_DEFAULT_SETTINGS.distance),
          step: 0.1,
          precision: PRECISION_DISTANCE,
          value: config.distance,
        },
        planarProjectionFactor: {
          label: t("threeDee:planarProjectionFactor"),
          input: "number",
          placeholder: String(IMAGE_RENDERABLE_DEFAULT_SETTINGS.planarProjectionFactor),
          min: 0,
          max: 1,
          step: 0.1,
          precision: 2,
          value: config.planarProjectionFactor,
        },
        color: { label: t("threeDee:color"), input: "rgba", value: config.color },
      };

      if (config.renderMode === "plane") {
        delete fields.distance;
        delete fields.planarProjectionFactor;
        let frameOptions = this.renderer.coordinateFrameList;
        if (
          config.projectionFrame &&
          !frameOptions.some((f) => f.value === config.projectionFrame)
        ) {
          frameOptions = [
            { label: config.projectionFrame, value: config.projectionFrame },
            ...frameOptions,
          ];
        }
        fields.projectionFrame = {
          label: t("threeDee:projectionFrame"),
          input: "select",
          options: frameOptions,
          value: config.projectionFrame,
        };
        fields.projectionHeight = {
          label: t("threeDee:projectionHeight"),
          input: "number",
          placeholder: "0",
          step: 0.1,
          precision: PRECISION_DISTANCE,
          value: config.projectionHeight,
        };
        fields.projectionDistance = {
          label: t("threeDee:projectionDistance"),
          input: "number",
          placeholder: t("threeDee:projectionDistanceAutomatic"),
          min: 1,
          step: 1,
          precision: PRECISION_DISTANCE,
          value: config.projectionDistance,
        };
      }

      entries.push({
        path: ["topics", imageTopic],
        node: {
          type: topic.schemaName,
          icon: "ImageProjection",
          fields,
          visible: config.visible ?? IMAGE_RENDERABLE_DEFAULT_SETTINGS.visible,
          order: imageTopic.toLocaleLowerCase(),
          handler,
        },
      });
    }
    return entries;
  }

  public override handleSettingsAction = (action: SettingsTreeAction): void => {
    const path = action.payload.path;
    if (action.action !== "update" || path.length !== 3) {
      return;
    }

    this.saveSetting(path, action.payload.value);
    this.renderer.queueAnimationFrame();
  };

  #cameraInfoShouldSubscribe = (cameraInfoTopic: string): boolean => {
    // Iterate over each topic config and check if it has cameraInfoTopic setting that matches
    // cameraInfoTopic we might want to turn on. If it does and topic is visible, return
    // true so we know to subscribe.
    for (const topic of this.renderer.topics ?? []) {
      if (!topicIsConvertibleToSchema(topic, this.supportedImageSchemas)) {
        continue;
      }
      const maybeImageConfig = this.renderer.config.topics[topic.name] as
        | Partial<LayerSettingsImage>
        | undefined;
      if (
        maybeImageConfig?.cameraInfoTopic === cameraInfoTopic &&
        maybeImageConfig.visible === true
      ) {
        return true;
      }
    }

    return false;
  };

  #handleRosRawImage = (messageEvent: PartialMessageEvent<RosImage>): void => {
    this.handleImage(messageEvent, normalizeRosImage(messageEvent.message));
  };

  #handleRosCompressedImage = (messageEvent: PartialMessageEvent<RosCompressedImage>): void => {
    this.handleImage(messageEvent, normalizeRosCompressedImage(messageEvent.message));
  };

  #handleRawImage = (messageEvent: PartialMessageEvent<RawImage>): void => {
    this.handleImage(messageEvent, normalizeRawImage(messageEvent.message));
  };

  #handleCompressedImage = (messageEvent: PartialMessageEvent<CompressedImage>): void => {
    this.handleImage(messageEvent, normalizeCompressedImage(messageEvent.message));
  };

  #handleCompressedVideo = (messageEvent: PartialMessageEvent<CompressedVideo>): void => {
    this.handleImage(messageEvent, normalizeCompressedVideo(messageEvent.message));
  };

  protected handleImage = (messageEvent: PartialMessageEvent<AnyImage>, image: AnyImage): void => {
    const imageTopic = messageEvent.topic;
    const receiveTime = toNanoSec(messageEvent.receiveTime);
    const messageTime = getEffectiveEventTimeNs(messageEvent);
    const frameId = "header" in image ? image.header.frame_id : image.frame_id;

    const renderable = this.#getImageRenderable(
      imageTopic,
      receiveTime,
      messageTime,
      image,
      frameId,
    );

    renderable.userData.receiveTime = receiveTime;
    renderable.userData.messageTime = messageTime;
    renderable.setImage(image, DEFAULT_BITMAP_WIDTH, () => {
      // The decoder accepts completed frames in sequence order. Use the accepted texture's
      // timestamp, not the newest submitted message, for the camera-to-plane transform.
      if (this.renderables.get(imageTopic) === renderable) {
        this.#decodedImages.set(imageTopic, { receiveTime, messageTime });
      }
    });
    // Auto-select settings.cameraInfoTopic if it's not already set
    const settings = renderable.userData.settings;
    if (settings.cameraInfoTopic == undefined) {
      const prefix = getTopicMatchPrefix(imageTopic);
      const newCameraInfoTopic =
        prefix != undefined
          ? filterMap(this.#cameraInfoTopics, (topic) =>
              topic.startsWith(prefix) ? topic : undefined,
            ).sort()[0]
          : undefined;
      settings.cameraInfoTopic =
        newCameraInfoTopic ??
        (this.#cameraInfoTopics.size === 1 ? Array.from(this.#cameraInfoTopics)[0] : undefined);
      renderable.setSettings(settings);

      // With no selected camera info topic, we show topic error and bail
      // There's no way to render without camera info
      if (settings.cameraInfoTopic == undefined) {
        this.renderer.settings.errors.addToTopic(
          imageTopic,
          NO_CAMERA_INFO_ERR,
          "No CameraInfo topic found",
        );
        return;
      }

      // 更新 user settings with newly selected CameraInfo topic
      this.renderer.updateConfig((draft) => {
        const updatedUserSettings = { ...settings };
        updatedUserSettings.cameraInfoTopic = settings.cameraInfoTopic;
        draft.topics[imageTopic] = updatedUserSettings;
      });
      this.updateSettingsTree();
    }
  };

  #handleCameraInfo = (messageEvent: PartialMessageEvent<CameraInfo>): void => {
    this.#cameraInfoByTopic.set(messageEvent.topic, {
      cameraInfo: normalizeCameraInfo(messageEvent.message),
      messageTime: getEffectiveEventTimeNs(messageEvent),
      receiveTime: toNanoSec(messageEvent.receiveTime),
    });
  };

  public override startFrame(
    currentTime: bigint,
    renderFrameId: AnyFrameId,
    fixedFrameId: AnyFrameId,
  ): void {
    const projectionErrors = new Map<ImageRenderable, string>();
    const hidden = new Set<ImageRenderable>();
    // All source queues have now been consumed; apply calibration independently of callback order.
    for (const [imageTopic, renderable] of this.renderables) {
      const config = this.renderer.config.topics[imageTopic] as
        | Partial<LayerSettingsImage>
        | undefined;
      const settings = { ...IMAGE_RENDERABLE_DEFAULT_SETTINGS, ...config };
      if (settings.renderMode === "plane") {
        settings.frameLocked = false;
      }
      renderable.setSettings(settings);
      if (!settings.visible) {
        continue;
      }
      const calibration = settings.cameraInfoTopic
        ? this.#cameraInfoByTopic.get(settings.cameraInfoTopic)
        : undefined;
      if (!calibration || calibration.receiveTime > currentTime) {
        renderable.clearCameraModel();
        hidden.add(renderable);
        this.renderer.settings.errors.addToTopic(
          imageTopic,
          NO_CAMERA_INFO_ERR,
          settings.cameraInfoTopic
            ? `No CameraInfo received on ${settings.cameraInfoTopic}`
            : "No CameraInfo topic found",
        );
        continue;
      }
      this.#recomputeCameraModel(renderable, calibration.cameraInfo);
      this.renderer.settings.errors.removeFromTopic(imageTopic, NO_CAMERA_INFO_ERR);
      renderable.updateHeaderInfo();
      if (!renderable.userData.cameraModel) {
        hidden.add(renderable);
        continue;
      }
      if (settings.renderMode === "plane") {
        const decoded = this.#decodedImages.get(imageTopic);
        if (!decoded || decoded.receiveTime > currentTime) {
          hidden.add(renderable);
          continue;
        }
        renderable.userData.messageTime = decoded.messageTime;
        renderable.userData.receiveTime = decoded.receiveTime;
        const projectionFrame = settings.projectionFrame
          ? this.renderer.normalizeFrameId(settings.projectionFrame)
          : undefined;
        const height = settings.projectionHeight ?? 0;
        const distance = settings.projectionDistance;
        const pose = makePose();
        let error: string | undefined;
        if (!projectionFrame) {
          error = t("threeDee:projectionFrameRequired");
        } else if (
          !Number.isFinite(height) ||
          (distance != undefined && (!Number.isFinite(distance) || distance < 1))
        ) {
          error = t("threeDee:projectionSettingsInvalid");
        } else if (
          !this.renderer.transformTree.apply(
            pose,
            makePose(),
            projectionFrame,
            undefined,
            renderable.userData.frameId,
            decoded.messageTime,
            decoded.messageTime,
          ) ||
          ![...Object.values(pose.position), ...Object.values(pose.orientation)].every(
            Number.isFinite,
          )
        ) {
          error = t("threeDee:projectionTransformMissing", {
            cameraFrame: renderable.userData.frameId,
            projectionFrame,
          });
        }
        renderable.setPlaneProjectionPose(error ? undefined : pose);
        renderable.update();
        if (!error && (renderable.userData.geometry?.getIndex()?.count ?? 0) === 0) {
          error = t("threeDee:projectionNoIntersection");
        }
        if (error) {
          projectionErrors.set(renderable, error);
          hidden.add(renderable);
        }
      } else {
        renderable.setPlaneProjectionPose(undefined);
        renderable.update();
      }
    }
    // Applies the image-time pose for plane mode and the original frame-lock policy otherwise.
    super.startFrame(currentTime, renderFrameId, fixedFrameId);
    for (const renderable of this.renderables.values()) {
      const error = projectionErrors.get(renderable);
      if (error) {
        this.renderer.settings.errors.addToTopic(
          renderable.userData.topic,
          PLANE_PROJECTION_ERR,
          error,
        );
      } else {
        this.renderer.settings.errors.removeFromTopic(
          renderable.userData.topic,
          PLANE_PROJECTION_ERR,
        );
      }
      if (hidden.has(renderable)) {
        renderable.visible = false;
      }
    }
  }

  /**
   * Recompute new camera model if newCameraInfo differs from current renderable info. If
   * info is unchanged then existing camera model is returned.
   *
   * If camera model could not be created this returns undefined.
   *
   * This function will set topic error on image topic if camera model creation fails.
   */
  #recomputeCameraModel(renderable: ImageRenderable, newCameraInfo: CameraInfo) {
    // If camera info has not changed, we don't need to make new model and can return existing one
    const dataEqual = cameraInfosEqual(renderable.userData.cameraInfo, newCameraInfo);
    if (dataEqual && renderable.userData.cameraModel != undefined) {
      return;
    }

    const imageTopic = renderable.userData.topic;

    try {
      const cameraModel = selectCameraModel(newCameraInfo, this.customCameraModels);
      renderable.setCameraModel(cameraModel);
      renderable.userData.cameraInfo = newCameraInfo;
      this.renderer.settings.errors.removeFromTopic(imageTopic, CAMERA_MODEL);
    } catch (errUnk) {
      const err = errUnk as Error;
      renderable.clearCameraModel();
      this.renderer.settings.errors.addToTopic(imageTopic, CAMERA_MODEL, err.message);
    }
  }

  // 获取 or create image renderable for imageTopic
  #getImageRenderable(
    imageTopic: string,
    receiveTime: bigint,
    messageTime: bigint,
    image: AnyImage | undefined,
    frameId: string,
  ): ImageRenderable {
    let renderable = this.renderables.get(imageTopic);
    if (renderable) {
      return renderable;
    }

    // Look up any existing settings for image topic to save as user data with renderable
    const userSettings = this.renderer.config.topics[imageTopic] as
      | Partial<LayerSettingsImage>
      | undefined;
    renderable = this.initRenderable(imageTopic, {
      receiveTime,
      messageTime,
      firstMessageTime: messageTime,
      frameId: this.renderer.normalizeFrameId(frameId),
      pose: makePose(),
      settingsPath: ["topics", imageTopic],
      topic: imageTopic,
      settings: { ...IMAGE_RENDERABLE_DEFAULT_SETTINGS, ...userSettings },
      cameraInfo: undefined,
      cameraModel: undefined,
      image,
      texture: undefined,
      material: undefined,
      geometry: undefined,
      mesh: undefined,
    });

    this.add(renderable);
    this.renderables.set(imageTopic, renderable);
    return renderable;
  }
  protected initRenderable(topicName: string, userData: ImageUserData): ImageRenderable {
    return new ImageRenderable(topicName, this.renderer, userData);
  }

  public setCustomCameraModels(newCameraModels: CameraModelsMap): void {
    this.customCameraModels = newCameraModels;
  }
}
