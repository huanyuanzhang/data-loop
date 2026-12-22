import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { defineConfig } from "rspress/config";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const docRoot = path.join(__dirname, "doc");

type SidebarMetaItem = {
  type?: string;
  name?: string;
  label?: string;
  sidebarTopic?: string;
  link?: string;
};

type SidebarItem = {
  text: string;
  link?: string;
  items?: SidebarItem[];
};

function readSidebarMeta(dir: string): SidebarMetaItem[] {
  const metaPath = path.join(dir, "_meta.json");
  if (!fs.existsSync(metaPath)) return [];
  return JSON.parse(fs.readFileSync(metaPath, "utf8")) as SidebarMetaItem[];
}

function routeFor(prefix: string, name: string): string {
  return name === "index" ? prefix : `${prefix}/${name}`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[char]!;
  });
}

function sidebarText(item: SidebarMetaItem): string {
  const label = item.label ?? item.name ?? "";
  return item.sidebarTopic != undefined
    ? `${label}<br/><span class="sidebar-topic">${escapeHtml(item.sidebarTopic)}</span>`
    : label;
}

/** Convert the generated _meta.json files into Rspress path-scoped sidebars. */
function buildSidebar(dir: string, prefix: string): SidebarItem[] {
  return readSidebarMeta(dir).flatMap((item) => {
    if (!item.name) return [];
    const link = item.link ?? routeFor(prefix, item.name);

    if (item.type === "dir") {
      const childDir = path.join(dir, item.name);
      const childMeta = buildSidebar(childDir, link);
      return [
        {
          text: sidebarText(item),
          link: fs.existsSync(path.join(childDir, "index.md")) ? link : undefined,
          items: childMeta,
        },
      ];
    }

    return [{ text: sidebarText(item), link }];
  });
}

export default defineConfig({
  // Content is synced from ../docs/user-guide by scripts/sync-docs-site.mjs.
  // Never edit docs-site/doc/ by hand.
  root: path.join(__dirname, "doc"),
  outDir: path.join(__dirname, "doc_build"),
  // Deployed under the same origin as the app at /help/ (see nginx.conf plan).
  base: "/help/",
  title: "Dviz 帮助中心",
  description: "Dviz 机器人可视化与诊断工具 · 用户帮助中心",
  lang: "zh",
  globalStyles: path.join(__dirname, "sidebar.css"),
  logo: "/media/dviz-logo.png",
  logoText: "Dviz",
  icon: "/media/dviz-logo.png",
  themeConfig: {
    darkMode: "auto",
    // Keep the Lichtblick business section as the single user-guide entry.
    nav: [
      { text: "业务", link: "/business/", activeMatch: "^/business(?:/|$)" },
      {
        text: "版本发布",
        link: "/releases/",
        activeMatch: "^/releases(?:/|$)",
      },
    ],
    sidebar: {
      "/business/": buildSidebar(path.join(docRoot, "business"), "/business"),
      "/releases/": buildSidebar(path.join(docRoot, "releases"), "/releases"),
    },
  },
  route: {
    // Keep raw file links (binary assets like .mcap/.bag/.foxe/.mp4) un-suffixed.
    cleanUrls: true,
    deadLinkStrategy: "warn",
  },
  markdown: {
    link: {
      onBrokenLink: "warn",
    },
  },
});
