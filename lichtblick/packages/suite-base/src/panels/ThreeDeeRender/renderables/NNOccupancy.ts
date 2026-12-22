// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { t } from "i18next";
import * as THREE from "three";

import { toNanoSec } from "@lichtblick/rostime";
import { SettingsTreeAction, SettingsTreeFields } from "@lichtblick/suite";
import type { RosValue } from "@lichtblick/suite-base/players/types";
import { getEffectiveEventTimeNs } from "@lichtblick/suite-base/util/messageTime";

import { NN_OCC_COLORS } from "../../../messageConverters/colors";
import type { AnyRendererSubscription, IRenderer } from "../IRenderer";
import { BaseUserData, Renderable } from "../Renderable";
import { PartialMessageEvent, SceneExtension, onlyLastByTopicMessage } from "../SceneExtension";
import { SettingsTreeEntry } from "../SettingsManager";
import { rgbToThreeColor } from "../color";
import { normalizeByteArray } from "../normalizeMessages";
import { ColorRGBA, NN_OCC_DATATYPES } from "../ros";
import { BaseSettings } from "../settings";
import { topicIsConvertibleToSchema } from "../topicIsConvertibleToSchema";
import { makePose } from "../transforms";
import type { ObjectFilterSettings } from "./TopicMarkers";
import { createGeometry } from "./markers/RenderableCube";
import { MeshStandardMaterialWithInstanceOpacity } from "./materials/MeshStandardMaterialWithInstanceOpacity";

const INVALID_NN_OCCUPANCY = "INVALID_NN_OCCUPANCY";
const DEFAULT_MAX_VOXELS = 200_000;
const MAX_NN_OCC_VOXELS = 320_000;
const DEFAULT_NN_OCC_FRAME_ID = "vehicle";
const tempVoxelMatrix = new THREE.Matrix4();
const tempVoxelColor = new THREE.Color();

type NNOccupancySettings = BaseSettings & {
  showFree: boolean;
  showUnknown: boolean;
  maxVoxels: number;
  opacity: number;
  objectFilter?: ObjectFilterSettings;
};

type SparseVoxel = {
  vx?: number;
  vy?: number;
  vz?: number;
  voxel_type?: number;
  voxel_score?: number;
};

type DensePayload = {
  occ_state?: unknown;
  occ_prob?: unknown;
  observed_mask?: unknown;
  surface_type?: unknown;
};

type SparsePayload = {
  default_state?: number;
  voxels?: SparseVoxel[];
  surface_type?: unknown;
  semantic_id?: number[];
};

export type NNOccupancyMessage = {
  timestamp_ns?: number | bigint;
  frame_id?: string;
  voxel_size_m?: readonly (number | undefined)[];
  x_min_m?: number;
  x_max_m?: number;
  y_min_m?: number;
  y_max_m?: number;
  z_min_m?: number;
  z_max_m?: number;
  origin_x_m?: number;
  origin_y_m?: number;
  origin_z_m?: number;
  layout?: string;
  nx?: number;
  ny?: number;
  nz?: number;
  compression?: number;
  payload_type?: number;
  dense?: DensePayload;
  sparse?: SparsePayload;
};

type NNOccupancyUserData = BaseUserData & {
  topic: string;
  settings: NNOccupancySettings;
  message: NNOccupancyMessage;
  mesh: THREE.InstancedMesh<THREE.BoxGeometry, MeshStandardMaterialWithInstanceOpacity>;
  material: MeshStandardMaterialWithInstanceOpacity;
};

const DEFAULT_SETTINGS: NNOccupancySettings = {
  visible: false,
  frameLocked: false,
  showFree: false,
  showUnknown: false,
  maxVoxels: DEFAULT_MAX_VOXELS,
  opacity: 0.75,
};

const DEFAULT_COLOR: ColorRGBA = NN_OCC_COLORS.occupied;

// Keep the first two entries aligned with OccSparseVoxel.VoxelType. Additional
// entries provide stable colors for future sparse voxel types.
const SPARSE_TYPE_COLOR_RAMP: readonly ColorRGBA[] = [
  NN_OCC_COLORS.ground,
  NN_OCC_COLORS.occupied,
  NN_OCC_COLORS.type3,
  NN_OCC_COLORS.type4,
  NN_OCC_COLORS.type5,
  NN_OCC_COLORS.type6,
];

