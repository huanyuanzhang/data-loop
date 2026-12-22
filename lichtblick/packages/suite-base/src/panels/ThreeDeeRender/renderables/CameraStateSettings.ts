// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { t } from "i18next";
import * as _ from "lodash-es";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls";

import { SettingsTreeAction } from "@lichtblick/suite";
import { ICameraHandler } from "@lichtblick/suite-base/panels/ThreeDeeRender/renderables/ICameraHandler";
import {
  AnyFrameId,
  CoordinateFrame,
  Pose,
  UserFrameId,
  makePose,
} from "@lichtblick/suite-base/panels/ThreeDeeRender/transforms";

import type { CameraViewMode, FollowMode, IRenderer } from "../IRenderer";
import { SceneExtension } from "../SceneExtension";
import { SettingsTreeEntry } from "../SettingsManager";
import { CameraState, DEFAULT_CAMERA_STATE, DEFAULT_ORBIT_CONTROLS_CONFIG } from "../camera";
import type { CameraInfo } from "../ros";
import { PRECISION_DEGREES, PRECISION_DISTANCE } from "../settings";
import { ViewHelper } from "./ViewHelper";

const DISPLAY_FRAME_NOT_FOUND = "DISPLAY_FRAME_NOT_FOUND";

const UNIT_X = new THREE.Vector3(1, 0, 0);
const UNIT_Y = new THREE.Vector3(0, 1, 0);
const UNIT_Z = new THREE.Vector3(0, 0, 1);
const OPTICAL_CAMERA_UP = new THREE.Vector3(0, -1, 0);
const PI_2 = Math.PI / 2;

// used for holding unfollowPoseSnapshot in render frame every new frame
const snapshotInRenderFrame = makePose();

const tempVec3 = new THREE.Vector3();

const tempSpherical = new THREE.Spherical();
const tempEuler = new THREE.Euler();
const FOLLOW_TF_PATH = ["general", "followTf"];
const DEFAULT_CAMERA_VIEW_MODE: CameraViewMode = "orbit";
const DEFAULT_CAMERA_FRAME_FOV = 90;
const DEFAULT_SENSOR_TOP_DOWN_FOV = 60;
const SENSOR_TOP_DOWN_DISTANCE = 20;
const CAMERA_FRAME_NEAR = 0.05;
const CAMERA_FRAME_FAR = 5000;
/** CameraStateSettings 组件 */
export class CameraStateSettings extends SceneExtension implements ICameraHandler {
  // frameId's of fixed and render frames used to create current unfollowPoseSnapshot
  #unfollowSnapshotFrameIds:
    | {
        render: UserFrameId;
        fixed: UserFrameId;
      }
    | undefined;

  // pose of render frame in fixed frame when following was disabled
  // 用于position and orient camera from fixed frame in render frame
  public unfollowPoseSnapshot: Pose | undefined;

  #controls: OrbitControls;
  #isUpdatingCameraState = false;
  #canvas: HTMLCanvasElement;

  // This group is used to transform cameras based on Frame follow mode
  // quaternion is affected in stationary and position-only follow modes
  // both position and quaternion of group are affected in stationary mode
  #cameraGroup: THREE.Group;
  #perspectiveCamera: THREE.PerspectiveCamera;
  #orthographicCamera: THREE.OrthographicCamera;
  #aspect: number;
  #viewHelper: ViewHelper;
  // Keep a manual view-mode choice authoritative while allowing legacy layouts
  // (which have no cameraViewMode setting) to auto-enter camera view.
  #explicitCameraViewMode: CameraViewMode | undefined;
  // The sensor-frame pose is an entry point, not a lock. Keep enough state to
  // initialize it once per frame while preserving subsequent OrbitControls input.
  #frameViewFrameId: string | undefined;
  #frameViewCameraInfo: CameraInfo | undefined;

