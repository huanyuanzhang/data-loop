// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import type { JsonSchema } from "./jsonSchema";

/**
 * Minimal draft-07 subset validator used to enforce capability input schemas at
 * runtime. It intentionally ignores `$ref` and vendor extensions: it covers the
 * constraints the registry actually declares (type, required, enum, numeric and
 * string bounds, array items, nested properties, additionalProperties).
 */
export function validateJsonSchema(schema: JsonSchema, value: unknown, path = ""): string[] {
  const problems: string[] = [];
  const location = path.length > 0 ? path : "(root)";

  if (schema.enum != undefined) {
    if (!schema.enum.some((allowed) => allowed === value)) {
      problems.push(`${location}: value ${JSON.stringify(value)} is not one of the allowed values`);
    }
  }

  if (schema.type != undefined) {
    const expected = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!expected.some((type) => matchesType(type, value))) {
      problems.push(`${location}: expected type ${expected.join("|")}`);
      return problems;
    }
  }

  if (typeof value === "number") {
    if (schema.minimum != undefined && value < schema.minimum) {
      problems.push(`${location}: value ${value} is below minimum ${schema.minimum}`);
    }
    if (schema.maximum != undefined && value > schema.maximum) {
      problems.push(`${location}: value ${value} is above maximum ${schema.maximum}`);
    }
  }

  if (typeof value === "string") {
    if (schema.minLength != undefined && value.length < schema.minLength) {
      problems.push(`${location}: string is shorter than minLength ${schema.minLength}`);
    }
    if (schema.maxLength != undefined && value.length > schema.maxLength) {
      problems.push(`${location}: string is longer than maxLength ${schema.maxLength}`);
    }
  }

  if (Array.isArray(value)) {
    if (schema.items != undefined && !Array.isArray(schema.items)) {
      value.forEach((item, index) => {
        problems.push(...validateJsonSchema(schema.items as JsonSchema, item, `${location}[${index}]`));
      });
    }
  }

  if (value != undefined && typeof value === "object" && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    for (const required of schema.required ?? []) {
      if (record[required] == undefined) {
        problems.push(`${location}: missing required property '${required}'`);
      }
    }
    const properties = schema.properties ?? {};
    for (const [key, nested] of Object.entries(record)) {
      const propertySchema = properties[key];
      if (propertySchema != undefined) {
        problems.push(...validateJsonSchema(propertySchema, nested, `${location}.${key}`));
        continue;
      }
      if (schema.additionalProperties === false) {
        problems.push(`${location}: unexpected property '${key}'`);
      } else if (
        schema.additionalProperties != undefined &&
        typeof schema.additionalProperties === "object"
      ) {
        problems.push(
          ...validateJsonSchema(schema.additionalProperties, nested, `${location}.${key}`),
        );
      }
    }
  }

  return problems;
}

function matchesType(type: string, value: unknown): boolean {
  switch (type) {
    case "object":
      return value != undefined && typeof value === "object" && !Array.isArray(value);
    case "array":
      return Array.isArray(value);
    case "string":
      return typeof value === "string";
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    case "boolean":
      return typeof value === "boolean";
    case "null":
      // eslint-disable-next-line @lichtblick/strict-equality, no-restricted-syntax
      return value === null;
    default:
      return true;
  }
}