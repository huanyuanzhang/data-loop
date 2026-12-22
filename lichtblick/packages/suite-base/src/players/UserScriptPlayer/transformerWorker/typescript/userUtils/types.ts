// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { MessageTypeByTopic, MessageTypeBySchemaName } from "./generatedTypes";

/**
 * 消息 is generic type for getting type of message for schema name.
 *
 * ```
 * type GeometryPose = 消息<"geometry_msgs/Pose">;
 * type PkgGeometryPose = 消息<"pkg.geometry.Pose">;
 * ```
 */
export type Message<T extends keyof MessageTypeBySchemaName> = MessageTypeBySchemaName[T];

/**
 * 输入 type is generic type for getting event type on topic.
 *
 * Most commonly used to type input argument to your process function.
 *
 * ```
 * function process(msgEvent: 输入<"/points">) { ... }
 * ```
 */
export type Input<T extends keyof MessageTypeByTopic> = {
  topic: T;
  receiveTime: Time;
  message: MessageTypeByTopic[T];
};

/** RGBA 类型 */
export type RGBA = {
  // all values are scaled between 0-1 而不是0-255
  r: number;
  g: number;
  b: number;
  a: number; // opacity -- typically you should set this to 1.
};

/** Header 类型 */
export type Header = {
  frame_id: string;
  stamp: Time;
  seq: number;
};

/** Point 类型 */
export type Point = {
  x: number;
  y: number;
  z: number;
};

/** Time 类型 */
export type Time = {
  sec: number;
  nsec: number;
};

/** Translation 类型 */
export type Translation = {
  x: number;
  y: number;
  z: number;
};

/** Rotation 类型 */
export type Rotation = {
  x: number;
  y: number;
  z: number;
  w: number;
};

/** Pose 类型 */
export type Pose = {
  position: Point;
  orientation: Quaternion;
};

/** Quaternion 类型 */
export type Quaternion = {
  x: number;
  y: number;
  z: number;
  w: number;
};

/** Transform 类型 */
export type Transform = {
  header: Header;
  child_frame_id: string;
  transform: {
    translation: Translation;
    rotation: Rotation;
  };
};
