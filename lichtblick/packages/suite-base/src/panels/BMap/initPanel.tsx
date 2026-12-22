// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { useCrash } from "@lichtblick/hooks";
import { PanelExtensionContext } from "@lichtblick/suite";
import { CaptureErrorBoundary } from "@lichtblick/suite-base/components/CaptureErrorBoundary";
import { createSyncRoot } from "@lichtblick/suite-base/panels/createSyncRoot";

import BMapPanel from "./BMapPanel";

/** 初始化 BMap Panel */
export function initPanel(
  crash: ReturnType<typeof useCrash>,
  context: PanelExtensionContext,
): () => void {
  return createSyncRoot(
    <CaptureErrorBoundary onError={crash}>
      <BMapPanel context={context} />
    </CaptureErrorBoundary>,
    context.panelElement,
  );
}
