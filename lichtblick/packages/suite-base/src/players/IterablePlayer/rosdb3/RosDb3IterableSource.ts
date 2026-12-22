// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { MessageDefinition } from "@lichtblick/message-definition";
import { ROS2_TO_DEFINITIONS, Rosbag2, SqliteSqljs } from "@lichtblick/rosbag2-web";
import { stringify } from "@lichtblick/rosmsg";
import { Time, add as addTime } from "@lichtblick/rostime";
import { MessageEvent } from "@lichtblick/suite";
import { PlayerAlert, TopicStats } from "@lichtblick/suite-base/players/types";
import { RosDatatypes } from "@lichtblick/suite-base/types/RosDatatypes";
import { basicDatatypes } from "@lichtblick/suite-base/util/basicDatatypes";

import {
  GetBackfillMessagesArgs,
  ISerializedIterableSource,
  Initialization,
  IteratorResult,
  MessageIteratorArgs,
  TopicWithDecodingInfo,
} from "../IIterableSource";

/*
 * Deprecated: 自定义 ROS2 DB3 消息定义加载已废弃，仅保留为历史文件的非阻塞容错。
 * 后续 proto、消息语义和可视化功能不得以此静态资源为兼容或更新目标。
 */
const CUSTOM_MSG_DEFS_PATH = "/custom-ros2-msgs.json";

function resolveType(dataType: string, parentPkg?: string): string {
  const parts = dataType.split("/");
  // short format: pkg/Type → pkg/msg/Type
  if (parts.length === 2) {
    return `${parts[0]}/msg/${parts[1]}`;
  }
  // bare name: Type → parentPkg/msg/Type
  if (parts.length === 1 && parentPkg) {
    return `${parentPkg}/msg/${parts[0]}`;
  }
  // full format: pkg/msg/Type — already correct
  return dataType;
}

export type RosDb3Source =
  | { type: "local"; files: File[] }
  | { type: "remote"; url: string };

/** RosDb3IterableSource 组件 */
export class RosDb3IterableSource implements ISerializedIterableSource {
  #source: RosDb3Source;
  #bag?: Rosbag2;
  #start: Time = { sec: 0, nsec: 0 };
  #end: Time = { sec: 0, nsec: 0 };
  #textEncoder = new TextEncoder();

  public readonly sourceType = "serialized";

  public constructor(source: RosDb3Source) {
    this.#source = source;
  }

