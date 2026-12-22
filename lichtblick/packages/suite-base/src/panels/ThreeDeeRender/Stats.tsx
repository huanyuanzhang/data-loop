// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { useEffect, useRef, useState } from "react";

import { useRendererEvent } from "./RendererContext";

type StatsInstance = {
  stats: THREEStats;
  drawCallsPanel: Panel;
  trianglesPanel: Panel;
  texturesPanel: Panel;
  geometriesPanel: Panel;
  maxDrawCalls: number;
  maxTriangles: number;
  maxTextures: number;
  maxGeometries: number;
};

/** Stats React 组件 */
export function Stats(): React.JSX.Element {
  const [div, setDiv] = useState<HTMLDivElement | ReactNull>(ReactNull);
  const instanceRef = useRef<StatsInstance>();

  useRendererEvent("endFrame", (_curTime, curRenderer) => {
    const instance = instanceRef.current;
    if (!instance) {
      return;
    }

    instance.maxDrawCalls = Math.max(instance.maxDrawCalls, curRenderer.gl.info.render.calls);
    instance.maxTriangles = Math.max(instance.maxTriangles, curRenderer.gl.info.render.triangles);
    instance.maxTextures = Math.max(instance.maxTextures, curRenderer.gl.info.memory.textures);
    instance.maxGeometries = Math.max(
      instance.maxGeometries,
      curRenderer.gl.info.memory.geometries,
    );

    instance.drawCallsPanel.update(curRenderer.gl.info.render.calls, instance.maxDrawCalls);
    instance.trianglesPanel.update(curRenderer.gl.info.render.triangles, instance.maxTriangles);
    instance.texturesPanel.update(curRenderer.gl.info.memory.textures, instance.maxTextures);
    instance.geometriesPanel.update(
      curRenderer.gl.info.memory.geometries,
      instance.maxGeometries,
    );
    instance.stats.update();
  });

  useEffect(() => {
    if (!div) {
      return;
    }

    const stats = new THREEStats();
    stats.dom.style.position = "relative";
    stats.dom.style.zIndex = "auto";
    const drawCallsPanel = new Panel("draws", "red", "black");
    const trianglesPanel = new Panel("tris", "cyan", "black");
    const texturesPanel = new Panel("textures", "yellow", "black");
    const geometriesPanel = new Panel("geometries", "green", "black");
    stats.addPanel(drawCallsPanel);
    stats.addPanel(trianglesPanel);
    stats.addPanel(texturesPanel);
    stats.addPanel(geometriesPanel);
    instanceRef.current = {
      stats,
      drawCallsPanel,
      trianglesPanel,
      texturesPanel,
      geometriesPanel,
      maxDrawCalls: 0,
      maxTriangles: 0,
      maxTextures: 0,
      maxGeometries: 0,
    };
    div.appendChild(stats.dom);
    stats.showPanel(1);
    return () => {
      instanceRef.current = undefined;
      stats.dom.remove();
    };
  }, [div]);

  return <div ref={setDiv} />;
}

// Adapted from <https://github.com/mrdoob/stats.js/>. frame time panel is
// modified to use maximum value of ~33ms 而不是default 200ms and
// FPS panel is removed
class THREEStats {
  #mode = 0;
  #container: HTMLDivElement;
  public dom: HTMLDivElement;
  #beginTime: number;
  #prevTime: number;
  #frames = 0;
  #msPanel: Panel;
  #fpsPanel: Panel;
  #memPanel: Panel;

  public constructor() {
    this.#container = document.createElement("div");
    this.#container.style.cssText =
      "position:fixed;top:0;left:0;cursor:pointer;opacity:0.9;z-index:10000";
    this.#container.addEventListener(
      "click",
      (event) => {
        event.preventDefault();
        this.showPanel(++this.#mode % this.#container.children.length);
      },
      false,
    );
    this.dom = this.#container;

    this.#beginTime = performance.now();
    this.#prevTime = this.#beginTime;

    this.#msPanel = this.addPanel(new Panel("MS", "#9480ed", "#1e1a2f"));
    this.#fpsPanel = this.addPanel(new Panel("FPS", "#0ff", "#002"));
    this.#memPanel = this.addPanel(new Panel("MB", "#f08", "#201"));

    this.showPanel(0);
  }

  public addPanel(panel: Panel) {
    this.#container.appendChild(panel.dom);
    return panel;
  }

  public showPanel(id: number) {
    for (let i = 0; i < this.#container.children.length; i++) {
      const child = this.#container.children[i] as HTMLElement;
      child.style.display = i === id ? "block" : "none";
    }

    this.#mode = id;
  }

