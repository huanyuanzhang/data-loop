// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import * as _ from "lodash-es";
import * as THREE from "three";
import { DeepPartial, Writable } from "ts-essentials";

import { MessageEvent, SettingsTreeAction } from "@lichtblick/suite";
import { PanelContextMenuItem } from "@lichtblick/suite-base/components/PanelContextMenu";
import { DraggedMessagePath } from "@lichtblick/suite-base/components/PanelExtensionAdapter";

import type { AnyRendererSubscription, IRenderer, RendererConfig } from "./IRenderer";
import { Path } from "./LayerErrors";
import { Renderable } from "./Renderable";
import type { SettingsTreeEntry } from "./SettingsManager";
import { missingTransformMessage, MISSING_TRANSFORM } from "./renderables/transforms";
import { isStaleTopicMessage } from "./staleTopics";
import { AnyFrameId } from "./transforms";
import { updatePose } from "./updatePose";

/** PartialMessage 类型 */
export type PartialMessage<T> = DeepPartial<T>;

/** PartialMessageEvent 类型 */
export type PartialMessageEvent<T> = MessageEvent<DeepPartial<T>>;

/**
 * SceneExtension is base class for extending 3D scene. It extends THREE.Object3D and is a
 * child of THREE.Scene with identity position and orientation (origin is render frame
 * origin). `startFrame()` method will automatically call `updatePose()` for each Renderable in
 * `renderables` map, placing it at correct pose given current renderer TransformTree.
 *
 * A minimum implementation can simply add THREE.Object3D instances using `this.add()`. If these
 * instances are Renderables and also added to this.renderables, their pose will be kept
 * up-to-date in `startFrame()`.
 *
 * - Override `dispose()` to dispose of any unmanaged resources such as GPU buffers. Don't forget
 *   to call `super.dispose()`.
 * - Override `startFrame()` to execute code at start of each frame. Call `super.startFrame()`
 *   to run `updatePose()` on each entry in `this.renderables`.
 * - Override `settingsNodes()` to add entries to settings sidebar.
 * - 消息 subscriptions are created with `getSubscriptions()`.
 * - Custom layer actions are added with `renderer.addCustomLayerAction()`.
 */
export class SceneExtension<
  TRenderable extends Renderable = Renderable,
  E extends THREE.Object3DEventMap = THREE.Object3DEventMap,
