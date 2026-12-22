// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { t } from "i18next";
import * as _ from "lodash-es";

import { SettingsTreeAction, SettingsTreeFields } from "@lichtblick/suite";

import type { IRenderer } from "../IRenderer";
import { DEFAULT_MESH_UP_AXIS } from "../ModelCache";
import { SceneExtension } from "../SceneExtension";
import { SettingsTreeEntry } from "../SettingsManager";
import {
  applyInfoOverlaySettingsAction,
  buildInfoOverlaySettings,
  normalizeInfoOverlayConfig,
} from "../infoOverlay";
import {
  DEFAULT_LABEL_SCREEN_FONT_SIZE,
  DEFAULT_LABEL_WORLD_FONT_SIZE,
} from "./markers/RenderableTextViewFacing";

/** DEFAULT_LABEL_SCALE_FACTOR 组件 */
export const DEFAULT_LABEL_SCALE_FACTOR = 1;

/** SceneSettings 组件 */
export class SceneSettings extends SceneExtension {
  public static extensionId = "foxglove.SceneSettings";
  public constructor(renderer: IRenderer, name: string = SceneSettings.extensionId) {
    super(name, renderer);

    renderer.labelPool.scaleFactor =
      renderer.config.scene.labelScaleFactor ?? DEFAULT_LABEL_SCALE_FACTOR;
  }

  public override dispose(): void {
    super.dispose();
  }

  public override settingsNodes(): SettingsTreeEntry[] {
    const config = this.renderer.config;
    const handler = this.handleSettingsAction;
    const infoOverlay = normalizeInfoOverlayConfig(config.scene.infoOverlay);

    const fields: SettingsTreeFields = {
      enableStats: {
        label: t("threeDee:renderStats"),
        input: "boolean",
        value: config.scene.enableStats,
      },
      debugPicking: {
        label: t("threeDee:debugPicking"),
        input: "boolean",
        value: this.renderer.debugPicking,
      },
      backgroundColor: {
        label: t("threeDee:background"),
        input: "rgb",
        value: config.scene.backgroundColor,
      },
      labelScaleFactor: {
        label: t("threeDee:labelScale"),
        help: t("threeDee:labelScaleHelp"),
        input: "number",
        min: 0,
        step: 0.1,
        precision: 2,
        value: config.scene.labelScaleFactor,
        placeholder: String(DEFAULT_LABEL_SCALE_FACTOR),
      },
      labelScaleMode: {
        label: t("threeDee:labelScaleMode"),
        help: t("threeDee:labelScaleModeHelp"),
        input: "select",
        value: config.scene.labelScaleMode ?? "auto",
        options: [
          { label: t("threeDee:labelScaleModeAuto"), value: "auto" },
          { label: t("threeDee:labelScaleModeScreen"), value: "screen" },
          { label: t("threeDee:labelScaleModeWorld"), value: "world" },
        ],
      },
      ignoreColladaUpAxis: {
        label: t("threeDee:ignoreColladaUpAxis"),
        help: t("threeDee:ignoreColladaUpAxisHelp"),
        input: "boolean",
        value: config.scene.ignoreColladaUpAxis,
        error:
          (config.scene.ignoreColladaUpAxis ?? false) !==
          this.renderer.modelCache.options.ignoreColladaUpAxis
            ? t("threeDee:takeEffectAfterReboot")
            : undefined,
      },
      meshUpAxis: {
        label: t("threeDee:meshUpAxis"),
        help: t("threeDee:meshUpAxisHelp"),
        input: "select",
        value: config.scene.meshUpAxis ?? DEFAULT_MESH_UP_AXIS,
        options: [
          { label: t("threeDee:YUp"), value: "y_up" },
          { label: t("threeDee:ZUp"), value: "z_up" },
        ],
        error:
          (config.scene.meshUpAxis ?? DEFAULT_MESH_UP_AXIS) !==
          this.renderer.modelCache.options.meshUpAxis
            ? t("threeDee:takeEffectAfterReboot")
            : undefined,
      },
    };

    const labelScaleMode = config.scene.labelScaleMode ?? "auto";
    if (labelScaleMode === "screen") {
      fields.labelScreenFontSize = {
        label: t("threeDee:labelScreenFontSize"),
        help: t("threeDee:labelScreenFontSizeHelp"),
        input: "number",
        min: 1,
        step: 1,
        precision: 0,
        value: config.scene.labelScreenFontSize,
        placeholder: String(DEFAULT_LABEL_SCREEN_FONT_SIZE),
      };
    } else if (labelScaleMode === "world") {
      fields.labelWorldFontSize = {
        label: t("threeDee:labelWorldFontSize"),
        help: t("threeDee:labelWorldFontSizeHelp"),
        input: "number",
        min: 0.1,
        step: 0.1,
        precision: 1,
        value: config.scene.labelWorldFontSize,
        placeholder: String(DEFAULT_LABEL_WORLD_FONT_SIZE),
      };
    }

    if (process.env.NODE_ENV === "production") {
      delete fields.debugPicking;
    }
    return [
      {
        path: ["scene"],
        node: {
          label: t("threeDee:scene"),
          actions: [{ type: "action", id: "reset-scene", label: t("threeDee:reset") }],
          fields,
          children: {
            infoOverlay: buildInfoOverlaySettings(infoOverlay),
          },
          defaultExpansionState: "collapsed",
          handler,
        },
      },
    ];
  }

  public override handleSettingsAction = (action: SettingsTreeAction): void => {
    if (action.action === "perform-node-action" && action.payload.id === "reset-scene") {
      this.renderer.updateConfig((draft) => {
        draft.scene = {};
      });
      this.updateSettingsTree();
      return;
    }

    if (action.payload.path.length === 0) {
      return;
    }

    const path = action.payload.path;
    const category = path[0]!;
    if (category === "scene") {
      if (path[1] === "infoOverlay") {
        const overlay = normalizeInfoOverlayConfig(this.renderer.config.scene.infoOverlay);
        if (!applyInfoOverlaySettingsAction(overlay, action)) {
          return;
        }
        this.renderer.updateConfig((draft) => {
          draft.scene.infoOverlay = normalizeInfoOverlayConfig(overlay);
        });
        this.updateSettingsTree();
        return;
      }

      if (action.action !== "update") {
        return;
      }
      const value = action.payload.value;
      if (path[1] === "debugPicking") {
        this.renderer.debugPicking = (value as boolean | undefined) ?? false;
        this.updateSettingsTree();
        return;
      }
      // 更新 configuration
      this.renderer.updateConfig((draft) => _.set(draft, path, value));

      if (path[1] === "backgroundColor") {
        const backgroundColor = value as string | undefined;
        this.renderer.setColorScheme(this.renderer.colorScheme, backgroundColor);
      } else if (path[1] === "labelScaleFactor") {
        const labelScaleFactor = value as number | undefined;
        this.renderer.labelPool.setScaleFactor(labelScaleFactor ?? DEFAULT_LABEL_SCALE_FACTOR);
        // 渲染是按需触发的，updateConfig 本身不会重绘，静止场景下需要手动调度一帧
        this.renderer.queueAnimationFrame();
      } else if (
        path[1] === "labelScaleMode" ||
        path[1] === "labelScreenFontSize" ||
        path[1] === "labelWorldFontSize"
      ) {
        this.renderer.queueAnimationFrame();
      }
    } else {
      return;
    }

    // 更新 settings sidebar
    this.updateSettingsTree();
  };
}
