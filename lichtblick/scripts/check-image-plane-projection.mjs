// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

/* global BigInt */

// Headless checks of real projection, ImageRenderable, Images, and TransformTree code.
// Browser image/video decoding is replaced by controlled completions; no GPU is required.
import { build } from "esbuild";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

async function main() {
  const require = createRequire(import.meta.url);
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "lichtblick-plane-"));
  try {
    const result = await build({
      stdin: {
        contents: `
        export {Images} from './packages/suite-base/src/panels/ThreeDeeRender/renderables/Images';
        export {ImageRenderable} from './packages/suite-base/src/panels/ThreeDeeRender/renderables/Images/ImageRenderable';
        export * from './packages/suite-base/src/panels/ThreeDeeRender/renderables/Images/planeProjection';
        export {PinholeCameraModel,EquidistantCameraModel,MeiCameraModel} from './packages/den/image';
        export {ObjectPool} from './packages/den/collection';
        export {TransformTree,Transform} from './packages/suite-base/src/panels/ThreeDeeRender/transforms';
      `,
        resolveDir: root,
        loader: "ts",
      },
      bundle: true,
      platform: "node",
      format: "cjs",
      write: false,
      plugins: [
        {
          name: "headless-decoder",
          setup(builder) {
            builder.onResolve({ filter: /^(three|i18next)$/ }, (args) => ({
              path: require.resolve(args.path),
              external: true,
            }));
            builder.onResolve({ filter: /WorkerImageDecoder$/ }, () => ({
              path: "worker",
              namespace: "headless",
            }));
            builder.onResolve({ filter: /^@lichtblick\/den\/video$/ }, () => ({
              path: "video",
              namespace: "headless",
            }));
            builder.onLoad({ filter: /.*/, namespace: "headless" }, (args) => ({
              contents:
                args.path === "worker"
                  ? "export class WorkerImageDecoder {terminate(){}}"
                  : "export class VideoPlayer {} export const H264={}; export const H265={};",
              loader: "js",
            }));
          },
        },
      ],
    });
    const bundlePath = path.join(tempDir, "runtime.cjs");
    fs.writeFileSync(bundlePath, result.outputFiles[0].text);
    const runtime = require(bundlePath);
    const THREE = require("three");
    const i18next = require("i18next");
    const {
      Images,
      ImageRenderable,
      PinholeCameraModel,
      EquidistantCameraModel,
      MeiCameraModel,
      createCameraRayGrid,
      createPlaneProjectionGeometry,
      ObjectPool,
      TransformTree,
      Transform,
    } = runtime;
    global.ImageBitmap = class ImageBitmap {};
    global.ImageData = class ImageData {
      constructor() {
        this.width = 2;
        this.height = 2;
        this.data = new Uint8ClampedArray(16);
      }
    };
    const info = {
      header: { frame_id: "camera", stamp: { sec: 0, nsec: 0 } },
      width: 640,
      height: 480,
      binning_x: 0,
      binning_y: 0,
      roi: { x_offset: 0, y_offset: 0, width: 0, height: 0, do_rectify: false },
      distortion_model: "plumb_bob",
      D: [],
      K: [300, 0, 320, 0, 300, 240, 0, 0, 1],
      R: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      P: [300, 0, 320, 0, 0, 300, 240, 0, 0, 0, 1, 0],
    };
    const q = new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(
        new THREE.Vector3(0, -1, 0),
        new THREE.Vector3(0, 0, -1),
        new THREE.Vector3(1, 0, 0),
      ),
    );
    const cameraPose = {
      position: { x: 0, y: 0, z: 1.5 },
      orientation: { x: q.x, y: q.y, z: q.z, w: q.w },
    };
    const verifyGeometry = (model, height, maxDistance) => {
      const grid = createCameraRayGrid(model);
      const geometry = createPlaneProjectionGeometry(grid, cameraPose, height, maxDistance);
      assert(geometry.index.count > 0);
      const pos = geometry.attributes.position;
      for (const index of new Set(geometry.index.array)) {
        const p = new THREE.Vector3().fromBufferAttribute(pos, index);
        assert(Number.isFinite(p.length()));
        if (maxDistance != undefined) {
          assert(p.length() <= maxDistance + 1e-5);
        }
        const world = p
          .clone()
          .applyQuaternion(q)
          .add(new THREE.Vector3(0, 0, 1.5));
        assert(Math.abs(world.z - height) < 1e-5);
        assert(p.dot(new THREE.Vector3().fromArray(grid.rays, index * 3)) > 0);
      }
      geometry.dispose();
      return grid;
    };
    const pinhole = new PinholeCameraModel(info);
    const grid = verifyGeometry(pinhole, 0, 10);
    verifyGeometry(pinhole, -1, 15);
    verifyGeometry(pinhole, 0, undefined);
    verifyGeometry(
      new EquidistantCameraModel({ ...info, distortion_model: "equidistant", D: [0, 0, 0, 0] }),
      0,
      10,
    );
    verifyGeometry(
      new MeiCameraModel({ ...info, distortion_model: "mei", xi: 0.8, D: [0, 0, 0, 0] }),
      0,
      10,
    );
    assert.equal(createPlaneProjectionGeometry(grid, cameraPose, 1.5, 10).index.count, 0);
    assert.equal(createPlaneProjectionGeometry(grid, cameraPose, 0, 1).index.count, 0);
    const awayPose = { position: { x: 0, y: 0, z: 1.5 }, orientation: { x: 0, y: 0, z: 0, w: 1 } };
    assert.equal(createPlaneProjectionGeometry(grid, awayPose, 0, 20).index.count, 0);
    process.stdout.write(
      "Geometry: calibrated pinhole/fisheye/Mei, plane height, finite vertices, range, horizon and backwards-ray clipping passed.\n",
    );

    class HeadlessImageRenderable extends ImageRenderable {
      decodeImage(image) {
        if (image.data[0] === 99) {
          return new Promise((resolve) => {
            this.finishDecode = () => resolve(new ImageData());
          });
        }
        return Promise.resolve(new ImageData());
      }
    }
    class HeadlessImages extends Images {
      initRenderable(topic, data) {
        return new HeadlessImageRenderable(topic, this.testRenderer, data);
      }
      constructor(renderer) {
        super(renderer);
        this.testRenderer = renderer;
      }
    }
    const fixture = () => {
      const renderer = new EventEmitter();
      const errors = new Map();
      const topic = "/camera/image";
      const calibrationTopic = "/camera/info";
      renderer.config = {
        topics: {
          [topic]: {
            visible: true,
            cameraInfoTopic: calibrationTopic,
            renderMode: "plane",
            projectionFrame: "vehicle",
            projectionDistance: 10,
          },
        },
      };
      renderer.topics = [
        { name: topic, schemaName: "sensor_msgs/Image" },
        { name: calibrationTopic, schemaName: "sensor_msgs/CameraInfo" },
      ];
      renderer.topicsByName = new Map(renderer.topics.map((t) => [t.name, t]));
      renderer.customCameraModels = new Map();
      renderer.coordinateFrameList = [
        { label: "vehicle", value: "vehicle" },
        { label: "camera", value: "camera" },
      ];
      renderer.hud = {};
      renderer.normalizeFrameId = (s) => s.replace(/^\//, "");
      renderer.updateConfig = (fn) => {
        fn(renderer.config);
        renderer.emit("configChange", renderer);
      };
      renderer.queueAnimationFrame = () => {};
      renderer.settings = {
        setNodesForKey() {},
        errors: {
          addToTopic: (t, k, m) => errors.set(`${t}:${k}`, m),
          removeFromTopic: (t, k) => errors.delete(`${t}:${k}`),
          add: (p, k, m) => errors.set(`${p.join("/")}:${k}`, m),
          remove: (p, k) => errors.delete(`${p.join("/")}:${k}`),
          clearPath() {},
          clearTopic(t) {
            for (const k of errors.keys()) {
              if (k.startsWith(`${t}:`)) {
                errors.delete(k);
              }
            }
          },
        },
      };
      renderer.transformTree = new TransformTree(new ObjectPool(() => Transform.Identity()));
      renderer.transformTree.addTransform(
        "camera",
        "vehicle",
        0n,
        new Transform([0, 0, 1.5], q.toArray()),
      );
      renderer.transformTree.addTransform(
        "camera",
        "vehicle",
        1000000000n,
        new Transform([5, 0, 1.5], q.toArray()),
      );
      renderer.transformTree.addTransform(
        "camera",
        "vehicle",
        2000000000n,
        new Transform([9, 0, 1.5], q.toArray()),
      );
      const extension = new HeadlessImages(renderer);
      const subscriptions = extension.getSubscriptions();
      const calibrationHandler = subscriptions[0].subscription.handler;
      const imageHandler = subscriptions[1].subscription.handler;
      const event = (t, message, sec = 1) => ({
        topic: t,
        message,
        schemaName: t === topic ? "sensor_msgs/Image" : "sensor_msgs/CameraInfo",
        receiveTime: { sec, nsec: 0 },
        sizeInBytes: 0,
      });
      const sendCalibration = (value = info, sec = 1) =>
        calibrationHandler(event(calibrationTopic, value, sec));
      const sendImage = (sec = 1, hold = false) =>
        imageHandler(
          event(
            topic,
            {
              header: { frame_id: "camera", stamp: { sec, nsec: 0 } },
              width: 2,
              height: 2,
              encoding: "rgba8",
              step: 8,
              data: new Uint8Array(16).fill(hold ? 99 : 255),
            },
            sec,
          ),
        );
      const frame = (sec = 1) => {
        renderer.currentTime = BigInt(Math.round(sec * 1e9));
        extension.startFrame(renderer.currentTime, "vehicle", "vehicle");
      };
      return { renderer, extension, errors, topic, sendCalibration, sendImage, frame };
    };
    const flush = () => new Promise((resolve) => setImmediate(resolve));
    await (async () => {
      await i18next.init({ lng: "en", resources: { en: { threeDee: {} } } });
      for (const order of ["image-first", "calibration-first"]) {
        const f = fixture();
        if (order === "image-first") {
          f.sendImage();
          f.sendCalibration();
        } else {
          f.sendCalibration();
          f.sendImage();
        }
        await flush();
        f.frame();
        const r = f.extension.renderables.get(f.topic);
        assert(r.visible);
        assert(r.userData.geometry.index.count > 0);
        assert.equal(r.position.x, 5);
        assert(r.userData.material.polygonOffset);
        const originalGeometry = r.userData.geometry;
        f.frame(1.1);
        assert.equal(
          r.userData.geometry,
          originalGeometry,
          "static relative TF should reuse geometry",
        );
        const settingsNode = f.extension.settingsNodes().find((n) => n.path[1] === f.topic);
        assert(settingsNode.node.fields.projectionFrame);
        assert(!settingsNode.node.fields.distance);
        f.sendImage(2, true);
        f.frame(2);
        assert.equal(
          r.userData.messageTime,
          1000000000n,
          "pending decode must keep old texture timestamp",
        );
        assert.equal(r.position.x, 5, "pending decode must keep image-time camera pose");
        r.finishDecode();
        await flush();
        f.frame(2);
        assert.equal(r.position.x, 9);
        assert.equal(r.userData.messageTime, 2000000000n);
        f.renderer.config.topics[f.topic].projectionFrame = "missing";
        f.frame(2);
        assert(!r.visible);
        assert(f.errors.has(`${f.topic}:PlaneProjection`));
        f.renderer.config.topics[f.topic].projectionFrame = "vehicle";
        f.frame(2);
        assert(r.visible);
        f.renderer.config.topics[f.topic].projectionDistance = 0;
        f.frame(2);
        assert(!r.visible);
        f.renderer.config.topics[f.topic].projectionDistance = 10;
        f.frame(2);
        assert(r.visible);
        f.renderer.config.topics[f.topic].renderMode = "default";
        f.frame(2);
        assert(r.visible);
        assert(r.userData.geometry instanceof THREE.PlaneGeometry);
        assert(!r.userData.material.polygonOffset);
        assert(!f.errors.has(`${f.topic}:PlaneProjection`));
        assert(f.extension.settingsNodes().find((n) => n.path[1] === f.topic).node.fields.distance);
        f.renderer.config.topics[f.topic].cameraInfoTopic = "/camera/absent";
        f.frame(2);
        assert(!r.visible);
        assert.equal(r.userData.cameraModel, undefined);
        f.renderer.config.topics[f.topic].cameraInfoTopic = "/camera/info";
        f.frame(2);
        assert(r.visible);
        f.renderer.config.topics[f.topic].visible = false;
        f.frame(2);
        assert(!r.visible);
        f.renderer.config.topics[f.topic].visible = true;
        f.renderer.config.topics[f.topic].renderMode = "plane";
        f.frame(0.5);
        assert(!r.visible, "future cached input must not render after backward seek");
        f.sendImage(2, true);
        f.extension.removeAllRenderables();
        r.finishDecode();
        await flush();
        assert.equal(f.extension.renderables.size, 0);
        f.sendImage(1);
        await flush();
        f.frame(1);
        assert(
          !f.extension.renderables.get(f.topic).visible,
          "seek must clear future calibration cache",
        );
        f.sendCalibration();
        f.frame();
        assert(f.extension.renderables.get(f.topic).visible);
        f.sendCalibration({ ...info, distortion_model: "invalid" });
        f.frame();
        assert(!f.extension.renderables.get(f.topic).visible);
        f.extension.dispose();
        assert.equal(f.renderer.listenerCount("topicsChanged"), 0);
        assert.equal(f.renderer.listenerCount("transformTreeUpdated"), 0);
      }
      process.stdout.write(
        "Runtime: reversed input order, decoded-image TF time, geometry reuse, settings switch, missing/invalid calibration and TF, future-input guard, seek, late decode and disposal passed.\n",
      );
    })();
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
