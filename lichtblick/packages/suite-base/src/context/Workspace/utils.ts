// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// 本文件定义或承载当前能力域的共享上下文契约，供上游 Provider 和下游消费者协作。

/** 规范化Extensions */
export function normalizeExtensions(allExtensions: string[]): `.${string}`[] {
  return allExtensions.map((ext) => (ext.startsWith(".") ? ext : `.${ext}`)) as `.${string}`[];
}
