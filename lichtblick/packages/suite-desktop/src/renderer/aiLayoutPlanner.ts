// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import type {
  LayoutDiffEntry,
  LayoutDiffResult,
  LayoutPanelPlan,
  LayoutPlan,
  LayoutValidationResult,
} from "@lichtblick/ai-contracts";

export const MAX_LAYOUT_PANELS = 24;
const MAX_PANEL_CONFIG_BYTES = 200_000;

export type PlannerPanelInput = {
  type?: string;
  topic?: string;
  config?: Record<string, unknown>;
};

export type CurrentLayoutPanel = {
  id: string;
  type: string;
  topic?: string;
  config?: Record<string, unknown>;
};

export type PlannerContext = {
  availablePanelTypes: readonly string[];
  topicNames: readonly string[];
  resolvePanelType: (
    input: PlannerPanelInput,
  ) => { type: string; rationale: string } | undefined;
  defaultConfig: (type: string, topic: string) => Record<string, unknown>;
  createPanelId: (type: string) => string;
  currentPanels: readonly CurrentLayoutPanel[];
  sourceRevision: string;
  layoutRevision: string;
};

function configKeys(config: Record<string, unknown> | undefined): string[] {
  return Object.keys(config ?? {});
}

function stableValue(value: unknown, seen: WeakSet<object>): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => stableValue(item, seen));
  }
  if (value != undefined && typeof value === "object") {
    if (seen.has(value)) {
      return "[cyclic]";
    }
    seen.add(value);
    const record = value as Record<string, unknown>;
    const output: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      output[key] = stableValue(record[key], seen);
    }
    seen.delete(value);
    return output;
  }
  return value;
}

function stableStringify(value: unknown): string {
  // Sort keys at every nesting level; a JSON.stringify replacer array would
  // silently drop nested keys that are not in the top-level key list.
  return JSON.stringify(stableValue(value, new WeakSet<object>())) ?? "";
}

function fnv1a32(text: string, seed: number): number {
  let hash = seed >>> 0;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/**
 * Synchronous 64-bit-ish content hash (two 32-bit rounds) over a key-sorted
 * canonical JSON form. Used for layout revisions so any nested change is
 * detected, unlike a length-based comparison.
 */
export function stableHash(value: unknown): string {
  const text = stableStringify(value);
  const low = fnv1a32(text, 0x811c9dc5);
  const high = fnv1a32(text, 0x9e3779b9);
  return `${high.toString(16).padStart(8, "0")}${low.toString(16).padStart(8, "0")}`;
}

function stableConfig(config: Record<string, unknown> | undefined): string {
  return stableStringify(config ?? {});
}

export function buildLayoutPlan(
  input: { name?: string; direction?: "row" | "column"; panels: readonly PlannerPanelInput[] },
  context: PlannerContext,
): LayoutPlan {
  const warnings: string[] = [];
  const panels: LayoutPanelPlan[] = input.panels.map((panelInput) => {
    const resolved = context.resolvePanelType(panelInput);
    const type = resolved?.type ?? "RawMessages";
    const rationale = resolved?.rationale ?? "fallback: RawMessages (no type or schema hint)";
    const topic = panelInput.topic ?? "";
    if (topic.length > 0 && !context.topicNames.includes(topic)) {
      warnings.push(`TOPIC_NOT_FOUND: ${topic}`);
    }
    if (!context.availablePanelTypes.includes(type)) {
      warnings.push(`UNKNOWN_PANEL_TYPE: ${type}`);
    }
    const baseConfig = topic.length > 0 ? context.defaultConfig(type, topic) : {};
    return {
      id: context.createPanelId(type),
      type,
      ...(topic.length > 0 ? { topic } : {}),
      config: { ...baseConfig, ...(panelInput.config ?? {}) },
      rationale,
    };
  });

  return {
    name: input.name && input.name.length > 0 ? input.name : "AI Plan",
    direction: input.direction ?? "column",
    sourceRevision: context.sourceRevision,
    baseLayoutRevision: context.layoutRevision,
    panels,
    warnings,
  };
}

export function validateLayoutPlan(
  plan: LayoutPlan,
  context: PlannerContext,
): LayoutValidationResult {
  const problems: LayoutValidationResult["problems"] = [];
  let oversized = false;

  if (plan.panels.length === 0) {
    problems.push({ code: "EMPTY_PLAN", message: "Layout plan contains no panels" });
  }
  if (plan.panels.length > MAX_LAYOUT_PANELS) {
    oversized = true;
    problems.push({
      code: "TOO_MANY_PANELS",
      message: `Layout plan has ${plan.panels.length} panels (max ${MAX_LAYOUT_PANELS})`,
    });
  }

  const seenIds = new Set<string>();
  for (const panel of plan.panels) {
    if (seenIds.has(panel.id)) {
      problems.push({
        code: "DUPLICATE_PANEL_ID",
        message: `Duplicate panel id: ${panel.id}`,
        panelId: panel.id,
      });
    }
    seenIds.add(panel.id);
    if (!context.availablePanelTypes.includes(panel.type)) {
      problems.push({
        code: "INVALID_PANEL_TYPE",
        message: `Unknown panel type: ${panel.type}`,
        panelId: panel.id,
      });
    }
    if (panel.topic != undefined && panel.topic.length > 0 && !context.topicNames.includes(panel.topic)) {
      problems.push({
        code: "TOPIC_NOT_FOUND",
        message: `Topic ${panel.topic} is not available on the active data source`,
        panelId: panel.id,
      });
    }
    const configBytes = JSON.stringify(panel.config)?.length ?? 0;
    if (configBytes > MAX_PANEL_CONFIG_BYTES) {
      oversized = true;
      problems.push({
        code: "CONFIG_TOO_LARGE",
        message: `Panel ${panel.id} config is ${configBytes} bytes (max ${MAX_PANEL_CONFIG_BYTES})`,
        panelId: panel.id,
      });
    }
  }

  return {
    valid: problems.length === 0,
    problems,
    panelCount: plan.panels.length,
    oversized,
  };
}

function toDiffEntry(panel: { id: string; type: string; topic?: string }, fields: string[]): LayoutDiffEntry {
  return {
    panelId: panel.id,
    type: panel.type,
    ...(panel.topic != undefined ? { topic: panel.topic } : {}),
    fields,
  };
}

export function diffLayoutPlan(plan: LayoutPlan, context: PlannerContext): LayoutDiffResult {
  const added: LayoutDiffEntry[] = [];
  const removed: LayoutDiffEntry[] = [];
  const changed: LayoutDiffEntry[] = [];
  const unchanged: string[] = [];

  const currentById = new Map(context.currentPanels.map((panel) => [panel.id, panel]));
  const planIds = new Set(plan.panels.map((panel) => panel.id));

  for (const planPanel of plan.panels) {
    const current = currentById.get(planPanel.id);
    if (!current) {
      added.push(toDiffEntry(planPanel, configKeys(planPanel.config)));
      continue;
    }
    const fields: string[] = [];
    if (current.type !== planPanel.type) {
      fields.push("type");
    }
    if ((current.topic ?? "") !== (planPanel.topic ?? "")) {
      fields.push("topic");
    }
    if (stableConfig(current.config) !== stableConfig(planPanel.config)) {
      fields.push("config");
    }
    if (fields.length === 0) {
      unchanged.push(planPanel.id);
    } else {
      changed.push(toDiffEntry(planPanel, fields));
    }
  }

  for (const current of context.currentPanels) {
    if (!planIds.has(current.id)) {
      removed.push(toDiffEntry(current, configKeys(current.config)));
    }
  }

  return { added, removed, changed, unchanged };
}