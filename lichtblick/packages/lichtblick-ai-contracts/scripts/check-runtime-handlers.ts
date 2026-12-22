// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import fs from "fs";
import path from "path";
import * as ts from "typescript";

import { CAPABILITY_ID, CAPABILITY_REGISTRY } from "../src";

const RENDERER_HANDLER_SOURCE = path.resolve(
  __dirname,
  "../../suite-desktop/src/renderer/aiControlCapabilities.ts",
);

function readHandlerIds(sourcePath: string): string[] {
  const source = fs.readFileSync(sourcePath, "utf8");
  const sourceFile = ts.createSourceFile(
    sourcePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  let handlers: ts.ObjectLiteralExpression | undefined;

  function visit(node: ts.Node): void {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "CAPABILITY_HANDLERS" &&
      node.initializer != undefined &&
      ts.isObjectLiteralExpression(node.initializer)
    ) {
      handlers = node.initializer;
      return;
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  if (handlers == undefined) {
    throw new Error(`Could not find CAPABILITY_HANDLERS in ${sourcePath}`);
  }

  const ids: string[] = [];
  for (const property of handlers.properties) {
    if (!ts.isPropertyAssignment(property) || !ts.isComputedPropertyName(property.name)) {
      continue;
    }
    const expression = property.name.expression;
    if (
      !ts.isPropertyAccessExpression(expression) ||
      !ts.isIdentifier(expression.expression) ||
      expression.expression.text !== "CAPABILITY_ID" ||
      !ts.isIdentifier(expression.name)
    ) {
      throw new Error(
        `Unsupported handler key ${expression.getText(sourceFile)} in ${sourcePath}; use [CAPABILITY_ID.X]`,
      );
    }
    const capabilityIdName = expression.name.text;
    if (!Object.prototype.hasOwnProperty.call(CAPABILITY_ID, capabilityIdName)) {
      throw new Error(`Unknown capability id constant CAPABILITY_ID.${expression.name.text}`);
    }
    const id = CAPABILITY_ID[capabilityIdName as keyof typeof CAPABILITY_ID];
    ids.push(id);
  }

  return ids;
}

function sorted(values: Iterable<string>): string[] {
  return [...values].sort();
}

function difference(left: readonly string[], right: readonly string[]): string[] {
  const rightSet = new Set(right);
  return sorted(left.filter((value) => !rightSet.has(value)));
}

function main(): void {
  const registryImplemented = CAPABILITY_REGISTRY.filter(
    (capability) => capability.status === "implemented",
  ).map((capability) => capability.id);
  const handlerIds = readHandlerIds(RENDERER_HANDLER_SOURCE);
  const missingHandlers = difference(registryImplemented, handlerIds);
  const unregisteredHandlers = difference(handlerIds, registryImplemented);

  if (missingHandlers.length > 0 || unregisteredHandlers.length > 0) {
    if (missingHandlers.length > 0) {
      console.error(`Implemented capabilities without runtime handlers: ${missingHandlers.join(", ")}`);
    }
    if (unregisteredHandlers.length > 0) {
      console.error(`Runtime handlers without implemented registry entries: ${unregisteredHandlers.join(", ")}`);
    }
    process.exitCode = 1;
    return;
  }

  // eslint-disable-next-line no-restricted-syntax
  console.log(
    `runtime capability handlers: ${handlerIds.length} implemented capabilities matched registry`,
  );
}

main();
