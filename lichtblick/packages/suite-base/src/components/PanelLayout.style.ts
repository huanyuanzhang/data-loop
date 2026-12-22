// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { makeStyles } from "tss-react/mui";

/** React Hook，Styles */
export const useStyles = makeStyles()((theme) => ({
  overlayStyle: {
    position: "absolute",
    zIndex: 999,
    backgroundColor: theme.palette.background.default,
    width: "100%",
    height: "100%",
  },
  // CSS hack to disable first level of drop targets inside Tab's own mosaic window (that would
  // place dropped item as sibling of Tab), 以及"root drop targets" inside the
  // nested mosaic (that would place dropped item as direct child of Tab). Makes it easier
  // to drop panels into tab layout.
  hideTopLevelDropTargets: {
    margin: 0,

    ".mosaic-root + .drop-target-container": {
      display: "none !important",
    },
    "& > .mosaic-window > .drop-target-container": {
      display: "none !important",
    },
  },
}));
