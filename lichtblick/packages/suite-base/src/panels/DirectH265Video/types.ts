// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

export type DirectH265VideoConfig = {
  topic: string;
  /** auto uses native mpv when a discrete GPU is present; integrated Intel uses browser VA-API. */
  playbackBackend?: "auto" | "native" | "browser";
};
