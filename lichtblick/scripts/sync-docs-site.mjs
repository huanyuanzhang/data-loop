#!/usr/bin/env node
/**
 * Sync the Lichtblick user guide content source into the Rspress site shell.
 *
 *   docs/user-guide/**  ->  docs-site/doc/**   (gitignored, generated only)
 *
 * Sidebar generation contract:
 *   - Every markdown page may declare frontmatter `title` (sidebar label) and
 *     `order` (number, smaller first, default 999; ties fall back to name),
 *     and `sidebar_topic` (optional topic annotation shown under the label).
 *   - Every directory may ship a `_meta.json` in the content source. It acts as
 *     an override/label map: entries may pin name/label/type/order. Entries that
 *     point at non-existent files/dirs are a hard error. Actual pages not listed
 *     are appended automatically (warning only), so content work is never blocked.
 *   - Directories without `_meta.json` get a fully generated one.
 *
 * Usage:
 *   node scripts/sync-docs-site.mjs [--check]
 *     --check: validate only, do not write (exit 1 on drift/errors)
 */

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(repoRoot, "docs", "user-guide");
const DEST = path.join(repoRoot, "docs-site", "doc");

const PAGE_EXT = new Set([".md", ".mdx"]);
const checkOnly = process.argv.includes("--check");
const problems = [];
const warnings = [];

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

/** Asset-only directories (images etc.) must not appear in the sidebar. */
function hasPages(dirAbs) {
  for (const e of fs.readdirSync(dirAbs, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (hasPages(path.join(dirAbs, e.name))) return true;
    } else if (PAGE_EXT.has(path.extname(e.name))) {
      return true;
    }
  }
  return false;
}

