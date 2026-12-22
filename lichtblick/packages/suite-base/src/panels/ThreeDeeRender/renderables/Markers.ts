// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { t } from "i18next";
import * as _ from "lodash-es";

import { toNanoSec } from "@lichtblick/rostime";
import { SettingsTreeAction } from "@lichtblick/suite";
import { getEffectiveEmbeddedTime } from "@lichtblick/suite-base/util/messageTime";

import { LayerSettingsMarker, LayerSettingsMarkerNamespace, TopicMarkers } from "./TopicMarkers";
import type { AnyRendererSubscription, IRenderer } from "../IRenderer";
import { PartialMessage, PartialMessageEvent, SceneExtension } from "../SceneExtension";
import { SettingsTreeEntry, SettingsTreeNodeWithActionHandler } from "../SettingsManager";
import {
  normalizeColorRGBA,
  normalizeColorRGBAs,
  normalizeHeader,
  normalizePose,
  normalizeTime,
  normalizeVector3,
  normalizeVector3s,
} from "../normalizeMessages";
import { Marker, MarkerArray, MarkerType, MARKER_ARRAY_DATATYPES, MARKER_DATATYPES } from "../ros";
import { t3D } from "../t3D";
import { topicIsConvertibleToSchema } from "../topicIsConvertibleToSchema";
import { makePose } from "../transforms";

const DEFAULT_SETTINGS: LayerSettingsMarker = {
  visible: false,
  namespaces: {},
};

const DEBUG_OBSTACLE_TOPICS = new Set([
  "/perception/em/obstacles",
  "/perception/em/prediction",
  "/pnc/safety/virtual_scene/prediction",
  "/slave/perception/em/obstacles",
  "/slave/perception/em/prediction",
]);

const NN_OBJECT_FILTER_SCHEMAS = new Set(["perception_nn_msgs.msg.Objects"]);

function namespaceGroupLabel(group: string): string {
  switch (group.toLowerCase()) {
    case "lod":
      return "LOD";
    case "fuod":
      return "FUOD";
    case "lidar":
      return "LiDAR";
    case "radar":
      return "Radar";
    default:
      return group;
  }
}

function isSyntheticMarkerTopic(topic: string, renderer: IRenderer): boolean {
  return renderer.topicsByName?.has(topic) !== true;
}

function getDefaultTopicSettings(topic: string, renderer: IRenderer): LayerSettingsMarker {
  if (topic === "traffic_light_anchors" || topic === "toll_gate_anchors") {
    return {
      visible: false,
      namespaces: {},
    };
  }
  if (isSyntheticMarkerTopic(topic, renderer)) {
    return {
      visible: true,
      namespaces: {},
    };
  }
  return DEFAULT_SETTINGS;
}