/** Renders NN occupancy voxels as an instanced cube grid. */
export class NNOccupancyRenderable extends Renderable<NNOccupancyUserData> {
  public override dispose(): void {
    this.userData.material.dispose();
  }

  public override details(): Record<string, RosValue> {
    return this.userData.message as unknown as Record<string, RosValue>;
  }
}

/** ThreeDee scene extension for perception_nn_msgs/NNOccMsg. */
export class NNOccupancy extends SceneExtension<NNOccupancyRenderable> {
  public static extensionId = "perception_nn_msgs.NNOccupancy";
  #sparseTypesByTopic = new Map<string, Set<number>>();

  public constructor(renderer: IRenderer, name: string = NNOccupancy.extensionId) {
    super(name, renderer);
  }

  public override removeAllRenderables(): void {
    this.#sparseTypesByTopic.clear();
    super.removeAllRenderables();
  }

  public override getSubscriptions(): readonly AnyRendererSubscription[] {
    return [
      {
        type: "schema",
        schemaNames: NN_OCC_DATATYPES,
        subscription: {
          handler: this.#handleMessage,
          filterQueue: onlyLastByTopicMessage,
        },
      },
    ];
  }

  public override settingsNodes(): SettingsTreeEntry[] {
    const entries: SettingsTreeEntry[] = [];
    const configTopics = this.renderer.config.topics;

    for (const topic of this.renderer.topics ?? []) {
      if (!topicIsConvertibleToSchema(topic, NN_OCC_DATATYPES)) {
        continue;
      }

      const config = { ...DEFAULT_SETTINGS, ...configTopics[topic.name] } as NNOccupancySettings;
      const fields: SettingsTreeFields = {
        showFree: {
          label: t("threeDee:showFreeVoxels"),
          input: "boolean",
          value: config.showFree,
        },
        showUnknown: {
          label: t("threeDee:showUnknownVoxels"),
          input: "boolean",
          value: config.showUnknown,
        },
        maxVoxels: {
          label: t("threeDee:maxVoxels"),
          input: "number",
          min: 1,
          max: MAX_NN_OCC_VOXELS,
          step: 1_000,
          precision: 0,
          value: config.maxVoxels,
        },
        opacity: {
          label: t("threeDee:opacity"),
          input: "number",
          min: 0,
          max: 1,
          step: 0.05,
          precision: 2,
          value: config.opacity,
        },
        frameLocked: {
          label: t("threeDee:frameLock"),
          input: "boolean",
          value: config.frameLocked,
        },
      };
      for (const type of this.#sparseTypesByTopic.get(topic.name) ?? []) {
        fields[sparseTypeSettingKey(type)] = {
          label: sparseTypeLabel(type),
          input: "boolean",
          value: isSparseTypeVisible(config, type),
        };
      }

      const children = {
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
              ...({ fixedTopicName: topic.name, noMultiSlices: false } as {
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
      };

      entries.push({
        path: ["topics", topic.name],
        node: {
          type: topic.schemaName,
          label: topic.name,
          icon: "Cells",
          fields,
          children,
          visible: config.visible,
          order: topic.name.toLocaleLowerCase(),
          handler: this.handleSettingsAction,
        },
      });
    }

    return entries;
  }

  public override handleSettingsAction = (action: SettingsTreeAction): void => {
    const path = action.payload.path;
    if (
      action.action !== "update" ||
      (path.length !== 3 && !(path.length === 4 && path[2] === "objectFilter"))
    ) {
      return;
    }

    this.saveSetting(path, action.payload.value);

    const topic = path[1]!;
    const renderable = this.renderables.get(topic);
    if (!renderable) {
      return;
    }

    const settings = {
      ...DEFAULT_SETTINGS,
      ...this.renderer.config.topics[topic],
    } as NNOccupancySettings;
    renderable.userData.settings = settings;
    this.#updateRenderable(
      renderable,
      renderable.userData.message,
      renderable.userData.receiveTime,
    );
  };

  #handleMessage = (messageEvent: PartialMessageEvent<NNOccupancyMessage>): void => {
    const topic = messageEvent.topic;
    const message = messageEvent.message as unknown as NNOccupancyMessage;
    const receiveTime = toNanoSec(messageEvent.receiveTime);
    const messageTime = getEffectiveEventTimeNs(messageEvent);
    if (updateSparseTypes(this.#sparseTypesByTopic, topic, message)) {
      this.updateSettingsTree();
    }
    let renderable = this.renderables.get(topic);

    if (!renderable) {
      const settings = {
        ...DEFAULT_SETTINGS,
        ...this.renderer.config.topics[topic],
      } as NNOccupancySettings;
      const material = new MeshStandardMaterialWithInstanceOpacity({
        metalness: 0,
        roughness: 1,
        dithering: true,
        side: THREE.DoubleSide,
      });
      material.opacity = settings.opacity;
      material.transparent = settings.opacity < 1;
      // Dense voxel layers need depth writes to avoid transparent-instance draw-order artifacts.
      material.depthWrite = true;
      const geometry = this.renderer.sharedGeometry
        .getGeometry(`${this.constructor.name}-cube`, createGeometry)
        .clone();
      geometry.setAttribute(
        "instanceOpacity",
        new THREE.InstancedBufferAttribute(new Float32Array(settings.maxVoxels), 1),
      );
      const mesh = new THREE.InstancedMesh(geometry, material, settings.maxVoxels);
      mesh.frustumCulled = false;
      mesh.count = 0;
      renderable = new NNOccupancyRenderable(topic, this.renderer, {
        receiveTime,
        messageTime,
        frameId: this.renderer.normalizeFrameId(DEFAULT_NN_OCC_FRAME_ID),
        pose: makePose(),
        settingsPath: ["topics", topic],
        settings,
        topic,
        message,
        mesh,
        material,
      });
      renderable.add(mesh);
      this.add(renderable);
      this.renderables.set(topic, renderable);
    }

    this.#updateRenderable(renderable, message, receiveTime, messageTime);
  };

  #updateRenderable(
    renderable: NNOccupancyRenderable,
    message: NNOccupancyMessage,
    receiveTime: bigint,
    messageTime = renderable.userData.messageTime,
  ): void {
    try {
      const decoded = decodeNNOccupancy(message, renderable.userData.settings);
      renderable.userData.message = message;
      renderable.userData.receiveTime = receiveTime;
      renderable.userData.messageTime = messageTime;
      renderable.userData.frameId = this.renderer.normalizeFrameId(DEFAULT_NN_OCC_FRAME_ID);
      const mesh = ensureVoxelMeshCapacity(renderable, decoded.points.length);
      updateVoxelMesh(mesh, decoded, DEFAULT_COLOR);
      const transparent = renderable.userData.settings.opacity < 1;
      if (renderable.userData.material.transparent !== transparent) {
        renderable.userData.material.transparent = transparent;
        renderable.userData.material.needsUpdate = true;
      }
      renderable.userData.material.opacity = renderable.userData.settings.opacity;
      renderable.userData.material.depthWrite = true;
      this.renderer.settings.errors.clearTopic(renderable.userData.topic);
    } catch (error) {
      const messageText = error instanceof Error ? error.message : String(error);
      this.renderer.settings.errors.addToTopic(
        renderable.userData.topic,
        INVALID_NN_OCCUPANCY,
        messageText,
      );
      renderable.userData.mesh.count = 0;
    }
  }
}

