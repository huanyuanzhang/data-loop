// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import * as THREE from "three";

import type { RosValue } from "@lichtblick/suite-base/players/types";

import type { IRenderer } from "./IRenderer";
import type { BaseSettings } from "./settings";
import type { Pose } from "./transforms";

/** SELECTED_ID_VARIABLE 组件 */
export const SELECTED_ID_VARIABLE = "selected_id";

/** BaseUserData 类型 */
export type BaseUserData = {
  /** Timestamp when associated `MessageEvent` was received */
  receiveTime: bigint;
  /** Timestamp extracted from field in associated message, such as `header.stamp` */
  messageTime: bigint;
  /** Coordinate frame this Renderable exists in */
  frameId: string;
  /** Local position and orientation of Renderable */
  pose: Pose;
  /** 设置 tree path where errors will be displayed */
  settingsPath: ReadonlyArray<string>;
  /** User-customizable settings for this Renderable */
  settings: BaseSettings;
  /** Topic that Renderable belongs to, if applicable*/
  topic?: string;
};

/**
 * Renderables are generic THREE.js scene graph entities with additional
 * properties from `BaseUserData` that allow coordinate frame transforms to
 * automatically be applied and settings tree errors 显示.
 *
 * TRenderer may be set to `undefined` to opt out of access to bloated IRenderer interface.
 */
export class Renderable<
  TUserData extends BaseUserData = BaseUserData,
  TRenderer extends IRenderer | undefined = IRenderer,
> extends THREE.Object3D {
  /** Identifies this class as inheriting from `Renderable` */
  public readonly isRenderable = true;
  /** Allow this Renderable to be selected during picking and shown in Object Details view */
  public readonly pickable: boolean = true;
  /**
   * Use second picking pass for this Renderable to select single numeric instanceId. This
   * instanceId can be passed to `instanceDetails()` to get more information about instance.
   */
  public readonly pickableInstances: boolean = false;
  /** A reference to parent `Renderer` that owns scene graph containing this object */
  protected readonly renderer: TRenderer;
  /** Additional data associated with this entity */
  public override userData: TUserData;

  public constructor(name: string, renderer: TRenderer, userData: TUserData) {
    super();
    this.name = name;
    this.renderer = renderer;
    this.userData = userData;
  }

  /**
   * Dispose of any unmanaged resources uniquely associated with this Renderable
   * such as GPU buffers.
   */
  public dispose(): void {
    this.children.length = 0;
  }

  /**
   * A unique identifier for this Renderable, taken from associated message.
   */
  public idFromMessage(): number | string | undefined {
    return undefined;
  }

  /**
   * name of variable that will be set to `idFromMessage()` on user selection.
   */
  public selectedIdVariable(): string | undefined {
    return undefined;
  }

  /**
   * 返回Plain Old JavaScript Object (POJO) representation of this Renderable.
   */
  public details(): Record<string, RosValue> {
    return {};
  }

  /**
   * 返回topic if one exists on userData.
   */
  // eslint-disable-next-line no-restricted-syntax
  public get topic(): TUserData["topic"] {
    return this.userData.topic;
  }

  /**
   * 返回pose as defined in userData
   */
  // eslint-disable-next-line no-restricted-syntax
  public get pose(): Pose {
    return this.userData.pose;
  }
  /**
   * 返回Plain Old JavaScript Object (POJO) representation of specific
   * visual instance rendered by this Renderable.
   */
  public instanceDetails(instanceId: number): Record<string, RosValue> | undefined {
    void instanceId;
    return undefined;
  }
}
