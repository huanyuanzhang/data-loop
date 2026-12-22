#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const releaseDir = path.join(repoRoot, "docs", "user-guide", "releases");
const indexPath = path.join(releaseDir, "index.md");
const checkOnly = process.argv.includes("--check");

function frontmatter(text, file) {
  if (!text.startsWith("---\n")) throw new Error(`${file}: missing frontmatter`);
  const end = text.indexOf("\n---", 4);
  if (end === -1) throw new Error(`${file}: unclosed frontmatter`);
  const result = {};
  for (const line of text.slice(4, end).split("\n")) {
    const field = /^([a-z_]+):\s*(.*)$/.exec(line);
    if (field) result[field[1]] = field[2].replace(/^['"]|['"]$/g, "");
  }
  return result;
}

function compareVersions(a, b) {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let index = 0; index < 3; index++) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

function loadReleases() {
  return fs
    .readdirSync(releaseDir)
    .filter((name) => /^v\d+\.\d+\.\d+\.md$/.test(name))
    .map((name) => {
      const file = path.join(releaseDir, name);
      const meta = frontmatter(fs.readFileSync(file, "utf8"), file);
      for (const field of ["version", "released_at", "summary", "commit"]) {
        if (!meta[field]) throw new Error(`${file}: missing frontmatter field '${field}'`);
      }
      if (name !== `v${meta.version}.md`) {
        throw new Error(`${file}: filename and version '${meta.version}' do not match`);
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(meta.released_at)) {
        throw new Error(`${file}: released_at must use YYYY-MM-DD`);
      }
      return { name, ...meta };
    })
    .sort((a, b) => compareVersions(b.version, a.version));
}

function renderIndex(releases) {
  const list = releases
    .map(
      (release, index) =>
        `### ${index === 0 ? "最新版本 · " : ""}[v${release.version}](./v${release.version})\n\n` +
        `${release.released_at} · ${release.summary}`,
    )
    .join("\n\n");

  return `---
title: 版本发布
order: -999999999
feature_id: release-notes
source_paths:
  - docs/user-guide/releases/
  - scripts/release-notes.mjs
  - docs-site/rspress.config.ts
---

# 版本发布

## 功能是什么

这里记录 Lichtblick 每个已发布版本新增、优化和修复的内容。版本列表按语义版本倒序排列，最新版本始终显示在最前面。

## 入口与按钮位置

在帮助中心顶部点击“版本发布”，或从帮助中心首页点击“版本发布”卡片。

## 版本列表

${list || "暂无版本记录。"}

## 为什么看不到某个版本

- 只有已经补充独立版本记录的版本才会出现在列表中。
- 版本文件必须命名为 \`v<major>.<minor>.<patch>.md\`，并填写版本号、发布日期、摘要和对应 commit。
- 如果版本文件已经新增但列表没有更新，请执行 \`yarn release:notes\`。

## 技术备注

每个版本对应 \`docs/user-guide/releases/vX.Y.Z.md\`。列表由 \`scripts/release-notes.mjs\` 读取这些页面的 frontmatter 后生成，不依赖文件名顺序或代码托管平台 API。
`;
}

const releases = loadReleases();
const expected = renderIndex(releases);
if (checkOnly) {
  const actual = fs.existsSync(indexPath) ? fs.readFileSync(indexPath, "utf8") : "";
  if (actual !== expected) throw new Error(`Generated release index is stale: ${indexPath}`);
  console.log(
    `release-notes: ok (${releases.length} version(s), newest v${releases[0]?.version ?? "n/a"})`,
  );
} else {
  fs.writeFileSync(indexPath, expected);
  console.log(`release-notes: updated ${path.relative(repoRoot, indexPath)}`);
}
