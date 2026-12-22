#!/usr/bin/env node
/**
 * Broken-link and frontmatter-contract check for docs/user-guide.
 *
 * - every relative/absolute link in md/mdx resolves to a real page or asset
 * - images referenced from pages exist
 * - `feature_id` frontmatter reverse-resolves to docs/features/<id>/README.md
 * - `source_paths` frontmatter entries exist and are not the repo root
 *
 * Usage: node scripts/check-user-guide-links.mjs
 */
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(repoRoot, "docs", "user-guide");
const errors = [];

const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

const files = walk(SRC).filter((f) => /\.(md|mdx)$/.test(f));

function stripCode(text) {
  return text.replace(/^(```|~~~)[\s\S]*?^\1/gm, "");
}

function fmBlock(text) {
  if (!text.startsWith("---")) return null;
  const end = text.indexOf("\n---", 3);
  return end === -1 ? null : text.slice(text.indexOf("\n") + 1, end);
}

/** route-ish target -> candidate files on disk */
function resolveTarget(absFromRoot) {
  const base = path.join(SRC, absFromRoot.replace(/^\//, ""));
  const clean = base.replace(/\.(md|mdx)$/, "");
  const ext = /\.(md|mdx)$/.test(base) ? path.extname(base) : "";
  const publicCandidate = path.join(SRC, "public", absFromRoot.replace(/^\//, ""));
  const candidates = ext
    ? [clean + ext, publicCandidate]
    : [`${clean}.md`, `${clean}.mdx`, path.join(clean, "index.md"), path.join(clean, "index.mdx"), clean, publicCandidate];
  return candidates.some((c) => fs.existsSync(c) && fs.statSync(c).isFile());
}

for (const f of files) {
  const rel = path.relative(repoRoot, f);
  const text = stripCode(fs.readFileSync(f, "utf8"));

  for (const m of text.matchAll(/\]\((?!https?:|mailto:)([^)\s]+)\)/g)) {
    let target = m[1].replace(/#.*$/, "");
    if (!target) continue;
    if (target.startsWith("/")) {
      if (!resolveTarget(target)) errors.push(`${rel}: unresolved absolute link -> ${m[1]}`);
    } else {
      const abs = path.resolve(path.dirname(f), target.replace(/\.(md|mdx)$/, "") + path.extname(target));
      const noExt = path.resolve(path.dirname(f), target.replace(/\.(md|mdx)$/, ""));
      const routeOk = [`${noExt}.md`, `${noExt}.mdx`, path.join(noExt, "index.md"), path.join(noExt, "index.mdx")].some((c) =>
        fs.existsSync(c) && fs.statSync(c).isFile(),
      );
      const assetOk = path.extname(target) && fs.existsSync(abs) && !/\.(md|mdx)$/.test(target);
      if (!routeOk && !assetOk && !fs.existsSync(noExt)) errors.push(`${rel}: unresolved relative link -> ${m[1]}`);
    }
  }

  for (const m of text.matchAll(/!\[[^\]]*\]\((?!https?:)([^)\s]+)\)/g)) {
    const target = m[1];
    const abs = target.startsWith("/") ? path.join(SRC, target.slice(1)) : path.resolve(path.dirname(f), target);
    if (!fs.existsSync(abs)) errors.push(`${rel}: missing image -> ${target}`);
  }

  const fm = fmBlock(fs.readFileSync(f, "utf8"));
  if (fm) {
    const fid = /^\s*feature_id:\s*(.+)$/m.exec(fm)?.[1]?.trim();
    if (fid && !fs.existsSync(path.join(repoRoot, "docs", "features", fid, "README.md"))) {
      errors.push(`${rel}: feature_id does not resolve to docs/features/${fid}/README.md`);
    }
    const sp = /source_paths:\n((?:[ \t]*- [^\n]*\n?)+)/.exec(fm)?.[1];
    if (sp !== undefined) {
      for (const line of sp.split("\n")) {
        const p = /^\s*-\s*(.+?)\s*$/.exec(line)?.[1];
        if (!p) continue;
        if (p === "." || p === "/" || p === "") errors.push(`${rel}: source_paths entry too broad: ${p}`);
        else if (!fs.existsSync(path.join(repoRoot, p))) errors.push(`${rel}: source_paths entry missing: ${p}`);
      }
    }
  }
}

if (errors.length) {
  for (const e of errors) console.error(`error: ${e}`);
  console.error(`\ncheck-user-guide-links: ${errors.length} problem(s) across ${files.length} files`);
  process.exit(1);
}
console.log(`check-user-guide-links: ok (${files.length} content files under docs/user-guide)`);