export function decodeNNOccupancy(
  message: NNOccupancyMessage,
  settings: Pick<
    NNOccupancySettings,
    "showFree" | "showUnknown" | "maxVoxels" | "objectFilter"
  > = DEFAULT_SETTINGS,
): {
  points: { x: number; y: number; z: number }[];
  colors: ColorRGBA[];
  voxelSize: THREE.Vector3;
} {
  if ((message.compression ?? 0) !== 0) {
    throw new Error(
      `Unsupported NNOccMsg compression ${message.compression}; only COMPRESSION_NONE is currently supported`,
    );
  }

  const voxelSize = readVoxelSize(message);
  const origin = {
    x: message.origin_x_m ?? message.x_min_m ?? 0,
    y: message.origin_y_m ?? message.y_min_m ?? 0,
    z: message.origin_z_m ?? message.z_min_m ?? 0,
  };
  const points: { x: number; y: number; z: number }[] = [];
  const colors: ColorRGBA[] = [];

  if (message.sparse) {
    decodeSparse(message.sparse, origin, voxelSize, settings, points, colors);
  } else if (message.dense) {
    decodeDense(message, message.dense, origin, voxelSize, settings, points, colors);
  } else {
    throw new Error("NNOccMsg has no sparse or dense payload");
  }

  return { points, colors, voxelSize: new THREE.Vector3(...voxelSize) };
}

