// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/
//
// This file incorporates work covered by the following copyright and
// permission notice:
//
//   Copyright 2018-2021 Cruise LLC
//
//   This source code is licensed under the Apache License, Version 2.0,
//   found at http://www.apache.org/licenses/LICENSE-2.0
//   You may not use this file except in compliance with the License.

import { Grammar, Parser } from "nearley";

import grammar from "./grammar.ne";
import { MessagePath } from "./types";

const grammarObj = Grammar.fromCompiled(grammar);

/** Wrap topic name in double quotes if it contains special characters */
export function quoteTopicNameIfNeeded(name: string): string {
  // Pattern should match `slashID` in grammar.ne
  if (name.match(/^[a-zA-Z0-9_/-]+$/)) {
    return name;
  }
  return `"${name.replace(/[\\"]/g, (char) => `\\${char}`)}"`;
}

/** Wrap field name in double quotes if it contains special characters */
export function quoteFieldNameIfNeeded(name: string): string {
  // Pattern should match `id` in grammar.ne
  if (name.match(/^[a-zA-Z0-9_-]+$/)) {
    return name;
  }
  return `"${name.replace(/[\\"]/g, (char) => `\\${char}`)}"`;
}

const CacheMessagePath: Record<string, MessagePath> = {};

// 消息路径会在面板配置、自动补全和表达式求值中被高频重复解析，
// 这里做最小缓存，避免同一路径字符串不断重新走语法分析器。
const parseMessagePath = (path: string): MessagePath | undefined => {
  // Cache the parsed message path to avoid re-parsing the same path
  if (CacheMessagePath[path]) {
    return CacheMessagePath[path];
  }

  const parser = new Parser(grammarObj);
  try {
    const feedResults = parser.feed(path).results;
    // nearley 允许产生多个结果，但这里的语法期望收敛到单一有效路径定义。
    CacheMessagePath[path] = feedResults[0];
    return feedResults[0];
  } catch (err: unknown) {
    console.error("Error parsing message path", err);
    return undefined;
  }
};

export { parseMessagePath };
