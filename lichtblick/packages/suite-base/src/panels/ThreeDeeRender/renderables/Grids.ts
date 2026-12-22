// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { t } from "i18next";
import * as _ from "lodash-es";

import Logger from "@lichtblick/log";
import { SettingsTreeAction, SettingsTreeFields } from "@lichtblick/suite";
import { Label } from "@lichtblick/three-text";

import type { IRenderer } from "../IRenderer";
import { BaseUserData, Renderable } from "../Renderable";
import { SceneExtension } from "../SceneExtension";
import { SettingsTreeEntry } from "../SettingsManager";
import { stringToRgba } from "../color";
import { vec3TupleApproxEquals } from "../math";
import { ColorRGBA, Marker, MarkerAction, MarkerType, TIME_ZERO, Vector3 } from "../ros";
import { CustomLayerSettings, PRECISION_DEGREES, PRECISION_DISTANCE } from "../settings";
import { makePose, xyzrpyToPose } from "../transforms";
import { RenderableLineList } from "./markers/RenderableLineList";

const log = Logger.getLogger(__filename);

/** LayerSettingsGrid 类型 */
export type LayerSettingsGrid = CustomLayerSettings & {
  layerId: "foxglove.Grid";
  frameId: string | undefined;
  size: number;
  divisions: number;
  lineWidth: number;
  color: string;
  showDistanceLabels: boolean;
  position: [number, number, number];
  rotation: [number, number, number];
  showDistanceCircles: boolean;
};

const LAYER_ID = "foxglove.Grid";
const DEFAULT_SIZE = 10;
const DEFAULT_DIVISIONS = 10;
const DEFAULT_LINE_WIDTH = 1;
const DEFAULT_COLOR = "#248eff";
const MAX_DIVISIONS = 4096; // The JS heap size is a limiting factor
const DEFAULT_SHOW_DISTANCE_LABELS = true;
const DEFAULT_SHOW_DISTANCE_CIRCLES = true;
const DISTANCE_CIRCLE_SEGMENTS = 96;
const DISTANCE_CIRCLE_ALPHA = 0.3;
const GRID_LABEL_FONT_SIZE = 12;
const GRID_LABEL_Z_OFFSET = 0.01;
const LINE_OPTIONS = { worldUnits: false };

const DEFAULT_SETTINGS: LayerSettingsGrid = {
  visible: true,
  frameLocked: true,
  label: "Grid",
  instanceId: "invalid",
  layerId: LAYER_ID,
  frameId: undefined,
  size: DEFAULT_SIZE,
  divisions: DEFAULT_DIVISIONS,
  lineWidth: DEFAULT_LINE_WIDTH,
  color: DEFAULT_COLOR,
  showDistanceLabels: DEFAULT_SHOW_DISTANCE_LABELS,
  position: [0, 0, 0],
  rotation: [0, 0, 0],
  showDistanceCircles: DEFAULT_SHOW_DISTANCE_CIRCLES,
};

/** GridUserData 类型 */
export type GridUserData = BaseUserData & {
  settings: LayerSettingsGrid;
  lineList: RenderableLineList;
};

/** GridRenderable React 组件 */
export class GridRenderable extends Renderable<GridUserData> {
  #labels: Label[] = [];

  public constructor(
    instanceId: string,
    renderer: IRenderer,
    settings: LayerSettingsGrid,
    lineList: RenderableLineList,
  ) {
    super(instanceId, renderer, {
      receiveTime: 0n,
      messageTime: 0n,
      frameId: "", // This will be updated in `startFrame()`
      pose: makePose(),
      settingsPath: ["layers", instanceId],
      settings,
      lineList,
    });

    this.add(lineList);
    this.applySettings(settings);
  }

  public override dispose(): void {
    for (const label of this.#labels) {
      this.renderer.labelPool.release(label);
    }
    this.userData.lineList.dispose();
    super.dispose();
  }

  public applySettings(settings: LayerSettingsGrid): void {
    this.userData.settings = settings;
    this.#updateDistanceLabels(settings);
  }