function updateVoxelMesh(
  mesh: THREE.InstancedMesh<THREE.BoxGeometry, MeshStandardMaterialWithInstanceOpacity>,
  decoded: {
    points: { x: number; y: number; z: number }[];
    colors: ColorRGBA[];
    voxelSize: THREE.Vector3;
  },
  defaultColor: ColorRGBA,
): void {
  const wasEmpty = mesh.count === 0;
  const instanceOpacity = mesh.geometry.getAttribute(
    "instanceOpacity",
  ) as THREE.InstancedBufferAttribute;
  for (let i = 0; i < decoded.points.length; i++) {
    const point = decoded.points[i]!;
    const color = decoded.colors[i] ?? defaultColor;
    tempVoxelMatrix.makeTranslation(point.x, point.y, point.z);
    tempVoxelMatrix.scale(decoded.voxelSize);
    mesh.setMatrixAt(i, tempVoxelMatrix);
    mesh.setColorAt(i, rgbToThreeColor(tempVoxelColor, color));
    instanceOpacity.setX(i, color.a);
  }
  if (wasEmpty && decoded.points.length > 0) {
    // Three.js needs a material update when instanced colors are introduced after an empty draw.
    mesh.material.needsUpdate = true;
  }
  mesh.count = decoded.points.length;
  mesh.instanceMatrix.needsUpdate = true;
  instanceOpacity.needsUpdate = true;
  if (mesh.instanceColor) {
    mesh.instanceColor.needsUpdate = true;
  }
}

function ensureVoxelMeshCapacity(
  renderable: NNOccupancyRenderable,
  count: number,
): THREE.InstancedMesh<THREE.BoxGeometry, MeshStandardMaterialWithInstanceOpacity> {
  const current = renderable.userData.mesh;
  if (count <= current.instanceMatrix.count) {
    return current;
  }

  const capacity = Math.max(count, Math.trunc(current.instanceMatrix.count * 1.5) + 16);
  const geometry = current.geometry.clone();
  geometry.setAttribute(
    "instanceOpacity",
    new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1),
  );
  const replacement = new THREE.InstancedMesh(geometry, current.material, capacity);
  replacement.frustumCulled = false;
  replacement.count = 0;
  current.removeFromParent();
  renderable.add(replacement);
  renderable.userData.mesh = replacement;
  return replacement;
}

function decodeSparse(
  payload: SparsePayload,
  origin: { x: number; y: number; z: number },
  voxelSize: [number, number, number],
  settings: Pick<NNOccupancySettings, "showFree" | "showUnknown" | "maxVoxels" | "objectFilter">,
  points: { x: number; y: number; z: number }[],
  colors: ColorRGBA[],
): void {
  const voxels = payload.voxels ?? [];
  const surfaceTypes = normalizeByteArray(payload.surface_type);
  const typedVoxels = new Map<string, number>();
  for (const voxel of voxels) {
    if (isRenderableSparseType(voxel.voxel_type)) {
      typedVoxels.set(
        sparseVoxelKey(voxel.vx ?? 0, voxel.vy ?? 0, voxel.vz ?? 0),
        voxel.voxel_type,
      );
    }
  }

  for (let voxelIndex = 0; voxelIndex < voxels.length; voxelIndex++) {
    const voxel = voxels[voxelIndex]!;
    if (points.length >= settings.maxVoxels) {
      break;
    }
    const type = voxel.voxel_type;
    if (!isRenderableSparseType(type)) {
      continue;
    }
    if (!isSparseTypeVisible(settings, type)) {
      continue;
    }
    if (
      !passesVoxelFilter(settings.objectFilter, {
        kind: "sparse",
        voxel,
        surfaceType: surfaceTypes[voxelIndex],
        semanticId: payload.semantic_id?.[voxelIndex],
      })
    ) {
      continue;
    }
    if (isInteriorSparseVoxel(voxel, type, typedVoxels)) {
      continue;
    }
    points.push({
      x: origin.x + ((voxel.vx ?? 0) + 0.5) * voxelSize[0],
      y: origin.y + ((voxel.vy ?? 0) + 0.5) * voxelSize[1],
      z: origin.z + ((voxel.vz ?? 0) + 0.5) * voxelSize[2],
    });
    colors.push(
      colorForVoxel(
        type,
        surfaceTypes[voxelIndex],
        payload.semantic_id?.[voxelIndex],
        voxel.voxel_score,
        "sparse",
      ),
    );
  }
}

