// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

type Obj = Record<string, unknown>;

function isObject(value: unknown): value is Obj {
  return typeof value === "object" && value != undefined && !Array.isArray(value);
}

function applyFrameIdAliases(record: Obj): void {
  if (
    !("frameId" in record) &&
    !("childFrameId" in record) &&
    !("parentFrameId" in record) &&
    !("commonFrameId" in record)
  ) {
    return;
  }

  const frameId = record.frameId;
  if (record.frame_id == undefined && typeof frameId === "string") {
    record.frame_id = frameId;
  }
  const childFrameId = record.childFrameId;
  if (record.child_frame_id == undefined && typeof childFrameId === "string") {
    record.child_frame_id = childFrameId;
  }
  const parentFrameId = record.parentFrameId;
  if (record.parent_frame_id == undefined && typeof parentFrameId === "string") {
    record.parent_frame_id = parentFrameId;
  }
  const commonFrameId = record.commonFrameId;
  if (record.common_frame_id == undefined && typeof commonFrameId === "string") {
    record.common_frame_id = commonFrameId;
  }
}

function fixHeaderFrameId(header: Obj, defaultFrame: string): void {
  const rawFrameId = header.frame_id;
  if (typeof rawFrameId !== "string") {
    return;
  }

  // Snapshot the original value as-is before any normalization, so downstream
  // consumers (e.g. raw message inspection) can still see the wire value.
  // This field is for display/debugging only and is not used for rendering.
  header.frame_id_origin = rawFrameId;

  const trimmed = rawFrameId.trim();
  const isInvalid = trimmed === "" || (trimmed.includes("/") && trimmed.length > 10);
  if (isInvalid) {
    header.frame_id = defaultFrame;
  }
}

function isFrameIdFreeLeafArray(value: unknown[]): boolean {
  for (const item of value) {
    if (item == undefined || typeof item !== "object" || ArrayBuffer.isView(item)) {
      continue;
    }
    if (Array.isArray(item) || item instanceof ArrayBuffer) {
      return false;
    }
    for (const key in item) {
      if (!Object.prototype.hasOwnProperty.call(item, key)) {
        continue;
      }
      if (
        key === "header" ||
        key === "frameId" ||
        key === "childFrameId" ||
        key === "parentFrameId" ||
        key === "commonFrameId" ||
        typeof (item as Obj)[key] === "object"
      ) {
        return false;
      }
    }
  }
  return true;
}

function visit(value: unknown, defaultFrame: string, seen: WeakSet<object>): void {
  if (value == undefined || typeof value !== "object") {
    return;
  }
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
    return;
  }
  if (seen.has(value)) {
    return;
  }
  seen.add(value);

  if (Array.isArray(value)) {
    // Point/color arrays dominate many visualization messages. Prove in one tight loop that an
    // array contains only scalar leaf records, then skip per-item recursion and WeakSet traffic.
    if (isFrameIdFreeLeafArray(value)) {
      return;
    }
    for (const item of value) {
      visit(item, defaultFrame, seen);
    }
    return;
  }

  const record = value as Obj;
  applyFrameIdAliases(record);

  const header = record.header;
  if (isObject(header)) {
    applyFrameIdAliases(header);
    fixHeaderFrameId(header, defaultFrame);
  }

  for (const key in record) {
    if (Object.prototype.hasOwnProperty.call(record, key)) {
      const child = record[key];
      // Header has already been normalized above. Its remaining fields are scalar timestamps, so
      // visiting it again only repeats alias checks on every message.
      if (child !== header && child != undefined && typeof child === "object") {
        visit(child, defaultFrame, seen);
      }
    }
  }
}

export function normalizeMessageFrameIdsInPlace(
  message: Record<string, unknown>,
  defaultFrame: string = "vehicle",
): void {
  visit(message, defaultFrame, new WeakSet<object>());
}