  #ensureLabelCapacity(newLength: number): void {
    while (this.#labels.length < newLength) {
      const label = this.renderer.labelPool.acquire();
      label.setBillboard(true);
      label.setSizeAttenuation(false);
      label.setLineHeight(GRID_LABEL_FONT_SIZE);
      label.renderOrder = Number.MAX_SAFE_INTEGER;
      label.material.depthTest = false;
      label.material.depthWrite = false;
      label.material.transparent = true;
      label.userData.picking = false;
      this.#labels.push(label);
      this.add(label);
    }
  }

  #updateDistanceLabels(settings: LayerSettingsGrid): void {
    const specs = settings.showDistanceLabels ? buildDistanceLabelSpecs(settings) : [];
    this.#ensureLabelCapacity(specs.length);

    const isDark = this.renderer.colorScheme === "dark";
    const r = isDark ? 1 : 0;
    const g = isDark ? 1 : 0;
    const b = isDark ? 1 : 0;

    for (const [index, spec] of specs.entries()) {
      const label = this.#labels[index];
      if (!label) {
        continue;
      }

      label.visible = true;
      label.setText(spec.text);
      label.setColor(r, g, b, 1);
      label.setBackgroundColor(0, 0, 0, 0);
      label.position.set(spec.position.x, spec.position.y, spec.position.z);
    }

    for (let index = specs.length; index < this.#labels.length; index++) {
      const label = this.#labels[index];
      if (label) {
        label.visible = false;
      }
    }
  }
}

/** Grids 组件 */
export class Grids extends SceneExtension<GridRenderable> {
  public static extensionId = "foxglove.Grids";
  public constructor(renderer: IRenderer, name: string = Grids.extensionId) {
    super(name, renderer);

    renderer.addCustomLayerAction({
      layerId: LAYER_ID,
      label: t("threeDee:addGrid"),
      icon: "Grid",
      handler: this.#handleAddGrid,
    });

    renderer.on("transformTreeUpdated", this.#handleTransformTreeUpdated);

    // 加载 existing grid layers from config
    for (const [instanceId, entry] of Object.entries(renderer.config.layers)) {
      if (entry?.layerId === LAYER_ID) {
        this.#updateGrid(instanceId, entry as Partial<LayerSettingsGrid>);
      }
    }
  }

  public override dispose(): void {
    this.renderer.off("transformTreeUpdated", this.#handleTransformTreeUpdated);
    super.dispose();
  }

  public override setColorScheme(): void {
    for (const renderable of this.renderables.values()) {
      renderable.applySettings(renderable.userData.settings);
    }
  }

  public override removeAllRenderables(): void {
    // no-op
  }

  public override settingsNodes(): SettingsTreeEntry[] {
    const handler = this.handleSettingsAction;
    const entries: SettingsTreeEntry[] = [];
    for (const [instanceId, layerConfig] of Object.entries(this.renderer.config.layers)) {
      if (layerConfig?.layerId !== LAYER_ID) {
        continue;
      }

      const config = layerConfig as Partial<LayerSettingsGrid>;
      const frameIdOptions = [
        { label: "<Display frame>", value: undefined },
        ...this.renderer.coordinateFrameList,
      ];

      // prettier-ignore
      const fields: SettingsTreeFields = {
        frameId: { label: t("threeDee:frame"), input: "select", options: frameIdOptions, value: config.frameId }, // options is extended in `settings.ts:buildTopicNode()`
        size: { label: t("threeDee:size"), input: "number", min: 0, step: 0.5, precision: PRECISION_DISTANCE, value: config.size, placeholder: String(DEFAULT_SIZE) },
        divisions: { label: t("threeDee:divisions"), input: "number", min: 1, max: MAX_DIVISIONS, step: 1, precision: 0, value: config.divisions, placeholder: String(DEFAULT_DIVISIONS) },
        lineWidth: { label: t("threeDee:lineWidth"), input: "number", min: 0, step: 0.5, precision: 1, value: config.lineWidth, placeholder: String(DEFAULT_LINE_WIDTH) },
        color: { label: t("threeDee:color"), input: "rgba", value: config.color ?? DEFAULT_COLOR },
        showDistanceLabels: { label: t("threeDee:showDistanceLabels"), input: "boolean", value: config.showDistanceLabels ?? DEFAULT_SHOW_DISTANCE_LABELS },
        showDistanceCircles: { label: t("threeDee:showDistanceCircles"), input: "boolean", value: config.showDistanceCircles ?? DEFAULT_SHOW_DISTANCE_CIRCLES },
        position: { label: t("threeDee:position"), input: "vec3", labels: ["X", "Y", "Z"], precision: PRECISION_DISTANCE, value: config.position ?? [0, 0, 0] },
        rotation: { label: t("threeDee:rotation"), input: "vec3", labels: ["R", "P", "Y"], precision: PRECISION_DEGREES, value: config.rotation ?? [0, 0, 0] },
      };

      entries.push({
        path: ["layers", instanceId],
        node: {
          label: config.label ?? t("threeDee:grid"),
          icon: "Grid",
          fields,
          visible: config.visible ?? DEFAULT_SETTINGS.visible,
          actions: [{ type: "action", id: "delete", label: t("threeDee:delete") }],
          order: layerConfig.order,
          handler,
        },
      });

      // 创建 renderables for new grid layers
      if (!this.renderables.has(instanceId)) {
        this.#updateGrid(instanceId, config);
      }
    }
    return entries;
  }

  public override startFrame(
    currentTime: bigint,
    renderFrameId: string,
    fixedFrameId: string,
  ): void {
    // 设置 `frameId` to use for `updatePose()`
    for (const renderable of this.renderables.values()) {
      renderable.userData.frameId = renderable.userData.settings.frameId ?? renderFrameId;
    }
    super.startFrame(currentTime, renderFrameId, fixedFrameId);
  }

  public override handleSettingsAction = (action: SettingsTreeAction): void => {
    if (action.action === "reorder-node") {
      return;
    }
    const path = action.payload.path;

    // 处理 menu actions (delete)
    if (action.action === "perform-node-action") {
      if (path.length === 2 && action.payload.id === "delete") {
        const instanceId = path[1]!;

        // 移除 this instance from config
        this.renderer.updateConfig((draft) => {
          delete draft.layers[instanceId];
        });

        // 移除 renderable
        this.#updateGrid(instanceId, undefined);

        // 更新 settings tree
        this.updateSettingsTree();
        this.renderer.updateCustomLayersCount();
      }
      return;
    }

    if (path.length !== 3) {
      return; // Doesn't match the pattern of ["layers", instanceId, field]
    }

    this.saveSetting(path, action.payload.value);

    const instanceId = path[1]!;
    const settings = this.renderer.config.layers[instanceId] as
      | Partial<LayerSettingsGrid>
      | undefined;
    this.#updateGrid(instanceId, settings);
  };

  #handleAddGrid = (instanceId: string): void => {
    log.info(`Creating ${LAYER_ID} layer ${instanceId}`);

    const config: LayerSettingsGrid = { ...DEFAULT_SETTINGS, instanceId };

    // 添加 this instance to config
    this.renderer.updateConfig((draft) => {
      const maxOrderLayer = _.maxBy(Object.values(draft.layers), (layer) => layer?.order);
      const order = 1 + (maxOrderLayer?.order ?? 0);
      draft.layers[instanceId] = { ...config, order };
    });

    // 添加 renderable
    this.#updateGrid(instanceId, config);

    // 更新 settings tree
    this.updateSettingsTree();
  };

  #handleTransformTreeUpdated = (): void => {
    this.updateSettingsTree();
  };

