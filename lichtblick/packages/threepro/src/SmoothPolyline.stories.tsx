// SPDX-FileCopyrightText: Copyright (C) 2023-2025 Lichtblick contributors
// SPDX-License-Identifier: MPL-2.0

import { Meta, StoryObj } from "@storybook/react";
import { useEffect, useRef } from "react";
import * as THREE from "three";

import { SmoothPolyline, GradientStop } from "./SmoothPolyline";

// ---------------------------------------------------------------------------
// Helper: create a Three.js scene and render loop
// ---------------------------------------------------------------------------

function ThreeCanvas({
  setup,
  width = 700,
  height = 260,
}: {
  setup: (scene: THREE.Scene) => void;
  width?: number;
  height?: number;
}): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(width, height);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x1a1a2e);

    const camera = new THREE.OrthographicCamera(0, width, height, 0, -1, 1);
    camera.position.set(0, 0, 0);

    setup(scene);

    let raf: number;
    const render = () => {
      renderer.render(scene, camera);
      raf = requestAnimationFrame(render);
    };
    render();

    return () => {
      cancelAnimationFrame(raf);
      renderer.dispose();
      scene.traverse((obj) => {
        if (obj instanceof SmoothPolyline) {
          obj.dispose();
        }
      });
    };
  }, [setup, width, height]);

  return <canvas ref={canvasRef} style={{ display: "block" }} />;
}

// ---------------------------------------------------------------------------
// Meta
// ---------------------------------------------------------------------------

const meta: Meta = {
  title: "threepro/SmoothPolyline",
  parameters: { colorScheme: "dark" },
};
export default meta;

// ---------------------------------------------------------------------------
// Stories
// ---------------------------------------------------------------------------

export const JoinTypes: StoryObj = {
  render: () => (
    <ThreeCanvas
      height={200}
      setup={(scene) => {
        const zigzag: [number, number][] = [
          [50, 50], [150, 150], [250, 50], [350, 150], [450, 50],
        ];
        const miter = new SmoothPolyline({
          points: zigzag.map(([x, y]) => [x, y]),
          stroke: "#FF6B35", strokeWidth: 16, lineJoin: "miter",
        });
        scene.add(miter);

        const bevel = new SmoothPolyline({
          points: zigzag.map(([x, y]) => [x + 10, y] as [number, number]),
          stroke: "#4ECDC4", strokeWidth: 16, lineJoin: "bevel",
        });
        bevel.position.x = 160;
        scene.add(bevel);

        const round = new SmoothPolyline({
          points: zigzag.map(([x, y]) => [x, y] as [number, number]),
          stroke: "#FFE66D", strokeWidth: 16, lineJoin: "round",
        });
        round.position.x = 320;
        scene.add(round);
      }}
    />
  ),
};

export const CapTypes: StoryObj = {
  render: () => (
    <ThreeCanvas
      height={180}
      setup={(scene) => {
        const butt = new SmoothPolyline({
          points: [[40, 40], [260, 40]], stroke: "#E74C3C", strokeWidth: 16, lineCap: "butt",
        });
        scene.add(butt);

        const round = new SmoothPolyline({
          points: [[40, 90], [260, 90]], stroke: "#3498DB", strokeWidth: 16, lineCap: "round",
        });
        scene.add(round);

        const square = new SmoothPolyline({
          points: [[40, 140], [260, 140]], stroke: "#2ECC71", strokeWidth: 16, lineCap: "square",
        });
        scene.add(square);
      }}
    />
  ),
};

export const DashedLines: StoryObj = {
  render: () => (
    <ThreeCanvas
      height={200}
      setup={(scene) => {
        const d1 = new SmoothPolyline({
          points: [[40, 40], [660, 40]],
          stroke: "#E74C3C", strokeWidth: 12, dashArray: [30, 15], lineCap: "round",
        });
        scene.add(d1);

        const d2 = new SmoothPolyline({
          points: [[40, 100], [660, 100]],
          stroke: "#3498DB", strokeWidth: 8, dashArray: [20, 20], lineCap: "round",
        });
        scene.add(d2);

        const d3 = new SmoothPolyline({
          points: [[40, 160], [660, 160]],
          stroke: "#2ECC71", strokeWidth: 20, dashArray: [40, 10],
        });
        scene.add(d3);
      }}
    />
  ),
};

export const Gradient: StoryObj = {
  render: () => (
    <ThreeCanvas
      height={280}
      setup={(scene) => {
        const two = new SmoothPolyline({
          points: [[40, 40], [660, 40]], strokeWidth: 12, lineCap: "round",
          gradient: [
            { offset: 0, color: "#FF0000" },
            { offset: 620, color: "#0000FF" },
          ],
        });
        scene.add(two);

        const three = new SmoothPolyline({
          points: [[40, 100], [660, 100]], strokeWidth: 12, lineCap: "round",
          gradient: [
            { offset: 0, color: "#FF0000" },
            { offset: 310, color: "#00FF00" },
            { offset: 620, color: "#0000FF" },
          ],
        });
        scene.add(three);

        const rainbow = new SmoothPolyline({
          points: [[40, 160], [660, 160]], strokeWidth: 12, lineCap: "round",
          gradient: [
            { offset: 0, color: "#FF0000" },
            { offset: 155, color: "#FF8800" },
            { offset: 310, color: "#FFFF00" },
            { offset: 465, color: "#00FF00" },
            { offset: 620, color: "#0088FF" },
          ],
        });
        scene.add(rainbow);

        const dashedGrad = new SmoothPolyline({
          points: [[40, 220], [660, 220]], strokeWidth: 10,
          dashArray: [25, 15], lineCap: "round",
          gradient: [
            { offset: 0, color: "#FF6B35" },
            { offset: 310, color: "#4ECDC4" },
            { offset: 620, color: "#9B59B6" },
          ],
        });
        scene.add(dashedGrad);
      }}
    />
  ),
};