  public begin = () => {
    this.#beginTime = performance.now();
  };

  public end = () => {
    const time = performance.now();
    this.#frames++;

    this.#msPanel.update(time - this.#beginTime, 1000 / 30);

    if (time >= this.#prevTime + 1000) {
      this.#fpsPanel.update((this.#frames * 1000) / (time - this.#prevTime), 100);
      this.#frames = 0;

      this.#prevTime = time;

      const memory = (
        performance as unknown as { memory: { usedJSHeapSize: number; jsHeapSizeLimit: number } }
      ).memory;
      this.#memPanel.update(memory.usedJSHeapSize / 1048576, memory.jsHeapSizeLimit / 1048576);
    }

    return time;
  };

  public update = () => {
    this.#beginTime = this.end();
  };
}

// Adapted from <https://github.com/mrdoob/stats.js/>. License: MIT.
class Panel {
  public dom: HTMLCanvasElement;
  #context: CanvasRenderingContext2D;
  #min = Infinity;
  #max = 0;
  #name: string;
  #fg: string;
  #bg: string;

  public constructor(name: string, fg: string, bg: string) {
    this.#name = name;
    this.#fg = fg;
    this.#bg = bg;

    const PR = Math.round(window.devicePixelRatio);
    const WIDTH = 80 * PR,
      HEIGHT = 48 * PR,
      TEXT_X = 3 * PR,
      TEXT_Y = 2 * PR,
      GRAPH_X = 3 * PR,
      GRAPH_Y = 15 * PR,
      GRAPH_WIDTH = 74 * PR,
      GRAPH_HEIGHT = 30 * PR;

    const canvas = document.createElement("canvas");
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    canvas.style.cssText = "width:80px;height:48px";

    const context = canvas.getContext("2d")!;
    context.font = `bold ${9 * PR}px Helvetica,Arial,sans-serif`;
    context.textBaseline = "top";

    context.fillStyle = bg;
    context.fillRect(0, 0, WIDTH, HEIGHT);

    context.fillStyle = fg;
    context.fillText(name, TEXT_X, TEXT_Y);
    context.fillRect(GRAPH_X, GRAPH_Y, GRAPH_WIDTH, GRAPH_HEIGHT);

    context.fillStyle = bg;
    context.globalAlpha = 0.9;
    context.fillRect(GRAPH_X, GRAPH_Y, GRAPH_WIDTH, GRAPH_HEIGHT);

    this.dom = canvas;
    this.#context = context;
  }

  public update(value: number, maxValue: number): void {
    this.#min = Math.min(this.#min, value);
    this.#max = Math.max(this.#max, value);

    // Only one stats panel is visible at a time. Avoid repainting the other canvases on every
    // renderer frame; canvas fillText/drawImage otherwise becomes measurable main-thread work in
    // dense scenes even though those graphs cannot be seen.
    if (this.dom.style.display === "none") {
      return;
    }

    const PR = Math.round(window.devicePixelRatio);
    const WIDTH = 80 * PR,
      TEXT_X = 3 * PR,
      TEXT_Y = 2 * PR,
      GRAPH_X = 3 * PR,
      GRAPH_Y = 15 * PR,
      GRAPH_WIDTH = 74 * PR,
      GRAPH_HEIGHT = 30 * PR;

    this.#context.fillStyle = this.#bg;
    this.#context.globalAlpha = 1;
    this.#context.fillRect(0, 0, WIDTH, GRAPH_Y);
    this.#context.fillStyle = this.#fg;
    this.#context.fillText(
      `${Math.round(value)} ${this.#name} (${Math.round(this.#min)}-${Math.round(this.#max)})`,
      TEXT_X,
      TEXT_Y,
    );

    this.#context.drawImage(
      this.dom,
      GRAPH_X + PR,
      GRAPH_Y,
      GRAPH_WIDTH - PR,
      GRAPH_HEIGHT,
      GRAPH_X,
      GRAPH_Y,
      GRAPH_WIDTH - PR,
      GRAPH_HEIGHT,
    );

    this.#context.fillRect(GRAPH_X + GRAPH_WIDTH - PR, GRAPH_Y, PR, GRAPH_HEIGHT);

    this.#context.fillStyle = this.#bg;
    this.#context.globalAlpha = 0.9;
    this.#context.fillRect(
      GRAPH_X + GRAPH_WIDTH - PR,
      GRAPH_Y,
      PR,
      Math.round((1 - value / maxValue) * GRAPH_HEIGHT),
    );
  }
}
