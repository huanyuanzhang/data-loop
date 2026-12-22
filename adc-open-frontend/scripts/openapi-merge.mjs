#!/usr/bin/env node
// 重录 ADC 开放平台契约：后端已拆成两个 springdoc 源，合并写入 config/open-api.json。
// 管理端：adc-gw 网关聚合文档，只取 /admin-api/open/** 及可达 schema；
// 门户端：外网域文档，取 /web/**、/open/** 全部。
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ADMIN_URL =
  'https://adc-gw-test.deepway-inc.com/admin-api/open/v3/api-docs';
const PORTAL_URL =
  'https://adc-open-portal-test.deepway.com/v3/api-docs';
const OUT_FILE = join(import.meta.dirname, '../config/open-api.json');

const getJson = (url) =>
  JSON.parse(execFileSync('curl', ['-sk', '--fail', url]).toString());

const collectRefs = (node, refs) => {
  if (Array.isArray(node)) {
    for (const item of node) collectRefs(item, refs);
  } else if (node && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      if (
        key === '$ref' &&
        typeof value === 'string' &&
        value.startsWith('#/components/schemas/')
      ) {
        refs.add(value.slice('#/components/schemas/'.length));
      } else {
        collectRefs(value, refs);
      }
    }
  }
};

const schemaClosure = (schemas, roots) => {
  const picked = {};
  const queue = [...roots];
  while (queue.length > 0) {
    const name = queue.shift();
    if (picked[name] || !(name in schemas)) continue;
    picked[name] = schemas[name];
    const refs = new Set();
    collectRefs(schemas[name], refs);
    queue.push(...refs);
  }
  return picked;
};

const filterPaths = (doc, keep) => {
  const paths = {};
  for (const [path, ops] of Object.entries(doc.paths)) {
    if (keep(path)) paths[path] = ops;
  }
  const refs = new Set();
  collectRefs(paths, refs);
  return { paths, schemas: schemaClosure(doc.components?.schemas ?? {}, refs) };
};

const admin = filterPaths(getJson(ADMIN_URL), (p) =>
  p.startsWith('/admin-api/open'),
);
const portal = filterPaths(getJson(PORTAL_URL), (p) => p !== '/');

const schemas = { ...portal.schemas };
for (const [name, schema] of Object.entries(admin.schemas)) {
  if (
    name in schemas &&
    JSON.stringify(schemas[name]) !== JSON.stringify(schema)
  ) {
    console.warn(`[openapi-merge] schema 冲突，保留门户版：${name}`);
    continue;
  }
  schemas[name] = schema;
}

const merged = {
  openapi: portal.openapi ?? admin.openapi,
  info: {
    title: 'ADC 开放平台契约（合并导出）',
    version: portal.info?.version ?? 'v0',
    description: `合并 ${ADMIN_URL} 的 /admin-api/open/** 与 ${PORTAL_URL} 的 /web、/open/**`,
  },
  servers: [...new Set([...(portal.servers ?? []), ...(admin.servers ?? [])])],
  paths: { ...admin.paths, ...portal.paths },
  components: { schemas },
};

writeFileSync(OUT_FILE, `${JSON.stringify(merged, null, 2)}\n`);
console.log(
  `[openapi-merge] paths=${Object.keys(merged.paths).length} schemas=${Object.keys(schemas).length} -> ${OUT_FILE}`,
);