  #updateGrid(instanceId: string, settings: Partial<LayerSettingsGrid> | undefined): void {
    let renderable = this.renderables.get(instanceId);

    // 处理 deletes
    if (settings == undefined) {
      if (renderable != undefined) {
        renderable.userData.lineList.dispose();
        this.remove(renderable);
        this.renderables.delete(instanceId);
      }
      return;
    }

    const newSettings = { ...DEFAULT_SETTINGS, ...settings };
    if (!renderable) {
      renderable = this.#createRenderable(instanceId, newSettings);
      renderable.userData.pose = xyzrpyToPose(newSettings.position, newSettings.rotation);
    }

    const prevSettings = renderable.userData.settings;
    const markersEqual =
      newSettings.size === prevSettings.size &&
      newSettings.divisions === prevSettings.divisions &&
      newSettings.frameId === prevSettings.frameId &&
      newSettings.lineWidth === prevSettings.lineWidth &&
      newSettings.color === prevSettings.color &&
      newSettings.showDistanceCircles === prevSettings.showDistanceCircles;

    renderable.userData.settings = newSettings;
    renderable.applySettings(newSettings);

    // If marker settings changed, generate new marker and update renderable
    if (!markersEqual) {
      const marker = createMarker(newSettings);
      renderable.userData.lineList.update(marker, undefined);
    }

