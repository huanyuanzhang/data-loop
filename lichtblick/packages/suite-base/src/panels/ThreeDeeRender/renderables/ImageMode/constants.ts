// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { HUDItem } from "@lichtblick/suite-base/panels/ThreeDeeRender/HUDItemManager";
import { IMAGE_DEFAULT_COLOR_MODE_SETTINGS } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/Images/decodeImage";
import { t3D } from "@lichtblick/suite-base/panels/ThreeDeeRender/t3D";

import {
  CAMERA_CALIBRATION_DATATYPES,
  COMPRESSED_IMAGE_DATATYPES,
  COMPRESSED_VIDEO_DATATYPES,
  RAW_IMAGE_DATATYPES,
} from "../../foxglove";
import {
  IMAGE_DATATYPES as ROS_IMAGE_DATATYPES,
  COMPRESSED_IMAGE_DATATYPES as ROS_COMPRESSED_IMAGE_DATATYPES,
  CAMERA_INFO_DATATYPES,
} from "../../ros";
/** IMAGE_TOPIC_PATH 组件 */
export const IMAGE_TOPIC_PATH = ["imageMode", "imageTopic"];
/** DECODE_IMAGE_ERR_KEY 组件 */
export const DECODE_IMAGE_ERR_KEY = "CreateBitmap";
/** VIDEO_DECODE_TIMEOUT_ERR_KEY 组件 */
export const VIDEO_DECODE_TIMEOUT_ERR_KEY = "VideoDecodeTimeout";

/** IMAGE_MODE_HUD_GROUP_ID 组件 */
export const IMAGE_MODE_HUD_GROUP_ID = "IMAGE_MODE";

/** BOTH_TOPICS_DO_NOT_EXIST_HUD_ITEM_ID 组件 */
export const BOTH_TOPICS_DO_NOT_EXIST_HUD_ITEM_ID = "BOTH_TOPICS_DO_NOT_EXIST";
/** IMAGE_TOPIC_DOES_NOT_EXIST_HUD_ITEM_ID 组件 */
export const IMAGE_TOPIC_DOES_NOT_EXIST_HUD_ITEM_ID = "IMAGE_TOPIC_DOES_NOT_EXIST";
/** CALIBRATION_TOPIC_DOES_NOT_EXIST_HUD_ITEM_ID 组件 */
export const CALIBRATION_TOPIC_DOES_NOT_EXIST_HUD_ITEM_ID = "CALIBRATION_TOPIC_DOES_NOT_EXIST";
/** WAITING_FOR_SYNC_NOTICE_HUD_ID 组件 */
export const WAITING_FOR_SYNC_NOTICE_HUD_ID = "WAITING_FOR_SYNC_NOTICE";
/** WAITING_FOR_SYNC_EMPTY_HUD_ID 组件 */
export const WAITING_FOR_SYNC_EMPTY_HUD_ID = "WAITING_FOR_SYNC_EMPTY";
/** WAITING_FOR_IMAGES_EMPTY_HUD_ID 组件 */
export const WAITING_FOR_IMAGES_EMPTY_HUD_ID = "WAITING_FOR_IMAGES_EMPTY";
/** WAITING_FOR_BOTH_MESSAGES_HUD_ID 组件 */
export const WAITING_FOR_BOTH_MESSAGES_HUD_ID = "WAITING_FOR_BOTH_MESSAGES";
/** WAITING_FOR_CALIBRATION_HUD_ID 组件 */
export const WAITING_FOR_CALIBRATION_HUD_ID = "WAITING_FOR_CALIBRATION";
/** WAITING_FOR_IMAGES_NOTICE_ID 组件 */
export const WAITING_FOR_IMAGES_NOTICE_ID = "WAITING_FOR_IMAGES_NOTICE";

/** CALIBRATION_TOPIC_PATH 组件 */
export const CALIBRATION_TOPIC_PATH = ["imageMode", "calibrationTopic"];
/** IMAGE_TOPIC_UNAVAILABLE 组件 */
export const IMAGE_TOPIC_UNAVAILABLE = "IMAGE_TOPIC_UNAVAILABLE";
/** CALIBRATION_TOPIC_UNAVAILABLE 组件 */
export const CALIBRATION_TOPIC_UNAVAILABLE = "CALIBRATION_TOPIC_UNAVAILABLE";
/** MISSING_CAMERA_INFO 组件 */
export const MISSING_CAMERA_INFO = "MISSING_CAMERA_INFO";
/** IMAGE_TOPIC_DIFFERENT_FRAME 组件 */
export const IMAGE_TOPIC_DIFFERENT_FRAME = "IMAGE_TOPIC_DIFFERENT_FRAME";
/** CAMERA_MODEL 组件 */
export const CAMERA_MODEL = "CameraModel";
/** DEFAULT_FOCAL_LENGTH 组件 */
export const DEFAULT_FOCAL_LENGTH = 500;
/** REMOVE_IMAGE_TIMEOUT_MS 组件 */
export const REMOVE_IMAGE_TIMEOUT_MS = 50;

