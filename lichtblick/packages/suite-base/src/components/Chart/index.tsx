// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// These modules declaration merge into chart.js declarations for plugins
// Since we don't use modules directly in this file, we need to load types as references
// so typescript will have merged declarations.
/// <reference types="chartjs-plugin-datalabels" />
/// <reference types="@lichtblick/chartjs-plugin-zoom" />

import { ChartOptions } from "chart.js";
import Hammer from "hammerjs";
import * as R from "ramda";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { useMountedState } from "react-use";
import { assert } from "ts-essentials";
import { v4 as uuidv4 } from "uuid";

import { type ZoomPluginOptions } from "@lichtblick/chartjs-plugin-zoom/types/options";
import Logger from "@lichtblick/log";
import ChartJsMux, {
  ChartUpdateMessage,
} from "@lichtblick/suite-base/components/Chart/worker/ChartJsMux";
import Rpc, { createLinkedChannels } from "@lichtblick/suite-base/util/Rpc";
import WebWorkerManager from "@lichtblick/suite-base/util/WebWorkerManager";
import { mightActuallyBePartial } from "@lichtblick/suite-base/util/mightActuallyBePartial";

import { TypedChartData, ChartData, RpcElement, RpcScales } from "./types";

type PartialUpdate = Partial<ChartUpdateMessage>;

const log = Logger.getLogger(__filename);

function makeChartJSWorker() {
  // foxglove-depcheck-used: babel-plugin-transform-import-meta
  return new Worker(new URL("./worker/main", import.meta.url));
}

/** OnClickArg 类型 */
export type OnClickArg = {
  datalabel?: unknown;
  // x-value in scale
  x: number | undefined;
  // y-value in scale
  y: number | undefined;
};

type Props = {
  data?: ChartData;
  typedData?: TypedChartData;
  options: ChartOptions;
  isBoundsReset: boolean;
  type: "scatter";
  height: number;
  width: number;
  onClick?: (params: OnClickArg) => void;

  // called when chart scales have updated (happens for zoom/pan/reset)
  onScalesUpdate?: (scales: RpcScales, opt: { userInteraction: boolean }) => void;

  // called when chart is about to start rendering new data
  onStartRender?: () => void;

  // called when chart has finished updating with new data
  onFinishRender?: () => void;

  // called when user hovers over element
  // uses chart.options.hover configuration
  onHover?: (elements: RpcElement[]) => void;
};

const devicePixelRatio = mightActuallyBePartial(window).devicePixelRatio ?? 1;

const webWorkerManager = new WebWorkerManager(makeChartJSWorker, 4);

// turn React.MouseEvent into object we can send over rpc
function rpcMouseEvent(event: React.MouseEvent<HTMLElement>) {
  const boundingRect = event.currentTarget.getBoundingClientRect();

  return {
    cancelable: false,
    clientX: event.clientX - boundingRect.left,
    clientY: event.clientY - boundingRect.top,
    target: {
      boundingClientRect: boundingRect.toJSON(),
    },
  };
}

type RpcSend = <T>(
  topic: string,
  payload?: Record<string, unknown>,
  transferables?: Transferable[],
) => Promise<T>;

function isRpcTerminationError(error: unknown): error is Error {
  return error instanceof Error && error.message === "Rpc terminated";
}

function normalizeError(error: unknown): Error {
  if (error instanceof Error) {
    return error;
  }
  return new Error(String(error));
}

// Chart 组件 renders data using workers with chartjs offscreen canvas

const supportsOffscreenCanvas =
  typeof HTMLCanvasElement.prototype.transferControlToOffscreen === "function";

