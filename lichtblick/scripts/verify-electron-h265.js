// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

"use strict";

const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const samplePath = process.argv[2];
const codec = process.env["LICHTBLICK_H265_CODEC"] || "hvc1.1.6.L60";
const codedWidth = Number(process.env["LICHTBLICK_H265_CODED_WIDTH"] || 320);
// The bundled bear.hevc and the generated smoke sample are 320x180. Callers
// testing another stream can override both dimensions through the environment.
const codedHeight = Number(process.env["LICHTBLICK_H265_CODED_HEIGHT"] || 180);
const decoderCount = Number(process.env["LICHTBLICK_H265_DECODER_COUNT"] || 1);

if (!samplePath) {
  process.stderr.write("Usage: electron scripts/verify-electron-h265.js <annex-b-file>\n");
  process.exit(2);
}

function findRenderNode() {
  const override = process.env["LICHTBLICK_RENDER_NODE"]?.trim();
  if (process.platform !== "linux") {
    return override;
  }

  let discoveredNodes = [];
  try {
    discoveredNodes = fs
      .readdirSync("/dev/dri")
      .filter((entry) => /^renderD\d+$/.test(entry))
      .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
      .map((entry) => `/dev/dri/${entry}`);
  } catch {
    return undefined;
  }
  const candidates = [override, ...discoveredNodes].filter(
    (candidate, index, values) => candidate && values.indexOf(candidate) === index,
  );
  return candidates.find((entry) => {
    try {
      fs.accessSync(entry, fs.constants.R_OK | fs.constants.W_OK);
      const renderNodeName = path.basename(entry);
      return (
        fs.readFileSync(`/sys/class/drm/${renderNodeName}/device/vendor`, "utf8").trim() ===
        "0x8086"
      );
    } catch {
      return false;
    }
  });
}

function splitAnnexBAccessUnits(data) {
  const starts = [];
  for (let index = 0; index + 3 < data.length; index++) {
    const threeByteStart = data[index] === 0 && data[index + 1] === 0 && data[index + 2] === 1;
    const fourByteStart =
      data[index] === 0 && data[index + 1] === 0 && data[index + 2] === 0 && data[index + 3] === 1;
    if (threeByteStart || fourByteStart) {
      starts.push(index);
      index += fourByteStart ? 3 : 2;
    }
  }

  const nalUnits = starts
    .map((start, index) => {
      const end = starts[index + 1] ?? data.length;
      return data.subarray(start, end);
    })
    .filter((frame) => frame.length > 0);

  const accessUnits = [];
  let current = [];
  let hasVideoSlice = false;
  for (const nalUnit of nalUnits) {
    const prefixLength = nalUnit[2] === 1 ? 3 : 4;
    const nalType = (nalUnit[prefixLength] >> 1) & 0x3f;
    const isVideoSlice = nalType <= 31;
    if (isVideoSlice && hasVideoSlice) {
      accessUnits.push(Buffer.concat(current));
      current = [];
      hasVideoSlice = false;
    }
    current.push(nalUnit);
    if (isVideoSlice) {
      hasVideoSlice = true;
    }
  }
  if (current.length > 0) {
    accessUnits.push(Buffer.concat(current));
  }
  return accessUnits;
}

function toBase64(data) {
  return Buffer.from(data).toString("base64");
}

function pinLinuxGraphicsDevice(renderNode) {
  const renderNodeName = path.basename(renderNode);
  try {
    const devicePath = `/sys/class/drm/${renderNodeName}/device`;
    const vendor = fs.readFileSync(`${devicePath}/vendor`, "utf8").trim().replace(/^0x/, "");
    const device = fs.readFileSync(`${devicePath}/device`, "utf8").trim().replace(/^0x/, "");
    const selector = `${vendor}:${device}!`;
    process.env["DRI_PRIME"] = selector;
    process.env["MESA_VK_DEVICE_SELECT"] = selector;
    process.env["MESA_VK_DEVICE_SELECT_FORCE_DEFAULT_DEVICE"] = "1";
    if (vendor === "8086") {
      process.env["__NV_PRIME_RENDER_OFFLOAD"] = "0";
      process.env["__GLX_VENDOR_LIBRARY_NAME"] = "mesa";
      const mesaEglVendor = [
        "/usr/share/glvnd/egl_vendor.d/50_mesa.json",
        "/etc/glvnd/egl_vendor.d/50_mesa.json",
      ].find((candidate) => fs.existsSync(candidate));
      if (mesaEglVendor) {
        process.env["__EGL_VENDOR_LIBRARY_FILENAMES"] = mesaEglVendor;
      }
      const intelVulkanIcd = [
        "/usr/share/vulkan/icd.d/intel_icd.x86_64.json",
        "/usr/share/vulkan/icd.d/intel_icd.i686.json",
      ].find((candidate) => fs.existsSync(candidate));
      if (intelVulkanIcd) {
        process.env["VK_DRIVER_FILES"] = intelVulkanIcd;
      }
    }
  } catch {
    // The render-node switches still provide a useful diagnostic on systems
    // without readable PCI sysfs entries.
  }
}

