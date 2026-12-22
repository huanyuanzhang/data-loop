// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

/* eslint-disable @lichtblick/no-boolean-parameters */

import { mat4, quat, vec3, vec4 } from "gl-matrix";

import { ArrayMap } from "@lichtblick/den/collection";
import { ObjectPool } from "@lichtblick/den/collection/ObjectPool";

import { Transform } from "./Transform";
import { Pose, mat4Identity } from "./geometry";
import { Duration, interpolate, percentOf, Time } from "./time";

type TimeAndTransform = [time: Time, transform: Transform];

/** MAX_DURATION 组件 */
export const MAX_DURATION: Duration = 4_294_967_295n * BigInt(1e9);
// Number of transforms evicted is this * max capacity
/** MAX_CAPACITY_EVICT_PORTION 组件 */
export const MAX_CAPACITY_EVICT_PORTION = 0.25;

const DEG2RAD = Math.PI / 180;

const tempLower: TimeAndTransform = [0n, Transform.Identity()];
const tempUpper: TimeAndTransform = [0n, Transform.Identity()];
const tempVec4: vec4 = [0, 0, 0, 0];
const temp2Vec4: vec4 = [0, 0, 0, 0];
const tempTransform = Transform.Identity();
const tempMatrix = mat4Identity();

const FALLBACK_FRAME_ID = Symbol("FALLBACK_FRAME_ID");
/** FallbackFrameId 类型 */
export type FallbackFrameId = typeof FALLBACK_FRAME_ID;

/** UserFrameId 类型 */
export type UserFrameId = string;
/** AnyFrameId 类型 */
export type AnyFrameId = UserFrameId | FallbackFrameId;

/**
 * CoordinateFrame is named 3D coordinate frame with optional parent frame
 * and history of transforms from this frame to its parent. parent/child
 * hierarchy and transform history allow points to be transformed from one
 * coordinate frame to another while interpolating over time.
 */
export class CoordinateFrame<ID extends AnyFrameId = UserFrameId> {
  public static readonly FALLBACK_FRAME_ID: FallbackFrameId = FALLBACK_FRAME_ID;

  public readonly id: ID;
  public maxStorageTime: Duration;
  public maxCapacity: number;
  public offsetPosition: vec3 | undefined;
  public offsetEulerDegrees: vec3 | undefined;

  #transformPool: ObjectPool<Transform>;
  #parent?: CoordinateFrame;
  #transforms: ArrayMap<Time, Transform>;

  public constructor(
    id: ID,
    parent: CoordinateFrame | undefined, // fallback frame not allowed as parent
    maxStorageTime: Duration,
    maxCapacity: number,
    transformPool: ObjectPool<Transform>,
  ) {
    if (parent) {
      this.#parent = parent;
    }
    this.id = id;
    this.maxStorageTime = maxStorageTime;
    this.maxCapacity = maxCapacity;
    this.#transforms = new ArrayMap<Time, Transform>();
    this.#transformPool = transformPool;
  }

  public static assertUserFrame(
    frame: CoordinateFrame<AnyFrameId>,
  ): asserts frame is CoordinateFrame {
    if (frame.id === FALLBACK_FRAME_ID) {
      throw new Error("Expected user frame");
    }
  }

  public parent(): CoordinateFrame | undefined {
    return this.#parent;
  }

  /**
   * 返回top-most frame by walking up each parent frame. If current
   * frame does not have parent, current frame is returned.
   */
  public root(): CoordinateFrame<ID> {
    if (this.id === FALLBACK_FRAME_ID) {
      return this;
    }
    CoordinateFrame.assertUserFrame(this);
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    let root: CoordinateFrame = this;
    while (root.#parent) {
      root = root.#parent;
    }
    return root as CoordinateFrame<ID>;
  }

  /**
   * 返回true if this frame has no parent frame.
   */
  public isRoot(): boolean {
    return this.#parent == undefined;
  }

  /**
   * 返回number of transforms stored in transform history.
   */
  public transformsSize(): number {
    return this.#transforms.size;
  }

  /**
   * 设置 parent frame for this frame. If parent frame is already set to
   * different frame, transform history is cleared.
   */
  public setParent(parent: CoordinateFrame): void {
    if (this.#parent && this.#parent !== parent) {
      const removed = this.#transforms.clear();
      for (const [, tf] of removed) {
        this.#transformPool.release(tf);
      }
    }
    this.#parent = parent;
  }

