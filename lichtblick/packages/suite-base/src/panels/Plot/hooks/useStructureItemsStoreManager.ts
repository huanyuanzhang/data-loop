// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { useEffect, useMemo } from "react";

import * as PanelAPI from "@lichtblick/suite-base/PanelAPI";
import { messagePathStructures } from "@lichtblick/suite-base/components/MessagePathSyntax/messagePathsForDatatype";
import { structureAllItemsByPath } from "@lichtblick/suite-base/components/MessagePathSyntax/structureAllItemsByPath";
import { useStructureItemsByPathStore } from "@lichtblick/suite-base/components/MessagePathSyntax/useStructureItemsByPathStore";

/**
 * Precomputes and caches all structure items by message path, based on current data source (topics and datatypes).
 *
 * This hook is intended 使用 once at top level of application (e.g. in `Workspace.tsx`)
 * to avoid recalculating message path structures multiple times across UI. calculation is
 * moderately expensive, but in most use cases, it depends only on `topics` and `datatypes`
 * from data source — not on user-specific filters.
 *
 * result is stored in global Zustand store (`useStructureItemsByPathStore`) and can be reused
 * throughout application via `useStructuredItemsByPath`, which checks whether any extra filtering
 * (`validTypes`, `noMultiSlices`) is needed before using cached version.
 *
 * This ensures performance and consistency, especially for components like `MessagePathInput`,
 * which may otherwise trigger unnecessary recomputations.
 *
 * Only re-runs when `topics` or `datatypes` change, which typically only happens when new MCAP is loaded.
 */
export function useStructureItemsStoreManager(): void {
  const setStructureItemsByPath = useStructureItemsByPathStore(
    (state) => state.setStructureItemsByPath,
  );
  const { datatypes, topics } = PanelAPI.useDataSourceInfo();

  const messagePathStructuresForDataype = useMemo(
    () => messagePathStructures(datatypes),
    [datatypes],
  );

  useEffect(() => {
    const list = structureAllItemsByPath({ messagePathStructuresForDataype, topics });
    setStructureItemsByPath(list);
  }, [topics, messagePathStructuresForDataype, setStructureItemsByPath]);
}