function configureHardwareVideo() {
  if (process.platform !== "linux") {
    return;
  }

  const features = [
    "PlatformHEVCDecoderSupport",
    "VaapiIgnoreDriverChecks",
    "AcceleratedVideoDecodeLinuxGL",
  ];
  app.commandLine.appendSwitch("enable-features", features.join(","));
  app.commandLine.appendSwitch("enable-native-gpu-memory-buffers");
  app.commandLine.appendSwitch("ignore-gpu-blocklist");
  if (process.env["LICHTBLICK_H265_FORCE_GPU"] === "1") {
    app.commandLine.appendSwitch("enable-gpu");
    app.commandLine.appendSwitch("disable-gpu-sandbox");
  }
  if (process.env["LICHTBLICK_H265_VERBOSE"] === "1") {
    app.commandLine.appendSwitch("enable-logging", "stderr");
    app.commandLine.appendSwitch("v", "2");
    app.commandLine.appendSwitch("vmodule", "media*=3,gpu*=3,video*=3");
  }

  if (process.env["DISPLAY"] && !process.env["WAYLAND_DISPLAY"]) {
    app.commandLine.appendSwitch("ozone-platform", "x11");
    const glImplementation = process.env["LICHTBLICK_H265_GL"] || "angle";
    app.commandLine.appendSwitch("use-gl", glImplementation);
    if (glImplementation === "angle") {
      app.commandLine.appendSwitch("use-angle", "gl");
    } else if (glImplementation === "vulkan") {
      app.commandLine.appendSwitch("use-gl", "angle");
      app.commandLine.appendSwitch("use-angle", "vulkan");
    }
  }

  const renderNode = findRenderNode();
  if (renderNode) {
    app.commandLine.appendSwitch("render-node-override", renderNode);
    app.commandLine.appendSwitch("hardware-video-device-path", renderNode);
    process.env["LIBVA_DRM_DEVICE"] = renderNode;
    pinLinuxGraphicsDevice(renderNode);
    process.stdout.write(`Using render node ${renderNode}\n`);
  }
}