/** ALL_SUPPORTED_IMAGE_SCHEMAS 组件 */
export const ALL_SUPPORTED_IMAGE_SCHEMAS = new Set([
  ...ROS_IMAGE_DATATYPES,
  ...ROS_COMPRESSED_IMAGE_DATATYPES,
  ...RAW_IMAGE_DATATYPES,
  ...COMPRESSED_IMAGE_DATATYPES,
  ...COMPRESSED_VIDEO_DATATYPES,
]);

/** SUPPORTED_RAW_IMAGE_SCHEMAS 组件 */
export const SUPPORTED_RAW_IMAGE_SCHEMAS = new Set([
  ...RAW_IMAGE_DATATYPES,
  ...ROS_IMAGE_DATATYPES,
]);

/** ALL_SUPPORTED_CALIBRATION_SCHEMAS 组件 */
export const ALL_SUPPORTED_CALIBRATION_SCHEMAS = new Set([
  ...CAMERA_INFO_DATATYPES,
  ...CAMERA_CALIBRATION_DATATYPES,
]);

/** MIN_BRIGHTNESS 组件 */
export const MIN_BRIGHTNESS = 0;
/** MAX_BRIGHTNESS 组件 */
export const MAX_BRIGHTNESS = 100;
/** INITIAL_BRIGHTNESS 组件 */
export const INITIAL_BRIGHTNESS = (MAX_BRIGHTNESS + MIN_BRIGHTNESS) / 2;

/** MIN_CONTRAST 组件 */
export const MIN_CONTRAST = 0;
/** MAX_CONTRAST 组件 */
export const MAX_CONTRAST = 100;
/** INITIAL_CONTRAST 组件 */
export const INITIAL_CONTRAST = (MAX_CONTRAST + MIN_CONTRAST) / 2;

// Brightness should be in range of -1 and 1.
// It was trimmed by 0.4 to improve visualization.
/** LOWER_BRIGHTNESS_LIMIT 组件 */
export const LOWER_BRIGHTNESS_LIMIT = -0.6;
/** UPPER_BRIGHTNESS_LIMIT 组件 */
export const UPPER_BRIGHTNESS_LIMIT = 0.6;

// Contrast should be in range of 0 and 2.
// It was trimmed by 0.1 to improve visualization.
/** LOWER_CONTRAST_LIMIT 组件 */
export const LOWER_CONTRAST_LIMIT = 0.1;
/** UPPER_CONTRAST_LIMIT 组件 */
export const UPPER_CONTRAST_LIMIT = 1.9;

/** NO_IMAGE_TOPICS_HUD_ITEM 组件 */
export const NO_IMAGE_TOPICS_HUD_ITEM: HUDItem = {
  id: "NO_IMAGE_TOPICS",
  group: IMAGE_MODE_HUD_GROUP_ID,
  getMessage: () => t3D("noImageTopicsAvailable"),
  displayType: "empty",
};

/** DEFAULT_IMAGE_CONFIG 组件 */
export const DEFAULT_IMAGE_CONFIG = {
  synchronize: false,
  flipHorizontal: false,
  flipVertical: false,
  rotation: 0 as 0 | 90 | 180 | 270,
  brightness: INITIAL_BRIGHTNESS,
  contrast: INITIAL_CONTRAST,
  ...IMAGE_DEFAULT_COLOR_MODE_SETTINGS,
};

/** VERTEX_SHADER 组件 */
export const VERTEX_SHADER = `
    varying vec2 vUv;
    void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
`;

// Custom GLSL scrpit to apply brightness, contrast and other properties to image texture
// 源: https://github.com/mrdoob/three.js/blob/master/src/materials/ShaderMaterial.js
/** FRAGMENT_SHADER 组件 */
export const FRAGMENT_SHADER = `
    uniform sampler2D map;
    uniform float brightness;
    uniform float contrast;
    uniform vec3 color;
    uniform float opacity;
    varying vec2 vUv;

    void main() {
        vec4 texColor = texture2D(map, vUv);

        // Apply brightness
        texColor.rgb += brightness;

        // Apply contrast
        texColor.rgb = ((texColor.rgb - 0.5) * contrast) + 0.5;

        // Apply tint color and opacity
        texColor.rgb *= color;
        texColor.a *= opacity;

        gl_FragColor = texColor;
    }
`;