  /**
   * 搜索 for ancestor frame with given ID by walking up chain of
   * parent frames, starting at current frame.
   * @param id Frame ID to search for
   * @returns ancestor frame, or undefined if not found
   */
  public findAncestor(id: string): CoordinateFrame | undefined {
    let ancestor = this.#parent;
    while (ancestor) {
      if (ancestor.id === id) {
        return ancestor;
      }
      ancestor = ancestor.#parent;
    }
    return undefined;
  }

  /**
   * 添加 transform to transform history maintained by this frame. When maximum capacity
   * has been reached, history is trimmed by removing larger portion of either
   * frames that are outside of `maxStorageTime` or last quarter of oldest frames.
   * This is to amortize cost of trimming history ever time new transform is added.
   *
   * If transform with identical timestamp already exists, it is replaced.
   */
  public addTransform(time: Time, transform: Transform): void {
    const oldTf = this.#transforms.set(time, transform);
    if (oldTf) {
      this.#transformPool.release(oldTf);
    }

    // 移除 transforms that are too old
    const transformsFull = this.#transforms.size >= this.maxCapacity;

    // Trim down to maximum history size if we've exceeded capacity
    if (transformsFull) {
      // remove quarter of old transforms
      const removeBeforeIndex = Math.floor(this.maxCapacity * MAX_CAPACITY_EVICT_PORTION);
      // guaranteed to be more than minKey
      let removeBeforeTime = this.#transforms.at(removeBeforeIndex)![0];
      const endTime = this.#transforms.maxKey()!;
      // not guaranteed to be more than minKey
      const startTime = endTime - this.maxStorageTime;
      // at very least we trim quarter, but if maxStorageTime enforces larger trim we take that
      // we can't afford to check maxStorageTime every time we add transform, so we only check it when capacity is full
      removeBeforeTime = startTime > removeBeforeTime ? startTime : removeBeforeTime;

      const entriesRemoved = this.#transforms.removeBefore(removeBeforeTime);
      for (const [, tf] of entriesRemoved) {
        this.#transformPool.release(tf);
      }
    }
  }

  /** 移除 all transforms with timestamps greater than given timestamp. */
  public removeTransformsAfter(time: Time): void {
    const removed = this.#transforms.removeAfter(time);
    for (const [, tf] of removed) {
      this.#transformPool.release(tf);
    }
  }

  /** 移除transform with specific timestamp */
  public removeTransformAt(time: Time): void {
    const tf = this.#transforms.remove(time);
    if (tf?.[1]) {
      this.#transformPool.release(tf[1]);
    }
  }

  /**
   * 查找 closest transform(s) in transform history to given time.
   * 注意： if exact match is found, both `outLower` and `outUpper` will
   * be set to same transform.
   * @param outLower This will be set to found transform with closest
   *   timestamp <= given time
   * @param outUpper This will be set to found transform with closest
   *   timestamp >= given time
   * @param time Time to search for
   * @param maxDelta time parameter can exceed bounds of transform
   *   history by up to this amount and still clamp to oldest or newest
   *   transform
   * @returns True if search was successful
   */
  public findClosestTransforms(
    outLower: TimeAndTransform,
    outUpper: TimeAndTransform,
    time: Time,
    maxDelta: Duration,
  ): boolean {
    // perf-sensitive: function params 而不是options object to avoid allocations
    const transformCount = this.#transforms.size;
    if (transformCount === 0) {
      return false;
    } else if (transformCount === 1) {
      // If only single transform exists, check if `time` is before or equal to
      // `latestTime + maxDelta`
      const [latestTime, latestTf] = this.#transforms.maxEntry()!;
      if (time <= latestTime + maxDelta) {
        outLower[0] = outUpper[0] = latestTime;
        outLower[1] = outUpper[1] = latestTf;
        return true;
      }
      return false;
    }

    const index = this.#transforms.binarySearch(time);
    if (index >= 0) {
      // If time is exactly on existing transform, return it
      const [, tf] = this.#transforms.at(index)!;
      outLower[0] = outUpper[0] = time;
      outLower[1] = outUpper[1] = tf;
      return true;
    }

    const greaterThanIndex = ~index;
    if (greaterThanIndex >= this.#transforms.size) {
      // If time is greater than all existing transforms, return last
      // transform
      const [latestTime, latestTf] = this.#transforms.maxEntry()!;
      if (time <= latestTime + maxDelta) {
        outLower[0] = outUpper[0] = latestTime;
        outLower[1] = outUpper[1] = latestTf;
        return true;
      }
      return false;
    }

    const lessThanIndex = greaterThanIndex - 1;
    if (lessThanIndex < 0) {
      // If time is less than all existing transforms, return first
      // transform
      const [earliestTime, earliestTf] = this.#transforms.minEntry()!;
      if (earliestTime + maxDelta >= time) {
        outLower[0] = outUpper[0] = earliestTime;
        outLower[1] = outUpper[1] = earliestTf;
        return true;
      }
      return false;
    }

    const [lteTime, lteTf] = this.#transforms.at(lessThanIndex)!;
    const [gtTime, gtTf] = this.#transforms.at(greaterThanIndex)!;
    outLower[0] = lteTime;
    outLower[1] = lteTf;
    outUpper[0] = gtTime;
    outUpper[1] = gtTf;
    return true;
  }