/** Minimal frontmatter reader: only top-level scalar keys we need. */
function readFrontmatter(file) {
  const text = fs.readFileSync(file, "utf8");
  const fm = {};
  if (!text.startsWith("---")) return fm;
  const end = text.indexOf("\n---", 3);
  if (end === -1) return fm;
  for (const line of text.slice(text.indexOf("\n") + 1, end).split("\n")) {
    const m = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (!m) continue;
    fm[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  return fm;
}

function firstHeading(file) {
  const text = fs.readFileSync(file, "utf8");
  const m = /^#\s+(.+)$/m.exec(text);
  return m ? m[1].trim() : undefined;
}

function prettyName(name) {
  return name.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function pageLabel(file) {
  const base = path.basename(file).replace(/\.(md|mdx)$/, "");
  const fm = readFrontmatter(file);
  // Nested index pages are real overview entries in the Foxglove-style
  // sidebar, so prefer their title instead of exposing a generated path label.
  // The root index is also harmless here because it is rendered as the home page.
  return (
    fm.title ||
    firstHeading(file) ||
    (base === "_index" || base === "index" ? undefined : prettyName(base))
  );
}

function orderOf(file) {
  const fm = readFrontmatter(file);
  const n = Number(fm.order);
  return Number.isFinite(n) ? n : 999;
}

function sidebarTopicOf(file) {
  const topic = readFrontmatter(file).sidebar_topic;
  return topic || undefined;
}

/** Build the sidebar entries for one directory. */
function buildMeta(dirAbs) {
  const rel = path.relative(SRC, dirAbs);
  const entries = [];
  const seen = new Set();

  const subDirs = fs
    .readdirSync(dirAbs, { withFileTypes: true })
    .filter((e) => e.isDirectory() && hasPages(path.join(dirAbs, e.name)))
    .map((e) => e.name)
    .sort();
  const pages = fs
    .readdirSync(dirAbs, { withFileTypes: true })
    .filter(
      (e) =>
        e.isFile() &&
        PAGE_EXT.has(path.extname(e.name)) &&
        e.name !== "index.md" &&
        e.name !== "index.mdx",
    )
    .map((e) => e.name.replace(/\.(md|mdx)$/, ""))
    .sort();

  // index page (if present) leads the directory.
  for (const idx of ["index.md", "index.mdx"]) {
    if (fs.existsSync(path.join(dirAbs, idx))) {
      const base = idx.replace(/\.(md|mdx)$/, "");
      entries.push({
        type: "file",
        name: base,
        label: pageLabel(path.join(dirAbs, idx)) ?? prettyName(rel || "Home"),
        sidebarTopic: sidebarTopicOf(path.join(dirAbs, idx)),
        _order: orderOf(path.join(dirAbs, idx)),
      });
      seen.add(base);
    }
  }

  const items = new Map();
  for (const d of subDirs) {
    const childDir = path.join(dirAbs, d);
    const ownIndex = ["index.md", "index.mdx"].find((f) => fs.existsSync(path.join(childDir, f)));
    let label;
    if (ownIndex) label = pageLabel(path.join(childDir, ownIndex));
    if (!label) {
      const metaFile = path.join(childDir, "_meta.json");
      if (fs.existsSync(metaFile)) {
        const meta = JSON.parse(fs.readFileSync(metaFile, "utf8"));
        label = meta.find?.((m) => m?.name === d)?.label;
      }
    }
    items.set(d, {
      type: "dir",
      name: d,
      label: label ?? prettyName(d),
      sidebarTopic: ownIndex ? sidebarTopicOf(path.join(childDir, ownIndex)) : undefined,
      _order: ownIndex ? orderOf(path.join(childDir, ownIndex)) : 999,
    });
  }
  for (const p of pages) {
    const file = path.join(dirAbs, `${p}.md`);
    const fileMdx = path.join(dirAbs, `${p}.mdx`);
    const target = fs.existsSync(file) ? file : fileMdx;
    items.set(p, {
      type: "file",
      name: p,
      label: pageLabel(target),
      sidebarTopic: sidebarTopicOf(target),
      _order: orderOf(target),
    });
  }

  // Apply manual _meta.json overrides (label/order pinning), validate names.
  const metaFile = path.join(dirAbs, "_meta.json");
  if (fs.existsSync(metaFile)) {
    const meta = JSON.parse(fs.readFileSync(metaFile, "utf8"));
    for (const m of meta) {
      if (!m || typeof m.name !== "string") {
        problems.push(
          `${path.join(rel, "_meta.json")}: entry without a string "name": ${JSON.stringify(m)}`,
        );
        continue;
      }
      if (m.type === "divider" || m.name === "----") continue;
      const item = items.get(m.name);
      if (!item) {
        if (fs.existsSync(path.join(dirAbs, m.name)) && !hasPages(path.join(dirAbs, m.name))) {
          warnings.push(
            `${path.join(rel, "_meta.json")}: entry "${m.name}" is an asset-only dir, skipped from sidebar`,
          );
          continue;
        }
        problems.push(
          `${path.join(rel, "_meta.json")}: entry "${m.name}" does not exist in ${rel || "."}`,
        );
        continue;
      }
      if (m.label) item.label = m.label;
      if (m.type) item.type = m.type;
      if (Number.isFinite(Number(m.order))) item._order = Number(m.order);
      entries.push(item);
      seen.add(m.name);
    }
  }

  // Append anything not pinned by _meta.json.
  const rest = [...items.values()].filter((i) => !seen.has(i.name));
  if (rest.length && fs.existsSync(metaFile)) {
    warnings.push(
      `${path.join(rel, "_meta.json")}: auto-appended unlisted entries: ${rest.map((r) => r.name).join(", ")}`,
    );
  }
  const merged = [...entries, ...rest];
  merged.sort((a, b) => (a._order ?? 999) - (b._order ?? 999) || a.name.localeCompare(b.name));
  return merged.map(({ _order, ...rest2 }) => rest2);
}

function syncDir(dirAbs) {
  const rel = path.relative(SRC, dirAbs);
  const destDir = path.join(DEST, rel);
  fs.mkdirSync(destDir, { recursive: true });

  const meta = buildMeta(dirAbs);
  const serialized = JSON.stringify(meta, null, 2) + "\n";
  const destMeta = path.join(destDir, "_meta.json");
  if (checkOnly) {
    const existing = fs.existsSync(destMeta) ? fs.readFileSync(destMeta, "utf8") : "";
    if (existing !== serialized)
      problems.push(
        `stale generated sidebar: ${path.posix.join("docs-site/doc", rel, "_meta.json")}`,
      );
  } else {
    fs.writeFileSync(destMeta, serialized);
  }

  for (const e of fs.readdirSync(dirAbs, { withFileTypes: true })) {
    const srcPath = path.join(dirAbs, e.name);
    if (e.isDirectory()) {
      syncDir(srcPath);
      continue;
    }
    if (e.name === "_meta.json") continue; // generated, not copied
    const destPath = path.join(destDir, e.name);
    if (checkOnly) {
      if (!fs.existsSync(destPath))
        problems.push(`missing synced file: ${path.relative(repoRoot, destPath)}`);
      else if (
        PAGE_EXT.has(path.extname(e.name)) ||
        !fs.readFileSync(destPath).equals(fs.readFileSync(srcPath))
      ) {
        if (!fs.readFileSync(destPath).equals(fs.readFileSync(srcPath)))
          problems.push(`drifted synced file: ${path.relative(repoRoot, destPath)}`);
      }
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

if (!fs.existsSync(SRC)) {
  console.error(`content source not found: ${SRC}`);
  process.exit(1);
}

if (!checkOnly) {
  fs.rmSync(DEST, { recursive: true, force: true });
}
fs.mkdirSync(DEST, { recursive: true });
syncDir(SRC);

for (const w of warnings) console.warn(`warning: ${w}`);
if (problems.length) {
  for (const p of problems) console.error(`error: ${p}`);
  console.error(`\nsync-docs-site: ${problems.length} problem(s)`);
  process.exit(1);
}
console.log(
  `sync-docs-site: docs/user-guide -> docs-site/doc ${checkOnly ? "(check mode)" : "ok"}`,
);
