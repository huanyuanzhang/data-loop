// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/
import protobufjs from "protobufjs";
import descriptor from "protobufjs/ext/descriptor";

declare module "protobufjs" {
  interface ReflectionObject {
    toDescriptor(
      protoVersion: string,
    ): protobufjs.Message<descriptor.IFileDescriptorSet> & descriptor.IFileDescriptorSet;
  }
  declare namespace ReflectionObject {
    // 中文说明：`fromDescriptor` 由副作用模块注入，这里补声明是为了让调用方能安全类型检查。
    // This method is added as a side effect of importing protobufjs/ext/descriptor
    export const fromDescriptor: (desc: protobufjs.Message) => protobufjs.Root;
  }
}