function isInteriorSparseVoxel(
  voxel: SparseVoxel,
  type: number,
  typedVoxels: ReadonlyMap<string, number>,
): boolean {
  const x = voxel.vx ?? 0;
  const y = voxel.vy ?? 0;
  const z = voxel.vz ?? 0;
  return (
    typedVoxels.get(sparseVoxelKey(x + 1, y, z)) === type &&
    typedVoxels.get(sparseVoxelKey(x - 1, y, z)) === type &&
    typedVoxels.get(sparseVoxelKey(x, y + 1, z)) === type &&
    typedVoxels.get(sparseVoxelKey(x, y - 1, z)) === type &&
    typedVoxels.get(sparseVoxelKey(x, y, z + 1)) === type &&
    typedVoxels.get(sparseVoxelKey(x, y, z - 1)) === type
  );
}

function sparseVoxelKey(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

function decodeDense(
  message: NNOccupancyMessage,
  payload: DensePayload,
  origin: { x: number; y: number; z: number },
  voxelSize: [number, number, number],
  settings: Pick<NNOccupancySettings, "showFree" | "showUnknown" | "maxVoxels" | "objectFilter">,
  points: { x: number; y: number; z: number }[],
  colors: ColorRGBA[],
): void {
  const nx = integerField(message.nx);
  const ny = integerField(message.ny);
  const nz = integerField(message.nz);
  const expectedSize = nx * ny * nz;
  const state = normalizeByteArray(payload.occ_state);
  if (nx <= 0 || ny <= 0 || nz <= 0 || state.length < expectedSize) {
    throw new Error(
      `Invalid dense NNOccMsg shape ${nx}x${ny}x${nz}; occ_state has ${state.length} bytes`,
    );
  }

  const probabilities = normalizeByteArray(payload.occ_prob);
  const surfaceTypes = normalizeByteArray(payload.surface_type);
  const layout = message.layout?.toLowerCase() ?? "zyx";
  for (let z = 0; z < nz && points.length < settings.maxVoxels; z++) {
    for (let y = 0; y < ny && points.length < settings.maxVoxels; y++) {
      for (let x = 0; x < nx && points.length < settings.maxVoxels; x++) {
        const index = denseIndex(x, y, z, nx, ny, nz, layout);
        const value = state[index] ?? 0;
        if (!shouldRenderState(value, settings)) {
          continue;
        }
        const probability = probabilityAt(probabilities, index, expectedSize);
        if (
          !passesVoxelFilter(settings.objectFilter, {
            kind: "dense",
            state: value,
            probability,
            surfaceType: surfaceTypes[index],
          })
        ) {
          continue;
        }
        points.push({
          x: origin.x + (x + 0.5) * voxelSize[0],
          y: origin.y + (y + 0.5) * voxelSize[1],
          z: origin.z + (z + 0.5) * voxelSize[2],
        });
        colors.push(colorForVoxel(value, surfaceTypes[index], undefined, probability, "dense"));
      }
    }
  }
}

type VoxelFilterContext =
  | {
      kind: "sparse";
      voxel: SparseVoxel;
      surfaceType: number | undefined;
      semanticId: number | undefined;
    }
  | {
      kind: "dense";
      state: number;
      probability: number | undefined;
      surfaceType: number | undefined;
    };

function passesVoxelFilter(
  filter: ObjectFilterSettings | undefined,
  context: VoxelFilterContext,
): boolean {
  const configuredField = filter?.field?.trim();
  if (
    filter?.enabled !== true ||
    configuredField == undefined ||
    configuredField.length === 0 ||
    filter.value == undefined
  ) {
    return true;
  }

  const field = normalizeVoxelFilterField(configuredField);
  let rawValue: unknown;
  if (context.kind === "sparse") {
    if (field === "sparse.surface_type") {
      rawValue = context.surfaceType;
    } else if (field === "sparse.semantic_id") {
      rawValue = context.semanticId;
    } else if (field.startsWith("sparse.voxels.")) {
      rawValue = getNestedValue(context.voxel, field.slice("sparse.voxels.".length));
    }
  } else if (field === "dense.occ_state") {
    rawValue = context.state;
  } else if (field === "dense.occ_prob") {
    rawValue = context.probability;
  } else if (field === "dense.surface_type") {
    rawValue = context.surfaceType;
  }

  const actual = Number(rawValue);
  const expected = filter.value;
  if (!Number.isFinite(actual) || !Number.isFinite(expected)) {
    return false;
  }
  switch (filter.operator ?? ">") {
    case ">":
      return actual > expected;
    case ">=":
      return actual >= expected;
    case "=":
      return actual === expected;
    case "<=":
      return actual <= expected;
    case "<":
      return actual < expected;
  }
}

function normalizeVoxelFilterField(field: string): string {
  const payloadStart = field.search(/(?:^|\.)(?:sparse|dense)\./);
  const relative =
    payloadStart < 0 ? field : field.slice(payloadStart + (field[payloadStart] === "." ? 1 : 0));
  return relative.replace(/\[[^\]]+\]/g, "");
}

