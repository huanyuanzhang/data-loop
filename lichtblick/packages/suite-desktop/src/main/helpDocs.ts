// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v.2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { app, BrowserWindow, net, protocol, shell } from "electron";
import { promises as fs } from "fs";
import path from "path";
import { pathToFileURL } from "url";

import Logger from "@lichtblick/log";

export const HELP_DOCS_SCHEME = "lichtblick-help";
const HELP_DOCS_HOST = "help";
const HELP_DOCS_PATH_PREFIX = "/help";
const HELP_DOCS_RESOURCE_DIR = "help";
const HELP_DOCS_SEARCH_INDEX_PATTERN = /^search_index(?:\.[^.]+)*\.json$/;
const HELP_DOCS_CORS_HEADERS = {
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Origin": "*",
};
const log = Logger.getLogger(__filename);
const helpWindows = new Set<BrowserWindow>();

function getHelpDocsRoot(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, HELP_DOCS_RESOURCE_DIR);
  }

  return path.resolve(__dirname, "../../../docs-site/doc_build");
}

async function resolveHelpDocumentPath(requestUrl: string): Promise<string | undefined> {
  let url: URL;
  try {
    url = new URL(requestUrl);
  } catch {
    return undefined;
  }

  if (url.protocol !== `${HELP_DOCS_SCHEME}:` || !["", HELP_DOCS_HOST].includes(url.host)) {
    return undefined;
  }

  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
    if (url.host === HELP_DOCS_HOST) {
      // Chromium normalizes the app URL to `lichtblick-help://help/...`.
      // Rspress already includes its `/help/` base in page asset URLs, so
      // only add the prefix for the authority root or legacy bare paths.
      if (pathname === "/") {
        pathname = HELP_DOCS_PATH_PREFIX;
      } else if (
        pathname !== HELP_DOCS_PATH_PREFIX &&
        !pathname.startsWith(`${HELP_DOCS_PATH_PREFIX}/`)
      ) {
        pathname = `${HELP_DOCS_PATH_PREFIX}${pathname}`;
      }
    }
  } catch {
    return undefined;
  }

  if (pathname !== HELP_DOCS_PATH_PREFIX && !pathname.startsWith(`${HELP_DOCS_PATH_PREFIX}/`)) {
    return undefined;
  }

  const relativePath = pathname.slice(HELP_DOCS_PATH_PREFIX.length).replace(/^\/+/, "");
  const candidates =
    relativePath === ""
      ? ["index.html"]
      : [relativePath, `${relativePath}.html`, path.posix.join(relativePath, "index.html")];
  const root = getHelpDocsRoot();

  for (const candidate of candidates) {
    const resolved = path.resolve(root, candidate);
    if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) {
      continue;
    }

    try {
      if ((await fs.stat(resolved)).isFile()) {
        return resolved;
      }
    } catch {
      // Try the next clean-url candidate.
    }
  }

  return undefined;
}

/**
 * Privileged scheme definition for the bundled help center. Must be handed to a
 * single `protocol.registerSchemesAsPrivileged()` call together with every other
 * custom scheme (single combined registration in `index.ts`), because each call only
 * keeps the last call's schemes in the child-process switches.
 */
export const HELP_DOCS_SCHEME_PRIVILEGES: Electron.CustomScheme = {
  scheme: HELP_DOCS_SCHEME,
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
};

/** Serve the packaged Rspress output through a path-safe local protocol. */
export function registerHelpDocsProtocolHandlers(): void {
  protocol.handle(HELP_DOCS_SCHEME, async (request) => {
    try {
      if (request.method === "OPTIONS") {
        return new Response(undefined, { status: 204, headers: HELP_DOCS_CORS_HEADERS });
      }

      const documentPath = await resolveHelpDocumentPath(request.url);
      if (!documentPath) {
        log.warn(`Help document not found: ${request.url}`);
        return new Response("Not found", { status: 404, headers: HELP_DOCS_CORS_HEADERS });
      }

      // Rspress loads its local search index with fetch().json(). Returning a file://
      // response body through another Response works for parser-driven resources such
      // as scripts and styles, but Chromium may expose the JSON body as an unreadable
      // local-resource stream on a custom protocol. Materialize this one bounded asset
      // and give it an explicit MIME type so packaged Electron search behaves like the
      // HTTP-hosted help site.
      if (HELP_DOCS_SEARCH_INDEX_PATTERN.test(path.basename(documentPath))) {
        const body = await fs.readFile(documentPath, "utf8");
        return new Response(body, {
          headers: {
            ...HELP_DOCS_CORS_HEADERS,
            "Content-Type": "application/json; charset=utf-8",
          },
          status: 200,
        });
      }

      const response = await net.fetch(pathToFileURL(documentPath).toString());
      return new Response(response.body, {
        headers: { ...Object.fromEntries(response.headers.entries()), ...HELP_DOCS_CORS_HEADERS },
        status: response.status,
        statusText: response.statusText,
      });
    } catch (error: unknown) {
      log.error(`Error loading help document: ${request.url}`, error);
      return Response.error();
    }
  });
}

export function isHelpDocsUrl(url: string): boolean {
  try {
    return new URL(url).protocol === `${HELP_DOCS_SCHEME}:`;
  } catch {
    return false;
  }
}

function openExternalUrl(url: string): void {
  try {
    const parsed = new URL(url);
    if (["http:", "https:", "mailto:", "tel:"].includes(parsed.protocol)) {
      void shell.openExternal(url);
    }
  } catch {
    log.warn(`Ignoring invalid external URL: ${url}`);
  }
}

/** Open local help content in an Electron child window instead of the system browser. */
export function openHelpDocsWindow(parent: BrowserWindow, url: string): void {
  if (!isHelpDocsUrl(url)) {
    openExternalUrl(url);
    return;
  }

  const helpWindow = new BrowserWindow({
    parent,
    width: 1200,
    height: 800,
    minWidth: 700,
    minHeight: 500,
    show: false,
    title: "Dviz 帮助中心",
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  helpWindows.add(helpWindow);
  helpWindow.once("ready-to-show", () => {
    helpWindow.show();
  });
  helpWindow.once("closed", () => helpWindows.delete(helpWindow));

  helpWindow.webContents.setWindowOpenHandler(({ url: childUrl }) => {
    if (isHelpDocsUrl(childUrl)) {
      openHelpDocsWindow(helpWindow, childUrl);
    } else {
      openExternalUrl(childUrl);
    }
    return { action: "deny" };
  });
  helpWindow.webContents.on("will-navigate", (event, targetUrl) => {
    if (!isHelpDocsUrl(targetUrl)) {
      event.preventDefault();
      openExternalUrl(targetUrl);
    }
  });

  void helpWindow.loadURL(url).catch((error: unknown) => {
    log.error(`Unable to open help window: ${url}`, error);
  });
}
