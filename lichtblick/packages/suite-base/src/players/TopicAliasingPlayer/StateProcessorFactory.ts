// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import * as _ from "lodash-es";

import { TopicAliasFunction, Immutable as Im } from "@lichtblick/suite";
import { GlobalVariables } from "@lichtblick/suite-base/hooks/useGlobalVariables";
import { PlayerAlert, Topic } from "@lichtblick/suite-base/players/types";

import { AliasingStateProcessor, TopicAliasMap } from "./AliasingStateProcessor";
import { IStateProcessor } from "./IStateProcessor";
import { NoopStateProcessor } from "./NoopStateProcessor";

/** TopicAliasFunctions 类型 */
export type TopicAliasFunctions = Array<{ extensionId: string; aliasFunction: TopicAliasFunction }>;

/** StateFactoryInput 类型 */
export type StateFactoryInput = {
  aliasFunctions: TopicAliasFunctions;
  topics: undefined | Topic[];
  variables: GlobalVariables;
};

/**
 * StateProcessorFactory builds instances of IStateProcessor from sets of inputs.
 *
 * Its purpose is to manage idempotency and memoization of input and output to only build new
 * processor when set of alias function outputs results in semantically different output.
 */
export class StateProcessorFactory {
  #aliases: TopicAliasMap = new Map();
  #stateProcessor: IStateProcessor = new NoopStateProcessor();

  /**
   * 构建 state processor instance from inputs.
   *
   * 返回StateProcessor instance from inputs and alias functions. This builder keeps
   * track of inputs and alias function outputs and will only create new state processor if the
   * output values change. If output values are unchanged, existing state processor
   * instance is returned.
   */
  public buildStateProcessor(input: Im<StateFactoryInput>): IStateProcessor {
    const mappings = input.aliasFunctions.map((mapper) => ({
      extensionId: mapper.extensionId,
      aliases: mapper.aliasFunction({
        topics: input.topics ?? [],
        globalVariables: input.variables,
      }),
    }));

    const anyMappings = mappings.some((map) => [...map.aliases].length > 0);
    if (!anyMappings) {
      this.#aliases = new Map();

      // We are already using no-op state processor so we can keep same reference Technically
      // with no-op processor its ok if reference changes since its no-op but this check
      // keeps semnatics more consistent.
      if (this.#stateProcessor instanceof NoopStateProcessor) {
        return this.#stateProcessor;
      }
      return (this.#stateProcessor = new NoopStateProcessor());
    }

    const { aliasMap, alerts } = mergeAliases(mappings, input);

    // When output of aliasing is same list of topics, then we can keep our existing state
    // processor. This keep state processor instance unchanged and preserves memoizations.
    if (_.isEqual(aliasMap, this.#aliases)) {
      return this.#stateProcessor;
    }

    this.#aliases = aliasMap;
    return (this.#stateProcessor = new AliasingStateProcessor(aliasMap, alerts));
  }
}

// Merges multiple aliases into single unified alias map. 注意： single topic name
// can alias to more than one renamed topic if multiple extensions provide alias for it.
// 也 returns any alerts caused by disallowed aliases.
function mergeAliases(
  maps: Im<{ extensionId: string; aliases: ReturnType<TopicAliasFunction> }[]>,
  inputs: Im<StateFactoryInput>,
): {
  aliasMap: TopicAliasMap;
  alerts: undefined | PlayerAlert[];
} {
  const inverseMapping = new Map<string, string>();
  const alerts: PlayerAlert[] = [];
  const merged: TopicAliasMap = new Map();
  const topics = inputs.topics ?? [];
  for (const { extensionId, aliases } of maps) {
    for (const { name, sourceTopicName } of aliases) {
      const existingMapping = inverseMapping.get(name);
      if (topics.some((topic) => topic.name === name)) {
        alerts.push({
          severity: "error",
          message: `Disallowed topic alias`,
          tip: `Extension ${extensionId} aliased topic ${name} is already present in the data source.`,
        });
      } else if (existingMapping != undefined && existingMapping !== sourceTopicName) {
        alerts.push({
          severity: "error",
          message: `Disallowed topic alias`,
          tip: `Extension ${extensionId} requested duplicate alias from topic ${sourceTopicName} to topic ${name}.`,
        });
      } else {
        inverseMapping.set(name, sourceTopicName);
        const mergedValues = _.uniq(merged.get(sourceTopicName) ?? []).concat(name);
        merged.set(sourceTopicName, mergedValues);
      }
    }
  }
  return { aliasMap: merged, alerts: alerts.length > 0 ? alerts : undefined };
}