function getNestedValue(value: object, path: string): unknown {
  return path.split(".").reduce<unknown>((current, key) => {
    return current != undefined && typeof current === "object"
      ? (current as Record<string, unknown>)[key]
      : undefined;
  }, value);
}

function denseIndex(
  x: number,
  y: number,
  z: number,
  nx: number,
  ny: number,
  nz: number,
  layout: string,
): number {
  if (layout.includes("xyz")) {
    return z + nz * (y + ny * x);
  }
  return x + nx * (y + ny * z);
}

function probabilityAt(data: Uint8Array, index: number, voxelCount: number): number | undefined {
  if (data.length === voxelCount) {
    return (data[index] ?? 0) / 255;
  }
  if (data.length === voxelCount * 4) {
    return new DataView(data.buffer, data.byteOffset, data.byteLength).getFloat32(index * 4, true);
  }
  return undefined;
}

function isRenderableSparseType(type: number | undefined): type is number {
  return type != undefined && type > 0;
}

function updateSparseTypes(
  typesByTopic: Map<string, Set<number>>,
  topic: string,
  message: NNOccupancyMessage,
): boolean {
  const types = typesByTopic.get(topic) ?? new Set<number>();
  const previousSize = types.size;
  for (const voxel of message.sparse?.voxels ?? []) {
    if (isRenderableSparseType(voxel.voxel_type)) {
      types.add(voxel.voxel_type);
    }
  }
  typesByTopic.set(topic, types);
  return types.size !== previousSize;
}

function sparseTypeSettingKey(type: number): string {
  return `showType${type}`;
}

function isSparseTypeVisible(
  settings: Pick<NNOccupancySettings, "showFree" | "showUnknown" | "maxVoxels">,
  type: number,
): boolean {
  const value = (settings as unknown as Record<string, unknown>)[sparseTypeSettingKey(type)];
  return value == undefined ? type !== 1 : value === true;
}

function sparseTypeLabel(type: number): string {
  if (type === 1) {
    return t("threeDee:nnOccGround");
  }
  if (type === 2) {
    return t("threeDee:nnOccOccupied");
  }
  return t("threeDee:nnOccType", { type });
}

function shouldRenderState(
  state: number,
  settings: Pick<NNOccupancySettings, "showFree" | "showUnknown">,
): boolean {
  if (state === 0) {
    return settings.showUnknown;
  }
  if (state === 1) {
    return settings.showFree;
  }
  return true;
}