  /**
   * Transform pose from coordinate frame `srcFrame` to this coordinate
   * frame at given time. transform will be done using shortest path
   * from `srcFrame` to this frame
   *
   * Transforms can go up through multiple parents, down through one or more
   * children, or both as long as transforms share common ancestor.
   *
   * A common variable naming convention for returned pose is
   * `thisFrame_T_srcFrame` which is read right-to-left as "translation that
   * moves point from `srcFrame` to `thisFrame`".
   * @param out 输出 pose, this will be modified with result on success
   * @param input 输入 pose that exists in `srcFrame`
   * @param srcFrame Coordinate frame we are transforming from
   * @param time Time to compute transform at
   * @param maxDelta time parameter can exceed bounds of transform
   *   history by up to this amount and still clamp to oldest or newest
   *   transform
   * @returns A reference to `out` on success, otherwise undefined
   */
  public applyLocal(
    out: Pose,
    input: Readonly<Pose>,
    srcFrame: CoordinateFrame<AnyFrameId>,
    time: Time,
    maxDelta: Duration = MAX_DURATION,
  ): Pose | undefined {
    // perf-sensitive: function params 而不是options object to avoid allocations
    if (this.id === FALLBACK_FRAME_ID || srcFrame.id === FALLBACK_FRAME_ID) {
      // Fallback frame will be used as both src and input frame because it is both render and root/fixed frame
      // This will result in no transformation being done to input pose.
      return out;
    }
    CoordinateFrame.assertUserFrame(this);
    CoordinateFrame.assertUserFrame(srcFrame);
    if (srcFrame === this) {
      // Identity transform
      copyPose(out, input);
      return out;
    } else if (srcFrame.findAncestor(this.id)) {
      // This frame is ancestor of source frame
      return CoordinateFrame.Apply(out, input, this, srcFrame, false, time, maxDelta)
        ? out
        : undefined;
    } else if (this.findAncestor(srcFrame.id)) {
      // This frame is descendant of source frame
      return CoordinateFrame.Apply(out, input, srcFrame, this, true, time, maxDelta)
        ? out
        : undefined;
    }
    // 检查 if two frames share common ancestor
    let curSrcFrame: CoordinateFrame | undefined = srcFrame;
    while (curSrcFrame) {
      const commonAncestor = this.findAncestor(curSrcFrame.id);
      if (commonAncestor) {
        // Common ancestor found. Apply transforms from source frame to common ancestor,
        // then apply transforms from common ancestor to this frame
        if (!CoordinateFrame.Apply(out, input, commonAncestor, srcFrame, false, time, maxDelta)) {
          return undefined;
        }
        return CoordinateFrame.Apply(out, out, commonAncestor, this, true, time, maxDelta)
          ? out
          : undefined;
      }
      curSrcFrame = curSrcFrame.#parent;
    }

    return undefined;
  }

