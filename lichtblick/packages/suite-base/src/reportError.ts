// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

type ReportErrorHandler = (error: Error) => void;

const globalWithHandler = global as { foxgloveStudioReportErrorFn?: ReportErrorHandler };

/**
 * Report error that has escaped past normal error-handling flows in app and should be
 * triaged and diagnosed.
 */
export function reportError(error: Error): void {
  globalWithHandler.foxgloveStudioReportErrorFn?.(error);
}

/**
 * 设置 handler function which will be called when error is passed to `reportError()`. default is
 * no-op.
 */
export function setReportErrorHandler(fn: ReportErrorHandler): void {
  globalWithHandler.foxgloveStudioReportErrorFn = fn;
}
