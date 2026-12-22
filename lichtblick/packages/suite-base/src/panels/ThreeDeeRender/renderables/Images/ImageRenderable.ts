// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import * as _ from "lodash-es";
import * as THREE from "three";
import { assert } from "ts-essentials";

import { VideoPlayer } from "@lichtblick/den/video";
import Logger from "@lichtblick/log";
import { ICameraModel } from "@lichtblick/suite";
import { IRenderer } from "@lichtblick/suite-base/panels/ThreeDeeRender/IRenderer";
import { BaseUserData, Renderable } from "@lichtblick/suite-base/panels/ThreeDeeRender/Renderable";
import { stringToRgba } from "@lichtblick/suite-base/panels/ThreeDeeRender/color";
import {
  clampBrightness,
  clampContrast,
} from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/ImageMode/utils";
import { WorkerImageDecoder } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/Images/WorkerImageDecoder";
import { projectPixel } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/projections";
import { RosValue } from "@lichtblick/suite-base/players/types";

import { shouldUseDesktopH265Decoder } from "./DesktopH265Decoder";
import {
  AnyImage,
  CompressedImageTypes,
  CompressedVideo,
  getFrameIdFromImage,
  getTimestampFromImage,
} from "./ImageTypes";
import {
  decodeCompressedImageToBitmap,
  decodeCompressedVideoToBitmap,
  emptyVideoFrame,
  getVideoDecoderConfig,
  isVideoKeyframe,
} from "./decodeImage";
import {
  CameraRayGrid,
  createCameraRayGrid,
  createPlaneProjectionGeometry,
} from "./planeProjection";
import { BoundedVideoFrameQueue, isVideoMessage } from "./videoFrameQueue";
import { CameraInfo } from "../../ros";
import { Pose } from "../../transforms";
import {
  DECODE_IMAGE_ERR_KEY,
  FRAGMENT_SHADER,
  IMAGE_TOPIC_PATH,
  INITIAL_BRIGHTNESS,
  INITIAL_CONTRAST,
  VIDEO_DECODE_TIMEOUT_ERR_KEY,
  VERTEX_SHADER,
} from "../ImageMode/constants";
import { ColorModeSettings } from "../colorMode";

const log = Logger.getLogger(__filename);
/** ImageRenderableSettings 设置 */
export interface ImageRenderableSettings extends Partial<ColorModeSettings> {
  visible: boolean;
  frameLocked?: boolean;
  cameraInfoTopic: string | undefined;
  distance: number;
  planarProjectionFactor: number;
  renderMode?: "default" | "plane";
  projectionFrame?: string;
  projectionHeight?: number;
  projectionDistance?: number;
  color: string;
  brightness: number;
  contrast: number;
}

const DEFAULT_DISTANCE = 1;
const DEFAULT_PLANAR_PROJECTION_FACTOR = 0;
/** IMAGE_RENDERABLE_DEFAULT_SETTINGS 组件 */
export const IMAGE_RENDERABLE_DEFAULT_SETTINGS: ImageRenderableSettings = {
  visible: false,
  frameLocked: true,
  cameraInfoTopic: undefined,
  distance: DEFAULT_DISTANCE,
  planarProjectionFactor: DEFAULT_PLANAR_PROJECTION_FACTOR,
  renderMode: "default",
  projectionHeight: 0,
  color: "#ffffff",
  brightness: INITIAL_BRIGHTNESS,
  contrast: INITIAL_CONTRAST,
};

const VIDEO_FORMATS = new Set(["h264", "h265"]);

// Compressed still-image encodings that may appear in sensor_msgs/Image messages.
// These contain a complete JPEG/PNG/WebP bitstream in the data field and should be
// decoded via createImageBitmap rather than the raw pixel decoder.
const COMPRESSED_IMAGE_ENCODINGS = new Set(["jpeg", "jpg", "png", "webp"]);

// 连续解码器初始化失败的最大帧数（约 10 秒 @30fps），超过后抛出错误
const MAX_VIDEO_DECODER_INIT_FAILURES = 300;
const MAX_CONSECUTIVE_VIDEO_DECODE_TIMEOUTS = 5;
const MAX_CONCURRENT_VIDEO_DECODES = 4;
const MAX_WEBCODECS_DECODE_QUEUE_SIZE = 12;
const WEB_H265_DECODE_TIMEOUT_MS = 250;
const ELECTRON_H265_DECODE_TIMEOUT_MS = 1000;
const H265_DIAGNOSTIC_DATASTORE = "h265-debug";
let nextH265DiagnosticInstanceId = 1;

type H265DiagnosticBridges = {
  ctxbridge?: { getEnvVar(name: string): string | undefined };
  storageBridge?: {
    put(datastore: string, key: string, value: string | Uint8Array): Promise<void>;
  };
};