  /**
   * Transform pose from coordinate frame `srcFrame` to rootFrame at
   * `srcTime`, then from `rootFrame` to this coordinate frame at `dstTime`. The
   * transform will be done using shortest path from `srcFrame` to root
   * frame, then from root frame to this frame.
   *
   * Transforms can go up through multiple parents, down through one or more
   * children, or both as long as transforms share common ancestor.
   * @param out 输出 pose, this will be modified with result on success
   * @param input 输入 pose that exists in `srcFrame`
   * @param rootFrame Reference coordinate frame to transform from srcFrame into as srcTime
   * @param srcFrame Coordinate frame we are transforming from
   * @param dstTime Time to transform from rootFrome into this frame
   * @param srcTime Time to transform from srcFrame into rootFrame
   * @param maxDelta time parameter can exceed bounds of transform
   *   history by up to this amount and still clamp to oldest or newest
   *   transform
   * @returns A reference to `out` on success, otherwise undefined
   */
  public apply(
    out: Pose,
    input: Readonly<Pose>,
    rootFrame: CoordinateFrame<AnyFrameId>,
    srcFrame: CoordinateFrame<AnyFrameId>,
    dstTime: Time,
    srcTime: Time,
    maxDelta: Duration = MAX_DURATION,
  ): Pose | undefined {
    // perf-sensitive: function params 而不是options object to avoid allocations

    // Transform from source frame to root frame
    if (rootFrame.applyLocal(out, input, srcFrame, srcTime, maxDelta) == undefined) {
      return undefined;
    }
    // Transform from root frame to this frame
    return this.applyLocal(out, out, rootFrame, dstTime, maxDelta);
  }

  /**
   * 返回display-friendly rendition of `id`, quoting frame id if it is
   * empty string or starts or ends with whitespace.
   */
  public displayName(): string {
    return CoordinateFrame.DisplayName(this.id);
  }

  /**
   * Interpolate between two [time, transform] pairs.
   * @param output 输出 parameter for interpolated time and transform
   * @param lower 开始 [time, transform]
   * @param upper End [time, transform]
   * @param time Interpolant in range [lower[0], upper[0]]
   */
  public static Interpolate(
    output: TimeAndTransform,
    lower: TimeAndTransform,
    upper: TimeAndTransform,
    time: Time,
  ): void {
    // perf-sensitive: function params 而不是options object to avoid allocations
    const [lowerTime, lowerTf] = lower;
    const [upperTime, upperTf] = upper;

    if (lowerTime === upperTime) {
      output[0] = upperTime;
      output[1].copy(upperTf);
      return;
    }

    // Interpolate times and transforms
    const fraction = Math.max(0, Math.min(1, percentOf(lowerTime, upperTime, time)));
    output[0] = interpolate(lowerTime, upperTime, fraction);
    Transform.Interpolate(output[1], lowerTf, upperTf, fraction);
  }

  /**
   * Interpolate transform between two [time, transform] pairs.
   * @param output 输出 parameter for interpolated transform
   * @param lower 开始 [time, transform]
   * @param upper End [time, transform]
   * @param time Interpolant in range [lower[0], upper[0]]
   */
  public static InterpolateTransform(
    output: Transform,
    lower: TimeAndTransform,
    upper: TimeAndTransform,
    time: Time,
  ): void {
    // perf-sensitive: function params 而不是options object to avoid allocations
    const [lowerTime, lowerTf] = lower;
    const [upperTime, upperTf] = upper;

    if (lowerTime === upperTime) {
      output.copy(upperTf);
      return;
    }

    // Interpolate times and transforms
    const fraction = Math.max(0, Math.min(1, percentOf(lowerTime, upperTime, time)));
    Transform.Interpolate(output, lowerTf, upperTf, fraction);
  }