function colorForVoxel(
  state: number,
  surfaceType: number | undefined,
  semanticId: number | undefined,
  score: number | undefined,
  payloadKind: "dense" | "sparse",
): ColorRGBA {
  const semanticColor = colorForSemanticId(semanticId);
  if (semanticColor) {
    return applyScore(semanticColor, score);
  }

  const surfaceColor = colorForSurfaceType(surfaceType);
  if (surfaceColor) {
    return applyScore(surfaceColor, score);
  }

  if (payloadKind === "sparse") {
    return applyScore(colorForSparseType(state), score);
  }

  return applyScore(colorForState(state), score);
}

function colorForSparseType(type: number): ColorRGBA {
  return SPARSE_TYPE_COLOR_RAMP[(type - 1) % SPARSE_TYPE_COLOR_RAMP.length]!;
}

function colorForState(state: number): ColorRGBA {
  let color: ColorRGBA;
  if (state === 0) {
    color = NN_OCC_COLORS.unknown;
  } else if (state === 1) {
    color = NN_OCC_COLORS.free;
  } else if (state === 2) {
    color = NN_OCC_COLORS.occupied;
  } else {
    color = NN_OCC_COLORS.otherState;
  }
  return color;
}

function colorForSurfaceType(surfaceType: number | undefined): ColorRGBA | undefined {
  switch (surfaceType) {
    case 1:
      return NN_OCC_COLORS.surface.ground;
    case 2:
      return NN_OCC_COLORS.surface.obstacle;
    case 3:
      return NN_OCC_COLORS.surface.curb;
    case 4:
      return NN_OCC_COLORS.surface.wall;
    case 5:
      return NN_OCC_COLORS.surface.vegetation;
    case 255:
      return NN_OCC_COLORS.surface.other;
    default:
      return undefined;
  }
}

function colorForSemanticId(semanticId: number | undefined): ColorRGBA | undefined {
  switch (semanticId) {
    case 1:
    case 19:
      return NN_OCC_COLORS.semantic.bicycle;
    case 3:
    case 4:
    case 9:
    case 10:
    case 16:
    case 18:
    case 20:
    case 21:
    case 23:
    case 24:
      return NN_OCC_COLORS.semantic.vehicle;
    case 13:
      return NN_OCC_COLORS.semantic.pedestrian;
    case 17:
      return NN_OCC_COLORS.semantic.trafficCone;
    default:
      return undefined;
  }
}

function applyScore(color: ColorRGBA, score: number | undefined): ColorRGBA {
  if (score != undefined && Number.isFinite(score)) {
    const intensity = 0.35 + 0.65 * Math.max(0, Math.min(1, score));
    return {
      r: color.r * intensity,
      g: color.g * intensity,
      b: color.b * intensity,
      a: color.a,
    };
  }
  return color;
}

function readVoxelSize(message: NNOccupancyMessage): [number, number, number] {
  const explicit = message.voxel_size_m;
  const x =
    rangeVoxelSize(message.x_min_m, message.x_max_m, message.nx) ??
    positive(Number(explicit?.[0])) ??
    1;
  const y =
    rangeVoxelSize(message.y_min_m, message.y_max_m, message.ny) ??
    positive(Number(explicit?.[1])) ??
    x;
  const z =
    rangeVoxelSize(message.z_min_m, message.z_max_m, message.nz) ??
    positive(Number(explicit?.[2])) ??
    y;
  return [x, y, z];
}

function rangeVoxelSize(min: unknown, max: unknown, count: unknown): number | undefined {
  const minValue = typeof min === "number" ? min : undefined;
  const maxValue = typeof max === "number" ? max : undefined;
  const countValue = typeof count === "number" ? count : undefined;
  if (
    minValue == undefined ||
    maxValue == undefined ||
    countValue == undefined ||
    !Number.isFinite(minValue) ||
    !Number.isFinite(maxValue) ||
    !Number.isFinite(countValue) ||
    countValue <= 0
  ) {
    return undefined;
  }
  return positive((maxValue - minValue) / countValue);
}

function positive(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

function integerField(value: number | undefined): number {
  return value != undefined && Number.isFinite(value) ? Math.trunc(value) : 0;
}