/** Markers React 组件 */
export class Markers extends SceneExtension<TopicMarkers> {
  public static extensionId = "foxglove.Markers";
  public constructor(renderer: IRenderer, name: string = Markers.extensionId) {
    super(name, renderer);
  }
  public override getSubscriptions(): readonly AnyRendererSubscription[] {
    return [
      {
        type: "schema",
        schemaNames: MARKER_ARRAY_DATATYPES,
        subscription: { handler: this.#handleMarkerArray },
      },
      {
        type: "schema",
        schemaNames: MARKER_DATATYPES,
        subscription: { handler: this.#handleMarker },
      },
    ];
  }

  public override settingsNodes(): SettingsTreeEntry[] {
    const configTopics = this.renderer.config.topics;
    const entries: SettingsTreeEntry[] = [];
    const markerTopics = new Map<string, string>();

    for (const topic of this.renderer.topics ?? []) {
      if (
        topicIsConvertibleToSchema(topic, MARKER_ARRAY_DATATYPES) ||
        topicIsConvertibleToSchema(topic, MARKER_DATATYPES)
      ) {
        markerTopics.set(topic.name, topic.schemaName);
      }
    }

    for (const topicName of this.renderables.keys()) {
      markerTopics.set(
        topicName,
        this.renderer.topicsByName?.get(topicName)?.schemaName ??
          "visualization_msgs.msg.MarkerArray",
      );
    }

    for (const [topicName, schemaName] of markerTopics) {
      const config = (configTopics[topicName] ?? {}) as Partial<LayerSettingsMarker>;
      const supportsObjectFilter = NN_OBJECT_FILTER_SCHEMAS.has(schemaName);
      const children = supportsObjectFilter
        ? {
            objectFilter: {
              label: t("threeDee:objectFilter"),
              fields: {
                enabled: {
                  label: t("threeDee:objectFilterEnabled"),
                  input: "boolean" as const,
                  value: config.objectFilter?.enabled ?? false,
                },
                field: {
                  label: t("threeDee:objectFilterField"),
                  input: "messagepath" as const,
                  value: config.objectFilter?.field,
                  ...({ fixedTopicName: topicName, noMultiSlices: false } as {
                    fixedTopicName: string;
                    noMultiSlices: boolean;
                  }),
                },
                operator: {
                  label: t("threeDee:objectFilterOperator"),
                  input: "select" as const,
                  value: config.objectFilter?.operator ?? ">",
                  options: [">", ">=", "=", "<=", "<"].map((value) => ({ label: value, value })),
                },
                value: {
                  label: t("threeDee:objectFilterValue"),
                  input: "number" as const,
                  value: config.objectFilter?.value ?? 0.5,
                  step: 0.01,
                  precision: 3,
                },
              },
            },
          }
        : {};

      const node: SettingsTreeNodeWithActionHandler = {
        label: topicName,
        type: schemaName,
        icon: "Shapes",
        order: topicName.toLocaleLowerCase(),
        fields: {
          ...(DEBUG_OBSTACLE_TOPICS.has(topicName)
            ? {
                showDebugObstacles: {
                  label: t3D("showDebugObstacles"),
                  help: t3D("showDebugObstaclesHelp"),
                  input: "boolean" as const,
                  value: config.showDebugObstacles ?? true,
                },
              }
            : {}),
        },
        children,
        visible: config.visible ?? getDefaultTopicSettings(topicName, this.renderer).visible,
        handler: this.handleSettingsAction,
      };

      // 创建 list of all namespaces for this topic
      const topicMarkers = this.renderables.get(topicName);
      const namespaces = Array.from(topicMarkers?.namespaces.values() ?? []).sort((a, b) =>
        a.namespace.localeCompare(b.namespace),
      );
      const namespaceGroups = new Map<string, typeof namespaces>();
      for (const ns of namespaces) {
        const separator = ns.namespace.indexOf("/");
        if (separator > 0) {
          const group = ns.namespace.slice(0, separator);
          const groupNamespaces = namespaceGroups.get(group) ?? [];
          groupNamespaces.push(ns);
          namespaceGroups.set(group, groupNamespaces);
        } else if (
          namespaces.length > 1 ||
          (namespaces.length === 1 && namespaces[0]!.namespace !== "")
        ) {
          const child: SettingsTreeNodeWithActionHandler = {
            label: ns.namespace !== "" ? ns.namespace : `""`,
            icon: "Shapes",
            visible: ns.settings.visible,
            defaultExpansionState: namespaces.length > 1 ? "collapsed" : "expanded",
            handler: this.#handleSettingsActionNamespace,
          };
          node.children![`ns:${ns.namespace}`] = child;
        }
      }

      for (const [group, groupNamespaces] of namespaceGroups) {
        const groupChildren: Record<string, SettingsTreeNodeWithActionHandler> = {};
        for (const ns of groupNamespaces) {
          groupChildren[`ns:${ns.namespace}`] = {
            label: ns.namespace.slice(group.length + 1),
            icon: "Shapes",
            visible: ns.settings.visible,
            defaultExpansionState: "collapsed",
            handler: this.#handleSettingsActionNamespace,
          };
        }
        node.children![`group:${group}`] = {
          label: namespaceGroupLabel(group),
          icon: "Shapes",
          visible: groupNamespaces.some((ns) => ns.settings.visible),
          defaultExpansionState: "collapsed",
          children: groupChildren,
          handler: this.#handleSettingsActionNamespaceGroup,
        } as SettingsTreeNodeWithActionHandler;
      }

      entries.push({ path: ["topics", topicName], node });
    }
    return entries;
  }

  public override startFrame(
    currentTime: bigint,
    renderFrameId: string,
    fixedFrameId: string,
  ): void {
    // Don't use SceneExtension#startFrame() because our renderables represent one topic each with
    // many markers. Instead, call startFrame on each renderable
    for (const renderable of this.renderables.values()) {
      renderable.startFrame(currentTime, renderFrameId, fixedFrameId);
    }
  }

  public override handleSettingsAction = (action: SettingsTreeAction): void => {
    const path = action.payload.path;
    if (
      action.action !== "update" ||
      (path.length === 3 && path[2]?.startsWith("group:")) ||
      (path.length !== 3 && !(path.length === 4 && path[2] === "objectFilter"))
    ) {
      return;
    }

    this.saveSetting(path, action.payload.value);

    // 更新 TopicMarkers settings
    const topicName = path[1]!;
    const topicMarkers = this.renderables.get(topicName);
    if (topicMarkers) {
      const settings = this.renderer.config.topics[topicName] as
        | Partial<LayerSettingsMarker>
        | undefined;
      topicMarkers.userData.settings = { ...DEFAULT_SETTINGS, ...settings };
      topicMarkers.update();
    }
  };

  #handleSettingsActionNamespace = (action: SettingsTreeAction): void => {
    const path = action.payload.path;
    const namespaceIndex = path[2]?.startsWith("ns:") ? 2 : path[3]?.startsWith("ns:") ? 3 : -1;
    const fieldIndex = namespaceIndex + 1;
    if (action.action !== "update" || namespaceIndex < 0 || path.length !== fieldIndex + 1) {
      return;
    }

    const topicName = path[1]!;
    const namespaceKey = path[namespaceIndex]!;
    const fieldName = path[fieldIndex]!;
    const namespace = namespaceKey.slice(3); // remove `ns:` prefix

    this.renderer.updateConfig((draft) => {
      // We build settings tree with paths of form
      //   ["topics", <topic>, "ns:"<namespace>, "visible"]
      // but config is stored with paths of form
      //   ["topics", <topic>, "namespaces", <namespace>, "visible"]
      const actualPath = ["topics", topicName, "namespaces", namespace, fieldName];
      _.set(draft, actualPath, action.payload.value);
    });

    // 更新 MarkersNamespace settings
    const renderable = this.renderables.get(topicName);
    if (renderable) {
      const settings = this.renderer.config.topics[topicName] as
        | Partial<LayerSettingsMarker>
        | undefined;
      const ns = renderable.namespaces.get(namespace);
      if (ns) {
        const nsSettings = settings?.namespaces?.[namespace] as
          | Partial<LayerSettingsMarkerNamespace>
          | undefined;
        ns.settings = { ...ns.settings, ...nsSettings };
      }
    }

    // 更新 settings sidebar
    this.updateSettingsTree();
  };

  #handleSettingsActionNamespaceGroup = (action: SettingsTreeAction): void => {
    const path = action.payload.path;
    if (action.action !== "update" || path.length !== 4 || path[3] !== "visible") {
      return;
    }

    const topicName = path[1]!;
    const group = path[2]!.slice("group:".length);
    const renderable = this.renderables.get(topicName);
    const namespaces = [...(renderable?.namespaces.keys() ?? [])].filter((namespace) =>
      namespace.startsWith(`${group}/`),
    );
    if (namespaces.length === 0) {
      return;
    }

    this.renderer.updateConfig((draft) => {
      for (const namespace of namespaces) {
        _.set(
          draft,
          ["topics", topicName, "namespaces", namespace, "visible"],
          action.payload.value,
        );
      }
    });

    const settings = this.renderer.config.topics[topicName] as
      | Partial<LayerSettingsMarker>
      | undefined;
    for (const namespace of namespaces) {
      const ns = renderable?.namespaces.get(namespace);
      if (!ns) {
        continue;
      }
      const nsSettings = settings?.namespaces?.[namespace] as
        | Partial<LayerSettingsMarkerNamespace>
        | undefined;
      ns.settings = { ...ns.settings, ...nsSettings };
    }

    this.updateSettingsTree();
  };