type PendingVideoDecode = {
  image: AnyImage;
  resizeWidth: number | undefined;
  onDecoded: (() => void) | undefined;
  sequenceNumber: number;
};

/** ImageUserData 类型 */
export type ImageUserData = BaseUserData & {
  topic: string;
  settings: ImageRenderableSettings;
  firstMessageTime: bigint | undefined;
  cameraInfo: CameraInfo | undefined;
  cameraModel: ICameraModel | undefined;
  image: AnyImage | undefined;
  texture: THREE.Texture | undefined;
  // material should use ShaderMaterial so we can use custom shaders to apply effects like brightness and contrast
  material: THREE.ShaderMaterial | undefined;
  geometry: THREE.BufferGeometry | undefined;
  mesh: THREE.Mesh | undefined;
};

/** ImageRenderable 组件 */
export class ImageRenderable extends Renderable<ImageUserData> {
  #cameraRayGrid: CameraRayGrid | undefined;
  #planeProjectionPose: Pose | undefined;
  // A lazily instantiated player for compressed video
  public videoPlayer: VideoPlayer | undefined;

  // Make sure that everything is build first time we render
  // 设置 when camera info or image changes
  #geometryNeedsUpdate = true;
  // 设置 when geometry or material reference changes
  #meshNeedsUpdate = true;
  // 设置 when image changes
  #textureNeedsUpdate = true;
  // 设置 when material or texture changes
  #materialNeedsUpdate = true;

  #renderBehindScene: boolean = false;

  #isUpdating = false;

  #decodedImage?: ImageBitmap | ImageData;
  protected decoder?: WorkerImageDecoder;
  #receivedImageSequenceNumber = 0;
  #displayedImageSequenceNumber = 0;
  #showingErrorImage = false;

  #videoDecoderInitFailures = 0;
  #videoDecodeTimeouts = 0;
  #videoPlayerInitPromise: Promise<boolean> | undefined;
  readonly #pendingVideoDecodes = new BoundedVideoFrameQueue<PendingVideoDecode>();
  #activeVideoDecodes = 0;
  #currentVideoGop: Uint8Array[] = [];
  #previousVideoGop: Uint8Array[] = [];
  #lastDumpedVideoGop: Uint8Array[] | undefined;
  readonly #h265DiagnosticInstanceId = nextH265DiagnosticInstanceId++;
  readonly #dumpH265Diagnostics =
    (globalThis as unknown as H265DiagnosticBridges).ctxbridge?.getEnvVar(
      "LICHTBLICK_H265_DUMP_FAILURE",
    ) === "1";
  #disposed = false;

  public constructor(topicName: string, renderer: IRenderer, userData: ImageUserData) {
    super(topicName, renderer, userData);
  }

  protected isDisposed(): boolean {
    return this.#disposed;
  }

  public getDecodedImage(): ImageBitmap | ImageData | undefined {
    return this.#decodedImage;
  }

  public override dispose(): void {
    this.#disposed = true;
    this.#pendingVideoDecodes.clear();
    this.videoPlayer?.close();
    if (this.#decodedImage instanceof ImageBitmap) {
      this.#releaseImageBitmap(this.#decodedImage);
    }
    this.userData.texture?.dispose();
    this.userData.material?.dispose();
    this.userData.geometry?.dispose();
    this.decoder?.terminate();
    super.dispose();
  }

  public updateHeaderInfo(): void {
    assert(this.userData.image, "updateHeaderInfo called without image");

    // If there is camera info, frameId comes from camera info since user may have
    // selected camera info with different frame than our image frame.
    //
    // If there is no camera info, we fall back to image's frame
    const image = this.userData.image;
    const rawFrameId =
      this.userData.cameraInfo?.header.frame_id ??
      ("header" in image ? image.header.frame_id : image.frame_id);
    this.userData.frameId =
      typeof rawFrameId === "string" ? this.renderer.normalizeFrameId(rawFrameId) : rawFrameId;
  }

  public override details(): Record<string, RosValue> {
    return { image: this.userData.image, camera_info: this.userData.cameraInfo };
  }

  public setRenderBehindScene(): void {
    this.#renderBehindScene = true;
    this.#materialNeedsUpdate = true;
    this.#meshNeedsUpdate = true;
  }

  // Renderable should only need to care about model
  public setCameraModel(cameraModel: ICameraModel): void {
    this.#geometryNeedsUpdate ||= this.userData.cameraModel !== cameraModel;
    if (this.userData.cameraModel !== cameraModel) {
      this.#cameraRayGrid = undefined;
    }
    this.userData.cameraModel = cameraModel;
  }