> extends THREE.Object3D<E> {
  /** A unique identifier for this SceneExtension, such as `foxglove.Markers`. */
  public readonly extensionId: string;
  /** A reference to parent `Renderer` instance. */
  protected readonly renderer: IRenderer;
  /** HUD API to place things on canvas*/
  public readonly hud: IRenderer["hud"];
  /**
   * A map of string identifiers to Renderable instances. SceneExtensions are free to use any IDs
   * they choose, although topic names are common choice for extensions display up to one
   * renderable per topic.
   */
  public readonly renderables = new Map<string, TRenderable>();

  /**
   * @param extensionId A unique identifier for this SceneExtension, such as `foxglove.Markers`.
   * @param renderer A reference to parent `Renderer` instance.
   */
  public constructor(extensionId: string, renderer: IRenderer) {
    super();
    this.extensionId = this.name = extensionId;
    this.renderer = renderer;
    this.hud = renderer.hud;
    // updateSettingsTree() will call settingsNodes() which may be overridden in child class.
    // child class may not assign its members until after this constructor returns. This breaks
    // type assumptions, so we need to defer call to updateSettingsTree()
    queueMicrotask(() => {
      this.updateSettingsTree();
    });
  }

  /**
   * Called when scene is being destroyed. Free any unmanaged resources such as GPU buffers
   * here. base class implementation calls dispose() on all `renderables`.
   */
  public dispose(): void {
    for (const renderable of this.renderables.values()) {
      renderable.dispose();
    }
    this.children.length = 0;
    this.renderables.clear();
  }

  /**
   * Will add subscriptions from this scene extension to renderer
   * This will be called by renderer when building topic and schema subscriptions on
   * initialization and when imageOnlyMode becomes enabled
   */
  public getSubscriptions(): readonly AnyRendererSubscription[] {
    return [];
  }

  /**
   * Called when seeking or new data source is loaded. base class implementation removes all
   * `renderables` and calls `updateSettingsTree()`.
   */
  public removeAllRenderables(): void {
    for (const renderable of this.renderables.values()) {
      renderable.dispose();
      this.remove(renderable);
    }
    this.renderables.clear();
    this.updateSettingsTree();
  }

  /** Allows SceneExtensions to add options to context menu. */
  public getContextMenuItems(): readonly PanelContextMenuItem[] {
    return [];
  }

  /**
   * 返回list of settings nodes generated by this extension and paths they appear at in
   * settings sidebar. This method is only called when scene fundamentally changes such as
   * new topics appearing or seeking. To manually trigger this method being called, use
   * `updateSettingsTree()`. base class implementation returns empty list.
   */
  public settingsNodes(): SettingsTreeEntry[] {
    return [];
  }

  /**
   * 处理器 for settings tree updates such as visibility toggling or field edits. This is stub
   * meant to be overridden in derived classes and used as handler for settings tree nodes.
   */
  public handleSettingsAction = (action: SettingsTreeAction): void => {
    void action;
  };

  /**
   * Manually triggers update of settings tree for nodes generated by this extension. The
   * `settingsNodes()` method will be called to retrieve latest nodes.
   */
  public updateSettingsTree(): void {
    this.renderer.settings.setNodesForKey(this.extensionId, this.settingsNodes());
  }

  /**
   * Persists value to panel configuration at given path. base class implementation
   * calls `renderer.updateConfig()` and `updateSettingsTree()`.
   */
  public saveSetting(path: Path, value: unknown): void {
    // 更新 configuration
    this.renderer.updateConfig((draft) => {
      if (value == undefined) {
        _.unset(draft, path);
      } else {
        _.set(draft, path, value);
      }
    });

    // 更新 settings sidebar
    this.updateSettingsTree();
  }

  /**
   * Can be overridden to react to color scheme changes. base class implementation does nothing.
   */
  public setColorScheme(
    colorScheme: "dark" | "light",
    backgroundColor: THREE.Color | undefined,
  ): void {
    void colorScheme;
    void backgroundColor;
  }

  /** 返回drop effect if Scene Extension can handle message path drop, undefined if it cannot */
  public getDropEffectForPath = (path: DraggedMessagePath): "add" | "replace" | undefined => {
    void path;
    return undefined;
  };

  /** Called when a Message Path is dropped on the panel. Allows the scene extension to update the config in response.
   * All updates across all SceneExtensions will occur in one `updateConfig` call on Renderer
   */
  public updateConfigForDropPath = (
    draft: Writable<RendererConfig>,
    path: DraggedMessagePath,
  ): void => {
    void draft;
    void path;
  };

  /**
   * Called before Renderer renders new frame. base class implementation calls
   * updatePose() for each entry in `this.renderables`.
   * @param currentTime 当前 time of scene being rendered in nanoseconds. This is the
   *   playback timestamp not message timestamp, so it only makes sense to compare it to
   *   `receiveTime` values.
   * @param renderFrameId Coordinate frame where scene camera is currently located.
   * @param fixedFrameId root coordinate frame of scene, called fixed frame because it
   *   does not move relative to any parent frame. fixed frame is root frame of render
   *   frame.
   */
  public startFrame(
    currentTime: bigint,
    renderFrameId: AnyFrameId,
    fixedFrameId: AnyFrameId,
  ): void {
    for (const renderable of this.renderables.values()) {
      const path = renderable.userData.settingsPath;

      // 更新 THREE.Object3D.visible flag from user settings visible toggle. If this
      // renderable is not visible, clear any layer errors and skip its per-frame update logic
      renderable.visible = renderable.userData.settings.visible;
      if (!renderable.visible) {
        this.renderer.settings.errors.clearPath(path);
        continue;
      }

      if (
        isStaleTopicMessage({
          currentTime,
          receiveTime: renderable.userData.receiveTime,
          topicName: renderable.userData.topic,
          topicsByName: this.renderer.topicsByName,
        })
      ) {
        renderable.visible = false;
        if (renderable.userData.topic != undefined) {
          this.renderer.settings.errors.clearTopic(renderable.userData.topic);
        } else {
          this.renderer.settings.errors.clearPath(path);
        }
        continue;
      }

      // SceneExtension Renderables exist in coordinate frame (`frameId`) at some position and
      // orientation (`pose`) at point in time (`messageTime` if `frameLocked` is false, otherwise
      // `currentTime`). scene is rendered from point of view of another coordinate frame
      // (`renderFrameId`) that is part of coordinate frame hierarchy with `fixedFrameId` at its
      // root (`renderFrameId` can be equal to `fixedFrameId`). fixed is assumed to be the
      // static world coordinates that all other frames connect to.
      //
      // Before each visual frame is rendered, every Renderable is transformed from its own
      // coordinate frame (at its own `messageTime` when `frameLocked` is false) to fixed frame
      // at `currentTime` and then to render frame at `currentTime`. This transformation is
      // done using transform interpolation, so as new transform messages are received results
      // of this interpolation can change from frame to frame
      const frameLocked = renderable.userData.settings.frameLocked ?? true;
      const srcTime = frameLocked ? currentTime : renderable.userData.messageTime;
      const frameId = renderable.userData.frameId;
      const updated = updatePose(
        renderable,
        this.renderer.transformTree,
        renderFrameId,
        fixedFrameId,
        frameId,
        currentTime,
        srcTime,
      );
      if (!updated) {
        const message = missingTransformMessage(renderFrameId, fixedFrameId, frameId);
        this.renderer.settings.errors.add(path, MISSING_TRANSFORM, message);
      } else {
        this.renderer.settings.errors.remove(path, MISSING_TRANSFORM);
      }
    }
  }
}

/**
 * Takes list of MessageEvents, groups them by topic, then takes last message for each topic and adds it to return array.
 * Used for filtering 订阅 message queue between frames (`filterQueue` on `RendererSubscriptions`), such that we don't
 * unnecessarily process messages that will be overwritten.
 */
export function onlyLastByTopicMessage<T>(msgs: MessageEvent<T>[]): MessageEvent<T>[] {
  if (msgs.length === 0) {
    return [];
  }
  /**
   * 注意： We group by topic because renderables are keyed by topic. If renderable does not represent current state of topic,
   * what we group by will need to change.
   *
   * ALSO: for message converters. Both original message and converted message are in queue. This depends on the
   * converted message being after original message. Which is currently case.
   */
  const msgsByTopic = _.groupBy(msgs, (msg) => msg.topic);

  const list = Object.values(msgsByTopic).map((topicMsgs) => topicMsgs[topicMsgs.length - 1]!);

  return list;
}
