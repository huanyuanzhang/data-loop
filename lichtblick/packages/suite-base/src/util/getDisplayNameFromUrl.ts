// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

export function getDisplayNameFromUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const bagName = parsed.searchParams.get("bagName");
    if (bagName) {
      return bagName;
    }
  } catch {
    // If URL parsing fails, fall through
  }

  try {
    if (typeof window !== "undefined") {
      const pageUrl = new URL(window.location.href);
      const pageBagName = pageUrl.searchParams.get("bagName");
      if (pageBagName) {
        return pageBagName;
      }
    }
  } catch {
    // If page URL parsing fails, fall through
  }

  return url;
}

export function getOriginUrlFromUrl(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    return parsed.searchParams.get("originUrl") ?? undefined;
  } catch {
    return undefined;
  }
}