export const ZFightTest: StoryObj = {
  render: () => (
    <ThreeCanvas
      height={200}
      setup={(scene) => {
        const wide = new SmoothPolyline({
          points: [[40, 60], [660, 60]],
          stroke: "#E74C3C", strokeWidth: 8, zIndex: 0,
        });
        scene.add(wide);

        const thin = new SmoothPolyline({
          points: [[40, 60], [660, 60]],
          stroke: "#3498DB", strokeWidth: 2, zIndex: 0.001,
        });
        scene.add(thin);

        const cross1 = new SmoothPolyline({
          points: [[100, 120], [600, 180]],
          stroke: "#E74C3C", strokeWidth: 8, zIndex: 0,
        });
        scene.add(cross1);

        const cross2 = new SmoothPolyline({
          points: [[100, 180], [600, 120]],
          stroke: "#3498DB", strokeWidth: 8, zIndex: 0,
        });
        scene.add(cross2);
      }}
    />
  ),
};

export const GradientZigzag: StoryObj = {
  render: () => (
    <ThreeCanvas
      height={200}
      setup={(scene) => {
        const zigzag = new SmoothPolyline({
          points: [[40, 150], [180, 50], [320, 150], [460, 50], [600, 150]],
          strokeWidth: 16, lineJoin: "round", lineCap: "round",
          gradient: [
            { offset: 0, color: "#E74C3C" },
            { offset: 200, color: "#F1C40F" },
            { offset: 400, color: "#2ECC71" },
            { offset: 600, color: "#3498DB" },
            { offset: 800, color: "#9B59B6" },
          ],
        });
        scene.add(zigzag);
      }}
    />
  ),
};

export const ClosedShapes: StoryObj = {
  render: () => (
    <ThreeCanvas
      height={220}
      setup={(scene) => {
        const tri1: [number, number][] = [[100, 30], [40, 170], [160, 170], [100, 30]];
        scene.add(new SmoothPolyline({
          points: tri1, stroke: "#E67E22", strokeWidth: 16, lineJoin: "miter",
        }));

        const tri2: [number, number][] = [[320, 30], [260, 170], [380, 170], [320, 30]];
        scene.add(new SmoothPolyline({
          points: tri2, stroke: "#16A085", strokeWidth: 16, lineJoin: "round",
        }));

        const tri3: [number, number][] = [[540, 30], [480, 170], [600, 170], [540, 30]];
        scene.add(new SmoothPolyline({
          points: tri3, stroke: "#8E44AD", strokeWidth: 16, lineJoin: "bevel",
        }));
      }}
    />
  ),
};

export const ThickAndThin: StoryObj = {
  render: () => (
    <ThreeCanvas
      height={220}
      setup={(scene) => {
        scene.add(new SmoothPolyline({
          points: [[40, 50], [300, 50], [300, 170]],
          stroke: "#E74C3C", strokeWidth: 40, lineJoin: "round", lineCap: "round",
        }));
        scene.add(new SmoothPolyline({
          points: [[350, 50], [660, 50], [660, 170]],
          stroke: "#3498DB", strokeWidth: 2, lineJoin: "round", lineCap: "round",
        }));
      }}
    />
  ),
};

export const DynamicUpdate: StoryObj = {
  render: function DynamicUpdateStory() {
    const lineRef = useRef<SmoothPolyline | undefined>(undefined);

    return (
      <div>
        <ThreeCanvas
          height={200}
          setup={(scene) => {
            const line = new SmoothPolyline({
              points: [[40, 100], [350, 40], [660, 100]],
              stroke: "#FF6B35", strokeWidth: 12, lineJoin: "round", lineCap: "round",
            });
            scene.add(line);
            lineRef.current = line;
          }}
        />
        <div style={{ padding: "8px", display: "flex", gap: "8px" }}>
          <button onClick={() => lineRef.current?.setDash([20, 10])}>Set Dash</button>
          <button onClick={() => lineRef.current?.setGradient([
            { offset: 0, color: "#FF0000" },
            { offset: 620, color: "#0000FF" },
          ])}>Set Gradient</button>
          <button onClick={() => lineRef.current?.setPoints([
            [40, 40], [200, 160], [400, 40], [600, 160],
          ])}>Change Points</button>
          <button onClick={() => {
            lineRef.current?.setDash([]);
            lineRef.current?.setGradient(null);
          }}>Reset</button>
        </div>
      </div>
    );
  },
};