  public clearCameraModel(): void {
    this.userData.cameraInfo = undefined;
    this.userData.cameraModel = undefined;
    this.#cameraRayGrid = undefined;
    this.#geometryNeedsUpdate = true;
    if (this.userData.mesh) {
      this.userData.mesh.visible = false;
    }
  }

  public setPlaneProjectionPose(pose: Pose | undefined): void {
    if (_.isEqual(pose, this.#planeProjectionPose)) {
      return;
    }
    this.#planeProjectionPose = pose
      ? { position: { ...pose.position }, orientation: { ...pose.orientation } }
      : undefined;
    this.#geometryNeedsUpdate = true;
  }

  public setSettings(newSettings: ImageRenderableSettings): void {
    const prevSettings = this.userData.settings;
    if (prevSettings.cameraInfoTopic !== newSettings.cameraInfoTopic) {
      this.clearCameraModel();
      // clear mesh since it is no longer showing userData accurately
      if (this.userData.mesh != undefined) {
        this.remove(this.userData.mesh);
      }
      this.userData.mesh = undefined;
      this.#geometryNeedsUpdate = true;
    }
    if (
      prevSettings.distance !== newSettings.distance ||
      newSettings.planarProjectionFactor !== prevSettings.planarProjectionFactor ||
      newSettings.renderMode !== prevSettings.renderMode ||
      newSettings.projectionHeight !== prevSettings.projectionHeight ||
      newSettings.projectionDistance !== prevSettings.projectionDistance
    ) {
      this.#geometryNeedsUpdate = true;
    }

    if (newSettings.renderMode !== prevSettings.renderMode) {
      this.#materialNeedsUpdate = true;
    }

    if (
      newSettings.color !== prevSettings.color ||
      prevSettings.brightness !== newSettings.brightness ||
      prevSettings.contrast !== newSettings.contrast
    ) {
      this.#materialNeedsUpdate = true;
    }

    if (
      prevSettings.colorMode !== newSettings.colorMode ||
      prevSettings.flatColor !== newSettings.flatColor ||
      !_.isEqual(prevSettings.gradient, newSettings.gradient) ||
      prevSettings.colorMap !== newSettings.colorMap ||
      prevSettings.minValue !== newSettings.minValue ||
      prevSettings.maxValue !== newSettings.maxValue
    ) {
      this.userData.settings = newSettings;
      // Decode current image again, which takes into account new options
      const image = this.userData.image;
      if (image) {
        this.setImage(image);
      }
      return;
    }

    this.userData.settings = newSettings;
  }

  public setImage(image: AnyImage, resizeWidth?: number, onDecoded?: () => void): void {
    this.userData.image = image;

    const seq = ++this.#receivedImageSequenceNumber;
    if (isVideoMessage(image)) {
      this.#enqueueVideoDecode(image, resizeWidth, onDecoded, seq);
      return;
    }

    void this.#startDecode(image, resizeWidth, onDecoded, seq, { isVideo: false });
  }

  #enqueueVideoDecode(
    image: AnyImage,
    resizeWidth: number | undefined,
    onDecoded: (() => void) | undefined,
    sequenceNumber: number,
  ): void {
    const frameMsg = this.#toCompressedVideo(image);
    if ((this.videoPlayer?.decodeQueueSize() ?? 0) >= MAX_WEBCODECS_DECODE_QUEUE_SIZE) {
      // The promise queue below is bounded, but VideoDecoder owns another queue after decode()
      // accepts a chunk. Late output can keep resolving old requests while input arrives faster,
      // so timeout counting alone does not detect every growing backlog.
      this.#pendingVideoDecodes.clearAndWaitForKeyframe();
      this.videoPlayer?.resetForSeek();
      this.#videoDecodeTimeouts = 0;
      this.addError(
        VIDEO_DECODE_TIMEOUT_ERR_KEY,
        "Video decoder fell behind; waiting for the next keyframe before resuming.",
      );
    }
    const enqueueResult = this.#pendingVideoDecodes.enqueue({
      value: { image, resizeWidth, onDecoded, sequenceNumber },
      byteLength: frameMsg.data.byteLength,
      isKeyframe: isVideoKeyframe(frameMsg),
    });

    if (enqueueResult.resetDecoder) {
      this.videoPlayer?.resetForSeek();
    }
    if (enqueueResult.accepted) {
      this.#pumpVideoDecodes();
    }
  }

  #pumpVideoDecodes(): void {
    while (
      !this.#disposed &&
      this.#activeVideoDecodes < MAX_CONCURRENT_VIDEO_DECODES &&
      this.#pendingVideoDecodes.length() > 0
    ) {
      const pending = this.#pendingVideoDecodes.shift();
      if (!pending) {
        return;
      }
      this.#activeVideoDecodes++;
      const { image, resizeWidth, onDecoded, sequenceNumber } = pending.value;
      void this.#startDecode(image, resizeWidth, onDecoded, sequenceNumber, {
        isVideo: true,
      }).finally(() => {
        this.#activeVideoDecodes--;
        this.#pumpVideoDecodes();
      });
    }
  }

  async #startDecode(
    image: AnyImage,
    resizeWidth: number | undefined,
    onDecoded: (() => void) | undefined,
    seq: number,
    options: { isVideo: boolean },
  ): Promise<void> {
    const { isVideo } = options;
    const decodePromise = this.decodeImage(image, resizeWidth);

    await decodePromise
      .then((result) => {
        if (this.isDisposed()) {
          this.#releaseImageBitmap(result);
          return;
        }
        // Concurrent video decodes may finish out of order. Display completed frames in sequence
        // order, but do not require the decoder to catch the live edge before showing anything.
        if (this.#displayedImageSequenceNumber > seq) {
          // Decode timeouts can return VideoPlayer.lastImageBitmap to more than one request. Do
          // not close that shared bitmap when an older request finishes after it is displayed.
          if (
            result !== this.#decodedImage &&
            result !== (this.userData.texture?.image as ImageBitmap | ImageData | undefined)
          ) {
            this.#releaseImageBitmap(result);
          }
          return;
        }
        this.#displayedImageSequenceNumber = seq;
        this.userData.image = image;
        this.#decodedImage = result;
        this.#textureNeedsUpdate = true;
        this.update();
        this.#showingErrorImage = false;

        onDecoded?.();
        this.removeError(DECODE_IMAGE_ERR_KEY);
        this.renderer.queueAnimationFrame();
      })
      .catch((err: unknown) => {
        log.error(err);
        if (this.isDisposed()) {
          return;
        }
        if (isVideo && seq !== this.#receivedImageSequenceNumber) {
          return;
        }
        // avoid needing to recreate error image if it already shown
        if (!this.#showingErrorImage) {
          void this.#setErrorImage(seq, onDecoded);
        }
        this.addError(DECODE_IMAGE_ERR_KEY, `Error decoding image: ${(err as Error).message}`);
      });
  }

  #toCompressedVideo(image: AnyImage): CompressedVideo {
    if ("format" in image) {
      return image as CompressedVideo;
    }
    return {
      format: image.encoding,
      data: image.data as Uint8Array,
      timestamp: getTimestampFromImage(image),
      frame_id: getFrameIdFromImage(image),
    };
  }

  async #setErrorImage(seq: number, onDecoded?: () => void): Promise<void> {
    const errorBitmap = await getErrorImage(64, 64);
    if (this.isDisposed()) {
      return;
    }
    if (this.#displayedImageSequenceNumber > seq) {
      return;
    }
    this.#decodedImage = errorBitmap;
    this.#textureNeedsUpdate = true;
    this.update();
    this.#showingErrorImage = true;
    // call ondecoded to display error image when calibration is None
    onDecoded?.();
    this.renderer.queueAnimationFrame();
  }

  protected async decodeImage(
    image: AnyImage,
    resizeWidth?: number,
  ): Promise<ImageBitmap | ImageData> {
    // Branch 1: CompressedImage / CompressedVideo (has "format" field)
    if ("format" in image) {
      if (VIDEO_FORMATS.has(image.format)) {
        return await this.#decodeVideoFrame(image as CompressedVideo, resizeWidth);
      }
      return await decodeCompressedImageToBitmap(image as CompressedImageTypes, resizeWidth);
    }

    // Branch 2: sensor_msgs/Image with video encoding (h264/h265)
    // Some MCAP files store compressed video as sensor_msgs/Image with
    // encoding="h265"/"h264" instead of as CompressedImage with format="h265"/"h264".
    // Convert to CompressedVideo so the video decoder path handles it.
    if (
      "encoding" in image &&
      typeof image.encoding === "string" &&
      VIDEO_FORMATS.has(image.encoding)
    ) {
      const frameMsg: CompressedVideo = {
        format: image.encoding,
        data: image.data as Uint8Array,
        timestamp: getTimestampFromImage(image),
        frame_id: getFrameIdFromImage(image),
      };
      return await this.#decodeVideoFrame(frameMsg, resizeWidth);
    }

    // Branch 2.5: sensor_msgs/Image with compressed still-image encoding (jpeg, png, webp)
    // Some data sources wrap compressed images inside sensor_msgs/Image messages
    // rather than using sensor_msgs/CompressedImage. The data field contains a
    // complete JPEG/PNG bitstream; width/height may not be set in the proto.
    if (
      "encoding" in image &&
      typeof image.encoding === "string" &&
      COMPRESSED_IMAGE_ENCODINGS.has(image.encoding)
    ) {
      this.#videoDecoderInitFailures = 0;
      const format = image.encoding === "jpg" ? "jpeg" : image.encoding;
      const bitmapData = new Blob([new Uint8Array(image.data as Uint8Array)], {
        type: `image/${format}`,
      });
      return await createImageBitmap(bitmapData, { resizeWidth });
    }

    // Branch 3: Raw image decode (sensor_msgs/Image with non-video encoding)
    // Handles rgb8, bgr8, mono8, mono16, bayer, etc.
    this.#videoDecoderInitFailures = 0;
    return await (this.decoder ??= new WorkerImageDecoder()).decode(image, this.userData.settings);
  }

  async #decodeVideoFrame(
    frameMsg: CompressedVideo,
    resizeWidth?: number,
  ): Promise<ImageBitmap | ImageData> {
    if (frameMsg.data.byteLength === 0) {
      const error = "Empty video frame";
      log.error(error);
      if (this.videoPlayer?.lastImageBitmap) {
        return this.videoPlayer.lastImageBitmap;
      }
      return await emptyVideoFrame(this.videoPlayer, resizeWidth);
    }

    // MCAP/worker message buffers may be backed by pooled storage. Decoder
    // initialization and the ordered submit mutex are asynchronous, so retain
    // this access unit before yielding; otherwise a later message can reuse or
    // mutate the backing bytes before EncodedVideoChunk copies them.
    const retainedFrameMsg = { ...frameMsg, data: new Uint8Array(frameMsg.data) };

    if (!this.videoPlayer) {
      this.videoPlayer = new VideoPlayer();
      this.#videoDecoderInitFailures = 0;
      this.videoPlayer.on("error", (err) => {
        log.error(err);
        void this.#dumpH265Diagnostic(err).catch((dumpError: unknown) => {
          log.warn(`Failed to save H.265 diagnostic: ${String(dumpError)}`);
        });
        this.addError(DECODE_IMAGE_ERR_KEY, `Error decoding video: ${err.message}`);
      });
      this.videoPlayer.on("frame", () => {
        this.#videoDecodeTimeouts = 0;
        this.removeError(VIDEO_DECODE_TIMEOUT_ERR_KEY);
      });
      this.videoPlayer.on("timeout", () => {
        this.#videoDecodeTimeouts++;
        if (this.#videoDecodeTimeouts >= MAX_CONSECUTIVE_VIDEO_DECODE_TIMEOUTS) {
          // A timed-out decode promise does not remove its EncodedVideoChunk from WebCodecs. If
          // output has stalled, continuing to submit at the stream rate grows the decoder's
          // internal queue outside our bounded JS queue and can eventually exhaust the renderer
          // or GPU process. Drop queued deltas and reset back to the next random-access point.
          this.#pendingVideoDecodes.clearAndWaitForKeyframe();
          this.videoPlayer?.resetForSeek();
          this.#videoDecodeTimeouts = 0;
          this.addError(
            VIDEO_DECODE_TIMEOUT_ERR_KEY,
            "Video decoder stalled; waiting for the next keyframe before resuming.",
          );
        }
      });
      this.videoPlayer.on("warn", (msg) => {
        log.warn(msg);
      });
    }
    const videoPlayer = this.videoPlayer;
    this.#captureVideoDiagnosticGop(retainedFrameMsg);

    // 初始化 video player if needed
    if (!videoPlayer.isInitialized()) {
      let initializationPromise = this.#videoPlayerInitPromise;
      if (!initializationPromise) {
        const decoderConfig = getVideoDecoderConfig(retainedFrameMsg);
        if (decoderConfig != undefined) {
          this.#videoDecoderInitFailures = 0;
          const requireElectronHardware = shouldUseDesktopH265Decoder(retainedFrameMsg.format);
          const h265DecodeTimeoutMs = requireElectronHardware
            ? ELECTRON_H265_DECODE_TIMEOUT_MS
            : retainedFrameMsg.format === "h265"
              ? WEB_H265_DECODE_TIMEOUT_MS
              : undefined;
          initializationPromise = videoPlayer.init(
            decoderConfig,
            h265DecodeTimeoutMs != undefined
              ? { requireHardware: requireElectronHardware, decodeTimeoutMs: h265DecodeTimeoutMs }
              : undefined,
          );
          this.#videoPlayerInitPromise = initializationPromise;
        } else {
          this.#videoDecoderInitFailures++;
          if (this.#videoDecoderInitFailures >= MAX_VIDEO_DECODER_INIT_FAILURES) {
            throw new Error(
              `Video decoder initialization failed after ${this.#videoDecoderInitFailures} frames. ` +
                `Ensure the stream contains keyframes with SPS/PPS data in Annex B format.`,
            );
          }
          if (videoPlayer.lastImageBitmap) {
            return videoPlayer.lastImageBitmap;
          }
          return await emptyVideoFrame(this.videoPlayer, resizeWidth);
        }
      }

      try {
        if (!(await initializationPromise)) {
          throw new Error("Hardware VideoDecoder configuration was rejected");
        }
      } finally {
        if (this.#videoPlayerInitPromise === initializationPromise) {
          this.#videoPlayerInitPromise = undefined;
        }
      }
    }

    assert(this.userData.firstMessageTime != undefined, "firstMessageTime must be set");

    return await decodeCompressedVideoToBitmap(
      retainedFrameMsg,
      videoPlayer,
      this.userData.firstMessageTime,
      resizeWidth,
    );
  }

  #captureVideoDiagnosticGop(frameMsg: CompressedVideo): void {
    if (!this.#dumpH265Diagnostics || frameMsg.format !== "h265") {
      return;
    }
    const data = new Uint8Array(frameMsg.data);
    if (isVideoKeyframe(frameMsg)) {
      this.#previousVideoGop = this.#currentVideoGop;
      this.#currentVideoGop = [data];
      this.#lastDumpedVideoGop = undefined;
    } else if (this.#currentVideoGop.length > 0) {
      this.#currentVideoGop.push(data);
    }
  }

  async #dumpH265Diagnostic(error: Error): Promise<void> {
    const bridges = globalThis as unknown as H265DiagnosticBridges;
    if (
      !this.#dumpH265Diagnostics ||
      !bridges.storageBridge ||
      this.#lastDumpedVideoGop === this.#currentVideoGop
    ) {
      return;
    }
    this.#lastDumpedVideoGop = this.#currentVideoGop;
    const chunks = [...this.#previousVideoGop, ...this.#currentVideoGop];
    if (chunks.length === 0) {
      return;
    }
    const byteLength = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
    const data = new Uint8Array(byteLength);
    let offset = 0;
    for (const chunk of chunks) {
      data.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const topic = this.userData.topic.replace(/[^a-zA-Z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
    const prefix = `${Date.now()}-${this.#h265DiagnosticInstanceId}-${topic}`;
    await Promise.all([
      bridges.storageBridge.put(H265_DIAGNOSTIC_DATASTORE, `${prefix}.h265`, data),
      bridges.storageBridge.put(
        H265_DIAGNOSTIC_DATASTORE,
        `${prefix}.txt`,
        `${error.stack ?? error.message}\nchunks=${chunks.length} bytes=${byteLength}\n`,
      ),
    ]);
    log.warn(`Saved failing H.265 GOP diagnostic as ${prefix}.h265`);
  }

  public update(): void {
    if (this.#isUpdating) {
      return;
    }
    this.#isUpdating = true;

    if (this.#textureNeedsUpdate && this.#decodedImage) {
      this.#updateTexture();
      this.#textureNeedsUpdate = false;
    }

    if (this.userData.image) {
      this.updateHeaderInfo();
    }

    if (this.#geometryNeedsUpdate && this.userData.cameraModel) {
      this.#rebuildGeometry();
      this.#geometryNeedsUpdate = false;
    }

    if (this.#materialNeedsUpdate) {
      this.#updateMaterial();
      this.#materialNeedsUpdate = false;
    }

    if (
      this.#meshNeedsUpdate &&
      this.userData.texture &&
      this.userData.geometry &&
      this.userData.material
    ) {
      this.#updateMesh();
      this.#meshNeedsUpdate = false;
    }
    this.#isUpdating = false;
  }

  #rebuildGeometry() {
    assert(this.userData.cameraModel, "Camera model must be set before geometry can be updated");
    // Dispose of current geometry if settings have changed
    this.userData.geometry?.dispose();
    this.userData.geometry = undefined;
    const settings = this.userData.settings;
    const geometry =
      settings.renderMode === "plane"
        ? this.#planeProjectionPose
          ? createPlaneProjectionGeometry(
              (this.#cameraRayGrid ??= createCameraRayGrid(this.userData.cameraModel)),
              this.#planeProjectionPose,
              settings.projectionHeight ?? 0,
              settings.projectionDistance,
            )
          : new THREE.BufferGeometry()
        : createGeometry(this.userData.cameraModel, settings);
    this.userData.geometry = geometry;
    this.#meshNeedsUpdate = true;
  }

  #updateTexture(): void {
    assert(
      this.#decodedImage,
      "Decoded image must be set before texture can be updated or created",
    );
    const decodedImage = this.#decodedImage;
    // 创建 or update bitmap texture
    if (decodedImage instanceof ImageBitmap) {
      const canvasTexture = this.userData.texture;
      if (
        canvasTexture == undefined ||
        // instanceof check allows us to switch from raw image (DataTexture) to compressed image (CanvasTexture)
        !(canvasTexture instanceof THREE.CanvasTexture) ||
        !bitmapDimensionsEqual(decodedImage, canvasTexture.image as ImageBitmap | undefined)
      ) {
        if (canvasTexture?.image instanceof ImageBitmap) {
          // don't close image if it is error image
          canvasTexture.image.close();
        }
        canvasTexture?.dispose();
        this.userData.texture = createCanvasTexture(decodedImage);
      } else {
        const previousImage = canvasTexture.image;
        canvasTexture.image = decodedImage;
        canvasTexture.needsUpdate = true;
        if (previousImage instanceof ImageBitmap && previousImage !== decodedImage) {
          this.#releaseImageBitmap(previousImage);
        }
      }
    } else {
      let dataTexture = this.userData.texture;
      if (
        dataTexture == undefined ||
        // instanceof check allows us to switch from compressed image (CanvasTexture) to raw image (DataTexture)
        !(dataTexture instanceof THREE.DataTexture) ||
        dataTexture.image.width !== decodedImage.width ||
        dataTexture.image.height !== decodedImage.height
      ) {
        dataTexture?.dispose();
        dataTexture = createDataTexture(decodedImage);
        this.userData.texture = dataTexture;
      } else {
        dataTexture.image = decodedImage;
        dataTexture.needsUpdate = true;
      }
    }
    this.#materialNeedsUpdate = true;
  }

  #releaseImageBitmap(image: ImageBitmap | ImageData): void {
    if (!(image instanceof ImageBitmap)) {
      return;
    }
    if (this.videoPlayer?.lastImageBitmap === image) {
      this.videoPlayer.lastImageBitmap = undefined;
    }
    image.close();
  }

  #updateMaterial(): void {
    if (!this.userData.material) {
      this.#initMaterial();
      this.#meshNeedsUpdate = true;
    }
    const material = this.userData.material!;

    const texture = this.userData.texture;
    if (texture) {
      material.uniforms.map = { value: texture };
    }

    tempColor = stringToRgba(tempColor, this.userData.settings.color);
    const transparent = tempColor.a < 1;
    const color = new THREE.Color(tempColor.r, tempColor.g, tempColor.b);
    const { brightness, contrast } = this.userData.settings;
    material.uniforms.color = { value: color };
    material.uniforms.brightness = { value: clampBrightness(brightness) };
    material.uniforms.contrast = { value: clampContrast(contrast) };
    material.uniforms.opacity = { value: tempColor.a };
    material.opacity = tempColor.a;
    material.transparent = transparent;
    material.depthWrite = !transparent;
    material.polygonOffset = this.userData.settings.renderMode === "plane";
    // Keep coplanar lane lines/markers in front of the projected image without z-fighting.
    material.polygonOffsetFactor = 1;
    material.polygonOffsetUnits = 1;

    if (this.#renderBehindScene) {
      material.depthWrite = false;
      material.depthTest = false;
    } else {
      material.depthTest = true;
    }

    material.needsUpdate = true;
  }

  #initMaterial(): void {
    stringToRgba(tempColor, this.userData.settings.color);
    const transparent = tempColor.a < 1;
    const color = new THREE.Color(tempColor.r, tempColor.g, tempColor.b);
    const { brightness, contrast } = this.userData.settings;
    const uniforms = {
      map: { value: this.userData.texture },
      color: { value: color },
      opacity: { value: tempColor.a },
      brightness: { value: clampBrightness(brightness) },
      contrast: { value: clampContrast(contrast) },
    };
    this.userData.material = new THREE.ShaderMaterial({
      name: `${this.userData.topic}:Material`,
      uniforms,
      side: THREE.DoubleSide,
      opacity: tempColor.a,
      transparent,
      depthWrite: !transparent,
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
    });
  }

  #updateMesh(): void {
    assert(this.userData.geometry, "Geometry must be set before mesh can be updated or created");
    assert(this.userData.material, "Material must be set before mesh can be updated or created");
    if (!this.userData.mesh) {
      this.userData.mesh = new THREE.Mesh(this.userData.geometry, this.userData.material);
      this.add(this.userData.mesh);
    } else {
      this.userData.mesh.geometry = this.userData.geometry;
      this.userData.mesh.material = this.userData.material;
    }
    this.userData.mesh.visible = this.userData.cameraModel != undefined;

    if (!this.#renderBehindScene) {
      this.userData.mesh.renderOrder = 0;
      return;
    }

    this.userData.mesh.renderOrder = -1 * Number.MAX_SAFE_INTEGER;
  }

  protected addError(key: string, message: string): void {
    if (this.isDisposed()) {
      return;
    }
    // must account for if renderable is part of `ImageMode` or `Images` scene extension
    this.renderer.settings.errors.add(IMAGE_TOPIC_PATH, key, message);
    this.renderer.settings.errors.addToTopic(this.userData.topic, key, message);
  }

  protected removeError(key: string): void {
    this.renderer.settings.errors.remove(IMAGE_TOPIC_PATH, key);
    this.renderer.settings.errors.removeFromTopic(this.userData.topic, key);
  }
}