  /**
   * 获取 transform `parentFrame_T_childFrame` (from child to parent) at the
   * given time.
   * @param out 输出 transform matrix
   * @param parentFrame Parent destination frame
   * @param childFrame Child source frame
   * @param time Time to transform at
   * @param maxDelta time parameter can exceed bounds of transform
   *   history by up to this amount and still clamp to oldest or newest
   *   transform
   * @returns True on success
   */
  public static GetTransformMatrix(
    out: mat4,
    parentFrame: CoordinateFrame,
    childFrame: CoordinateFrame,
    time: Time,
    maxDelta: Duration,
  ): boolean {
    // perf-sensitive: function params 而不是options object to avoid allocations
    mat4.identity(out);

    let curFrame = childFrame;
    while (curFrame !== parentFrame) {
      if (!curFrame.findClosestTransforms(tempLower, tempUpper, time, maxDelta)) {
        return false;
      }
      CoordinateFrame.InterpolateTransform(tempTransform, tempLower, tempUpper, time);

      if (curFrame.offsetEulerDegrees) {
        const quaternion = tempTransform.rotation();
        const multByRotation = quaternionFromEuler(tempVec4, curFrame.offsetEulerDegrees);
        quat.multiply(temp2Vec4, quaternion, multByRotation);
        tempTransform.setRotation(temp2Vec4);
      }

      if (curFrame.offsetPosition) {
        const p = tempTransform.position() as vec3;
        vec3.add(p, p, curFrame.offsetPosition);
        tempTransform.setPosition(p);
      }

      mat4.multiply(out, tempTransform.matrix(), out);

      if (curFrame.#parent == undefined) {
        throw new Error(
          `Frame "${parentFrame.displayName()}" is not a parent of "${childFrame.displayName()}"`,
        );
      }
      curFrame = curFrame.#parent;
    }

    return true;
  }

  /**
   * Apply transform from `child` to `parent` at given time to given
   * input pose. transform can optionally be inverted, to go from `parent`
   * to `child`.
   * @param out 输出 pose, this will be modified with result on success
   * @param input 输入 pose that exists in `child`, or `parent` if `invert` is
   *   true
   * @param parent Parent frame
   * @param child Child frame
   * @invert 是否to invert transform (go from parent to child)
   * @param time Time to compute transform at
   * @param maxDelta time parameter can exceed bounds of transform
   *   history by up to this amount and still clamp to oldest or newest
   *   transform
   * @returns True on success
   */
  public static Apply(
    out: Pose,
    input: Readonly<Pose>,
    parent: CoordinateFrame,
    child: CoordinateFrame,
    invert: boolean,
    time: Time,
    maxDelta: Duration,
  ): boolean {
    // perf-sensitive: function params 而不是options object to avoid allocations
    if (!CoordinateFrame.GetTransformMatrix(tempMatrix, parent, child, time, maxDelta)) {
      return false;
    }
    if (invert) {
      mat4.invert(tempMatrix, tempMatrix);
    }

    mat4.multiply(tempMatrix, tempMatrix, tempTransform.setPose(input).matrix());
    tempTransform.setMatrixUnscaled(tempMatrix).toPose(out);
    return true;
  }

  /**
   * 返回display-friendly rendition of `frameId`, quoting id if it is
   * empty string or starts or ends with whitespace.
   */
  public static DisplayName(frameId: AnyFrameId): string {
    if (frameId === FALLBACK_FRAME_ID) {
      return "(none)";
    }
    return frameId === "" || frameId.startsWith(" ") || frameId.endsWith(" ")
      ? `"${frameId}"`
      : frameId;
  }
}

function copyPose(out: Pose, pose: Readonly<Pose>): void {
  const p = pose.position;
  const o = pose.orientation;
  out.position.x = p.x;
  out.position.y = p.y;
  out.position.z = p.z;
  out.orientation.x = o.x;
  out.orientation.y = o.y;
  out.orientation.z = o.z;
  out.orientation.w = o.w;
}

// 计算 quaternion from XYZ Euler angles in degrees. This method is adapted
// from THREE.js Quaternionr#setFromEuler()
function quaternionFromEuler(out: quat, euler: vec3): quat {
  const x = euler[0] * DEG2RAD;
  const y = euler[1] * DEG2RAD;
  const z = euler[2] * DEG2RAD;

  const c1 = Math.cos(x / 2);
  const c2 = Math.cos(y / 2);
  const c3 = Math.cos(z / 2);

  const s1 = Math.sin(x / 2);
  const s2 = Math.sin(y / 2);
  const s3 = Math.sin(z / 2);

  out[0] = s1 * c2 * c3 + c1 * s2 * s3;
  out[1] = c1 * s2 * c3 - s1 * c2 * s3;
  out[2] = c1 * c2 * s3 + s1 * s2 * c3;
  out[3] = c1 * c2 * c3 - s1 * s2 * s3;
  return out;
}
