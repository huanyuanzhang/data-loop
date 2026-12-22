// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

/**
 * The native H.265 surface is a separate OS window stacked above the entire Chromium
 * window, so DOM popovers (MUI Menu/Popover/Select/Autocomplete/Dialog) can never
 * render above it. The renderer must therefore hide the surface while such an overlay
 * overlaps the placeholder. This tracker watches for MUI overlay roots and answers
 * "does any open overlay need the placeholder area right now?".
 *
 * Detection is class-based on purpose: every menu, dropdown and dialog in the app goes
 * through @mui/material, whose overlay roots carry stable MuiModal-root /
 * MuiPopper-root classes (verified on @mui/material 7.x). Tooltips are excluded — they
 * appear on mere cursor movement and would make the video flicker.
 */

const OVERLAY_SELECTOR = '[class*="MuiModal-root"], [class*="MuiPopper-root"]';
const TOOLTIP_SELECTOR = '[class*="MuiTooltip"]';
const DIALOG_SELECTOR = '[class*="MuiDialog-root"]';
const PAPER_SELECTOR = '[class*="MuiPaper-root"]';

function overlayContentRect(overlay: Element): DOMRect | undefined {
  // The modal root is a full-viewport positioning container; the visible popup is the
  // paper inside it. Fall back to the root itself for plain poppers (positioned boxes).
  const paper = overlay.querySelector(PAPER_SELECTOR);
  const rect = (paper ?? overlay).getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 ? rect : undefined;
}

function intersects(a: DOMRect, b: DOMRect): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

export class NativeSurfaceOverlayTracker {
  readonly #onChange: () => void;
  #observer: MutationObserver | undefined;
  #overlays: readonly Element[] = [];
  #dirty = true;

  public constructor(onChange: () => void) {
    this.#onChange = onChange;
  }

  public start(): void {
    this.#observer = new MutationObserver(() => {
      this.#dirty = true;
      this.#onChange();
    });
    this.#observer.observe(document.body, { childList: true, subtree: true });
  }

  public stop(): void {
    this.#observer?.disconnect();
    this.#observer = undefined;
    this.#dirty = true;
    this.#overlays = [];
  }

  /**
   * True while a modal dialog is open anywhere (its dimmed backdrop spans the whole
   * window, so an undimmed video above it would look broken) or any menu/popover rect
   * overlaps `placeholder`. Rect values are read live, so cached roots stay valid while
   * they are repositioned after being opened.
   */
  public isOccluding(placeholder: DOMRect): boolean {
    if (this.#dirty) {
      this.#overlays = Array.from(document.querySelectorAll(OVERLAY_SELECTOR)).filter(
        (element) => element.isConnected && !element.matches(TOOLTIP_SELECTOR),
      );
      this.#dirty = false;
    }
    for (const overlay of this.#overlays) {
      if (overlay.matches(DIALOG_SELECTOR)) {
        return true;
      }
      const rect = overlayContentRect(overlay);
      if (rect && intersects(rect, placeholder)) {
        return true;
      }
    }
    return false;
  }
}
