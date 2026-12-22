// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { H265 } from "@lichtblick/den/video";
import { H265Fmp4Muxer } from "@lichtblick/den/video/h265/Fmp4Muxer";
import { HevcNaluType } from "@lichtblick/den/video/h265/SPS";
import { fromNanoSec, Time, toNanoSec } from "@lichtblick/rostime";
import { MessageEvent, PanelExtensionContext, SettingsTreeAction, Topic } from "@lichtblick/suite";
import {
  COMPRESSED_IMAGE_DATATYPES,
  RAW_IMAGE_DATATYPES,
  COMPRESSED_VIDEO_DATATYPES,
} from "@lichtblick/suite-base/panels/ThreeDeeRender/foxglove";
import {
  COMPRESSED_IMAGE_DATATYPES as ROS_COMPRESSED_IMAGE_DATATYPES,
  IMAGE_DATATYPES as ROS_IMAGE_DATATYPES,
} from "@lichtblick/suite-base/panels/ThreeDeeRender/ros";

import { NativeH265SurfaceController } from "./NativeH265SurfaceController";
import { NativeSurfaceOverlayTracker } from "./NativeSurfaceOverlayTracker";
import { WebCodecsTrackDecoder } from "./WebCodecsTrackDecoder";
import { DirectH265VideoConfig } from "./types";

type Props = { context: PanelExtensionContext };
type DirectFrameFormat = "h265" | "jpeg";
type DirectFrame = { data: Uint8Array; format: DirectFrameFormat; timestampMicros: number };
type QueueSegment = { data: ArrayBuffer; decodeTime: number; queuedAt: number };
type H265PlaybackBackend =
  | "native"
  | "detecting-track"
  | "waiting-track-keyframe"
  | "webcodecs-track"
  | "mse";
const MAX_QUEUED_SEGMENTS = 60;
const MAX_QUEUED_BYTES = 16 * 1024 * 1024;
const CATCH_UP_PENDING_SEGMENTS = 12;
const MAX_BUFFERED_SECONDS = 4;
const TARGET_LIVE_LATENCY_SECONDS = 0.5;
const SMOOTH_CATCH_UP_THRESHOLD_SECONDS = 0.75;
const HARD_CATCH_UP_THRESHOLD_SECONDS = 2;
const CATCH_UP_PLAYBACK_RATE = 1.08;
const SOURCEOPEN_TIMEOUT_MS = 5_000;
const SLOW_MUX_THRESHOLD_MS = 5;
const SLOW_APPEND_THRESHOLD_MS = 20;
const LONG_QUEUE_WAIT_THRESHOLD_MS = 20;
const LONG_VIDEO_WAIT_THRESHOLD_MS = 50;
const STALLED_LOG_INTERVAL_MS = 1_000;
const PERFORMANCE_LOG_INTERVAL_MS = 1_000;
const WAITING_LOG_INTERVAL_MS = 1_000;
const MAX_SEGMENTS_PER_APPEND = 4;
const MIN_STARTUP_BUFFER_SECONDS = 0.25;
const STALL_RECOVERY_TIMEOUT_MS = 1_500;
const TRACK_LIVENESS_CHECK_INTERVAL_MS = 500;
const TRACK_INPUT_ACTIVE_WINDOW_MS = 1_000;
const TRACK_PIPELINE_STALL_TIMEOUT_MS = 2_500;
const TRACK_PRESENTATION_STALL_TIMEOUT_MS = 3_000;
const MAX_TRACK_RUNTIME_RETRIES = 2;
const TRACK_STABLE_RETRY_RESET_MS = 10_000;
const SEEK_RANGE_LOOKBACK_NS = 15_000_000_000n;
const MAX_SEEK_GOP_FRAMES = 600;
const MAX_SEEK_GOP_BYTES = 32 * 1024 * 1024;

function logToConsole(...args: unknown[]): void {
  // This panel intentionally exposes low-level playback timings for field diagnosis.
  // eslint-disable-next-line no-restricted-syntax
  console.log(...args);
}

function concatSegments(segments: readonly Uint8Array[]): Uint8Array {
  const output = new Uint8Array(segments.reduce((size, segment) => size + segment.length, 0));
  let offset = 0;
  for (const segment of segments) {
    output.set(segment, offset);
    offset += segment.length;
  }
  return output;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  if (
    bytes.buffer instanceof ArrayBuffer &&
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength
  ) {
    return bytes.buffer;
  }
  return bytes.slice().buffer;
}

function concatArrayBuffers(buffers: readonly ArrayBuffer[]): ArrayBuffer {
  const output = new Uint8Array(buffers.reduce((size, buffer) => size + buffer.byteLength, 0));
  let offset = 0;
  for (const buffer of buffers) {
    output.set(new Uint8Array(buffer), offset);
    offset += buffer.byteLength;
  }
  return output.buffer;
}

function getBufferedRanges(buffered: TimeRanges): Array<[number, number]> {
  return Array.from({ length: buffered.length }, (_, index) => [
    Number(buffered.start(index).toFixed(3)),
    Number(buffered.end(index).toFixed(3)),
  ]);
}

function toBytes(value: unknown): Uint8Array | undefined {
  if (value instanceof Uint8Array) {
    return value;
  }
  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value);
  }
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  if (Array.isArray(value)) {
    return new Uint8Array(value);
  }
  return undefined;
}

function isDirectVideoTopic(topic: Topic): boolean {
  return (
    [topic.schemaName, ...(topic.convertibleTo ?? [])].some(
      (schema) =>
        COMPRESSED_VIDEO_DATATYPES.has(schema) ||
        COMPRESSED_IMAGE_DATATYPES.has(schema) ||
        RAW_IMAGE_DATATYPES.has(schema) ||
        ROS_COMPRESSED_IMAGE_DATATYPES.has(schema) ||
        ROS_IMAGE_DATATYPES.has(schema),
    ) || /(?:h265|hevc|jpg|jpeg)/i.test(topic.name)
  );
}

function trimBuffered(sourceBuffer: SourceBuffer, video: HTMLVideoElement): boolean {
  if (sourceBuffer.updating || sourceBuffer.buffered.length === 0) {
    return false;
  }
  const currentTime = video.currentTime;
  if (!Number.isFinite(currentTime)) {
    return false;
  }
  const start = sourceBuffer.buffered.start(0);
  const end = Math.min(sourceBuffer.buffered.end(0), currentTime - MAX_BUFFERED_SECONDS);
  if (end <= start + 0.05) {
    return false;
  }
  sourceBuffer.remove(start, end);
  return true;
}

function catchUpToLiveEdge(sourceBuffer: SourceBuffer, video: HTMLVideoElement): void {
  if (sourceBuffer.buffered.length === 0 || !Number.isFinite(video.currentTime)) {
    return;
  }
  if (video.paused) {
    return;
  }
  const end = sourceBuffer.buffered.end(sourceBuffer.buffered.length - 1);
  const latency = end - video.currentTime;
  if (latency >= HARD_CATCH_UP_THRESHOLD_SECONDS) {
    try {
      video.playbackRate = 1;
      video.currentTime = Math.max(0, end - TARGET_LIVE_LATENCY_SECONDS);
    } catch {
      // The media element may be detached while a topic is being changed.
    }
    return;
  }
  video.playbackRate = latency >= SMOOTH_CATCH_UP_THRESHOLD_SECONDS ? CATCH_UP_PLAYBACK_RATE : 1;
}

function decoderConfigKey(config: VideoDecoderConfig): string {
  return [
    config.codec,
    config.codedWidth ?? 0,
    config.codedHeight ?? 0,
    config.displayAspectWidth ?? 0,
    config.displayAspectHeight ?? 0,
  ].join(":");
}

function isQuotaExceededError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "QuotaExceededError";
}

function getMediaError(video: HTMLVideoElement): { code: number; message: string } | undefined {
  const error = video.error;
  if (!error) {
    return undefined;
  }
  return { code: error.code, message: error.message };
}

function getMessage(event: MessageEvent): DirectFrame | undefined {
  const message = event.message as { data?: unknown; format?: unknown; encoding?: unknown };
  const formatValue =
    typeof message.format === "string" && message.format.trim() !== ""
      ? message.format
      : typeof message.encoding === "string"
        ? message.encoding
        : "";
  const data = toBytes(message.data);
  if (data == undefined || data.length === 0) {
    return undefined;
  }
  const format = formatValue.trim().toLowerCase();
  const isH265 =
    format === "h265" || format === "hevc" || format.endsWith("/h265") || format.endsWith("/hevc");
  const isJpeg =
    format === "jpg" ||
    format === "jpeg" ||
    format === "image/jpg" ||
    format === "image/jpeg" ||
    format.startsWith("image/jpg;") ||
    format.startsWith("image/jpeg;") ||
    (format === "" && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff);
  if (!isH265 && !isJpeg) {
    return undefined;
  }
  const receiveTime = event.receiveTime as unknown as { sec: number; nsec: number };
  return {
    data,
    format: isH265 ? "h265" : "jpeg",
    timestampMicros: receiveTime.sec * 1_000_000 + receiveTime.nsec / 1_000,
  };
}

