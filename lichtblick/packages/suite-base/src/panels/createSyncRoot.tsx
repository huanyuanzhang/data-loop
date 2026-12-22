// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { createRoot, Root } from "react-dom/client";

/**
 * Creates root for rendering React components.
 *
 * This function is designed to centralize creation of React roots
 * for rendering components within given HTML element.
 *
 * @param 组件 JSX 元素 渲染 within root.
 * @param panelElement HTML element to serve as container for root.
 * @returns A function to unmount root when needed.
 */
export function createSyncRoot(
  component: React.JSX.Element,
  panelElement: HTMLDivElement,
): () => void {
  const root: Root = createRoot(panelElement);
  root.render(component);
  return () => {
    // Use queueMicrotask to ensure that unmount occurs after render cycle
    queueMicrotask(() => {
      root.unmount();
      panelElement.remove();
    });
  };
}
