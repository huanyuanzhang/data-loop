// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件实现 parseProtobufSchema 相关能力，是当前目录中的具体模块实现。

import protobufjs from "protobufjs";
import { FileDescriptorSet } from "protobufjs/ext/descriptor";

import { protobufDefinitionsToDatatypes, stripLeadingDot } from "./protobufDefinitionsToDatatypes";
import { MessageDefinitionMap } from "./types";

type EnumStringFieldsByType = ReadonlyMap<string, ReadonlySet<string>>;

const PLANNING_ENUM_STRING_FIELDS: EnumStringFieldsByType = new Map([
  [
    "planning_msgs.msg.Planning",
    new Set([
      "trajectory_type",
      "pattern_type",
      "platooning_mode",
      "scenario_type",
      "stage_type",
      "ipts_function_mode",
    ]),
  ],
  ["planning_msgs.msg.LaneBorrowStatus", new Set(["side_pass_direction"])],
  ["planning_msgs.msg.LaneChangeStatus", new Set(["status"])],
  ["planning_msgs.msg.ActionSequence", new Set(["main_lon_action", "main_lat_action"])],
  ["planning_msgs.msg.DcpAction", new Set(["lon_action", "lat_action"])],
]);

const SAFETY_ENUM_STRING_FIELDS: EnumStringFieldsByType = new Map([
  ["safety_msgs.msg.SafetyOutput", new Set(["risk_type", "risk_level", "error_code"])],
]);

const PNC_ENUM_STRING_FIELDS_BY_SCHEMA: ReadonlyMap<string, EnumStringFieldsByType> = new Map([
  ["planning_msgs.msg.Planning", PLANNING_ENUM_STRING_FIELDS],
  ["safety_msgs.msg.SafetyOutput", SAFETY_ENUM_STRING_FIELDS],
]);

/**
 * Parse a Protobuf binary schema (FileDescriptorSet) and produce datatypes and a deserializer
 * function.
 */