    // 更新 pose if it changed
    if (
      !vec3TupleApproxEquals(newSettings.position, prevSettings.position) ||
      !vec3TupleApproxEquals(newSettings.rotation, prevSettings.rotation)
    ) {
      renderable.userData.pose = xyzrpyToPose(newSettings.position, newSettings.rotation);
    }
  }

  #createRenderable(instanceId: string, settings: LayerSettingsGrid): GridRenderable {
    const marker = createMarker(settings);
    const lineListId = `${instanceId}:LINE_LIST`;
    const lineList = new RenderableLineList(
      lineListId,
      marker,
      undefined,
      this.renderer,
      LINE_OPTIONS,
    );
    const renderable = new GridRenderable(instanceId, this.renderer, settings, lineList);

    this.add(renderable);
    this.renderables.set(instanceId, renderable);
    return renderable;
  }
}

function createMarker(settings: LayerSettingsGrid): Marker {
  const { size, divisions, color: colorStr } = settings;
  const step = size / divisions;
  const halfSize = size / 2;
  const color = { r: 1, g: 1, b: 1, a: 1 };
  stringToRgba(color, colorStr);
  const circleColor: ColorRGBA = { ...color, a: color.a * DISTANCE_CIRCLE_ALPHA };
  const points: Vector3[] = [];
  const colors: ColorRGBA[] = [];
  // 创建 grid of line segments centered around <0, 0>
  for (let i = 0; i <= divisions; i++) {
    const x = -halfSize + i * step;
    points.push({ x, y: -halfSize, z: 0 });
    points.push({ x, y: halfSize, z: 0 });
    points.push({ x: -halfSize, y: x, z: 0 });
    points.push({ x: halfSize, y: x, z: 0 });
    colors.push(color, color, color, color);
  }

  if (settings.showDistanceCircles) {
    const circleCount = Math.max(1, Math.floor(divisions / 2));
    for (let circle = 1; circle <= circleCount; circle++) {
      const radius = (halfSize * circle) / circleCount;
      for (let segment = 0; segment < DISTANCE_CIRCLE_SEGMENTS; segment++) {
        const startAngle = (segment / DISTANCE_CIRCLE_SEGMENTS) * Math.PI * 2;
        const endAngle = ((segment + 1) / DISTANCE_CIRCLE_SEGMENTS) * Math.PI * 2;
        points.push(
          { x: Math.cos(startAngle) * radius, y: Math.sin(startAngle) * radius, z: 0.01 },
          { x: Math.cos(endAngle) * radius, y: Math.sin(endAngle) * radius, z: 0.01 },
        );
        colors.push(circleColor, circleColor);
      }
    }
  }

  return {
    header: {
      frame_id: "", // unused, settings.frameId is used instead
      stamp: TIME_ZERO,
    },
    ns: "",
    id: 0,
    type: MarkerType.LINE_LIST,
    action: MarkerAction.ADD,
    pose: makePose(),
    scale: { x: settings.lineWidth, y: 1, z: 1 },
    color,
    lifetime: TIME_ZERO,
    frame_locked: true,
    points,
    colors,
    text: "",
    mesh_resource: "",
    mesh_use_embedded_materials: false,
  };
}

function buildDistanceLabelSpecs(
  settings: Pick<LayerSettingsGrid, "size" | "divisions">,
): Array<{ text: string; position: Vector3 }> {
  const { size, divisions } = settings;
  if (size <= 0 || divisions < 1) {
    return [];
  }

  const step = size / divisions;
  if (!Number.isFinite(step) || step <= 0) {
    return [];
  }

  const halfSize = size / 2;
  const centerIndex = halfSize / step;

  const indices = new Set<number>();
  for (let k = 1; (k * (k + 1)) / 2 <= divisions; k++) {
    const offset = (k * (k + 1)) / 2;
    for (const sign of [1, -1]) {
      const i = centerIndex + sign * offset;
      const rounded = Math.round(i);
      if (Math.abs(i - rounded) < 0.01 && rounded >= 0 && rounded <= divisions) {
        indices.add(rounded);
      }
    }
  }

  const sortedIndices = [...indices].sort((a, b) => a - b);
  const labels: Array<{ text: string; position: Vector3 }> = [];
  for (const index of sortedIndices) {
    const value = -halfSize + index * step;
    const text = formatDistanceLabel(value);
    labels.push({
      text,
      position: { x: value, y: 0, z: GRID_LABEL_Z_OFFSET },
    });
    labels.push({
      text,
      position: { x: 0, y: value, z: GRID_LABEL_Z_OFFSET },
    });
  }
  return labels;
}

function formatDistanceLabel(value: number): string {
  const rounded = Number(value.toFixed(PRECISION_DISTANCE));
  return `${rounded}m`;
}