let tempColor = { r: 0, g: 0, b: 0, a: 0 };

function createCanvasTexture(bitmap: ImageBitmap): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(
    bitmap,
    THREE.UVMapping,
    THREE.ClampToEdgeWrapping,
    THREE.ClampToEdgeWrapping,
    THREE.NearestFilter,
    THREE.LinearFilter,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  );
  texture.generateMipmaps = false;
  // Color space needs to be set to LinearSRGBColorSpace for correct color rendering on custom Shader
  texture.colorSpace = THREE.LinearSRGBColorSpace;
  return texture;
}

function createDataTexture(imageData: ImageData): THREE.DataTexture {
  const dataTexture = new THREE.DataTexture(
    imageData.data,
    imageData.width,
    imageData.height,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
    THREE.UVMapping,
    THREE.ClampToEdgeWrapping,
    THREE.ClampToEdgeWrapping,
    THREE.NearestFilter,
    THREE.LinearFilter,
    1,
    // Color space needs to be set to LinearSRGBColorSpace for correct color rendering on custom Shader
    THREE.LinearSRGBColorSpace,
  );
  dataTexture.needsUpdate = true; // ensure initial image data is displayed
  return dataTexture;
}

function createGeometry(
  cameraModel: ICameraModel,
  settings: ImageRenderableSettings,
): THREE.PlaneGeometry {
  const WIDTH_SEGMENTS = 100;
  const HEIGHT_SEGMENTS = 100;

  const width = cameraModel.width;
  const height = cameraModel.height;
  const geometry = new THREE.PlaneGeometry(1, 1, WIDTH_SEGMENTS, HEIGHT_SEGMENTS);

  const gridX1 = WIDTH_SEGMENTS + 1;
  const gridY1 = HEIGHT_SEGMENTS + 1;
  const size = gridX1 * gridY1;

  const segmentWidth = width / WIDTH_SEGMENTS;
  const segmentHeight = height / HEIGHT_SEGMENTS;

  // Use slight offset to avoid z-fighting with CameraInfo wireframe
  const EPS = 1e-3;

  // Rebuild position buffer for plane by iterating through grid and
  // projecting each pixel space x/y coordinate into 3D ray and casting out by
  // user-configured distance setting. UV coordinates are rebuilt so the
  // image is not vertically flipped
  const pixel = { x: 0, y: 0 };
  const p = { x: 0, y: 0, z: 0 };
  const vertices = new Float32Array(size * 3);
  const uvs = new Float32Array(size * 2);
  for (let iy = 0; iy < gridY1; iy++) {
    for (let ix = 0; ix < gridX1; ix++) {
      const vOffset = (iy * gridX1 + ix) * 3;
      const uvOffset = (iy * gridX1 + ix) * 2;

      pixel.x = ix * segmentWidth;
      pixel.y = iy * segmentHeight;
      projectPixel(p, pixel, cameraModel, settings);

      vertices[vOffset + 0] = p.x;
      vertices[vOffset + 1] = p.y;
      vertices[vOffset + 2] = p.z - EPS;

      uvs[uvOffset + 0] = ix / WIDTH_SEGMENTS;
      uvs[uvOffset + 1] = iy / HEIGHT_SEGMENTS;
    }
  }

  geometry.setAttribute("position", new THREE.BufferAttribute(vertices, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.attributes.position!.needsUpdate = true;
  geometry.attributes.uv!.needsUpdate = true;

  return geometry;
}

const bitmapDimensionsEqual = (a?: ImageBitmap, b?: ImageBitmap) =>
  a?.width === b?.width && a?.height === b?.height;

async function getErrorImage(width: number, height: number): Promise<ImageBitmap> {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw Error("Could not instantiate 2D canvas context");
  }

  canvas.width = width;
  canvas.height = height;

  // Draw outline
  ctx.strokeStyle = "red";
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, width, height);

  // Draw X
  ctx.strokeStyle = "red";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(width, height);
  ctx.moveTo(width, 0);
  ctx.lineTo(0, height);
  ctx.stroke();

  // 获取 updated image data
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const bitmap = await createImageBitmap(imageData, { resizeWidth: width });

  return bitmap;
}
