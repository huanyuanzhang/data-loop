#!/usr/bin/env node
// Convert a protobuf binary FileDescriptorSet to a JSON message index.
// Usage: node scripts/fds-to-json.js <project_root> <fds.bin> <output.json>

const fs = require("fs");
const projectRoot = process.argv[2];
const fdsBin       = process.argv[3];
const outputJson   = process.argv[4];

if (!fdsBin || !outputJson) {
  console.error("Usage: node fds-to-json.js <project_root> <fds.bin> <output.json>");
  process.exit(1);
}

const pb = require(projectRoot + "/node_modules/protobufjs");
const { FileDescriptorSet } = require(projectRoot + "/node_modules/protobufjs/ext/descriptor");

const buf  = fs.readFileSync(fdsBin);
const fds  = FileDescriptorSet.decode(buf);
const root = pb.Root.fromDescriptor(fds);

// Build message → file mapping from FDS file entries
const msgFiles = {};
for (const file of fds.file || []) {
  const pkg = file.package || "";
  for (const mt of file.messageType || []) {
    const fqn = (pkg ? pkg + "." : "") + mt.name;
    if (!msgFiles[fqn]) msgFiles[fqn] = [];
    msgFiles[fqn].push(file.name || "");
  }
  // Also handle nested messages (walk recursively)
  walkNested(file.messageType || [], pkg, file.name || "");
}
function walkNested(messages, pkg, filename) {
  for (const mt of messages) {
    const fqn = (pkg ? pkg + "." : "") + mt.name;
    if (!msgFiles[fqn] || msgFiles[fqn][0] !== filename) {
      if (!msgFiles[fqn]) msgFiles[fqn] = [];
      if (!msgFiles[fqn].includes(filename)) msgFiles[fqn].push(filename);
    }
    if (mt.nestedType) walkNested(mt.nestedType, fqn, filename);
  }
}

const result = {};

function walk(ns, prefix) {
  if (!ns.nestedArray) return;
  for (const nested of ns.nestedArray) {
    const fqn = prefix ? prefix + "." + nested.name : nested.name;
    if (nested instanceof pb.Type) {
      const files = msgFiles[fqn] || [];
      const entry = { file: files[0] || nested.filename || "", fields: {} };
      for (const field of nested.fieldsArray) {
        const fi = { id: field.id, type: field.type };
        if (field.rule && field.rule !== "optional") fi.rule = field.rule;
        if (field.map) { fi.map = true; fi.keyType = field.keyType || null; }
        if (field.resolvedType) fi.resolved = field.resolvedType.fullName;
        entry.fields[field.name] = fi;
      }
      result[fqn] = entry;
    }
    walk(nested, fqn);
  }
}
walk(root, "");

const aliases = {
  "tf_msgs.msg.TFMessage": "tf2_msgs.msg.TFMessage",
};

fs.writeFileSync(outputJson, JSON.stringify({ messages: result, aliases }, null, 2));
console.error(Object.keys(result).length + " messages written");