  #handleMarkerArray = (messageEvent: PartialMessageEvent<MarkerArray>): void => {
    const topic = messageEvent.topic;
    const markerArray = messageEvent.message;
    const receiveTime = toNanoSec(messageEvent.receiveTime);

    const markers: Marker[] = [];
    for (const markerMsg of markerArray.markers ?? []) {
      if (markerMsg) {
        markers.push(normalizeMarker(markerMsg));
      }
    }
    this.#prewarmTextMarkerAtlas(markers);

    for (const marker of markers) {
      this.#addMarker(
        topic,
        marker,
        receiveTime,
        toNanoSec(getEffectiveEmbeddedTime(messageEvent, marker.header.stamp)),
      );
    }
  };

  #handleMarker = (messageEvent: PartialMessageEvent<Marker>): void => {
    const topic = messageEvent.topic;
    const marker = normalizeMarker(messageEvent.message);
    const receiveTime = toNanoSec(messageEvent.receiveTime);

    this.#addMarker(
      topic,
      marker,
      receiveTime,
      toNanoSec(getEffectiveEmbeddedTime(messageEvent, marker.header.stamp)),
    );
  };

  #addMarker(topic: string, marker: Marker, receiveTime: bigint, messageTime: bigint): void {
    const topicMarkers = this.#getTopicMarkers(topic, marker, receiveTime, messageTime);
    topicMarkers.userData.receiveTime = receiveTime;
    topicMarkers.userData.frameId = this.renderer.normalizeFrameId(marker.header.frame_id);
    const prevNsCount = topicMarkers.namespaces.size;
    topicMarkers.addMarkerMessage(marker, receiveTime, messageTime);

    // If topic has new namespace, rebuild settings node for this topic
    if (prevNsCount !== topicMarkers.namespaces.size) {
      this.updateSettingsTree();
    }
  }

  public addMarkerArray(topic: string, markerArray: Marker[], receiveTime: bigint): void {
    const firstMarker = markerArray[0];
    if (!firstMarker) {
      return;
    }

    const hadTopicRenderable = this.renderables.has(topic);
    const messageTime = toNanoSec(firstMarker.header.stamp);
    const topicMarkers = this.#getTopicMarkers(topic, firstMarker, receiveTime, messageTime);
    topicMarkers.userData.receiveTime = receiveTime;
    topicMarkers.userData.frameId = this.renderer.normalizeFrameId(firstMarker.header.frame_id);
    const prevNsCount = topicMarkers.namespaces.size;
    this.#prewarmTextMarkerAtlas(markerArray);
    // Producer-validated path: addMarkerArray is only called by internal
    // derived renderables (radar, lead vehicle, traffic lights, ...) whose
    // marker stamps are already effective times or deliberate timeline values,
    // so the raw stamp is passed through without embedded-time validation.
    for (const marker of markerArray) {
      topicMarkers.addMarkerMessage(marker, receiveTime, toNanoSec(marker.header.stamp));
    }

    // Rebuild settings when a synthetic topic first appears or gains new namespaces.
    if (!hadTopicRenderable || prevNsCount !== topicMarkers.namespaces.size) {
      this.updateSettingsTree();
    }
  }

  #prewarmTextMarkerAtlas(markers: readonly Marker[]): void {
    let text = "";
    for (const marker of markers) {
      if (marker.type === MarkerType.TEXT_VIEW_FACING && marker.text.length > 0) {
        text += marker.text;
      }
    }
    if (text.length > 0) {
      // Label#setText updates the shared SDF atlas. Prewarming all text in one call prevents a
      // MarkerArray containing several new glyphs from rebuilding and uploading the 1024² atlas
      // once per marker.
      this.renderer.labelPool.updateAtlas(text);
    }
  }

  #getTopicMarkers(
    topic: string,
    marker: Marker,
    receiveTime: bigint,
    messageTime: bigint,
  ): TopicMarkers {
    let topicMarkers = this.renderables.get(topic);
    if (!topicMarkers) {
      const userSettings = this.renderer.config.topics[topic] as
        | Partial<LayerSettingsMarker>
        | undefined;

      topicMarkers = new TopicMarkers(topic, this.renderer, {
        receiveTime,
        messageTime,
        frameId: this.renderer.normalizeFrameId(marker.header.frame_id),
        pose: makePose(),
        settingsPath: ["topics", topic],
        topic,
        settings: { ...getDefaultTopicSettings(topic, this.renderer), ...userSettings },
      });
      this.renderables.set(topic, topicMarkers);
      this.add(topicMarkers);
    }
    return topicMarkers;
  }
}

