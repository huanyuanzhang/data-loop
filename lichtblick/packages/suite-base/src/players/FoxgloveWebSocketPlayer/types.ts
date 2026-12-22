// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { Channel, ClientChannel, Service } from "@lichtblick/ws-protocol";

import { ParsedChannel } from "@lichtblick/mcap-support";
import { MessageDefinition } from "@lichtblick/message-definition";
import { MessageWriter as Ros1MessageWriter } from "@lichtblick/rosmsg-serialization";
import { MessageWriter as Ros2MessageWriter } from "@lichtblick/rosmsg2-serialization";

/** ResolvedChannel 类型 */
export type ResolvedChannel = {
  channel: Channel;
  parsedChannel: ParsedChannel;
};
/** Publication 类型 */
export type Publication = ClientChannel & { messageWriter?: Ros1MessageWriter | Ros2MessageWriter };
/** ResolvedService 类型 */
export type ResolvedService = {
  service: Service;
  parsedResponse: ParsedChannel;
  requestMessageWriter: MessageWriter;
};
/** MessageDefinitionMap 类型 */
export type MessageDefinitionMap = Map<string, MessageDefinition>;
/** FromWorkerMessage 类型 */
export type FromWorkerMessage =
  | { type: "open"; protocol: string }
  | { type: "close"; data: unknown }
  | { type: "error"; error: unknown }
  | { type: "message"; data: unknown };

/** ToWorkerMessage 类型 */
export type ToWorkerMessage =
  | { type: "open"; data: { wsUrl: string; protocols?: string[] | string } }
  | { type: "close"; data: undefined }
  | { type: "data"; data: string | ArrayBuffer | ArrayBufferView };

/** MessageWriter 类型 */
export interface MessageWriter {
  writeMessage(message: unknown): Uint8Array;
}
