#!/usr/bin/env node

// @deprecated 自定义 ROS2 DB3 消息定义支持已废弃。本脚本与其产物仅为历史 DB3
// 文件保留；后续 proto、消息语义或可视化功能不得要求更新 custom-ros2-msgs.json。
// 历史用法: node scripts/generate-ros2-msgs-json.js [output-path]
//
// 输出格式: { "pkg/msg/TypeName": MessageDefinition, ... }

const fs = require("fs");
const path = require("path");
const { parse } = require("@lichtblick/rosmsg");

const MSG_DIR = path.resolve(__dirname, "..", "proto", "msg");
const DEFAULT_OUTPUT = path.resolve(
  __dirname,
  "..",
  "packages",
  "suite-web",
  "public",
  "custom-ros2-msgs.json",
);

function findMsgFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...findMsgFiles(fullPath));
    } else if (entry.name.endsWith(".msg")) {
      results.push(fullPath);
    }
  }
  return results;
}

function msgFilePathToTypeName(filePath) {
  // proto/msg/<pkg>/share/<pkg>/msg/<Name>.msg → pkg/Type (short format for name)
  const rel = path.relative(MSG_DIR, filePath);
  const parts = rel.split(path.sep);
  const pkg = parts[0];
  const name = parts[parts.length - 1].replace(/\.msg$/, "");
  return `${pkg}/${name}`;
}

function typeNameToFullKey(shortName) {
  // pkg/Type → pkg/msg/Type (full format for lookup key)
  const parts = shortName.split("/");
  return `${parts[0]}/msg/${parts[1]}`;
}

function main() {
  const outputPath = process.argv[2] ?? DEFAULT_OUTPUT;

  if (!fs.existsSync(MSG_DIR)) {
    console.error(`msg directory not found: ${MSG_DIR}`);
    process.exit(1);
  }

  const msgFiles = findMsgFiles(MSG_DIR);
  console.log(`Found ${msgFiles.length} .msg files in ${MSG_DIR}`);

  const definitions = {};
  let errors = 0;

  for (const file of msgFiles) {
    const shortName = msgFilePathToTypeName(file);
    const fullKey = typeNameToFullKey(shortName);
    try {
      const content = fs.readFileSync(file, "utf-8");
      const parsed = parse(content, { ros2: true, skipTypeFixup: true });
      const rootDef = parsed[0];
      rootDef.name = shortName;
      definitions[fullKey] = rootDef;
    } catch (err) {
      console.error(`Error parsing ${fullKey} (${file}): ${err.message}`);
      errors++;
    }
  }

  const output = JSON.stringify(definitions, (_key, value) =>
    typeof value === "bigint" ? Number(value) : value,
  2);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, output);

  const sizeKB = (Buffer.byteLength(output) / 1024).toFixed(1);
  console.log(
    `Generated ${Object.keys(definitions).length} definitions → ${outputPath} (${sizeKB} KB)`,
  );
  if (errors > 0) {
    console.warn(`${errors} files failed to parse`);
  }
}

main();
