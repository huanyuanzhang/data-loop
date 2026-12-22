// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import type { MessageEvent } from "@lichtblick/suite";

const VIDEO_FORMATS = new Set(["h264", "h265"]);

export const MAX_PENDING_VIDEO_FRAMES = 24;
export const MAX_PENDING_VIDEO_BYTES = 16 * 1024 * 1024;

export type PendingVideoFrame<T> = {
  value: T;
  byteLength: number;
  isKeyframe: boolean;
};

export type VideoFrameEnqueueResult = {
  accepted: boolean;
  resetDecoder: boolean;
};

/**
 * Bounds encoded frames waiting for WebCodecs. When overloaded, delta frames are no longer
 * decodable after older references are discarded, so the queue stays empty until a keyframe
 * arrives. The active decoder is reset by the caller when `resetDecoder` is returned.
 */
export class BoundedVideoFrameQueue<T> {
  readonly #maxFrames: number;
  readonly #maxBytes: number;
  #frames: PendingVideoFrame<T>[] = [];
  #byteLength = 0;
  #waitingForKeyframe = false;

  public constructor(maxFrames = MAX_PENDING_VIDEO_FRAMES, maxBytes = MAX_PENDING_VIDEO_BYTES) {
    this.#maxFrames = maxFrames;
    this.#maxBytes = maxBytes;
  }

  public enqueue(frame: PendingVideoFrame<T>): VideoFrameEnqueueResult {
    if (this.#waitingForKeyframe) {
      if (!frame.isKeyframe) {
        return { accepted: false, resetDecoder: false };
      }
      this.#waitingForKeyframe = false;
    }

    const exceedsLimit =
      this.#frames.length >= this.#maxFrames ||
      this.#byteLength + frame.byteLength > this.#maxBytes;
    if (exceedsLimit) {
      this.clear();
      const canRestartFromFrame = frame.isKeyframe && frame.byteLength <= this.#maxBytes;
      this.#waitingForKeyframe = !canRestartFromFrame;
      if (!canRestartFromFrame) {
        return { accepted: false, resetDecoder: true };
      }
      this.#push(frame);
      return { accepted: true, resetDecoder: true };
    }

    this.#push(frame);
    return { accepted: true, resetDecoder: false };
  }

  public shift(): PendingVideoFrame<T> | undefined {
    const frame = this.#frames.shift();
    if (frame) {
      this.#byteLength -= frame.byteLength;
    }
    return frame;
  }

  public clear(): void {
    this.#frames.length = 0;
    this.#byteLength = 0;
    this.#waitingForKeyframe = false;
  }

  /**
   * Discards queued inter-frame data after the decoder has stopped making progress. Decoding can
   * only resume from a keyframe because reset() removes all reference pictures.
   */
  public clearAndWaitForKeyframe(): void {
    this.#frames.length = 0;
    this.#byteLength = 0;
    this.#waitingForKeyframe = true;
  }

  public length(): number {
    return this.#frames.length;
  }

  public byteLength(): number {
    return this.#byteLength;
  }

  public isWaitingForKeyframe(): boolean {
    return this.#waitingForKeyframe;
  }

  #push(frame: PendingVideoFrame<T>): void {
    this.#frames.push(frame);
    this.#byteLength += frame.byteLength;
  }
}

export function isVideoMessage(message: unknown): boolean {
  if (typeof message !== "object" || message == undefined) {
    return false;
  }
  const candidate = message as { encoding?: unknown; format?: unknown };
  return (
    (typeof candidate.encoding === "string" && VIDEO_FORMATS.has(candidate.encoding)) ||
    (typeof candidate.format === "string" && VIDEO_FORMATS.has(candidate.format))
  );
}

/**
 * Inter-frame video must reach the decoder without gaps. Still and raw images can keep the
 * existing latest-only behavior to avoid decoding images that would immediately be overwritten.
 */
export function preserveVideoFrameSequence<T>(messages: MessageEvent<T>[]): MessageEvent<T>[] {
  const messagesByTopic = new Map<string, MessageEvent<T>[]>();
  for (const message of messages) {
    const topicMessages = messagesByTopic.get(message.topic);
    if (topicMessages) {
      topicMessages.push(message);
    } else {
      messagesByTopic.set(message.topic, [message]);
    }
  }

  const result: MessageEvent<T>[] = [];
  for (const topicMessages of messagesByTopic.values()) {
    if (topicMessages.some((message) => isVideoMessage(message.message))) {
      result.push(...topicMessages);
    } else if (topicMessages.length > 0) {
      result.push(topicMessages[topicMessages.length - 1]!);
    }
  }
  return result;
}
