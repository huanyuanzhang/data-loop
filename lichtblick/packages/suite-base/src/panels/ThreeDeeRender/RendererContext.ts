// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import EventEmitter from "eventemitter3";
import { createContext, useContext, useEffect, useState } from "react";

import type { IRenderer, RendererEvents } from "./IRenderer";

/** RendererContext React 上下文 */
export const RendererContext = createContext<IRenderer | undefined>(undefined);

/**
 * React Hook to retrieve Renderer instance registered with the
 * RendererContext. This will always return undefined from ThreeDeeRender()
 * 组件 since context exists below ThreeDeeRender().
 */
export function useRenderer(): IRenderer | undefined {
  const renderer = useContext(RendererContext);
  return renderer ?? undefined;
}

/**
 * React Hook that subscribes to Renderer events. optional
 * `rendererInstance` argument must be passed when calling from the
 * ThreeDeeRender() 组件 which is above RendererContext.
 * @param eventName 事件 name to subscribe to
 * @param listener 事件 callback
 * @param rendererInstance 可选的Renderer instance to subscribe to instead of
 *   reference returned by useRenderer()
 */
export function useRendererEvent<K extends keyof RendererEvents>(
  eventName: K,
  listener: (
    ...args: EventEmitter.ArgumentMap<RendererEvents>[Extract<K, keyof RendererEvents>]
  ) => void,
  rendererInstance?: IRenderer | ReactNull,
): void {
  const usedRenderer = useRenderer();
  const renderer = rendererInstance ?? usedRenderer;

  useEffect(() => {
    renderer?.addListener(eventName, listener);
    return () => void renderer?.removeListener(eventName, listener);
  }, [listener, eventName, renderer]);
}

/**
 * 返回property from Renderer instance. 更新when event is called
 *
 * @param key - 属性 key to subscribe to
 * @param event - 事件 name that should trigger 重新渲染 to read property again
 * @param fallback - Fallback value to use if property is not available or undefined
 * @param rendererInstance - 可选的Renderer instance to subscribe to 而不是reference returned by useRenderer()
 * @returns - value of renderer property or fallback if undefined
 */
export function useRendererProperty<K extends keyof IRenderer>(
  key: K,
  event: keyof RendererEvents,
  fallback: () => IRenderer[K],
  rendererInstance?: IRenderer,
): IRenderer[K] {
  const usedRenderer = useRenderer();
  const renderer = rendererInstance ?? usedRenderer;

  const [value, setValue] = useState<IRenderer[K]>(() => renderer?.[key] ?? fallback());
  useEffect(() => {
    if (!renderer) {
      return;
    }
    const onChange = () => {
      setValue(() => renderer[key]);
    };
    onChange();

    renderer.addListener(event, onChange);
    return () => {
      renderer.removeListener(event, onChange);
    };
  }, [renderer, event, key]);
  return value;
}
