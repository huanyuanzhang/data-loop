// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { BoundedVideoFrameQueue } from "./videoFrameQueue";

describe("BoundedVideoFrameQueue", () => {
  it("bounds pending frames and waits for a keyframe after overload", () => {
    const queue = new BoundedVideoFrameQueue<string>(2, 10);

    expect(queue.enqueue({ value: "key-1", byteLength: 4, isKeyframe: true })).toEqual({
      accepted: true,
      resetDecoder: false,
    });
    expect(queue.enqueue({ value: "delta-1", byteLength: 4, isKeyframe: false })).toEqual({
      accepted: true,
      resetDecoder: false,
    });
    expect(queue.enqueue({ value: "delta-overload", byteLength: 4, isKeyframe: false })).toEqual({
      accepted: false,
      resetDecoder: true,
    });
    expect(queue.length()).toBe(0);
    expect(queue.byteLength()).toBe(0);
    expect(queue.isWaitingForKeyframe()).toBe(true);

    expect(queue.enqueue({ value: "delta-dropped", byteLength: 4, isKeyframe: false })).toEqual({
      accepted: false,
      resetDecoder: false,
    });
    expect(queue.enqueue({ value: "key-2", byteLength: 5, isKeyframe: true })).toEqual({
      accepted: true,
      resetDecoder: false,
    });
    expect(queue.isWaitingForKeyframe()).toBe(false);
    expect(queue.shift()?.value).toBe("key-2");
  });

  it("restarts immediately when the frame crossing the limit is a keyframe", () => {
    const queue = new BoundedVideoFrameQueue<string>(3, 8);

    queue.enqueue({ value: "delta", byteLength: 6, isKeyframe: false });
    expect(queue.enqueue({ value: "key", byteLength: 6, isKeyframe: true })).toEqual({
      accepted: true,
      resetDecoder: true,
    });
    expect(queue.length()).toBe(1);
    expect(queue.byteLength()).toBe(6);
    expect(queue.shift()?.value).toBe("key");
  });

  it("rejects a single oversized frame and still requires a usable keyframe", () => {
    const queue = new BoundedVideoFrameQueue<string>(3, 8);

    expect(queue.enqueue({ value: "oversized-key", byteLength: 9, isKeyframe: true })).toEqual({
      accepted: false,
      resetDecoder: true,
    });
    expect(queue.isWaitingForKeyframe()).toBe(true);
    expect(queue.enqueue({ value: "delta", byteLength: 1, isKeyframe: false })).toEqual({
      accepted: false,
      resetDecoder: false,
    });
    expect(queue.enqueue({ value: "key", byteLength: 8, isKeyframe: true })).toEqual({
      accepted: true,
      resetDecoder: false,
    });
  });

  it("drops queued frames and waits for a keyframe after decoder stall", () => {
    const queue = new BoundedVideoFrameQueue<string>(3, 10);

    queue.enqueue({ value: "delta-1", byteLength: 4, isKeyframe: false });
    queue.enqueue({ value: "delta-2", byteLength: 4, isKeyframe: false });
    queue.clearAndWaitForKeyframe();

    expect(queue.length()).toBe(0);
    expect(queue.byteLength()).toBe(0);
    expect(queue.isWaitingForKeyframe()).toBe(true);
    expect(queue.enqueue({ value: "delta-3", byteLength: 4, isKeyframe: false })).toEqual({
      accepted: false,
      resetDecoder: false,
    });
    expect(queue.enqueue({ value: "key", byteLength: 4, isKeyframe: true })).toEqual({
      accepted: true,
      resetDecoder: false,
    });
  });
});