  public constructor(renderer: IRenderer, canvas: HTMLCanvasElement, aspect: number) {
    super("foxglove.CameraStateSettings", renderer);

    // for Frame settings, we need to listen to transform tree to update settings when new possible display frames are present
    renderer.on("transformTreeUpdated", this.#handleTransformTreeUpdated);

    renderer.on("cameraMove", this.#handleCameraMove);

    renderer.settings.errors.on("update", this.#handleErrorChange);
    renderer.settings.errors.on("clear", this.#handleErrorChange);
    renderer.settings.errors.on("remove", this.#handleErrorChange);

    this.#canvas = canvas;
    this.#explicitCameraViewMode =
      renderer.config.cameraViewMode === "camera-frame" ? "camera-frame" : undefined;
    this.#perspectiveCamera = new THREE.PerspectiveCamera();
    this.#orthographicCamera = new THREE.OrthographicCamera();
    this.#cameraGroup = new THREE.Group();

    this.#cameraGroup.add(this.#perspectiveCamera);
    this.#cameraGroup.add(this.#orthographicCamera);
    this.add(this.#cameraGroup);

    this.#perspectiveCamera.up.copy(UNIT_Z);
    this.#controls = this.#createControls();

    // Screen space panning when holding Alt key
    canvas.addEventListener("keydown", (event) => {
      if (event.altKey) {
        this.#controls.screenSpacePanning = true;
      }
    });
    canvas.addEventListener("keyup", (event) => {
      if (!event.altKey) {
        this.#controls.screenSpacePanning = false;
      }
    });

    // Make canvas able to receive keyboard events and setup WASD controls
    canvas.tabIndex = 1000;
    this.#aspect = aspect;

    // 视角辅助 gizmo：在主场景渲染后于右下角子视口绘制
    this.#viewHelper = new ViewHelper(renderer, this.#controls);
    renderer.on("endFrame", this.#handleEndFrame);
  }

  #handleEndFrame = (): void => {
    this.#viewHelper.render(this.renderer.gl);
  };

  public getViewHelper(): ViewHelper {
    return this.#viewHelper;
  }

  #createControls(): OrbitControls {
    const controls = new OrbitControls(this.#perspectiveCamera, this.#canvas);
    controls.screenSpacePanning = DEFAULT_ORBIT_CONTROLS_CONFIG.screenSpacePanning;
    controls.mouseButtons.LEFT = DEFAULT_ORBIT_CONTROLS_CONFIG.mouseButtons.LEFT;
    controls.mouseButtons.RIGHT = DEFAULT_ORBIT_CONTROLS_CONFIG.mouseButtons.RIGHT;
    controls.touches.ONE = DEFAULT_ORBIT_CONTROLS_CONFIG.touches.ONE;
    controls.touches.TWO = DEFAULT_ORBIT_CONTROLS_CONFIG.touches.TWO;
    controls.keys = DEFAULT_ORBIT_CONTROLS_CONFIG.keys;
    controls.listenToKeyEvents(this.#canvas);
    controls.addEventListener("change", () => {
      if (!this.#isUpdatingCameraState) {
        this.renderer.emit("cameraMove", this.renderer);
      }
    });
    return controls;
  }

  #setCameraUp(up: THREE.Vector3): void {
    if (this.#perspectiveCamera.up.equals(up)) {
      return;
    }
    // Both helpers cache a quaternion derived from camera.up at construction.
    // Changing camera.up alone leaves rotation/panning in the previous basis.
    this.#viewHelper.dispose();
    this.#controls.dispose();
    this.#perspectiveCamera.up.copy(up);
    this.#controls = this.#createControls();
    this.#viewHelper = new ViewHelper(this.renderer, this.#controls);
  }

  public override dispose(): void {
    // for camera settings
    this.renderer.off("cameraMove", this.#handleCameraMove);

    // for frame settings
    this.renderer.off("transformTreeUpdated", this.#handleTransformTreeUpdated);

    this.renderer.off("endFrame", this.#handleEndFrame);
    this.#viewHelper.dispose();
    this.#controls.dispose();

    this.renderer.settings.errors.off("update", this.#handleErrorChange);
    this.renderer.settings.errors.off("clear", this.#handleErrorChange);
    this.renderer.settings.errors.off("remove", this.#handleErrorChange);

    super.dispose();
  }

  public override settingsNodes(): SettingsTreeEntry[] {
    return [this.#cameraSettingsNode(), this.#frameSettingsNode()];
  }

  #cameraSettingsNode(): SettingsTreeEntry {
    const config = this.renderer.config;
    const { cameraState: camera } = config;
    const handler = this.handleSettingsAction;

    return {
      path: ["cameraState"],
      node: {
        label: t("threeDee:view"),
        actions: [{ type: "action", id: "reset-camera", label: t("threeDee:reset") }],
        handler,
        fields: {
          syncCamera: {
            label: t("threeDee:syncCamera"),
            input: "boolean",
            error: this.renderer.cameraSyncError(),
            value: config.scene.syncCamera ?? false,
            help: t("threeDee:syncCameraHelp"),
          },
          viewMode: {
            label: t("threeDee:viewMode"),
            help: t("threeDee:viewModeHelp"),
            input: "select",
            value: config.cameraViewMode ?? DEFAULT_CAMERA_VIEW_MODE,
            options: [
              { label: t("threeDee:orbitView"), value: "orbit" },
              { label: t("threeDee:sensorFrameView"), value: "camera-frame" },
            ],
          },
          distance: {
            label: t("threeDee:distance"),
            input: "number",
            step: 1,
            precision: PRECISION_DISTANCE,
            value: camera.distance,
          },
          perspective: {
            label: t("threeDee:perspective"),
            input: "boolean",
            value: camera.perspective,
          },
          targetOffset: {
            label: t("threeDee:target"),
            input: "vec3",
            labels: ["X", "Y", "Z"],
            precision: PRECISION_DISTANCE,
            value: [...camera.targetOffset],
          },
          thetaOffset: {
            label: t("threeDee:theta"),
            input: "number",
            step: 1,
            precision: PRECISION_DEGREES,
            value: camera.thetaOffset,
          },
          ...(camera.perspective && {
            phi: {
              label: t("threeDee:phi"),
              input: "number",
              step: 1,
              precision: PRECISION_DEGREES,
              value: camera.phi,
            },
            fovy: {
              label: t("threeDee:fovy"),
              input: "number",
              step: 1,
              precision: PRECISION_DEGREES,
              value: camera.fovy,
            },
          }),
          near: {
            label: t("threeDee:near"),
            input: "number",
            step: DEFAULT_CAMERA_STATE.near,
            precision: PRECISION_DISTANCE,
            value: camera.near,
          },
          far: {
            label: t("threeDee:far"),
            input: "number",
            step: 1,
            precision: PRECISION_DISTANCE,
            value: camera.far,
          },
        },
      },
    };
  }

  #frameSettingsNode(): SettingsTreeEntry {
    const config = this.renderer.config;
    const handler = this.handleSettingsAction;

    // If user-selected frame does not exist, show it in dropdown
    // anyways. A settings node error will be displayed
    let followTfOptions = this.renderer.coordinateFrameList;
    const followFrameId = this.renderer.followFrameId;

    this.#updateFollowTfError();

    // always show current config value if it exists
    const followTfValue = config.followTf ?? followFrameId;
    if (followTfValue != undefined && !this.renderer.transformTree.hasFrame(followTfValue)) {
      followTfOptions = [
        { label: CoordinateFrame.DisplayName(followTfValue), value: followTfValue },
        ...followTfOptions,
      ];
    }

    const followTfError = this.renderer.settings.errors.errors.errorAtPath(FOLLOW_TF_PATH);

    const followModeOptions = [
      { label: t("threeDee:pose"), value: "follow-pose" },
      { label: t("threeDee:position"), value: "follow-position" },
      { label: t("threeDee:fixed"), value: "follow-none" },
    ];
    const followModeValue = this.renderer.config.followMode;

    return {
      path: ["general"],
      node: {
        label: t("threeDee:frame"),
        fields: {
          followTf: {
            label: t("threeDee:displayFrame"),
            help: t("threeDee:displayFrameHelp"),
            input: "select",
            options: followTfOptions,
            value: followTfValue,
            error: followTfError,
          },
          followMode: {
            label: t("threeDee:followMode"),
            help: t("threeDee:followModeHelp"),
            input: "select",
            options: followModeOptions,
            value: followModeValue,
          },
        },
        defaultExpansionState: "expanded",
        handler,
      },
    };
  }
  public override handleSettingsAction = (action: SettingsTreeAction): void => {
    if (action.action === "perform-node-action" && action.payload.id === "reset-camera") {
      this.renderer.updateConfig((draft) => {
        draft.cameraState = _.cloneDeep(DEFAULT_CAMERA_STATE);
      });
      this.updateSettingsTree();
      return;
    }

    if (action.action !== "update" || action.payload.path.length === 0) {
      return;
    }

    const {
      path: [category],
      path,
      value,
    } = action.payload;

    // camera settings
    if (category === "cameraState") {
      if (path[1] === "syncCamera") {
        // 更新 configuration. This is done manually since syncCamera is under `scene`, not `cameraState`
        this.renderer.updateConfig((draft) => {
          draft.scene.syncCamera = value as boolean;
        });
      } else if (path[1] === "viewMode") {
        const viewMode = value as CameraViewMode;
        this.#explicitCameraViewMode = viewMode;
        this.#resetFrameView();
        this.renderer.updateConfig((draft) => {
          draft.cameraViewMode = viewMode;
        });
        // Rebuild the orbit camera immediately when leaving first-person mode;
        // otherwise its previous frame-local pose would remain until input.
        this.renderer.setCameraState(this.renderer.config.cameraState);
        this.renderer.queueAnimationFrame();
      } else {
        this.renderer.updateConfig((draft) => _.set(draft, path, value));
      }

      this.updateSettingsTree();
    }

    // frame settings
    if (category === "general") {
      if (path[1] === "followTf") {
        const followTf = value as string | undefined;
        this.#resetFrameView();
        // 更新 configuration. This is done manually since followTf is at top level of
        // config, not under `general`
        this.renderer.updateConfig((draft) => {
          draft.followTf = followTf;
          const isSensorFrame = followTf != undefined && this.#isSensorFrame(followTf);
          draft.cameraViewMode =
            this.#explicitCameraViewMode === "camera-frame" && isSensorFrame
              ? "camera-frame"
              : this.#explicitCameraViewMode === "orbit"
                ? "orbit"
                : isSensorFrame
                  ? "camera-frame"
                  : DEFAULT_CAMERA_VIEW_MODE;
        });

        // A frame selection can also leave frame-view mode (for example when
        // selecting the vehicle root), so restore the saved orbit pose now.
        this.renderer.setCameraState(this.renderer.config.cameraState);

        this.#updateFollowFrameId();
        this.renderer.settings.errors.clearPath(["general", "followTf"]);
        this.renderer.queueAnimationFrame();
      } else if (path[1] === "followMode") {
        const followMode = value as FollowMode;
        // 更新 configuration. This is done manually since followMode is at top level of
        // config, not under `general`
        this.renderer.updateConfig((draft) => {
          // any follow -> stationary no clear
          // stationary -> any follow clear offset (center on frame)
          if (draft.followMode === "follow-none") {
            draft.cameraState.targetOffset = [...DEFAULT_CAMERA_STATE.targetOffset];
            draft.cameraState.thetaOffset = DEFAULT_CAMERA_STATE.thetaOffset;
          } else if (followMode === "follow-pose") {
            draft.cameraState.thetaOffset = DEFAULT_CAMERA_STATE.thetaOffset;
          }
          draft.followMode = followMode;
        });
      }

      this.updateSettingsTree();
    }
  };

  // this extension has  NO RENDERABLES so parent startFrame would do nothing
  public override startFrame(
    currentTime: bigint,
    renderFrameId: AnyFrameId,
    fixedFrameId: AnyFrameId,
  ): void {
    if (typeof renderFrameId === "string" && this.#isFrameViewActive(renderFrameId)) {
      this.#controls.enabled = true;
      const cameraInfo = this.renderer.cameraInfoByFrameId.get(renderFrameId);
      const mustInitialize =
        this.#frameViewFrameId !== renderFrameId ||
        (this.#frameViewCameraInfo == undefined && cameraInfo != undefined);

      if (mustInitialize) {
        this.#isUpdatingCameraState = true;
        this.#cameraGroup.position.set(0, 0, 0);
        this.#cameraGroup.quaternion.set(0, 0, 0, 1);
        this.#setFrameView(cameraInfo);
        this.#controls.minPolarAngle = 0;
        this.#controls.maxPolarAngle = Math.PI;
        this.#controls.update();
        this.#isUpdatingCameraState = false;
      } else if (cameraInfo != undefined && cameraInfo !== this.#frameViewCameraInfo) {
        // Calibration updates may refine the projection, but must not reset a
        // user-adjusted position, target, or orientation.
        this.#updateCameraFrameProjection(cameraInfo);
      }

      this.#frameViewFrameId = renderFrameId;
      this.#frameViewCameraInfo = cameraInfo;
      return;
    }

    this.#resetFrameView();
    this.#controls.enabled = true;
    const followMode = this.renderer.config.followMode;

    if (
      followMode === "follow-pose" ||
      // we don't need unfollow pose snapshot when there are no transforms
      fixedFrameId === CoordinateFrame.FALLBACK_FRAME_ID ||
      renderFrameId === CoordinateFrame.FALLBACK_FRAME_ID
    ) {
      this.#unfollowSnapshotFrameIds = undefined;
      this.unfollowPoseSnapshot = undefined;
      this.#cameraGroup.position.set(0, 0, 0);
      this.#cameraGroup.quaternion.set(0, 0, 0, 1);
      return;
    }

    const poseSnapshot = this.#getUnfollowPoseSnapshot(fixedFrameId, renderFrameId, currentTime);

    const transformTree = this.renderer.transformTree;

    if (poseSnapshot) {
      // transform position of snapshot in fixed frame to render frame
      const appliedTransform = Boolean(
        transformTree.apply(
          snapshotInRenderFrame,
          poseSnapshot,
          renderFrameId,
          fixedFrameId,
          fixedFrameId,
          currentTime,
          currentTime,
        ),
      );

      if (!appliedTransform) {
        return;
      }
      /**
       * application of unfollowPoseSnapshot position and orientation
       * components makes camera position and rotation static relative to fixed frame.
       * So when display frame changes angle of camera relative
       * to scene will not change because only snapshotPose orientation is applied
       */
      if (followMode === "follow-position") {
        // only make orientation static/stationary in this mode
        // position still follows frame
        this.#cameraGroup.position.set(0, 0, 0);
      } else {
        this.#cameraGroup.position.set(
          snapshotInRenderFrame.position.x,
          snapshotInRenderFrame.position.y,
          snapshotInRenderFrame.position.z,
        );
      }
      // this negates rotation of changes in renderFrame
      this.#cameraGroup.quaternion.set(
        snapshotInRenderFrame.orientation.x,
        snapshotInRenderFrame.orientation.y,
        snapshotInRenderFrame.orientation.z,
        snapshotInRenderFrame.orientation.w,
      );
    }
  }

  #handleCameraMove = (): void => {
    this.updateSettingsTree();
  };

  #handleTransformTreeUpdated = (): void => {
    this.#updateFollowFrameId();
    this.updateSettingsTree();
  };

  #updateFollowFrameId() {
    const { followTf } = this.renderer.config;
    const { transformTree } = this.renderer;
    this.#updateFollowTfError();

    const followTfFrameExists = followTf != undefined && transformTree.hasFrame(followTf);
    if (followTfFrameExists) {
      this.renderer.setFollowFrameId(followTf);
      return;
    }

    // No valid renderFrameId set, or new frames have been added, fall back to selecting the
    // heuristically most valid frame (if any frames are present)
    const followFrameId = transformTree.getDefaultFollowFrameId();
    this.renderer.setFollowFrameId(followFrameId);
  }

  #updateFollowTfError = (): void => {
    const { followTf } = this.renderer.config;
    const { transformTree } = this.renderer;

    if (followTf != undefined) {
      const followTfFrameExists = transformTree.hasFrame(followTf);
      if (followTfFrameExists) {
        this.renderer.settings.errors.remove(FOLLOW_TF_PATH, DISPLAY_FRAME_NOT_FOUND);
      } else {
        this.renderer.settings.errors.add(
          FOLLOW_TF_PATH,
          DISPLAY_FRAME_NOT_FOUND,
          t("threeDee:frameNotFound", {
            frameId: followTf,
          }),
        );
      }
    }
  };

  #handleErrorChange = (): void => {
    this.updateSettingsTree();
  };

  // Redefine follow pose snapshot whenever renderFrame or fixedFrame changes
  #getUnfollowPoseSnapshot(fixedFrameId: string, renderFrameId: string, currentTime: bigint) {
    const transformTree = this.renderer.transformTree;
    if (
      this.#unfollowSnapshotFrameIds?.fixed !== fixedFrameId ||
      this.#unfollowSnapshotFrameIds.render !== renderFrameId
    ) {
      this.unfollowPoseSnapshot = makePose();
      // record pose of center of render frame in fixed frame into snapshot
      transformTree.apply(
        this.unfollowPoseSnapshot,
        this.unfollowPoseSnapshot,
        fixedFrameId,
        fixedFrameId,
        renderFrameId,
        currentTime,
        currentTime,
      );
      this.#unfollowSnapshotFrameIds = {
        fixed: fixedFrameId,
        render: renderFrameId,
      };
    }
    return this.unfollowPoseSnapshot;
  }

  public getActiveCamera(): THREE.PerspectiveCamera | THREE.OrthographicCamera {
    return this.#isFrameViewActive()
      ? this.#perspectiveCamera
      : this.renderer.config.cameraState.perspective
        ? this.#perspectiveCamera
        : this.#orthographicCamera;
  }

  public handleResize(width: number, height: number, _pixelRatio: number): void {
    this.#aspect = width / height;
    this.setCameraState(this.renderer.config.cameraState);
  }

  public getCameraState(): CameraState {
    const config = this.renderer.config;
    return {
      perspective: config.cameraState.perspective,
      distance: this.#controls.getDistance(),
      phi: THREE.MathUtils.radToDeg(this.#controls.getPolarAngle()),
      thetaOffset: THREE.MathUtils.radToDeg(-this.#controls.getAzimuthalAngle()),
      targetOffset: [this.#controls.target.x, this.#controls.target.y, this.#controls.target.z],
      target: config.cameraState.target,
      targetOrientation: config.cameraState.targetOrientation,
      fovy: config.cameraState.fovy,
      near: config.cameraState.near,
      far: config.cameraState.far,
    };
  }

  public setCameraState(cameraState: CameraState): void {
    this.#isUpdatingCameraState = true;
    if (this.#isFrameViewActive()) {
      // Preserve the sensor-frame pose and any ongoing user interaction on resize
      // or settings-tree refreshes. startFrame() initializes it on entry.
      this.#perspectiveCamera.aspect = this.#aspect;
      this.#perspectiveCamera.updateProjectionMatrix();
      this.#controls.enabled = true;
    } else {
      this.#setCameraUp(UNIT_Z);
      this.#updateCameras(cameraState);
      // only active for follow pose mode because it introduces strange behavior into other modes
      // due to that they are manipulating camera after update with `cameraGroup`
      if (this.renderer.config.followMode === "follow-pose") {
        this.#controls.update();
      }
      this.#controls.enabled = true;
    }
    this.#isUpdatingCameraState = false;
  }

  /** Translate CameraState to three.js coordinate system */
  #updateCameras(cameraState: CameraState): void {
    const targetOffset = tempVec3;
    const config = this.renderer.config;
    targetOffset.fromArray(cameraState.targetOffset);

    const phi = THREE.MathUtils.degToRad(cameraState.phi);
    const theta = -THREE.MathUtils.degToRad(cameraState.thetaOffset);

    // Always update perspective camera even if current mode is orthographic. This is needed
    // to make OrbitControls work properly since they track perspective camera.
    // https://github.com/foxglove/studio/issues/4138

    // 转换 camera spherical coordinates (radius, phi, theta) to Cartesian (X, Y, Z)
    tempSpherical.set(cameraState.distance, phi, theta);
    this.#perspectiveCamera.position.setFromSpherical(tempSpherical).applyAxisAngle(UNIT_X, PI_2);
    this.#perspectiveCamera.position.add(targetOffset);

    // 转换 camera spherical coordinates (phi, theta) to quaternion rotation
    this.#perspectiveCamera.quaternion.setFromEuler(tempEuler.set(phi, 0, theta, "ZYX"));
    this.#perspectiveCamera.fov = cameraState.fovy;
    this.#perspectiveCamera.near = cameraState.near;
    this.#perspectiveCamera.far = cameraState.far;
    this.#perspectiveCamera.aspect = this.#aspect;
    this.#perspectiveCamera.updateProjectionMatrix();

    this.#controls.target.copy(targetOffset);

    if (cameraState.perspective) {
      // Unlock polar angle (pitch axis)
      this.#controls.minPolarAngle = 0;
      this.#controls.maxPolarAngle = Math.PI;
    } else {
      // Lock polar angle during 2D mode
      const curPolarAngle = THREE.MathUtils.degToRad(config.cameraState.phi);
      this.#controls.minPolarAngle = this.#controls.maxPolarAngle = curPolarAngle;

      this.#orthographicCamera.position.set(targetOffset.x, targetOffset.y, cameraState.far / 2);
      this.#orthographicCamera.quaternion.setFromAxisAngle(UNIT_Z, theta);
      this.#orthographicCamera.left = (-cameraState.distance / 2) * this.#aspect;
      this.#orthographicCamera.right = (cameraState.distance / 2) * this.#aspect;
      this.#orthographicCamera.top = cameraState.distance / 2;
      this.#orthographicCamera.bottom = -cameraState.distance / 2;
      this.#orthographicCamera.near = cameraState.near;
      this.#orthographicCamera.far = cameraState.far;
      this.#orthographicCamera.updateProjectionMatrix();
    }
  }

  #isFrameViewActive(renderFrameId = this.renderer.followFrameId): boolean {
    return (
      this.renderer.config.cameraViewMode === "camera-frame" &&
      renderFrameId != undefined &&
      this.renderer.transformTree.hasFrame(renderFrameId) &&
      this.#isSensorFrame(renderFrameId)
    );
  }

  #isSensorFrame(frameId: string): boolean {
    return this.renderer.transformTree.frame(frameId)?.isRoot() === false;
  }

  #setFrameView(cameraInfo: CameraInfo | undefined): void {
    if (!cameraInfo) {
      this.#setSensorTopDownView();
      return;
    }

    const camera = this.#perspectiveCamera;
    const fovy = cameraFovy(cameraInfo);

    this.#setCameraUp(OPTICAL_CAMERA_UP);
    camera.position.set(0, 0, 0);
    // CameraInfo uses optical coordinates: +Z forward, +X right, +Y down.
    camera.lookAt(0, 0, 1);
    this.#updateCameraFrameProjection(cameraInfo, fovy);
    this.#controls.target.set(0, 0, 1);
  }

  #updateCameraFrameProjection(cameraInfo: CameraInfo, fovy = cameraFovy(cameraInfo)): void {
    const camera = this.#perspectiveCamera;
    camera.fov = fovy;
    camera.near = CAMERA_FRAME_NEAR;
    camera.far = Math.max(this.renderer.config.cameraState.far, CAMERA_FRAME_FAR);
    camera.aspect = this.#aspect;
    camera.updateProjectionMatrix();
  }

  #setSensorTopDownView(): void {
    const camera = this.#perspectiveCamera;
    this.#setCameraUp(UNIT_Y);
    camera.position.set(0, 0, SENSOR_TOP_DOWN_DISTANCE);
    camera.lookAt(0, 0, 0);
    camera.fov = DEFAULT_SENSOR_TOP_DOWN_FOV;
    camera.near = CAMERA_FRAME_NEAR;
    camera.far = Math.max(this.renderer.config.cameraState.far, CAMERA_FRAME_FAR);
    camera.aspect = this.#aspect;
    camera.updateProjectionMatrix();
    this.#controls.target.set(0, 0, 0);
  }

  #resetFrameView(): void {
    this.#frameViewFrameId = undefined;
    this.#frameViewCameraInfo = undefined;
  }
}

function cameraFovy(cameraInfo: {
  width: number;
  height: number;
  P: number[] | readonly number[];
}): number {
  const fy = cameraInfo.P[5] ?? NaN;
  if (
    !Number.isFinite(fy) ||
    fy <= 0 ||
    !Number.isFinite(cameraInfo.height) ||
    cameraInfo.height <= 0
  ) {
    return DEFAULT_CAMERA_FRAME_FOV;
  }
  const fovy = THREE.MathUtils.radToDeg(2 * Math.atan2(cameraInfo.height, 2 * fy));
  return Number.isFinite(fovy) ? THREE.MathUtils.clamp(fovy, 30, 140) : DEFAULT_CAMERA_FRAME_FOV;
}