export function normalizeMarker(marker: PartialMessage<Marker>): Marker {
  return {
    header: normalizeHeader(marker.header),
    ns: marker.ns ?? "",
    id: marker.id ?? 0,
    type: marker.type ?? 0,
    action: marker.action ?? 0,
    pose: normalizePose(marker.pose),
    scale: normalizeVector3(marker.scale),
    color: normalizeColorRGBA(marker.color),
    lifetime: normalizeTime(marker.lifetime),
    frame_locked: marker.frame_locked ?? false,
    // Converter/protobuf output normally contains complete point/color objects. Reuse those
    // arrays instead of cloning every element on every high-frequency marker update. Raw partial
    // Marker messages still take the normalizing path below.
    points:
      marker.points?.every(
        (point) => point?.x != undefined && point.y != undefined && point.z != undefined,
      ) === true
        ? (marker.points as Marker["points"])
        : normalizeVector3s(marker.points),
    colors:
      marker.colors?.every(
        (color) =>
          color?.r != undefined &&
          color.g != undefined &&
          color.b != undefined &&
          color.a != undefined,
      ) === true
        ? (marker.colors as Marker["colors"])
        : normalizeColorRGBAs(marker.colors),
    text: marker.text ?? "",
    scale_invariant: marker.scale_invariant ?? false,
    label_screen_right: marker.label_screen_right ?? false,
    label_background_alpha: marker.label_background_alpha,
    label_screen_offset:
      marker.label_screen_offset?.x != undefined && marker.label_screen_offset.y != undefined
        ? { x: marker.label_screen_offset.x, y: marker.label_screen_offset.y }
        : undefined,
    label_world_font_size: marker.label_world_font_size,
    label_screen_font_size: marker.label_screen_font_size,
    label_render_order: marker.label_render_order,
    mesh_resource: marker.mesh_resource ?? "",
    mesh_use_embedded_materials: marker.mesh_use_embedded_materials ?? false,
  };
}