  /*
   * Deprecated: 遗留自定义 DB3 定义的尽力加载路径。失败时必须保持空 Map 降级，
   * 以便标准 ROS2 topic 继续初始化；不要为新消息扩展或维护此路径。
   */
  async #fetchCustomDefinitions(): Promise<Map<string, MessageDefinition>> {
    try {
      const url = `${self.location.origin}${CUSTOM_MSG_DEFS_PATH}`;
      const res = await fetch(url);
      if (!res.ok) {
        return new Map();
      }
      const json = (await res.json()) as Record<string, MessageDefinition>;
      return new Map(Object.entries(json));
    } catch {
      return new Map();
    }
  }

  public async initialize(): Promise<Initialization> {
    const res = await fetch(
      // foxglove-depcheck-used: babel-plugin-transform-import-meta
      new URL("@foxglove/sql.js/dist/sql-wasm.wasm", import.meta.url).toString(),
    );
    const sqlWasm = await (await res.blob()).arrayBuffer();
    await SqliteSqljs.Initialize({ wasmBinary: sqlWasm });

    const alerts: PlayerAlert[] = [];
    let dbs: SqliteSqljs[];
    if (this.#source.type === "remote") {
      const remoteUrl = this.#source.url;
      alerts.push({
        severity: "info",
        message: `Downloading remote db3 file, this may take a while…`,
        tip: `ROS 2 .db3 is a SQLite database and does not support HTTP Range reads, so the entire file (${remoteUrl}) must be downloaded before playback.`,
      });
      let dbRes: Response;
      try {
        dbRes = await fetch(remoteUrl);
      } catch (err) {
        throw new Error(
          `Failed to fetch remote db3: ${String(err)}. ` +
            `If the file is hosted on a different origin, the server must respond with "Access-Control-Allow-Origin" (CORS). ` +
            `Otherwise download the file locally and open it via "Open local file".`,
        );
      }
      if (!dbRes.ok) {
        throw new Error(`Failed to fetch remote db3: ${dbRes.status} ${dbRes.statusText}`);
      }
      const buf = await dbRes.arrayBuffer();
      dbs = [new SqliteSqljs(new Uint8Array(buf))];
    } else {
      dbs = this.#source.files.map((file) => new SqliteSqljs(file));
    }
    const bag = new Rosbag2(dbs);
    await bag.open();
    this.#bag = bag;

    const [start, end] = await this.#bag.timeRange();
    const topicDefs = await this.#bag.readTopics();
    const messageCounts = await this.#bag.messageCounts();
    let hasAnyMessages = false;
    for (const count of messageCounts.values()) {
      if (count > 0) {
        hasAnyMessages = true;
        break;
      }
    }
    if (!hasAnyMessages) {
      throw new Error("Bag contains no messages");
    }

    const customDefs = await this.#fetchCustomDefinitions();
    const allDefinitions = new Map<string, MessageDefinition>([
      ...ROS2_TO_DEFINITIONS,
      ...customDefs,
    ]);

    const topics: TopicWithDecodingInfo[] = [];
    const topicStats = new Map<string, TopicStats>();
    const datatypes: RosDatatypes = new Map([...allDefinitions, ...basicDatatypes]);

    for (const topicDef of topicDefs) {
      const numMessages = messageCounts.get(topicDef.name);

      const topic: TopicWithDecodingInfo = {
        name: topicDef.name,
        schemaName: topicDef.type,
        messageEncoding: topicDef.serializationFormat,
      };

      if (numMessages != undefined) {
        topicStats.set(topicDef.name, { numMessages });
      }

      const resolvedType = resolveType(topicDef.type);
      const parsedMsgdef = allDefinitions.get(resolvedType);
      if (parsedMsgdef == undefined) {
        alerts.push({
          severity: "warn",
          message: `Topic "${topicDef.name}" has unsupported datatype "${topicDef.type}"`,
          tip: "ROS 2 .db3 files do not contain message definitions, so only well-known ROS types and registered custom types are supported.",
        });
      } else {
        const typesToProcess: Array<{ def: MessageDefinition; pkg: string }> = [];
        const typesForMessage: MessageDefinition[] = [];
        const seenTypes = new Set<string>();
        const rootPkg = parsedMsgdef.name?.split("/")[0] ?? "";
        typesToProcess.push({ def: parsedMsgdef, pkg: rootPkg });
        while (typesToProcess.length > 0) {
          const { def: rosType, pkg: currentPkg } = typesToProcess.shift()!;
          typesForMessage.push(rosType);
          for (const { type, isComplex } of rosType.definitions) {
            const fullTypeName = resolveType(type, currentPkg);
            if (isComplex === true && !seenTypes.has(fullTypeName)) {
              const newComplexType = allDefinitions.get(fullTypeName);
              if (!newComplexType) {
                alerts.push({
                  severity: "warn",
                  message: `Subtype ${fullTypeName} of ${rosType.name} not found, topic "${topicDef.name}" may not decode correctly`,
                });
                continue;
              }
              typesToProcess.push({ def: newComplexType, pkg: fullTypeName.split("/")[0]! });
              seenTypes.add(fullTypeName);
            }
          }
        }

        // Resolve bare type names to qualified short-format names to avoid
        // downstream parse() fixupTypes ambiguity (e.g., multiple packages defining "Debug")
        for (const msgDef of typesForMessage) {
          const pkg = msgDef.name?.split("/")[0];
          if (!pkg) {
            continue;
          }
          for (const field of msgDef.definitions) {
            if (field.isComplex === true && !field.type.includes("/")) {
              field.type = `${pkg}/${field.type}`;
            }
          }
        }

        const messageDefinition = stringify(typesForMessage);
        topic.schemaData = this.#textEncoder.encode(messageDefinition);
        topic.schemaEncoding = "ros2msg";
        topics.push(topic);
      }
    }

    this.#start = start;
    this.#end = end;

    return {
      topics: Array.from(topics.values()),
      topicStats,
      start,
      end,
      alerts,
      profile: "ros2",
      datatypes,
      publishersByTopic: new Map(),
    };
  }

  public async *messageIterator(
    opt: MessageIteratorArgs,
  ): AsyncIterableIterator<Readonly<IteratorResult<Uint8Array>>> {
    if (this.#bag == undefined) {
      throw new Error(`Rosbag2DataProvider is not initialized`);
    }

    const topics = opt.topics;
    if (topics.size === 0) {
      return;
    }

    const start = opt.start ?? this.#start;
    const end = opt.end ?? this.#end;

    // 添加 1 nsec to end time because rosbag2 treats time range as non-inclusive
    // of exact end time.
    const inclusiveEndTime = addTime(end, { sec: 0, nsec: 1 });
    const msgIterator = this.#bag.readMessages({
      startTime: start,
      endTime: inclusiveEndTime,
      topics: Array.from(topics.keys()),
      rawMessages: true,
    });
    for await (const msg of msgIterator) {
      yield {
        type: "message-event",
        msgEvent: {
          topic: msg.topic.name,
          receiveTime: msg.timestamp,
          message: msg.data,
          sizeInBytes: msg.data.byteLength,
          schemaName: msg.topic.type,
        },
      };
    }
  }

  public async getBackfillMessages(
    _args: GetBackfillMessagesArgs,
  ): Promise<MessageEvent<Uint8Array>[]> {
    return [];
  }
}