function getTopicEvents(events: readonly MessageEvent[], topic: string): MessageEvent[] {
  return events.filter((event) => event.topic === topic);
}

function findLatestH265KeyframeIndex(events: readonly MessageEvent[]): number {
  for (let index = events.length - 1; index >= 0; index--) {
    const message = getMessage(events[index]!);
    if (message?.format === "h265" && H265.IsKeyframe(message.data)) {
      return index;
    }
  }
  return -1;
}

function hasH265ParameterSets(data: Uint8Array): boolean {
  return (
    H265.GetFirstNALUOfType(data, HevcNaluType.VPS_NUT) != undefined &&
    H265.GetFirstNALUOfType(data, HevcNaluType.SPS_NUT) != undefined &&
    H265.GetFirstNALUOfType(data, HevcNaluType.PPS_NUT) != undefined
  );
}

export function DirectH265Video({ context }: Props): React.JSX.Element {
  const { t } = useTranslation("panels");
  const [config, setConfig] = useState<DirectH265VideoConfig>(() => ({
    topic: (context.initialState as Partial<DirectH265VideoConfig> | undefined)?.topic ?? "",
    playbackBackend:
      (context.initialState as Partial<DirectH265VideoConfig> | undefined)?.playbackBackend ??
      "auto",
  }));
  const [topics, setTopics] = useState<readonly Topic[]>([]);
  const [renderMode, setRenderMode] = useState<DirectFrameFormat>("h265");
  const [isPlaying, setIsPlaying] = useState(false);
  const [showPausedPreview, setShowPausedPreview] = useState(false);
  const [status, setStatus] = useState("Select an H.265/JPEG topic");
  const [nativeSurfaceActive, setNativeSurfaceActive] = useState(false);
  const [nativeFrameDiagnostics, setNativeFrameDiagnostics] = useState<
    { received: number; filtered: number; sent: number } | undefined
  >();
  const nativeFrameCountersRef = useRef({ received: 0, filtered: 0, sent: 0, lastUpdateAt: 0 });
  const videoRef = useRef<HTMLVideoElement>(ReactNull);
  const pausedPreviewCanvasRef = useRef<HTMLCanvasElement>(ReactNull);
  const imageRef = useRef<HTMLImageElement>(ReactNull);
  const nativeSurfacePlaceholderRef = useRef<HTMLDivElement>(ReactNull);
  const nativeSurfaceControllerRef = useRef<NativeH265SurfaceController>();
  const mediaSourceRef = useRef<MediaSource>();
  const sourceBufferRef = useRef<SourceBuffer>();
  const objectUrlRef = useRef<string>();
  const muxerRef = useRef<H265Fmp4Muxer>();
  const queueRef = useRef<QueueSegment[]>([]);
  const playbackGenerationRef = useRef(0);
  const flushQueueRef = useRef<(() => void) | undefined>();
  const resetPlaybackRef = useRef<(() => void) | undefined>();
  const imageUrlRef = useRef<string>();
  const activeFormatRef = useRef<DirectFrameFormat>();
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const waitingForParamSetsRef = useRef(false);
  const imageLoadingRef = useRef(false);
  const h265BackendRef = useRef<H265PlaybackBackend>();
  const webCodecsTrackSupportRef = useRef<"unknown" | "supported" | "unsupported">("unknown");
  const webCodecsTrackDecoderRef = useRef<WebCodecsTrackDecoder>();
  const webCodecsInitFramesRef = useRef<DirectFrame[]>([]);
  const webCodecsTrackConfigKeyRef = useRef<string>();
  const trackNeedsDecoderReconfigureRef = useRef(false);
  const trackSessionMseFallbackRef = useRef(false);
  const trackRuntimeRetryCountRef = useRef(0);
  const trackStartedAtRef = useRef<number>();
  const lastTrackInputAtRef = useRef<number>();
  const lastTrackDecoderOutputAtRef = useRef<number>();
  const lastTrackWriteAtRef = useRef<number>();
  const lastTrackPresentedAtRef = useRef<number>();
  // A seek may only provide a delta frame through backfill. Keep the last presented frame while
  // waiting for a random-access point instead of tearing down the visible media element first.
  const seekPendingResetRef = useRef(false);
  const seekNeedsFrameRef = useRef(false);
  const seekReplayGenerationRef = useRef(0);
  const seekRangeCancelRef = useRef<(() => void) | undefined>();
  const capturePausedSeekFramesRef = useRef(false);
  const handleTrackFailureRef = useRef<
    ((error: Error, scope: "decoder" | "track") => void) | undefined
  >();

  const topicOptions = useMemo(() => {
    const names = topics.filter(isDirectVideoTopic).map((topic) => topic.name);
    if (config.topic && !names.includes(config.topic)) {
      names.unshift(config.topic);
    }
    return names.map((value) => ({ label: value, value }));
  }, [config.topic, topics]);

  useEffect(() => {
    context.saveState(config);
    context.setDefaultPanelTitle(config.topic || undefined);
  }, [config, context]);

  useEffect(() => {
    context.updatePanelSettingsEditor({
      actionHandler: (action: SettingsTreeAction) => {
        if (
          action.action === "update" &&
          action.payload.path[0] === "general" &&
          action.payload.path[1] === "topic"
        ) {
          setConfig((previous) => ({ ...previous, topic: String(action.payload.value ?? "") }));
        }
        if (
          action.action === "update" &&
          action.payload.path[0] === "general" &&
          action.payload.path[1] === "playbackBackend"
        ) {
          setConfig((previous) => ({
            ...previous,
            playbackBackend: action.payload.value as DirectH265VideoConfig["playbackBackend"],
          }));
        }
      },
      nodes: {
        general: {
          fields: {
            topic: {
              label: t("directH265VideoTopic"),
              input: "select",
              value: config.topic,
              options: topicOptions,
            },
            playbackBackend: {
              label: "H.265 playback backend",
              input: "select",
              value: config.playbackBackend ?? "auto",
              options: [
                { label: "Auto (native when available)", value: "auto" },
                { label: "Native mpv hardware decode", value: "native" },
                { label: "Browser WebCodecs/MSE", value: "browser" },
              ],
            },
          },
        },
      },
    });
  }, [config.playbackBackend, config.topic, context, t, topicOptions]);

  useEffect(() => {
    if (config.playbackBackend === "browser" || !config.topic) {
      setNativeSurfaceActive(false);
      return;
    }
    const controller = new NativeH265SurfaceController({
      preferNative: config.playbackBackend === "native",
      onReady: () => {
        if (nativeSurfaceControllerRef.current !== controller) {
          return;
        }
        resetPlaybackRef.current?.();
        h265BackendRef.current = "native";
        setNativeSurfaceActive(true);
      },
      onStatus: setStatus,
      onFailure: (reason) => {
        if (nativeSurfaceControllerRef.current !== controller) {
          return;
        }
        setNativeSurfaceActive(false);
        if (config.playbackBackend === "native") {
          setStatus(`Native H.265 unavailable: ${reason}`);
        } else {
          logToConsole(
            "[DirectH265Video] native surface unavailable; using browser backend",
            reason,
          );
        }
      },
    });
    nativeSurfaceControllerRef.current = controller;
    void controller.start().catch((error: unknown) => {
      if (nativeSurfaceControllerRef.current === controller) {
        setNativeSurfaceActive(false);
        if (config.playbackBackend === "native") {
          setStatus(
            `Native H.265 unavailable: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    });
    return () => {
      controller.dispose();
      if (nativeSurfaceControllerRef.current === controller) {
        nativeSurfaceControllerRef.current = undefined;
      }
      setNativeSurfaceActive(false);
    };
  }, [config.playbackBackend, config.topic]);

  useEffect(() => {
    const placeholder = nativeSurfacePlaceholderRef.current;
    const controller = nativeSurfaceControllerRef.current;
    if (!placeholder || !controller) {
      return;
    }
    let animationFrame: number | undefined;
    const updateLayout = (): void => {
      animationFrame = undefined;
      const rect = placeholder.getBoundingClientRect();
      controller.updateLayout({
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        visible:
          nativeSurfaceActive &&
          document.visibilityState === "visible" &&
          rect.width > 0 &&
          rect.height > 0 &&
          !overlayTracker.isOccluding(rect),
      });
      if (!document.hidden) {
        animationFrame = window.requestAnimationFrame(updateLayout);
      }
    };
    const scheduleLayout = (): void => {
      if (document.hidden) {
        // 窗口隐藏（如最小化）时 rAF 被暂停，永远等不到下一帧；同步下发一次
        // visible=false，让主进程及时隐藏 native surface。
        if (animationFrame != undefined) {
          window.cancelAnimationFrame(animationFrame);
        }
        updateLayout();
        return;
      }
      animationFrame ??= window.requestAnimationFrame(updateLayout);
    };
    // native surface 是整个 Chromium 内容之上的原生窗口，DOM 弹层（MUI 菜单/下拉/对话框）
    // 永远画不过它；弹层与占位区相交时必须把 surface 让出去。
    const overlayTracker = new NativeSurfaceOverlayTracker(scheduleLayout);
    const observer = new ResizeObserver(scheduleLayout);
    observer.observe(placeholder);
    window.addEventListener("resize", scheduleLayout);
    document.addEventListener("visibilitychange", scheduleLayout);
    overlayTracker.start();
    scheduleLayout();
    return () => {
      overlayTracker.stop();
      observer.disconnect();
      window.removeEventListener("resize", scheduleLayout);
      document.removeEventListener("visibilitychange", scheduleLayout);
      if (animationFrame != undefined) {
        window.cancelAnimationFrame(animationFrame);
      }
    };
  }, [nativeSurfaceActive]);

  useEffect(() => {
    seekReplayGenerationRef.current += 1;
    seekRangeCancelRef.current?.();
    seekRangeCancelRef.current = undefined;
    capturePausedSeekFramesRef.current = false;
    setShowPausedPreview(false);
    webCodecsTrackSupportRef.current = "unknown";
    trackSessionMseFallbackRef.current = false;
    trackRuntimeRetryCountRef.current = 0;
    const reset = (): void => {
      logToConsole("[DirectH265Video] reset playback", {
        topic: config.topic,
        generation: playbackGenerationRef.current,
      });
      playbackGenerationRef.current += 1;
      nativeSurfaceControllerRef.current?.reset();
      const video = videoRef.current;
      video?.pause();
      webCodecsTrackDecoderRef.current?.close();
      webCodecsTrackDecoderRef.current = undefined;
      webCodecsInitFramesRef.current = [];
      webCodecsTrackConfigKeyRef.current = undefined;
      trackNeedsDecoderReconfigureRef.current = false;
      trackStartedAtRef.current = undefined;
      lastTrackInputAtRef.current = undefined;
      lastTrackDecoderOutputAtRef.current = undefined;
      lastTrackWriteAtRef.current = undefined;
      lastTrackPresentedAtRef.current = undefined;
      h265BackendRef.current = undefined;
      seekPendingResetRef.current = false;
      seekNeedsFrameRef.current = false;
      const sourceBuffer = sourceBufferRef.current;
      if (sourceBuffer?.updating === true) {
        try {
          sourceBuffer.abort();
        } catch {
          // The MediaSource may already be closing during panel unmount.
        }
      }
      sourceBufferRef.current = undefined;
      flushQueueRef.current = undefined;
      mediaSourceRef.current = undefined;
      muxerRef.current = undefined;
      queueRef.current = [];
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
      }
      objectUrlRef.current = undefined;
      if (imageUrlRef.current) {
        URL.revokeObjectURL(imageUrlRef.current);
      }
      imageUrlRef.current = undefined;
      imageRef.current?.removeAttribute("src");
      activeFormatRef.current = undefined;
      waitingForParamSetsRef.current = false;
      imageLoadingRef.current = false;
      setRenderMode("h265");
      if (video) {
        video.playbackRate = 1;
        // The DOM API requires null to detach a MediaStream.
        // eslint-disable-next-line no-restricted-syntax
        video.srcObject = null;
      }
      video?.removeAttribute("src");
      video?.load();
      setStatus(config.topic ? "Waiting for H.265/JPEG frames…" : "Select an H.265/JPEG topic");
    };
    resetPlaybackRef.current = reset;
    reset();
    return () => {
      reset();
      if (resetPlaybackRef.current === reset) {
        resetPlaybackRef.current = undefined;
      }
    };
  }, [config.topic]);

  useEffect(() => {
    context.watch("topics");
    context.watch("currentFrame");
    context.watch("currentTime");
    context.watch("didSeek");
    context.watch("isPlaying");
    context.watch("startTime");
    let performanceSummary:
      | {
          startedAt: number;
          muxCount: number;
          slowMuxCount: number;
          maxMuxMs: number;
          appendCount: number;
          slowAppendCount: number;
          maxAppendMs: number;
          maxQueueWaitMs: number;
          appendedBytes: number;
          appendedSegments: number;
          queueLength: number;
          buffered: Array<[number, number]>;
        }
      | undefined;
    let performanceSummaryTimer: ReturnType<typeof setTimeout> | undefined;
    const schedulePerformanceSummary = (): void => {
      if (performanceSummaryTimer != undefined) {
        return;
      }
      performanceSummaryTimer = setTimeout(() => {
        performanceSummaryTimer = undefined;
        const summary = performanceSummary;
        performanceSummary = undefined;
        if (!summary || (summary.slowMuxCount === 0 && summary.slowAppendCount === 0)) {
          return;
        }
        logToConsole("[DirectH265Video] performance summary", {
          windowMs: Number((performance.now() - summary.startedAt).toFixed(2)),
          muxCount: summary.muxCount,
          slowMuxCount: summary.slowMuxCount,
          maxMuxMs: Number(summary.maxMuxMs.toFixed(2)),
          appendCount: summary.appendCount,
          slowAppendCount: summary.slowAppendCount,
          maxAppendMs: Number(summary.maxAppendMs.toFixed(2)),
          maxQueueWaitMs: Number(summary.maxQueueWaitMs.toFixed(2)),
          appendedBytes: summary.appendedBytes,
          appendedSegments: summary.appendedSegments,
          queueLength: summary.queueLength,
          buffered: summary.buffered,
        });
      }, PERFORMANCE_LOG_INTERVAL_MS);
    };
    const recordMuxPerformance = (muxMs: number): void => {
      const summary = (performanceSummary ??= {
        startedAt: performance.now(),
        muxCount: 0,
        slowMuxCount: 0,
        maxMuxMs: 0,
        appendCount: 0,
        slowAppendCount: 0,
        maxAppendMs: 0,
        maxQueueWaitMs: 0,
        appendedBytes: 0,
        appendedSegments: 0,
        queueLength: 0,
        buffered: [],
      });
      summary.muxCount += 1;
      summary.maxMuxMs = Math.max(summary.maxMuxMs, muxMs);
      if (muxMs > SLOW_MUX_THRESHOLD_MS) {
        summary.slowMuxCount += 1;
      }
      schedulePerformanceSummary();
    };
    const recordAppendPerformance = (
      appendMs: number,
      queueWaitMs: number,
      bytes: number,
      segmentCount: number,
      queueLength: number,
      buffered: Array<[number, number]>,
    ): void => {
      const summary = (performanceSummary ??= {
        startedAt: performance.now(),
        muxCount: 0,
        slowMuxCount: 0,
        maxMuxMs: 0,
        appendCount: 0,
        slowAppendCount: 0,
        maxAppendMs: 0,
        maxQueueWaitMs: 0,
        appendedBytes: 0,
        appendedSegments: 0,
        queueLength: 0,
        buffered: [],
      });
      summary.appendCount += 1;
      summary.appendedBytes += bytes;
      summary.appendedSegments += segmentCount;
      summary.maxAppendMs = Math.max(summary.maxAppendMs, appendMs);
      summary.maxQueueWaitMs = Math.max(summary.maxQueueWaitMs, queueWaitMs);
      summary.queueLength = queueLength;
      summary.buffered = buffered;
      if (appendMs > SLOW_APPEND_THRESHOLD_MS || queueWaitMs > LONG_QUEUE_WAIT_THRESHOLD_MS) {
        summary.slowAppendCount += 1;
      }
      schedulePerformanceSummary();
    };
    const processMseMessage = (message: DirectFrame): void => {
      let muxer = muxerRef.current;
      if (!muxer) {
        muxer = new H265Fmp4Muxer();
        muxerRef.current = muxer;
      }
      const decodeTime = muxer.decodeTime();
      const muxStart = performance.now();
      const segments = muxer.push(message.data, message.timestampMicros);
      const muxMs = performance.now() - muxStart;
      if (segments.length === 0) {
        if (!waitingForParamSetsRef.current) {
          waitingForParamSetsRef.current = true;
          logToConsole("[DirectH265Video] H265 frame waiting for VPS/SPS/PPS", {
            inputBytes: message.data.byteLength,
            muxMs: Number(muxMs.toFixed(2)),
          });
        }
        return;
      }
      const frameSegment = toArrayBuffer(concatSegments(segments));
      recordMuxPerformance(muxMs);
      const videoElement = videoRef.current;
      if (!videoElement) {
        return;
      }
      if (mediaSourceRef.current == undefined) {
        if (typeof MediaSource === "undefined" || !MediaSource.isTypeSupported(muxer.mimeType())) {
          logToConsole("[DirectH265Video] MediaSource codec unsupported", {
            mimeType: muxer.mimeType(),
          });
          setStatus(`This browser does not support ${muxer.mimeType()} via MediaSource`);
          return;
        }
        logToConsole("[DirectH265Video] create MediaSource", { mimeType: muxer.mimeType() });
        const mediaSource = new MediaSource();
        const playbackGeneration = playbackGenerationRef.current;
        mediaSourceRef.current = mediaSource;
        objectUrlRef.current = URL.createObjectURL(mediaSource);
        videoElement.src = objectUrlRef.current;
        const sourceOpenTimeoutId = setTimeout(() => {
          if (playbackGeneration === playbackGenerationRef.current) {
            logToConsole("[DirectH265Video] MediaSource sourceopen timeout");
            resetPlaybackRef.current?.();
          }
        }, SOURCEOPEN_TIMEOUT_MS);
        mediaSource.addEventListener(
          "sourceopen",
          () => {
            clearTimeout(sourceOpenTimeoutId);
            if (
              playbackGeneration !== playbackGenerationRef.current ||
              mediaSourceRef.current !== mediaSource
            ) {
              return;
            }
            try {
              const sourceBuffer = mediaSource.addSourceBuffer(muxer.mimeType());
              sourceBufferRef.current = sourceBuffer;
              let playbackStarted = false;
              let pendingAppend:
                | {
                    startedAt: number;
                    queuedAt: number;
                    bytes: number;
                    segmentCount: number;
                  }
                | undefined;
              const maybeStartPlayback = (): void => {
                const isPausedSeekPreview =
                  capturePausedSeekFramesRef.current && !isPlayingRef.current;
                if (!isPlayingRef.current && !isPausedSeekPreview) {
                  setStatus("Paused");
                  return;
                }
                if (playbackStarted || sourceBuffer.buffered.length === 0) {
                  return;
                }
                const bufferedStart = sourceBuffer.buffered.start(0);
                const bufferedEnd = sourceBuffer.buffered.end(sourceBuffer.buffered.length - 1);
                if (
                  !isPausedSeekPreview &&
                  bufferedEnd - Math.max(videoElement.currentTime, bufferedStart) <
                    MIN_STARTUP_BUFFER_SECONDS
                ) {
                  return;
                }
                playbackStarted = true;
                setStatus(
                  isPausedSeekPreview ? "Rendering seeked H.265 frame…" : "Backend: MSE fallback",
                );
                void videoElement.play().catch((error: unknown) => {
                  playbackStarted = false;
                  logToConsole("[DirectH265Video] video.play failed", error);
                });
              };
              const recoverPlayback = (reason: string, error?: unknown): void => {
                const mediaError = getMediaError(videoElement);
                if (videoRef.current !== videoElement || sourceBufferRef.current !== sourceBuffer) {
                  return;
                }
                logToConsole("[DirectH265Video] reset playback session", {
                  reason,
                  error,
                  mediaError,
                  buffered: getBufferedRanges(sourceBuffer.buffered),
                });
                resetPlaybackRef.current?.();
                setStatus("H.265 playback interrupted; waiting for the next keyframe…");
              };
              const flushQueue = (): void => {
                if (sourceBufferRef.current !== sourceBuffer || sourceBuffer.updating) {
                  return;
                }
                if (getMediaError(videoElement)) {
                  recoverPlayback(
                    "flush skipped because the media element is already in error state",
                  );
                  return;
                }
                catchUpToLiveEdge(sourceBuffer, videoElement);
                if (trimBuffered(sourceBuffer, videoElement)) {
                  return;
                }
                const first = queueRef.current[0];
                if (!first) {
                  return;
                }
                const batch = queueRef.current.slice(0, MAX_SEGMENTS_PER_APPEND);
                const data =
                  batch.length === 1
                    ? first.data
                    : concatArrayBuffers(batch.map((segment) => segment.data));
                try {
                  pendingAppend = {
                    startedAt: performance.now(),
                    queuedAt: first.queuedAt,
                    bytes: data.byteLength,
                    segmentCount: batch.length,
                  };
                  sourceBuffer.appendBuffer(data);
                  queueRef.current.splice(0, batch.length);
                } catch (error) {
                  pendingAppend = undefined;
                  if (isQuotaExceededError(error) && trimBuffered(sourceBuffer, videoElement)) {
                    logToConsole("[DirectH265Video] appendBuffer quota exceeded; trimmed buffer");
                    return;
                  }
                  if (isQuotaExceededError(error)) {
                    recoverPlayback("appendBuffer quota exceeded after trimming", error);
                    return;
                  }
                  // After any parser/append failure MSE requires a new random access point. Do not
                  // discard one fragment and continue with dependent delta frames.
                  recoverPlayback("appendBuffer failed", error);
                }
              };
              flushQueueRef.current = flushQueue;
              sourceBuffer.addEventListener("updateend", () => {
                const append = pendingAppend;
                pendingAppend = undefined;
                if (append) {
                  const appendMs = performance.now() - append.startedAt;
                  const queueWaitMs = append.startedAt - append.queuedAt;
                  recordAppendPerformance(
                    appendMs,
                    queueWaitMs,
                    append.bytes,
                    append.segmentCount,
                    queueRef.current.length,
                    getBufferedRanges(sourceBuffer.buffered),
                  );
                }
                if (
                  playbackGeneration === playbackGenerationRef.current &&
                  sourceBufferRef.current === sourceBuffer
                ) {
                  maybeStartPlayback();
                  flushQueue();
                }
              });
              sourceBuffer.addEventListener("error", () => {
                recoverPlayback("SourceBuffer emitted an error event");
              });
              flushQueue();
              logToConsole("[DirectH265Video] MediaSource sourceopen", {
                mimeType: muxer.mimeType(),
              });
              setStatus(isPlayingRef.current ? "Buffering H.265 via MSE fallback…" : "Paused");
            } catch (error) {
              logToConsole("[DirectH265Video] MediaSource setup failed", error);
              setStatus(error instanceof Error ? error.message : String(error));
            }
          },
          { once: true },
        );
        mediaSource.addEventListener("sourceclose", () => {
          if (playbackGeneration === playbackGenerationRef.current) {
            logToConsole("[DirectH265Video] MediaSource sourceclose");
            resetPlaybackRef.current?.();
          }
        });
      }
      const sourceBuffer = sourceBufferRef.current;
      const queuedBytes = queueRef.current.reduce(
        (total, segment) => total + segment.data.byteLength,
        0,
      );
      if (
        queueRef.current.length >= MAX_QUEUED_SEGMENTS ||
        queuedBytes + frameSegment.byteLength > MAX_QUEUED_BYTES
      ) {
        logToConsole("[DirectH265Video] encoded queue overloaded; reset at GOP boundary", {
          incomingBytes: frameSegment.byteLength,
          queueBytes: queuedBytes,
          queueLength: queueRef.current.length,
        });
        resetPlaybackRef.current?.();
        activeFormatRef.current = "h265";
        setRenderMode("h265");
        setStatus("H.265 queue overloaded; waiting for the next keyframe…");

        // Re-process the current access unit only when it is independently decodable. This avoids
        // waiting a full GOP when the frame that crossed the budget is itself a random access point.
        if (H265.IsKeyframe(message.data) && frameSegment.byteLength <= MAX_QUEUED_BYTES) {
          processMseMessage(message);
        }
        return;
      }
      queueRef.current.push({ data: frameSegment, decodeTime, queuedAt: performance.now() });
      if (sourceBuffer && !sourceBuffer.updating) {
        flushQueueRef.current?.();
      }
    };
    const handleTrackFailure = (error: Error, scope: "decoder" | "track"): void => {
      if (
        h265BackendRef.current !== "webcodecs-track" &&
        h265BackendRef.current !== "waiting-track-keyframe"
      ) {
        return;
      }
      const retryCount = ++trackRuntimeRetryCountRef.current;
      logToConsole("[DirectH265Video] WebCodecs track runtime failure", {
        error,
        scope,
        retryCount,
      });
      lastTrackInputAtRef.current = undefined;
      lastTrackDecoderOutputAtRef.current = undefined;
      lastTrackWriteAtRef.current = undefined;
      lastTrackPresentedAtRef.current = undefined;

      if (retryCount > MAX_TRACK_RUNTIME_RETRIES) {
        trackSessionMseFallbackRef.current = true;
        h265BackendRef.current = "mse";
        webCodecsTrackDecoderRef.current?.close();
        webCodecsTrackDecoderRef.current = undefined;
        webCodecsTrackConfigKeyRef.current = undefined;
        setStatus("WebCodecs track repeatedly failed; using MSE at the next keyframe…");
        return;
      }

      trackNeedsDecoderReconfigureRef.current = scope === "decoder";
      if (scope === "track") {
        webCodecsTrackDecoderRef.current?.close();
        webCodecsTrackDecoderRef.current = undefined;
        webCodecsTrackConfigKeyRef.current = undefined;
      }
      h265BackendRef.current = "waiting-track-keyframe";
      setStatus(
        `WebCodecs track interrupted; retry ${retryCount}/${MAX_TRACK_RUNTIME_RETRIES} at the next keyframe…`,
      );
    };
    handleTrackFailureRef.current = handleTrackFailure;

    const createTrackDecoder = (
      video: HTMLVideoElement,
      decoderConfig: VideoDecoderConfig,
    ): void => {
      h265BackendRef.current = "detecting-track";
      const playbackGeneration = playbackGenerationRef.current;
      setStatus("Checking WebCodecs video-track playback support…");
      void WebCodecsTrackDecoder.Create(video, decoderConfig, {
        isCurrent: () =>
          playbackGeneration === playbackGenerationRef.current && videoRef.current === video,
        onDecoderOutput: (frame) => {
          if (playbackGeneration === playbackGenerationRef.current) {
            lastTrackDecoderOutputAtRef.current = performance.now();
            if (capturePausedSeekFramesRef.current && !isPlayingRef.current) {
              try {
                const canvas = pausedPreviewCanvasRef.current;
                const width = frame.displayWidth > 0 ? frame.displayWidth : frame.codedWidth;
                const height = frame.displayHeight > 0 ? frame.displayHeight : frame.codedHeight;
                const canvasContext = canvas?.getContext("2d");
                if (canvas && canvasContext && width > 0 && height > 0) {
                  if (canvas.width !== width || canvas.height !== height) {
                    canvas.width = width;
                    canvas.height = height;
                  }
                  canvasContext.drawImage(frame, 0, 0, width, height);
                  setShowPausedPreview(true);
                  setStatus("Paused at seeked H.265 frame");
                }
              } catch (error) {
                logToConsole("[DirectH265Video] failed to draw paused seek preview", error);
              }
            }
          }
        },
        onError: (error, scope) => {
          if (playbackGeneration === playbackGenerationRef.current) {
            handleTrackFailure(error, scope);
          }
        },
        onFrame: () => {
          if (playbackGeneration !== playbackGenerationRef.current) {
            return;
          }
          const now = performance.now();
          lastTrackWriteAtRef.current = now;
          if (
            trackStartedAtRef.current != undefined &&
            now - trackStartedAtRef.current >= TRACK_STABLE_RETRY_RESET_MS
          ) {
            trackRuntimeRetryCountRef.current = 0;
          }
          setStatus("Backend: WebCodecs Track");
        },
        onQueueReset: () => {
          if (playbackGeneration === playbackGenerationRef.current) {
            setStatus("WebCodecs decoder overloaded; waiting for the next keyframe…");
          }
        },
      }).then((result) => {
        if (playbackGeneration !== playbackGenerationRef.current) {
          result.decoder?.close();
          return;
        }
        const pendingFrames = webCodecsInitFramesRef.current;
        webCodecsInitFramesRef.current = [];
        if (!result.decoder) {
          webCodecsTrackSupportRef.current = "unsupported";
          h265BackendRef.current = "mse";
          logToConsole("[DirectH265Video] WebCodecs track unsupported; using MSE", {
            reason: result.reason,
          });
          setStatus(`Backend: MSE fallback (${result.reason})`);
          for (const pendingFrame of pendingFrames) {
            processMseMessage(pendingFrame);
          }
          return;
        }

        const now = performance.now();
        webCodecsTrackSupportRef.current = "supported";
        webCodecsTrackDecoderRef.current = result.decoder;
        webCodecsTrackConfigKeyRef.current = decoderConfigKey(decoderConfig);
        trackNeedsDecoderReconfigureRef.current = false;
        trackStartedAtRef.current = now;
        lastTrackInputAtRef.current = undefined;
        lastTrackDecoderOutputAtRef.current = now;
        lastTrackWriteAtRef.current = now;
        lastTrackPresentedAtRef.current = now;
        h265BackendRef.current = "webcodecs-track";
        video.playbackRate = 1;
        void (async () => {
          for (const pendingFrame of pendingFrames) {
            if (!(await result.decoder.waitForDecodeCapacity())) {
              return;
            }
            const accepted = result.decoder.decode(
              pendingFrame.data,
              pendingFrame.timestampMicros,
              H265.IsKeyframe(pendingFrame.data) ? "key" : "delta",
            );
            if (accepted) {
              lastTrackInputAtRef.current = performance.now();
            }
          }
        })();
        if (isPlayingRef.current) {
          void video.play().catch((error: unknown) => {
            logToConsole("[DirectH265Video] WebCodecs track video.play failed", error);
          });
        }
      });
    };

    const updateNativeFrameDiagnostics = (): void => {
      const now = performance.now();
      const counters = nativeFrameCountersRef.current;
      if (now - counters.lastUpdateAt < 250) {
        return;
      }
      counters.lastUpdateAt = now;
      if (nativeSurfaceControllerRef.current != undefined) {
        setNativeFrameDiagnostics({
          received: counters.received,
          filtered: counters.filtered,
          sent: counters.sent,
        });
      }
    };

    const processTrackMessage = (message: DirectFrame, isKeyframe: boolean): void => {
      const chunkType = isKeyframe ? "key" : "delta";
      const nativeSurface = nativeSurfaceControllerRef.current;

      if (nativeSurface?.isActive() === true) {
        h265BackendRef.current = "native";
        nativeSurface.sendAccessUnit({
          data: message.data,
          timestampMicros: message.timestampMicros,
          keyframe: isKeyframe,
          // Parameter-set scanning is only needed for the first random-access
          // unit after a native session reset. Repeating three full NAL scans
          // for every normal frame keeps the renderer busy even though MPV
          // already owns the actual decode/render path.
          hasParameterSets:
            !nativeSurface.isWaitingForKeyframe() || hasH265ParameterSets(message.data),
        });
        nativeFrameCountersRef.current.sent++;
        updateNativeFrameDiagnostics();
        if (isKeyframe) {
          seekNeedsFrameRef.current = false;
        }
        return;
      }
      if (config.playbackBackend === "native" && nativeSurface != undefined) {
        return;
      }

      // Backfill returns only the latest access unit, which is often a delta frame. Do not feed
      // that frame into a fresh MSE/decoder session. Keep the old picture until the next keyframe,
      // then rebuild the session from that independently decodable access unit.
      if (seekPendingResetRef.current) {
        if (!isKeyframe) {
          return;
        }
        seekPendingResetRef.current = false;
        resetPlaybackRef.current?.();
        seekNeedsFrameRef.current = true;
        activeFormatRef.current = "h265";
        setRenderMode("h265");
      }

      let backend = h265BackendRef.current;

      if (
        backend === "mse" ||
        trackSessionMseFallbackRef.current ||
        webCodecsTrackSupportRef.current === "unsupported"
      ) {
        h265BackendRef.current = "mse";
        processMseMessage(message);
        if (isKeyframe) {
          seekNeedsFrameRef.current = false;
        }
        return;
      }
      if (backend === "webcodecs-track") {
        const decoder = webCodecsTrackDecoderRef.current;
        if (!decoder) {
          handleTrackFailure(new Error("WebCodecs track decoder is missing"), "track");
          return;
        }
        if (isKeyframe) {
          const nextConfig = H265.ParseDecoderConfig(message.data);
          if (nextConfig && decoderConfigKey(nextConfig) !== webCodecsTrackConfigKeyRef.current) {
            if (!decoder.reconfigure(nextConfig)) {
              return;
            }
            webCodecsTrackConfigKeyRef.current = decoderConfigKey(nextConfig);
            trackStartedAtRef.current = performance.now();
            setStatus("H.265 stream configuration changed; decoder rebuilt on the current track…");
          }
        }
        if (decoder.decode(message.data, message.timestampMicros, chunkType)) {
          lastTrackInputAtRef.current = performance.now();
          if (isKeyframe) {
            seekNeedsFrameRef.current = false;
          }
        }
        return;
      }
      if (backend === "waiting-track-keyframe") {
        if (!isKeyframe) {
          return;
        }
        const nextConfig = H265.ParseDecoderConfig(message.data);
        const decoder = webCodecsTrackDecoderRef.current;
        // A random-access H.265 access unit does not have to repeat VPS/SPS/PPS. After a seek
        // reset, the WebCodecs decoder still has the configuration it was created with, so such
        // a keyframe is decodable and must not be discarded while waiting for an SPS that may
        // never be repeated in this GOP.
        if (
          !nextConfig &&
          (decoder == undefined ||
            trackNeedsDecoderReconfigureRef.current ||
            webCodecsTrackConfigKeyRef.current == undefined)
        ) {
          setStatus("Waiting for an H.265 retry keyframe with SPS data…");
          return;
        }
        if (decoder) {
          if (
            nextConfig != undefined &&
            (trackNeedsDecoderReconfigureRef.current ||
              decoderConfigKey(nextConfig) !== webCodecsTrackConfigKeyRef.current)
          ) {
            if (!decoder.reconfigure(nextConfig)) {
              return;
            }
            webCodecsTrackConfigKeyRef.current = decoderConfigKey(nextConfig);
          }
          trackNeedsDecoderReconfigureRef.current = false;
          trackStartedAtRef.current = performance.now();
          lastTrackDecoderOutputAtRef.current = trackStartedAtRef.current;
          lastTrackWriteAtRef.current = trackStartedAtRef.current;
          lastTrackPresentedAtRef.current = trackStartedAtRef.current;
          h265BackendRef.current = "webcodecs-track";
          if (decoder.decode(message.data, message.timestampMicros, "key")) {
            lastTrackInputAtRef.current = performance.now();
            seekNeedsFrameRef.current = false;
          }
          setStatus("Retrying WebCodecs track decoder…");
          return;
        }
        backend = undefined;
        h265BackendRef.current = undefined;
      }
      if (backend === "detecting-track") {
        const retained = { ...message, data: new Uint8Array(message.data) };
        const queuedBytes = webCodecsInitFramesRef.current.reduce(
          (total, frame) => total + frame.data.byteLength,
          0,
        );
        if (
          webCodecsInitFramesRef.current.length >= MAX_QUEUED_SEGMENTS ||
          queuedBytes + retained.data.byteLength > MAX_QUEUED_BYTES
        ) {
          webCodecsInitFramesRef.current = isKeyframe ? [retained] : [];
        } else {
          webCodecsInitFramesRef.current.push(retained);
        }
        return;
      }

      if (!isKeyframe) {
        setStatus("Waiting for an H.265 keyframe to select the playback backend…");
        return;
      }
      const decoderConfig = H265.ParseDecoderConfig(message.data);
      const video = videoRef.current;
      if (!decoderConfig || !video) {
        setStatus("Waiting for an H.265 keyframe with SPS data…");
        return;
      }

      webCodecsInitFramesRef.current = [{ ...message, data: new Uint8Array(message.data) }];
      createTrackDecoder(video, decoderConfig);
    };

    const prepareForSeek = (): void => {
      seekNeedsFrameRef.current = true;
      capturePausedSeekFramesRef.current = !isPlayingRef.current;
      const backend = h265BackendRef.current;
      const decoder = webCodecsTrackDecoderRef.current;

      if (backend === "native" && nativeSurfaceControllerRef.current?.isActive() === true) {
        nativeSurfaceControllerRef.current.reset();
        setStatus("Seeked; native decoder waiting for an H.265 keyframe…");
        return;
      }

      // WebCodecs reset() preserves the generated track and its last written frame. This breaks
      // the old reference chain without making the <video> element flash black.
      if (decoder && (backend === "webcodecs-track" || backend === "waiting-track-keyframe")) {
        if (decoder.reset()) {
          h265BackendRef.current = "waiting-track-keyframe";
          trackStartedAtRef.current = performance.now();
          lastTrackInputAtRef.current = undefined;
          lastTrackDecoderOutputAtRef.current = trackStartedAtRef.current;
          lastTrackWriteAtRef.current = trackStartedAtRef.current;
          lastTrackPresentedAtRef.current = trackStartedAtRef.current;
          setStatus("Seeked; current frame retained while waiting for an H.265 keyframe…");
          return;
        }
      }

      // MSE cannot safely append a post-seek delta fragment to the old timeline. Defer the full
      // session reset until a keyframe arrives, so the old buffered picture remains visible.
      seekPendingResetRef.current = true;
      setStatus("Seeked; current frame retained while waiting for an H.265 keyframe…");
    };
    const processEvent = (event: MessageEvent, mode: "normal" | "seek-replay" = "normal"): void => {
      const message = getMessage(event);
      if (!message) {
        nativeFrameCountersRef.current.filtered++;
        updateNativeFrameDiagnostics();
        return;
      }
      nativeFrameCountersRef.current.received++;
      updateNativeFrameDiagnostics();
      if (activeFormatRef.current != undefined && activeFormatRef.current !== message.format) {
        resetPlaybackRef.current?.();
      }
      if (activeFormatRef.current !== message.format) {
        activeFormatRef.current = message.format;
        setRenderMode(message.format);
      }
      if (message.format === "jpeg") {
        const image = imageRef.current;
        if (!image || (imageLoadingRef.current && !seekNeedsFrameRef.current)) {
          return;
        }
        const nextUrl = URL.createObjectURL(
          new Blob([toArrayBuffer(message.data)], { type: "image/jpeg" }),
        );
        const previousUrl = imageUrlRef.current;
        imageUrlRef.current = nextUrl;
        imageLoadingRef.current = true;
        image.src = nextUrl;
        if (previousUrl) {
          URL.revokeObjectURL(previousUrl);
        }
        setStatus("Playing JPEG");
        capturePausedSeekFramesRef.current = false;
        setShowPausedPreview(false);
        seekPendingResetRef.current = false;
        seekNeedsFrameRef.current = false;
        return;
      }
      const nativeSurface = nativeSurfaceControllerRef.current;
      const nativePlaybackActive = nativeSurface?.isActive() === true;
      // A native session only needs keyframe inspection while it is recovering from a
      // reset/seek. Once MPV is running normally, forwarding the access unit is enough.
      const needsKeyframeInspection =
        !nativePlaybackActive ||
        nativeSurface?.isWaitingForKeyframe() === true ||
        seekNeedsFrameRef.current ||
        !isPlayingRef.current;
      const isSeekKeyframe = needsKeyframeInspection && H265.IsKeyframe(message.data);
      if (!isPlayingRef.current) {
        // Keep the current decoded frame visible while paused. A full playback reset removes
        // the MediaSource/track from the video element, which clears the last H.265 frame and
        // leaves the panel black. Seeks, topic changes, format changes, and decode failures
        // still use resetPlaybackRef; pausing only stops presentation and input processing.
        if (mode !== "seek-replay" && !(seekNeedsFrameRef.current && isSeekKeyframe)) {
          setStatus("Paused; current frame retained");
          return;
        }
      }
      processTrackMessage(message, isSeekKeyframe);
    };
    const replaySeekGop = async (
      seekGop: readonly MessageEvent[],
      replayGeneration: number,
    ): Promise<void> => {
      for (const event of seekGop) {
        if (replayGeneration !== seekReplayGenerationRef.current) {
          return;
        }
        const decoder = webCodecsTrackDecoderRef.current;
        if (
          decoder &&
          (h265BackendRef.current === "webcodecs-track" ||
            h265BackendRef.current === "waiting-track-keyframe") &&
          !(await decoder.waitForDecodeCapacity())
        ) {
          return;
        }
        if (replayGeneration !== seekReplayGenerationRef.current) {
          return;
        }
        processEvent(event, "seek-replay");
      }
    };
    const requestSeekGop = (targetTime: Time, playbackStartTime?: Time): void => {
      seekRangeCancelRef.current?.();
      seekRangeCancelRef.current = undefined;
      if (!config.topic || activeFormatRef.current === "jpeg") {
        return;
      }

      const replayGeneration = seekReplayGenerationRef.current;
      const targetTimeNs = toNanoSec(targetTime);
      const requestedStartNs =
        targetTimeNs > SEEK_RANGE_LOOKBACK_NS ? targetTimeNs - SEEK_RANGE_LOOKBACK_NS : 0n;
      const playbackStartNs = playbackStartTime ? toNanoSec(playbackStartTime) : 0n;
      const rangeStartNs = requestedStartNs > playbackStartNs ? requestedStartNs : playbackStartNs;
      const startRequirement =
        webCodecsTrackDecoderRef.current != undefined &&
        h265BackendRef.current !== "mse" &&
        !trackSessionMseFallbackRef.current &&
        webCodecsTrackSupportRef.current !== "unsupported"
          ? "random-access"
          : "parameter-sets";
      let cancelRange = (): void => {};
      cancelRange = context.unstable_subscribeMessageRange({
        topic: config.topic,
        start: fromNanoSec(rangeStartNs),
        end: targetTime,
        onNewRangeIterator: async (batchIterator) => {
          let seekGop: MessageEvent[] = [];
          let seekGopBytes = 0;
          let latestGopOverflowed = false;
          try {
            for await (const batch of batchIterator) {
              if (replayGeneration !== seekReplayGenerationRef.current) {
                return;
              }
              for (const event of batch) {
                const message = getMessage(event);
                if (message?.format !== "h265" || toNanoSec(event.receiveTime) > targetTimeNs) {
                  continue;
                }
                const isReplayStart =
                  H265.IsKeyframe(message.data) &&
                  (startRequirement === "random-access" || hasH265ParameterSets(message.data));
                if (isReplayStart) {
                  seekGop = [event];
                  seekGopBytes = message.data.byteLength;
                  latestGopOverflowed = false;
                  continue;
                }
                if (seekGop.length === 0) {
                  continue;
                }
                const nextBytes = seekGopBytes + message.data.byteLength;
                if (seekGop.length >= MAX_SEEK_GOP_FRAMES || nextBytes > MAX_SEEK_GOP_BYTES) {
                  seekGop = [];
                  seekGopBytes = 0;
                  latestGopOverflowed = true;
                  continue;
                }
                seekGop.push(event);
                seekGopBytes = nextBytes;
              }
            }

            if (replayGeneration !== seekReplayGenerationRef.current) {
              return;
            }
            if (seekGop.length === 0) {
              setStatus(
                latestGopOverflowed
                  ? "Seek GOP exceeds the bounded preview budget"
                  : "No H.265 keyframe found near the seek target",
              );
              return;
            }
            logToConsole("[DirectH265Video] replay bounded seek GOP", {
              targetTimeNs: targetTimeNs.toString(),
              rangeStartNs: rangeStartNs.toString(),
              startRequirement,
              frameCount: seekGop.length,
              bytes: seekGopBytes,
              firstFrameTimeNs: toNanoSec(seekGop[0]!.receiveTime).toString(),
              lastFrameTimeNs: toNanoSec(seekGop[seekGop.length - 1]!.receiveTime).toString(),
            });
            await replaySeekGop(seekGop, replayGeneration);
          } finally {
            cancelRange();
            if (seekRangeCancelRef.current === cancelRange) {
              seekRangeCancelRef.current = undefined;
            }
          }
        },
      });
      seekRangeCancelRef.current = cancelRange;
      setStatus("Loading bounded H.265 seek GOP…");
    };
    context.onRender = (renderState, done) => {
      if (renderState.topics) {
        setTopics(renderState.topics);
      }
      if (renderState.isPlaying != undefined) {
        isPlayingRef.current = renderState.isPlaying;
        setIsPlaying(renderState.isPlaying);
      }
      if (renderState.didSeek === true) {
        seekReplayGenerationRef.current += 1;
        logToConsole("[DirectH265Video] seek/preserve current frame");
        prepareForSeek();
        if (renderState.currentTime) {
          requestSeekGop(renderState.currentTime, renderState.startTime);
        }
      }

      const events = getTopicEvents(renderState.currentFrame ?? [], config.topic);
      done();
      if (events.length === 0) {
        return;
      }

      // JPEG frames are independent, so only decoding the latest one is safe and minimizes work.
      // H.265 access units are inter-dependent and must be processed in delivery order.
      const latestMessage = getMessage(events[events.length - 1]!);
      if (latestMessage?.format === "jpeg") {
        processEvent(events[events.length - 1]!);
        return;
      }

      let eventsToProcess = events;
      if (queueRef.current.length + events.length > CATCH_UP_PENDING_SEGMENTS) {
        const latestKeyframeIndex = findLatestH265KeyframeIndex(events);
        if (latestKeyframeIndex >= 0) {
          const droppedQueuedSegments = queueRef.current.length;
          const skippedBatchFrames = latestKeyframeIndex;
          const backend = h265BackendRef.current;
          const useMseCatchUp =
            backend === "mse" || webCodecsTrackSupportRef.current === "unsupported";
          let reusedMediaSource = false;

          if (useMseCatchUp) {
            const sourceBuffer = sourceBufferRef.current;
            const initSegmentAlreadySubmitted =
              sourceBuffer != undefined &&
              (sourceBuffer.updating || sourceBuffer.buffered.length > 0);
            reusedMediaSource = initSegmentAlreadySubmitted;
            if (initSegmentAlreadySubmitted) {
              // The current SourceBuffer already owns its init segment. Drop only fragments that
              // have not been submitted yet and rewind the muxer to their first decode timestamp,
              // so the newest random access point does not leave a media-timeline hole.
              const firstDroppedSegment = queueRef.current[0];
              if (firstDroppedSegment) {
                muxerRef.current?.rebaseDecodeTime(firstDroppedSegment.decodeTime);
              }
              queueRef.current = [];
            } else {
              // If the init segment was still in the JS queue, it cannot be discarded independently.
              // Start a fresh muxer so the newest keyframe emits a new init segment as well.
              resetPlaybackRef.current?.();
              activeFormatRef.current = "h265";
              setRenderMode("h265");
            }
          } else {
            // WebCodecs must keep encoded input ordered, but once a newer random access point is in
            // this render batch the old GOP can be abandoned without recreating the media track.
            if (backend === "webcodecs-track") {
              webCodecsTrackDecoderRef.current?.reset();
            } else if (backend === "detecting-track") {
              webCodecsInitFramesRef.current = [];
            }
          }
          eventsToProcess = events.slice(latestKeyframeIndex);
          logToConsole("[DirectH265Video] catch up from latest keyframe", {
            backend: backend ?? "selecting",
            droppedQueuedSegments,
            skippedBatchFrames,
            keptBatchFrames: eventsToProcess.length,
            reusedMediaSource,
          });
        }
      }

      for (const event of eventsToProcess) {
        processEvent(event);
      }
    };
    return () => {
      seekReplayGenerationRef.current += 1;
      seekRangeCancelRef.current?.();
      seekRangeCancelRef.current = undefined;
      context.onRender = undefined;
      if (handleTrackFailureRef.current === handleTrackFailure) {
        handleTrackFailureRef.current = undefined;
      }
      if (performanceSummaryTimer != undefined) {
        clearTimeout(performanceSummaryTimer);
      }
      performanceSummaryTimer = undefined;
      performanceSummary = undefined;
    };
  }, [config.playbackBackend, config.topic, context]);

  useEffect(() => {
    if (renderMode !== "h265") {
      return;
    }
    const video = videoRef.current;
    if (!video) {
      return;
    }
    if (!isPlaying) {
      nativeSurfaceControllerRef.current?.setPlaying({ playing: false });
      video.pause();
      if (mediaSourceRef.current) {
        setStatus("Paused");
      }
      return;
    }
    capturePausedSeekFramesRef.current = false;
    nativeSurfaceControllerRef.current?.setPlaying({ playing: true });
    setShowPausedPreview(false);
    if ((mediaSourceRef.current || webCodecsTrackDecoderRef.current) && video.paused) {
      void video.play().catch((error: unknown) => {
        logToConsole("[DirectH265Video] video.play failed", error);
      });
    }
  }, [isPlaying, renderMode]);

  useEffect(() => {
    if (renderMode !== "h265") {
      return;
    }
    const video = videoRef.current;
    if (!video) {
      return;
    }
    let waitingStartedAt: number | undefined;
    let waitingLogTimer: ReturnType<typeof setTimeout> | undefined;
    let stallRecoveryTimer: ReturnType<typeof setTimeout> | undefined;
    let lastStalledLogAt = Number.NEGATIVE_INFINITY;
    let lastWaitingLogAt = Number.NEGATIVE_INFINITY;
    const logVideoState = (label: string, details: Record<string, unknown> = {}): void => {
      logToConsole(label, {
        ...details,
        currentTime: Number(video.currentTime.toFixed(3)),
        readyState: video.readyState,
        networkState: video.networkState,
        paused: video.paused,
        buffered: getBufferedRanges(video.buffered),
        error: video.error?.message,
      });
    };
    const scheduleStallRecovery = (): void => {
      if (stallRecoveryTimer != undefined) {
        return;
      }
      stallRecoveryTimer = setTimeout(() => {
        stallRecoveryTimer = undefined;
        if (
          waitingStartedAt == undefined ||
          !isPlayingRef.current ||
          seekPendingResetRef.current ||
          videoRef.current !== video ||
          h265BackendRef.current !== "mse"
        ) {
          return;
        }
        logVideoState("[DirectH265Video] playback did not recover; resetting at GOP boundary", {
          waitingMs: Number((performance.now() - waitingStartedAt).toFixed(2)),
        });
        waitingStartedAt = undefined;
        resetPlaybackRef.current?.();
        setStatus("H.265 playback stalled; waiting for the next keyframe…");
      }, STALL_RECOVERY_TIMEOUT_MS);
    };
    const onVideoEvent = (event: Event): void => {
      const now = performance.now();
      if (
        event.type === "timeupdate" &&
        h265BackendRef.current === "mse" &&
        capturePausedSeekFramesRef.current &&
        !isPlayingRef.current
      ) {
        capturePausedSeekFramesRef.current = false;
        video.pause();
        setStatus("Paused at seeked H.265 frame");
        return;
      }
      if (event.type === "waiting") {
        if (waitingStartedAt != undefined) {
          return;
        }
        waitingStartedAt = now;
        scheduleStallRecovery();
        waitingLogTimer = setTimeout(() => {
          const waitingMs =
            waitingStartedAt == undefined ? 0 : performance.now() - waitingStartedAt;
          if (
            waitingStartedAt != undefined &&
            performance.now() - lastWaitingLogAt >= WAITING_LOG_INTERVAL_MS
          ) {
            lastWaitingLogAt = performance.now();
            logVideoState("[DirectH265Video] video waiting > threshold", {
              waitingMs: Number(waitingMs.toFixed(2)),
            });
          }
          waitingLogTimer = undefined;
        }, LONG_VIDEO_WAIT_THRESHOLD_MS);
        return;
      }
      if (event.type === "playing") {
        if (waitingStartedAt == undefined) {
          return;
        }
        const waitingMs = now - waitingStartedAt;
        waitingStartedAt = undefined;
        if (waitingLogTimer != undefined) {
          clearTimeout(waitingLogTimer);
          waitingLogTimer = undefined;
        }
        if (stallRecoveryTimer != undefined) {
          clearTimeout(stallRecoveryTimer);
          stallRecoveryTimer = undefined;
        }
        if (
          waitingMs >= LONG_VIDEO_WAIT_THRESHOLD_MS &&
          now - lastWaitingLogAt >= WAITING_LOG_INTERVAL_MS
        ) {
          lastWaitingLogAt = now;
          logVideoState("[DirectH265Video] video recovered after waiting", {
            waitingMs: Number(waitingMs.toFixed(2)),
          });
        }
        return;
      }
      if (event.type === "stalled") {
        waitingStartedAt ??= now;
        scheduleStallRecovery();
        if (now - lastStalledLogAt >= STALLED_LOG_INTERVAL_MS) {
          lastStalledLogAt = now;
          logVideoState("[DirectH265Video] video stalled");
        }
        return;
      }
      if (event.type === "error") {
        logVideoState("[DirectH265Video] video error");
        if (h265BackendRef.current === "webcodecs-track") {
          handleTrackFailureRef.current?.(
            new Error(video.error?.message ?? "The video element reported a track playback error"),
            "track",
          );
          return;
        }
        resetPlaybackRef.current?.();
        setStatus("H.265 media decode failed; waiting for the next keyframe…");
      }
    };
    const events = ["waiting", "playing", "stalled", "timeupdate", "error"];
    for (const event of events) {
      video.addEventListener(event, onVideoEvent);
    }
    return () => {
      if (waitingLogTimer != undefined) {
        clearTimeout(waitingLogTimer);
      }
      if (stallRecoveryTimer != undefined) {
        clearTimeout(stallRecoveryTimer);
      }
      for (const event of events) {
        video.removeEventListener(event, onVideoEvent);
      }
    };
  }, [renderMode]);

  useEffect(() => {
    if (renderMode !== "h265") {
      return;
    }
    const video = videoRef.current;
    if (!video) {
      return;
    }

    let videoFrameCallbackId: number | undefined;
    const onPresentedFrame: VideoFrameRequestCallback = () => {
      if (h265BackendRef.current === "webcodecs-track") {
        lastTrackPresentedAtRef.current = performance.now();
      } else if (
        h265BackendRef.current === "mse" &&
        capturePausedSeekFramesRef.current &&
        !isPlayingRef.current
      ) {
        capturePausedSeekFramesRef.current = false;
        video.pause();
        setStatus("Paused at seeked H.265 frame");
      }
      videoFrameCallbackId = video.requestVideoFrameCallback(onPresentedFrame);
    };
    if (typeof video.requestVideoFrameCallback === "function") {
      videoFrameCallbackId = video.requestVideoFrameCallback(onPresentedFrame);
    }

    const watchdogId = setInterval(() => {
      if (h265BackendRef.current !== "webcodecs-track" || !isPlayingRef.current) {
        return;
      }
      if (video.paused) {
        void video.play().catch(() => {});
        return;
      }
      const now = performance.now();
      const lastInputAt = lastTrackInputAtRef.current;
      if (lastInputAt == undefined || now - lastInputAt > TRACK_INPUT_ACTIVE_WINDOW_MS) {
        return;
      }

      const pipelineStartedAt = trackStartedAtRef.current ?? lastInputAt;
      const lastDecoderOutputAt = lastTrackDecoderOutputAtRef.current ?? pipelineStartedAt;
      if (now - lastDecoderOutputAt >= TRACK_PIPELINE_STALL_TIMEOUT_MS) {
        handleTrackFailureRef.current?.(
          new Error("Encoded H.265 input is active but WebCodecs stopped producing VideoFrames"),
          "decoder",
        );
        return;
      }

      const lastWriteAt = lastTrackWriteAtRef.current ?? pipelineStartedAt;
      if (now - lastWriteAt >= TRACK_PIPELINE_STALL_TIMEOUT_MS) {
        handleTrackFailureRef.current?.(
          new Error("WebCodecs outputs are active but the video-track writer stopped completing"),
          "track",
        );
        return;
      }

      const canObservePresentation =
        videoFrameCallbackId != undefined &&
        document.visibilityState === "visible" &&
        video.getClientRects().length > 0;
      const lastPresentedAt = lastTrackPresentedAtRef.current ?? pipelineStartedAt;
      if (canObservePresentation && now - lastPresentedAt >= TRACK_PRESENTATION_STALL_TIMEOUT_MS) {
        handleTrackFailureRef.current?.(
          new Error(
            "Video-track writes are active but the video element stopped presenting frames",
          ),
          "track",
        );
      }
    }, TRACK_LIVENESS_CHECK_INTERVAL_MS);

    return () => {
      clearInterval(watchdogId);
      if (videoFrameCallbackId != undefined) {
        video.cancelVideoFrameCallback(videoFrameCallbackId);
      }
    };
  }, [renderMode]);

  useEffect(() => {
    context.subscribe(config.topic ? [{ topic: config.topic, preload: false }] : []);
    return () => {
      context.unsubscribeAll();
    };
  }, [config.topic, context]);

  return (
    <div
      style={{
        background: "#000",
        color: "#fff",
        height: "100%",
        position: "relative",
        width: "100%",
      }}
    >
      {renderMode === "h265" && (
        <>
          <video
            ref={videoRef}
            muted
            playsInline
            style={{
              display: nativeSurfaceActive ? "none" : "block",
              height: "100%",
              objectFit: "contain",
              width: "100%",
            }}
          />
          <canvas
            ref={pausedPreviewCanvasRef}
            style={{
              display: showPausedPreview ? "block" : "none",
              height: "100%",
              inset: 0,
              objectFit: "contain",
              position: "absolute",
              width: "100%",
            }}
          />
          <div
            ref={nativeSurfacePlaceholderRef}
            style={{
              display: nativeSurfaceActive ? "block" : "none",
              height: "100%",
              inset: 0,
              pointerEvents: "none",
              position: "absolute",
              width: "100%",
            }}
          />
        </>
      )}
      <img
        ref={imageRef}
        alt=""
        onLoad={() => {
          imageLoadingRef.current = false;
        }}
        onError={() => {
          imageLoadingRef.current = false;
          setStatus("Invalid JPEG frame");
        }}
        style={{
          display: renderMode === "jpeg" ? "block" : "none",
          height: "100%",
          objectFit: "contain",
          width: "100%",
        }}
      />
      <span style={{ bottom: 8, left: 8, position: "absolute" }}>{status}</span>
      {nativeFrameDiagnostics != undefined && (
        <span
          style={{
            bottom: 24,
            color: "rgba(255,255,255,0.7)",
            fontFamily: "monospace",
            fontSize: 11,
            left: 8,
            position: "absolute",
          }}
        >
          native rx {nativeFrameDiagnostics.received} · →mpv {nativeFrameDiagnostics.sent} ·
          filtered {nativeFrameDiagnostics.filtered}
        </span>
      )}
    </div>
  );
}