async function main() {
  const input = fs.readFileSync(path.resolve(samplePath));
  let chunkData = splitAnnexBAccessUnits(input);
  const targetChunkBytes = Number(process.env["LICHTBLICK_H265_TARGET_CHUNK_BYTES"] || 0);
  if (targetChunkBytes > 0) {
    const targetIndex = chunkData.findIndex((chunk) => chunk.byteLength === targetChunkBytes);
    if (targetIndex < 0) {
      throw new Error(`No access unit with ${targetChunkBytes} bytes was found`);
    }
    process.stdout.write(`Starting at access unit ${targetIndex} bytes=${targetChunkBytes}\n`);
    chunkData = chunkData.slice(targetIndex);
  }
  const chunks = (
    process.env["LICHTBLICK_H265_FIRST_FRAME_ONLY"] === "1" ? chunkData.slice(0, 1) : chunkData
  ).map(toBase64);
  const pagePath = path.join(__dirname, "verify-electron-h265.html");
  const browserWindow = new BrowserWindow({
    show: process.env["LICHTBLICK_H265_SHOW_WINDOW"] === "1",
    webPreferences: { sandbox: false },
  });

  await browserWindow.loadURL(pathToFileURL(pagePath).toString());
  const pauseMilliseconds = Number(process.env["LICHTBLICK_H265_PAUSE_MS"] || 0);
  if (pauseMilliseconds > 0) {
    await new Promise((resolve) => setTimeout(resolve, pauseMilliseconds));
  }
  if (process.env["LICHTBLICK_H265_GPU_INFO"] === "1") {
    const webglInfo = await browserWindow.webContents.executeJavaScript(`(() => {
      const canvas = document.createElement("canvas");
      const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
      if (!gl) {
        return { available: false };
      }
      const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
      return {
        available: true,
        vendor: gl.getParameter(gl.VENDOR),
        renderer: gl.getParameter(gl.RENDERER),
        unmaskedVendor: debugInfo ? gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL) : undefined,
        unmaskedRenderer: debugInfo
          ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)
          : undefined,
      };
    })()`);
    process.stdout.write(
      `${JSON.stringify({
        featureStatus: app.getGPUFeatureStatus(),
        gpuInfo: await app.getGPUInfo("complete"),
        webglInfo,
      })}\n`,
    );
  }
  const gpuFeatureStatus = app.getGPUFeatureStatus();
  const result = await browserWindow.webContents.executeJavaScript(
    `(async () => {
      const chunks = ${JSON.stringify(chunks)};
      const config = {
        codec: ${JSON.stringify(codec)},
        codedWidth: ${codedWidth},
        codedHeight: ${codedHeight},
        hardwareAcceleration: "prefer-hardware",
        optimizeForLatency: ${process.env["LICHTBLICK_H265_OPTIMIZE_FOR_LATENCY"] === "1"},
      };
      if (!("VideoDecoder" in globalThis)) {
        return { ok: false, reason: "VideoDecoder is unavailable" };
      }
      const support = await VideoDecoder.isConfigSupported(config);
      if (!support.supported) {
        return { ok: false, reason: "hardware configuration is unsupported", support };
      }
      const describeError = (error) => ({
        name: error?.name,
        message: error?.message,
        code: error?.code,
        string: String(error),
      });
      const exerciseRenderer = ${process.env["LICHTBLICK_H265_EXERCISE_RENDERER"] === "1"};
      const conversionErrors = [];
      const conversionPromises = [];
      let gl;
      let texture;
      if (exerciseRenderer) {
        const canvas = document.createElement("canvas");
        canvas.width = ${codedWidth};
        canvas.height = ${codedHeight};
        document.body.append(canvas);
        gl = canvas.getContext("webgl2");
        if (!gl) {
          return { ok: false, reason: "WebGL2 is unavailable" };
        }
        texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, texture);
      }
      const firstFrames = Array.from({ length: ${decoderCount} });
      const outputFrameCounts = Array.from({ length: ${decoderCount} }, () => 0);
      const decoderErrors = Array.from({ length: ${decoderCount} });
      const decoders = Array.from({ length: ${decoderCount} }, (_, decoderIndex) => new VideoDecoder({
        output(frame) {
          outputFrameCounts[decoderIndex]++;
          firstFrames[decoderIndex] ??= {
            codedWidth: frame.codedWidth,
            codedHeight: frame.codedHeight,
            displayWidth: frame.displayWidth,
            displayHeight: frame.displayHeight,
          };
          if (exerciseRenderer) {
            conversionPromises.push((async () => {
              try {
                const bitmap = await createImageBitmap(frame);
                gl.bindTexture(gl.TEXTURE_2D, texture);
                gl.texImage2D(
                  gl.TEXTURE_2D,
                  0,
                  gl.RGBA,
                  gl.RGBA,
                  gl.UNSIGNED_BYTE,
                  bitmap,
                );
                gl.finish();
                bitmap.close();
              } catch (error) {
                conversionErrors.push(String(error));
              } finally {
                frame.close();
              }
            })());
          } else {
            frame.close();
          }
        },
        error(error) {
          decoderErrors[decoderIndex] = String(error);
        },
      }));
      try {
        for (const decoder of decoders) {
          decoder.configure(support.config ?? config);
        }
      } catch (error) {
        return {
          ok: false,
          phase: "configure",
          error: describeError(error),
          support,
        };
      }
      for (let index = 0; index < chunks.length; index++) {
        const binary = atob(chunks[index]);
        const data = new Uint8Array(binary.length);
        for (let byte = 0; byte < binary.length; byte++) {
          data[byte] = binary.charCodeAt(byte);
        }
        try {
          for (const decoder of decoders) {
            decoder.decode(new EncodedVideoChunk({
              type: index === 0 ? "key" : "delta",
              timestamp: index,
              duration: 1,
              data,
            }));
          }
        } catch (error) {
          return {
            ok: false,
            phase: "decode",
            error: describeError(error),
            support,
          };
        }
      }
      try {
        await Promise.all(decoders.map(async (decoder) => await decoder.flush()));
        await Promise.all(conversionPromises);
      } catch (error) {
        return {
          ok: false,
          phase: "flush",
          error: describeError(error),
          support,
        };
      }
      for (const decoder of decoders) {
        decoder.close();
      }
      return {
        ok: firstFrames.every((frame) => frame != undefined) &&
          outputFrameCounts.every((count) => count === chunks.length) &&
          decoderErrors.every((error) => error == undefined) &&
          conversionErrors.length === 0,
        decoderCount: decoders.length,
        inputChunkCount: chunks.length,
        outputFrameCounts,
        requestedHardwareAcceleration: config.hardwareAcceleration,
        supportedConfig: support.config,
        gpuFeatureStatus: ${JSON.stringify(gpuFeatureStatus)},
        firstFrames,
        decoderErrors,
        conversionErrors,
      };
    })()`,
    true,
  );
  process.stdout.write(`${JSON.stringify(result, undefined, 2)}\n`);
  browserWindow.destroy();
  app.exit(result.ok ? 0 : 1);
}

configureHardwareVideo();
app.whenReady().then(
  () =>
    void main().catch((error) => {
      process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
      app.exit(1);
    }),
);