function Chart(props: Props): React.JSX.Element {
  const [id] = useState(() => uuidv4());

  const initialized = useRef(false);
  const canvasRef = useRef<HTMLCanvasElement>();
  const containerRef = useRef<HTMLDivElement>(ReactNull);
  const isMounted = useMountedState();

  // to avoid changing useCallback deps for callbacks which access scale value
  // at time they are invoked
  const currentScalesRef = useRef<RpcScales | undefined>();

  const zoomEnabled =
    (props.options.plugins?.zoom as ZoomPluginOptions | undefined)?.zoom?.enabled ?? false;
  const panEnabled =
    (props.options.plugins?.zoom as ZoomPluginOptions | undefined)?.pan?.enabled ?? false;

  const {
    type,
    data,
    typedData,
    isBoundsReset,
    options,
    width,
    height,
    onStartRender,
    onFinishRender,
  } = props;

  const sendWrapperRef = useRef<RpcSend | undefined>();
  const rpcSendRef = useRef<RpcSend | undefined>();

  const hasPannedSinceMouseDown = useRef(false);
  const queuedUpdates = useRef<PartialUpdate[]>([]);
  const isSending = useRef<boolean>(false);
  const previousUpdateMessage = useRef<Record<string, unknown>>({});

  useLayoutEffect(() => {
    log.info(`Register Chart ${id}`);
    let rpc: Rpc;
    if (supportsOffscreenCanvas) {
      rpc = webWorkerManager.registerWorkerListener(id);
    } else {
      const { local, remote } = createLinkedChannels();
      new ChartJsMux(new Rpc(remote));
      rpc = new Rpc(local);
    }

    // helper function to send rpc to our worker - all invocations need _id_ so we inject it here
    const sendWrapper = async <T,>(
      topic: string,
      payload?: Record<string, unknown>,
      transferables?: Transferable[],
    ) => {
      return await rpc.send<T>(topic, { id, ...payload }, transferables);
    };

    // store send wrapper so it can be set to rpcSendRef once initialization occurs
    sendWrapperRef.current = sendWrapper;

    return () => {
      log.info(`Unregister chart ${id}`);
      sendWrapper("destroy").catch(() => {}); // may fail if worker is torn down
      rpcSendRef.current = undefined;
      sendWrapperRef.current = undefined;
      initialized.current = false;
      previousUpdateMessage.current = {};
      canvasRef.current?.remove();
      canvasRef.current = undefined;
      if (supportsOffscreenCanvas) {
        webWorkerManager.unregisterWorkerListener(id);
      }
    };
  }, [id]);

  // trigger when scales update
  const onScalesUpdateRef = useRef(props.onScalesUpdate);
  onScalesUpdateRef.current = props.onScalesUpdate;

  const maybeUpdateScales = useCallback(
    (newScales: RpcScales, opt?: { userInteraction: boolean }) => {
      if (!isMounted()) {
        return;
      }

      const oldScales = currentScalesRef.current;
      currentScalesRef.current = newScales;

      // cheap hack to only update scales when values change
      // avoids triggering handlers that depend on scales
      const oldStr = JSON.stringify(oldScales);
      const newStr = JSON.stringify(newScales);
      if (oldStr !== newStr) {
        onScalesUpdateRef.current?.(newScales, opt ?? { userInteraction: false });
      }
    },
    [isMounted],
  );
  const [updateError, setUpdateError] = useState<Error | undefined>();
  const reportChartError = useCallback(
    (error: unknown): boolean => {
      if (!isMounted() || isRpcTerminationError(error)) {
        return true;
      }

      const normalizedError = normalizeError(error);
      setUpdateError(normalizedError);
      console.error(normalizedError);
      return false;
    },
    [isMounted],
  );

  // getNewUpdateMessage returns update message for changed fields from last
  // call to get update message
  //
  // purpose of this mechanism is to avoid sending data/options/size to worker
  // if they are unchanged from previous initialization or update.
  const getNewUpdateMessage = useCallback(() => {
    const prev = previousUpdateMessage.current;
    const out: PartialUpdate = {};

    // NOTE(Roman): I don't know why this happens but when I initialize chart using some data
    // and width/height of 0. Even when I later send update for correct width/height chart
    // does not render.
    //
    // workaround here is to avoid sending any initialization or update messages until we have
    // width and height that are non-zero
    if (width === 0 || height === 0) {
      return undefined;
    }

    if (prev.data !== data) {
      // @ts-expect-error that's the original code, with nem eslint it is pointing out that data is not defined
      prev.data = out.data = data;
    }
    if (prev.typedData !== typedData) {
      prev.typedData = out.typedData = typedData;
    }
    if (prev.options !== options) {
      prev.options = out.options = options;
    }
    if (prev.height !== height) {
      prev.height = out.height = height;
    }
    if (prev.width !== width) {
      prev.width = out.width = width;
    }

    out.isBoundsReset = isBoundsReset;

    // nothing to update
    if (Object.keys(out).length === 0) {
      return;
    }

    return out;
  }, [data, typedData, height, options, isBoundsReset, width]);

  // Flush all new updates to worker, coalescing them together if there is
  // more than one.
  const flushUpdates = useCallback(
    async (send: RpcSend | undefined) => {
      if (send == undefined || isSending.current) {
        return;
      }

      isSending.current = true;
      try {
        while (queuedUpdates.current.length > 0) {
          const { current: updates } = queuedUpdates;
          if (updates.length === 0) {
            break;
          }

          // We merge all of pending updates together to do as few renders as
          // possible when we fall behind
          const coalesced = R.mergeAll(updates);
          onStartRender?.();
          const scales = await send<RpcScales>("update", coalesced);
          maybeUpdateScales(scales);
          onFinishRender?.();
          queuedUpdates.current = queuedUpdates.current.slice(updates.length);
        }
      } catch (error) {
        reportChartError(error);
        return;
      } finally {
        isSending.current = false;
      }
    },
    [maybeUpdateScales, onFinishRender, onStartRender, reportChartError],
  );

  // 更新 chart with new set of data
  const updateChart = useCallback(
    async (update: PartialUpdate) => {
      if (initialized.current) {
        queuedUpdates.current = [...queuedUpdates.current, update];
        await flushUpdates(rpcSendRef.current);
        return;
      }

      // first time initialization
      assert(canvasRef.current == undefined, "Canvas has already been initialized");
      assert(containerRef.current, "No container ref");
      assert(sendWrapperRef.current, "No RPC");

      const canvas = document.createElement("canvas");
      canvas.style.width = "100%";
      canvas.style.height = "100%";
      canvas.width = update.width ?? 0;
      canvas.height = update.height ?? 0;
      containerRef.current.appendChild(canvas);

      canvasRef.current = canvas;
      initialized.current = true;

      onStartRender?.();
      const offscreenCanvas =
        typeof canvas.transferControlToOffscreen === "function"
          ? canvas.transferControlToOffscreen()
          : canvas;

      // Using queueMicrotask to ensure canvas is completely inserted into DOM
      // before sending initialization request to worker.
      queueMicrotask(async () => {
        try {
          if (!sendWrapperRef.current) {
            return;
          }
          const scales = await sendWrapperRef.current<RpcScales>(
            "initialize",
            {
              node: offscreenCanvas,
              type,
              data: update.data,
              typedData: update.typedData,
              options: update.options,
              devicePixelRatio,
              width: update.width,
              height: update.height,
            },
            [
              // If this is actually HTMLCanvasElement then it will not be transferred because we
              // don't use worker
              offscreenCanvas as OffscreenCanvas,
            ],
          );
          maybeUpdateScales(scales);
          onFinishRender?.();

          // We cannot rely solely on call to `initialize`, since it doesn't
          // actually produce first frame. 然而, if we append this update to
          // end, it will overwrite updates that have been queued _since we
          // started initializing_. This is incorrect behavior and can set the
          // scales incorrectly on weak devices.
          //
          // To prevent this from happening, we put this update at beginning of
          // queue 以便it gets coalesced properly.
          queuedUpdates.current = [update, ...queuedUpdates.current];
          await flushUpdates(sendWrapperRef.current);
          // once we are initialized, we can allow other handlers to send to rpc endpoint
          rpcSendRef.current = sendWrapperRef.current;
        } catch (error) {
          reportChartError(error);
        }
      });
    },
    [flushUpdates, maybeUpdateScales, onFinishRender, onStartRender, reportChartError, type],
  );
  useLayoutEffect(() => {
    if (!containerRef.current) {
      return;
    }

    setUpdateError(undefined);

    const newUpdate = getNewUpdateMessage();
    if (!newUpdate) {
      return;
    }

    updateChart(newUpdate).catch((err: unknown) => {
      reportChartError(err);
    });
  }, [getNewUpdateMessage, reportChartError, updateChart]);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container || !panEnabled) {
      return;
    }

    const hammerManager = new Hammer.Manager(container);
    const threshold = props.options.plugins?.zoom?.pan?.threshold ?? 10;
    hammerManager.add(new Hammer.Pan({ threshold }));

    hammerManager.on("panstart", (event) => {
      void (async () => {
        try {
          hasPannedSinceMouseDown.current = true;

          if (!rpcSendRef.current) {
            return;
          }

          const boundingRect = event.target.getBoundingClientRect();
          await rpcSendRef.current<RpcScales>("panstart", {
            event: {
              cancelable: false,
              deltaY: event.deltaY,
              deltaX: event.deltaX,
              center: {
                x: event.center.x,
                y: event.center.y,
              },
              target: {
                boundingClientRect: boundingRect.toJSON(),
              },
            },
          });
        } catch (error) {
          reportChartError(error);
        }
      })();
    });

    hammerManager.on("panmove", (event) => {
      void (async () => {
        try {
          if (!rpcSendRef.current) {
            return;
          }

          const boundingRect = event.target.getBoundingClientRect();
          const scales = await rpcSendRef.current<RpcScales>("panmove", {
            event: {
              cancelable: false,
              deltaY: event.deltaY,
              deltaX: event.deltaX,
              target: {
                boundingClientRect: boundingRect.toJSON(),
              },
            },
          });
          maybeUpdateScales(scales, { userInteraction: true });
        } catch (error) {
          reportChartError(error);
        }
      })();
    });

    hammerManager.on("panend", (event) => {
      void (async () => {
        try {
          if (!rpcSendRef.current) {
            return;
          }

          const boundingRect = event.target.getBoundingClientRect();
          const scales = await rpcSendRef.current<RpcScales>("panend", {
            event: {
              cancelable: false,
              deltaY: event.deltaY,
              deltaX: event.deltaX,
              target: {
                boundingClientRect: boundingRect.toJSON(),
              },
            },
          });
          maybeUpdateScales(scales, { userInteraction: true });
        } catch (error) {
          reportChartError(error);
        }
      })();
    });

    return () => {
      hammerManager.destroy();
    };
  }, [maybeUpdateScales, panEnabled, props.options.plugins?.zoom?.pan?.threshold, reportChartError]);

  const onWheel = useCallback(
    async (event: React.WheelEvent<HTMLElement>) => {
      try {
        if (!zoomEnabled || !rpcSendRef.current) {
          return;
        }

        const boundingRect = event.currentTarget.getBoundingClientRect();
        const scales = await rpcSendRef.current<RpcScales>("wheel", {
          event: {
            cancelable: false,
            deltaY: event.deltaY,
            deltaX: event.deltaX,
            clientX: event.clientX,
            clientY: event.clientY,
            target: {
              boundingClientRect: boundingRect.toJSON(),
            },
          },
        });
        maybeUpdateScales(scales, { userInteraction: true });
      } catch (error) {
        reportChartError(error);
      }
    },
    [maybeUpdateScales, reportChartError, zoomEnabled],
  );

  const onMouseDown = useCallback(
    async (event: React.MouseEvent<HTMLElement>) => {
      try {
        hasPannedSinceMouseDown.current = false;

        if (!rpcSendRef.current) {
          return;
        }

        const scales = await rpcSendRef.current<RpcScales>("mousedown", {
          event: rpcMouseEvent(event),
        });

        maybeUpdateScales(scales);
      } catch (error) {
        reportChartError(error);
      }
    },
    [maybeUpdateScales, reportChartError],
  );

  const onMouseUp = useCallback(
    async (event: React.MouseEvent<HTMLElement>): Promise<void> => {
      try {
        if (!rpcSendRef.current) {
          return;
        }

        await rpcSendRef.current("mouseup", {
          event: rpcMouseEvent(event),
        });
      } catch (error) {
        reportChartError(error);
      }
    },
    [reportChartError],
  );

  // Since hover events are handled via rpc, we might get response back when we've
  // already hovered away from chart. We gate calling onHover by whether mouse is still
  // present on 组件
  const mousePresentRef = useRef(false);

  const { onHover } = props;
  const onMouseMove = useCallback(
    async (event: React.MouseEvent<HTMLElement>) => {
      try {
        mousePresentRef.current = true; // The mouse must be present if we're getting this event.

        if (onHover == undefined || rpcSendRef.current == undefined) {
          return;
        }

        const elements = await rpcSendRef.current<RpcElement[]>("getElementsAtEvent", {
          event: rpcMouseEvent(event),
        });

        // 检查 mouse presence again in case mouse has left canvas while we
        // were waiting for RPC call.

        // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
        if (isMounted() && mousePresentRef.current && elements != undefined) {
          onHover(elements);
        }
      } catch (error) {
        reportChartError(error);
      }
    },
    [isMounted, onHover, reportChartError],
  );

  const onMouseEnter = useCallback(() => {
    mousePresentRef.current = true;
  }, []);

  const onMouseLeave = useCallback(() => {
    mousePresentRef.current = false;
    onHover?.([]);
  }, [onHover]);

  const onClick = useCallback(
    async (event: React.MouseEvent<HTMLElement>): Promise<void> => {
      try {
        if (
          !props.onClick ||
          !rpcSendRef.current ||
          !isMounted() ||
          hasPannedSinceMouseDown.current // Don't send click event if it was part of a pan gesture.
        ) {
          return;
        }

        const rect = event.currentTarget.getBoundingClientRect();
        const mouseX = event.clientX - rect.left;
        const mouseY = event.clientY - rect.top;

        // maybe we should forward click event and add support for datalabel listeners
        // rpc channel doesn't have way to send rpc back...
        const datalabel = await rpcSendRef.current("getDatalabelAtEvent", {
          event: { x: mouseX, y: mouseY, type: "click" },
        });

        let xVal: number | undefined;
        let yVal: number | undefined;

        const xScale = currentScalesRef.current?.x;
        if (xScale) {
          const pixels = xScale.pixelMax - xScale.pixelMin;
          const range = xScale.max - xScale.min;
          xVal = (range / pixels) * (mouseX - xScale.pixelMin) + xScale.min;
        }

        const yScale = currentScalesRef.current?.y;
        if (yScale) {
          const pixels = yScale.pixelMax - yScale.pixelMin;
          const range = yScale.max - yScale.min;
          yVal = (range / pixels) * (mouseY - yScale.pixelMin) + yScale.min;
        }

        props.onClick({
          datalabel,
          x: xVal,
          y: yVal,
        });
      } catch (error) {
        reportChartError(error);
      }
    },
    [isMounted, props, reportChartError],
  );

  if (updateError) {
    throw updateError;
  }

  return (
    <div
      ref={containerRef}
      onWheel={onWheel}
      onClick={onClick}
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseLeave={onMouseLeave}
      onMouseEnter={onMouseEnter}
      onMouseUp={onMouseUp}
      style={{ width, height, cursor: "crosshair", position: "relative" }}
    />
  );
}

/** 默认导出 Chart */
export default Chart;