export function parseProtobufSchema(
  schemaName: string,
  schemaData: Uint8Array,
): {
  datatypes: MessageDefinitionMap;
  deserialize: (buffer: ArrayBufferView) => unknown;
} {
  const descriptorSet = FileDescriptorSet.decode(schemaData);

  // Deduplicate files in the descriptor set: some MCAP writers may include the same
  // transitive dependency proto file more than once in the FileDescriptorSet, which
  // causes protobufjs to throw "duplicate name" errors.
  const seenFiles = new Set<string>();
  // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call
  const files = (descriptorSet as unknown as Record<string, unknown>).file as
    | Array<{ package?: string; name?: string }>
    | undefined;
  if (files) {
    for (let i = files.length - 1; i >= 0; i--) {
      const file = files[i]!;
      const key = `${file.package ?? ""}.${file.name ?? ""}`;
      if (seenFiles.has(key)) {
        files.splice(i, 1);
      } else {
        seenFiles.add(key);
      }
    }
  }

  const root = protobufjs.Root.fromDescriptor(descriptorSet);
  root.resolveAll();
  const rootType = root.lookupType(schemaName);

  // Modify the definition of google.protobuf.Timestamp and Duration so they are interpreted as
  // {sec: number, nsec: number}, compatible with the rest of Studio. The standard Protobuf types
  // use different names (`seconds` and `nanos`), and `seconds` is an `int64`, which would be
  // deserialized as a bigint by default.
  //
  // protobufDefinitionsToDatatypes also has matching logic to rename the fields.
  const fixTimeType = (
    type: protobufjs.ReflectionObject | null /* eslint-disable-line no-restricted-syntax */,
  ) => {
    if (!type || !(type instanceof protobufjs.Type)) {
      return;
    }
    type.setup(); // ensure the original optimized toObject has been created
    const prevToObject = type.toObject; // eslint-disable-line @typescript-eslint/unbound-method
    const newToObject: typeof prevToObject = (message, options) => {
      const result = prevToObject.call(type, message, options);
      const { seconds, nanos } = result as { seconds: bigint; nanos: number };
      if (typeof seconds !== "bigint" || typeof nanos !== "number") {
        return result;
      }
      if (seconds > BigInt(Number.MAX_SAFE_INTEGER)) {
        throw new Error(
          `Timestamps with seconds greater than 2^53-1 are not supported (found seconds=${seconds}, nanos=${nanos})`,
        );
      }
      return { sec: Number(seconds), nsec: nanos };
    };
    type.toObject = newToObject;
  };

  fixTimeType(root.lookup(".google.protobuf.Timestamp"));
  fixTimeType(root.lookup(".google.protobuf.Duration"));

  const TEXT_DECODER = new TextDecoder();
  const FRAME_ID_FIELD_NAMES = new Set([
    "frame_id",
    "frameId",
    "child_frame_id",
    "childFrameId",
    "parent_frame_id",
    "parentFrameId",
    "common_frame_id",
    "commonFrameId",
  ]);
  const reachableTypes = new Set<protobufjs.Type>();
  const collectReachableTypes = (type: protobufjs.Type): void => {
    if (reachableTypes.has(type)) {
      return;
    }
    reachableTypes.add(type);
    for (const field of type.fieldsArray) {
      if (field.resolvedType instanceof protobufjs.Type) {
        collectReachableTypes(field.resolvedType);
      }
    }
  };
  collectReachableTypes(rootType);

  // New PNC schemas changed selected uint32 fields to enums while retaining the same schema names.
  // Convert only those configured enum fields to their symbolic names. Old descriptors still expose
  // the fields as uint32, so their decoded values remain numeric and existing recordings keep their
  // legacy value mapping. Avoid protobufjs' global `enums: String` option here because it would also
  // convert unrelated nested enums and break existing numeric consumers.
  const pncEnumStringFields = PNC_ENUM_STRING_FIELDS_BY_SCHEMA.get(stripLeadingDot(schemaName));
  const typesNeedingPncEnumNormalization = new Set<protobufjs.Type>();
  if (pncEnumStringFields) {
    for (const type of reachableTypes) {
      const configuredFields = pncEnumStringFields.get(stripLeadingDot(type.fullName));
      if (
        configuredFields &&
        type.fieldsArray.some(
          (field) =>
            configuredFields.has(field.name) && field.resolvedType instanceof protobufjs.Enum,
        )
      ) {
        typesNeedingPncEnumNormalization.add(type);
      }
    }

    let addedParentType = true;
    while (addedParentType) {
      addedParentType = false;
      for (const type of reachableTypes) {
        if (
          !typesNeedingPncEnumNormalization.has(type) &&
          type.fieldsArray.some(
            (field) =>
              field.resolvedType instanceof protobufjs.Type &&
              typesNeedingPncEnumNormalization.has(field.resolvedType),
          )
        ) {
          typesNeedingPncEnumNormalization.add(type);
          addedParentType = true;
        }
      }
    }
  }

  function normalizePncEnumsInPlace(obj: unknown, type: protobufjs.Type): void {
    if (obj == undefined || typeof obj !== "object" || !pncEnumStringFields) {
      return;
    }
    const record = obj as Record<string, unknown>;
    const configuredFields = pncEnumStringFields.get(stripLeadingDot(type.fullName));
    for (const field of type.fieldsArray) {
      const value = record[field.name];
      if (
        configuredFields?.has(field.name) === true &&
        field.resolvedType instanceof protobufjs.Enum
      ) {
        const enumType = field.resolvedType;
        const enumName = (item: unknown): unknown =>
          typeof item === "number" ? (enumType.valuesById[item] ?? item) : item;
        record[field.name] =
          field.repeated && Array.isArray(value) ? value.map(enumName) : enumName(value);
        continue;
      }

      const childType = field.resolvedType;
      if (
        !(childType instanceof protobufjs.Type) ||
        !typesNeedingPncEnumNormalization.has(childType) ||
        value == undefined
      ) {
        continue;
      }
      if (field.map && typeof value === "object" && !Array.isArray(value)) {
        for (const child of Object.values(value as Record<string, unknown>)) {
          normalizePncEnumsInPlace(child, childType);
        }
      } else if (field.repeated && Array.isArray(value)) {
        for (const child of value) {
          normalizePncEnumsInPlace(child, childType);
        }
      } else {
        normalizePncEnumsInPlace(value, childType);
      }
    }
  }

  // Mark only message types that contain, or can lead to, a bytes frame-id field. This lets the
  // decoder skip large unrelated arrays such as points, colors, and predictions.
  const typesNeedingByteFrameIdNormalization = new Set<protobufjs.Type>();
  for (const type of reachableTypes) {
    if (
      type.fieldsArray.some(
        (field) => field.type === "bytes" && FRAME_ID_FIELD_NAMES.has(field.name),
      )
    ) {
      typesNeedingByteFrameIdNormalization.add(type);
    }
  }
  let addedType = true;
  while (addedType) {
    addedType = false;
    for (const type of reachableTypes) {
      if (
        !typesNeedingByteFrameIdNormalization.has(type) &&
        type.fieldsArray.some(
          (field) =>
            field.resolvedType instanceof protobufjs.Type &&
            typesNeedingByteFrameIdNormalization.has(field.resolvedType),
        )
      ) {
        typesNeedingByteFrameIdNormalization.add(type);
        addedType = true;
      }
    }
  }

  // Fields that are semantically strings but may be declared as TYPE_BYTES in
  // some MCAP FileDescriptorSets. protobufjs decodes those as Uint8Array.
  function normalizeBytesInPlace(obj: unknown, type: protobufjs.Type): void {
    if (obj == undefined || typeof obj !== "object") {
      return;
    }
    const record = obj as Record<string, unknown>;
    for (const field of type.fieldsArray) {
      const value = record[field.name];
      if (field.type === "bytes" && FRAME_ID_FIELD_NAMES.has(field.name)) {
        if (value instanceof Uint8Array) {
          record[field.name] = TEXT_DECODER.decode(value);
        }
        continue;
      }

      const childType = field.resolvedType;
      if (
        !(childType instanceof protobufjs.Type) ||
        !typesNeedingByteFrameIdNormalization.has(childType) ||
        value == undefined
      ) {
        continue;
      }
      if (field.map && typeof value === "object" && !Array.isArray(value)) {
        for (const child of Object.values(value as Record<string, unknown>)) {
          normalizeBytesInPlace(child, childType);
        }
      } else if (field.repeated && Array.isArray(value)) {
        for (const child of value) {
          normalizeBytesInPlace(child, childType);
        }
      } else {
        normalizeBytesInPlace(value, childType);
      }
    }
  }

  const deserialize = (data: ArrayBufferView) => {
    const obj = rootType.toObject(
      rootType.decode(new Uint8Array(data.buffer, data.byteOffset, data.byteLength)),
      { defaults: true },
    );
    if (typesNeedingPncEnumNormalization.has(rootType)) {
      normalizePncEnumsInPlace(obj, rootType);
    }
    // Most schemas correctly declare frame IDs as strings. Avoid walking every nested point,
    // color, and primitive in those messages just to discover that no compatible bytes field
    // exists; retain the recursive compatibility pass only for affected descriptors.
    if (typesNeedingByteFrameIdNormalization.has(rootType)) {
      normalizeBytesInPlace(obj, rootType);
    }
    return obj;
  };

  const datatypes: MessageDefinitionMap = new Map();
  protobufDefinitionsToDatatypes(datatypes, rootType);

  // Keep the published datatype contract aligned with the PNC decoder output. Old uint32 fields
  // stay numeric; only fields that are enums in this descriptor become strings.
  if (pncEnumStringFields) {
    for (const type of reachableTypes) {
      const configuredFields = pncEnumStringFields.get(stripLeadingDot(type.fullName));
      const datatype = datatypes.get(stripLeadingDot(type.fullName));
      if (!configuredFields || !datatype) {
        continue;
      }
      const enumFieldNames = new Set(
        type.fieldsArray
          .filter(
            (field) =>
              configuredFields.has(field.name) && field.resolvedType instanceof protobufjs.Enum,
          )
          .map((field) => field.name),
      );
      for (const definition of datatype.definitions) {
        if (definition.isConstant !== true && enumFieldNames.has(definition.name)) {
          definition.type = "string";
        }
      }
    }
  }

  if (!datatypes.has(schemaName)) {
    throw new Error(
      `Protobuf schema does not contain an entry for '${schemaName}'. The schema name should be fully-qualified, e.g. '${stripLeadingDot(
        rootType.fullName,
      )}'.`,
    );
  }

  return { deserialize, datatypes };
}
