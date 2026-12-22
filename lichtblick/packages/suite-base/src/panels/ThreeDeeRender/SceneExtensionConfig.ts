// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { AebTargets } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/AebTargets";
import { Cameras } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/Cameras";
import { EgoVehicles } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/EgoVehicles";
import { FoxgloveGrid } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/FoxgloveGrid";
import { FrameAxes } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/FrameAxes";
import { FrontFourDRadar } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/FrontFourDRadar";
import { Grids } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/Grids";
import { ImageMode } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/ImageMode/ImageMode";
import { Images } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/Images";
import { LaserScans } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/LaserScans";
import { LeadVehicleEmFilter } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/LeadVehicleEmFilter";
import { Markers } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/Markers";
import { NNOccupancy } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/NNOccupancy";
import { OccupancyGrids } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/OccupancyGrids";
import { PointClouds } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/PointClouds";
import { Polygons } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/Polygons";
import { PoseArrays } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/PoseArrays";
import { Poses } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/Poses";
import { PublishSettings } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/PublishSettings";
import { FoxgloveSceneEntities } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/SceneEntities";
import { SceneSettings } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/SceneSettings";
import { TollGates } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/TollGates";
import { TrackHistory } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/TrackHistory";
import { TrafficControlAnchors } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/TrafficControlAnchors";
import { TrafficLights } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/TrafficLights";
import { Urdfs } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/Urdfs";
import { VelodyneScans } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/VelodyneScans";

import { IRenderer } from "./IRenderer";
import { SceneExtension } from "./SceneExtension";
import { MeasurementTool } from "./renderables/MeasurementTool";
import { PublishClickTool } from "./renderables/PublishClickTool";
import { InterfaceMode } from "./types";

/** SceneExtensionConfig 配置类型 */
export type SceneExtensionConfig = {
  /** Reserved because Renderer has members that reference them specifically */
  reserved: ReservedSceneExtensionConfig;
  extensionsById: Record<string, ExtensionOverride<SceneExtension>>;
};

/** ReservedSceneExtensionConfig 配置类型 */
export type ReservedSceneExtensionConfig = {
  imageMode: ExtensionOverride<ImageMode>;
  measurementTool: ExtensionOverride<MeasurementTool>;
  publishClickTool: ExtensionOverride<PublishClickTool>;
};

/** ExtensionOverride 类型 */
export type ExtensionOverride<ExtensionType extends SceneExtension> = {
  init: (renderer: IRenderer) => ExtensionType;
  /** Which interfaceModes this extension is supported in. 如果为 undefined， will default be present in BOTH '3d' and 'image' modes */
  supportedInterfaceModes?: InterfaceMode[];
};

/** DEFAULT_SCENE_EXTENSION_CONFIG 组件 */
export const DEFAULT_SCENE_EXTENSION_CONFIG: SceneExtensionConfig = {
  reserved: {
    imageMode: {
      init: (renderer: IRenderer) => new ImageMode(renderer),
    },
    measurementTool: {
      init: (renderer: IRenderer) => new MeasurementTool(renderer),
    },
    publishClickTool: {
      init: (renderer: IRenderer) => new PublishClickTool(renderer),
    },
  },
  extensionsById: {
    [PublishSettings.extensionId]: {
      init: (renderer: IRenderer) => new PublishSettings(renderer),
      supportedInterfaceModes: ["3d"],
    },
    [Images.extensionId]: {
      init: (renderer: IRenderer) => new Images(renderer),
      supportedInterfaceModes: ["3d"],
    },
    [Cameras.extensionId]: {
      init: (renderer: IRenderer) => new Cameras(renderer),
      supportedInterfaceModes: ["3d"],
    },
    [SceneSettings.extensionId]: {
      init: (renderer: IRenderer) => new SceneSettings(renderer),
    },
    [FrameAxes.extensionId]: {
      init: (renderer: IRenderer) =>
        // only show frame axes and labels by default when in 3d mode
        new FrameAxes(renderer, { visible: renderer.interfaceMode === "3d" }),
    },
    [FrontFourDRadar.extensionId]: {
      init: (renderer: IRenderer) => new FrontFourDRadar(renderer),
      supportedInterfaceModes: ["3d"],
    },
    [Grids.extensionId]: {
      init: (renderer: IRenderer) => new Grids(renderer),
    },
    [EgoVehicles.extensionId]: {
      init: (renderer: IRenderer) => new EgoVehicles(renderer),
      supportedInterfaceModes: ["3d"],
    },
    [TrackHistory.extensionId]: {
      init: (renderer: IRenderer) => new TrackHistory(renderer),
      supportedInterfaceModes: ["3d"],
    },
    [AebTargets.extensionId]: {
      init: (renderer: IRenderer) => new AebTargets(renderer),
      supportedInterfaceModes: ["3d"],
    },
    // Must run before Markers so the same-frame EM replacement receives pose updates.
    [LeadVehicleEmFilter.extensionId]: {
      init: (renderer: IRenderer) => new LeadVehicleEmFilter(renderer),
      supportedInterfaceModes: ["3d"],
    },
    [Markers.extensionId]: {
      init: (renderer: IRenderer) => new Markers(renderer),
    },
    [TrafficControlAnchors.extensionId]: {
      init: (renderer: IRenderer) => new TrafficControlAnchors(renderer),
      supportedInterfaceModes: ["3d"],
    },
    [TrafficLights.extensionId]: {
      init: (renderer: IRenderer) => new TrafficLights(renderer),
      supportedInterfaceModes: ["3d"],
    },
    [TollGates.extensionId]: {
      init: (renderer: IRenderer) => new TollGates(renderer),
      supportedInterfaceModes: ["3d"],
    },
    [FoxgloveSceneEntities.extensionId]: {
      init: (renderer: IRenderer) => new FoxgloveSceneEntities(renderer),
    },
    [FoxgloveGrid.extensionId]: {
      init: (renderer: IRenderer) => new FoxgloveGrid(renderer),
    },
    [LaserScans.extensionId]: {
      init: (renderer: IRenderer) => new LaserScans(renderer),
    },
    [OccupancyGrids.extensionId]: {
      init: (renderer: IRenderer) => new OccupancyGrids(renderer),
    },
    [NNOccupancy.extensionId]: {
      init: (renderer: IRenderer) => new NNOccupancy(renderer),
      supportedInterfaceModes: ["3d"],
    },
    [PointClouds.extensionId]: {
      init: (renderer: IRenderer) => new PointClouds(renderer),
    },
    [Polygons.extensionId]: {
      init: (renderer: IRenderer) => new Polygons(renderer),
    },
    [Poses.extensionId]: {
      init: (renderer: IRenderer) => new Poses(renderer),
    },
    [PoseArrays.extensionId]: {
      init: (renderer: IRenderer) => new PoseArrays(renderer),
    },
    [Urdfs.extensionId]: {
      init: (renderer: IRenderer) => new Urdfs(renderer),
    },
    [VelodyneScans.extensionId]: {
      init: (renderer: IRenderer) => new VelodyneScans(renderer),
    },
  },
};
