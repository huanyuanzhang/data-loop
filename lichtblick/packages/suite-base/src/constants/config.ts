// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

/**
 * Application configuration constants.
 * Centralizes all environment variables and build-time constants.
 */

// Global variables defined by webpack DefinePlugin
declare const API_URL: string | undefined;
declare const LICHTBLICK_SUITE_VERSION: string | undefined;
declare const DEV_WORKSPACE: string | undefined;
declare const DATA_VISUAL_API_URL: string | undefined;
declare const USER_API_URL: string | undefined;
declare const OPEN_LOGIN_DOMAIN: string | undefined;
declare const APP_CODE: string | undefined;
declare const POOL_CODE: string | undefined;

/** APP_CONFIG 组件 */
export const APP_CONFIG = {
  /**
   * API base URL for HTTP requests
   */
  apiUrl: API_URL,

  /**
   * Data visualization API base URL (autodrive-data-visual)
   */
  dataVisualApiUrl: DATA_VISUAL_API_URL,

  /**
   * User API base URL (idaasweb)
   */
  userApiUrl: USER_API_URL,

  /**
   * Open login domain for authentication
   */
  openLoginDomain: OPEN_LOGIN_DOMAIN,

  /**
   * Application code for API authentication
   */
  appCode: APP_CODE,

  /**
   * Pool code for API authentication
   */
  poolCode: POOL_CODE,

  /**
   * Application version
   */
  version: LICHTBLICK_SUITE_VERSION ?? "unknown",

  /**
   * Development workspace prefix (for local storage keys)
   */
  devWorkspace: DEV_WORKSPACE ?? "",
} as const;
