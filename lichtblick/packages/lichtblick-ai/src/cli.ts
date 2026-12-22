import path from "path";

import { CAPABILITY_ID, isRetryableByDefault, type AIErrorCode } from "@lichtblick/ai-contracts";

import { runCapabilityWithFallback } from "./capabilityNegotiation";
import { runMcpServer } from "./mcp";
import {
  addPanel,
  applyPanelSettingsAction,
  applyLayout,
  callCapability,
  connectSource,
  createLayout,
  createPanelForTopic,
  describePanel,
  describeTopic,
  formatClientError,
  getCapabilities,
  getHealth,
  getLayoutData,
  getPanelConfig,
  getPanelSchema,
  getPanelSettingsFields,
  getPanelTemplates,
  getPlaybackStatus,
  getSourceSchema,
  getSourceStatus,
  getStatus,
  getTopicSchema,
  getWorkspaceState,
  importLayout,
  inspect,
  isFailureResponse,
  listLayouts,
  listSources,
  listTopics,
  openDesktopFiles,
  openLayoutBrowser,
  openPanelSettings,
  pausePlayback,
  playUntil,
  quickCreateLayout,
  removePanel,
  seekPlayback,
  selectPanels,
  setPanelConfig,
  setPanelSetting,
  setPlaybackSpeed,
  setWorkspaceSidebar,
  startPlayback,
  updateWorkspaceDialog,
} from "./client";

type WorkflowStep = {
  id?: string;
  label?: string;
  command: string;
  args?: unknown[];
  continueOnError?: boolean;
  retryCount?: number;
  delayMs?: number;
  expect?: {
    path: string;
    equals?: unknown;
    truthy?: boolean;
    defined?: boolean;
    notEmpty?: boolean;
  };
};

type WorkflowResultEntry = {
  index: number;
  id?: string;
  label?: string;
  command: string;
  args: unknown[];
  ok: boolean;
  attempts?: number;
  result?: unknown;
  error?: { code: string; message: string };
};

type WorkflowInput = {
  vars?: Record<string, unknown>;
  steps: unknown[];
};

class CommandFailure extends Error {
  public readonly result: unknown;

  public constructor(result: unknown) {
    super("Command reported a business failure");
    this.name = "CommandFailure";
    this.result = result;
  }
}

function extractErrorCode(result: unknown): AIErrorCode | undefined {
  const error = (result as { error?: unknown } | undefined)?.error;
  if (typeof error === "object" && error != undefined) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string") {
      return code as AIErrorCode;
    }
  }
  return undefined;
}

function describeFailure(result: unknown): { code: string; message: string } {
  const error = (result as { error?: unknown } | undefined)?.error;
  if (typeof error === "string") {
    return { code: "BUSINESS_FAILURE", message: error };
  }
  if (typeof error === "object" && error != undefined) {
    const record = error as { code?: unknown; message?: unknown };
    return {
      code: typeof record.code === "string" ? record.code : "BUSINESS_FAILURE",
      message: typeof record.message === "string" ? record.message : "Command failed",
    };
  }
  return { code: "BUSINESS_FAILURE", message: "Command failed" };
}

function printHelp(): void {
  console.log(`lichtblick-ai

Usage:
  lichtblick-ai status
  lichtblick-ai topics
  lichtblick-ai capabilities                 # capability manifest (contractVersion/appVersion/capabilities/limits)
  lichtblick-ai call <capabilityId> [inputJson]   # invoke a capability over the contract rpc channel
  # capabilities 只列出当前 build 已实现的 capability；planned 能力不会出现在 manifest 中
  lichtblick-ai topic list
  lichtblick-ai topic schema <topicName>
  lichtblick-ai topic describe <topicName>
  lichtblick-ai topic sample <topicName> [optionsJson]
  lichtblick-ai topic latest <topicName>
  lichtblick-ai topic query-range <topicName> <rangeJson>
  lichtblick-ai topic aggregate <topicName>
  lichtblick-ai diagnostics visibility-explain <topicName> [fieldPath]
  lichtblick-ai layouts
  lichtblick-ai inspect
  lichtblick-ai sources
  lichtblick-ai source status
  lichtblick-ai source schema <sourceId>
  lichtblick-ai source connect <sourceId> [paramsJson]
  lichtblick-ai open <fileOrDir> [moreFiles...]
  lichtblick-ai playback status
  lichtblick-ai playback play
  lichtblick-ai playback pause
  lichtblick-ai playback seek <timeJson|seconds>
  lichtblick-ai playback play-until <timeJson|seconds>
  lichtblick-ai playback speed <number>
  lichtblick-ai workspace state
  lichtblick-ai workspace sidebar <left|right> [paramsJson]
  lichtblick-ai workspace dialog <dataSource|preferences> <open|close> [paramsJson]
  lichtblick-ai workspace open-panel-settings
  lichtblick-ai workspace open-layout-browser
  lichtblick-ai doctor
  lichtblick-ai mcp                              # stdio MCP server (tools from capability registry)
  lichtblick-ai run <workflowJson|@workflow.json>

  # 布局操作
  lichtblick-ai layout data                         # 导出当前布局完整数据
  lichtblick-ai layout create <name>                # 保存当前布局
  lichtblick-ai layout apply <layoutId>             # 切换布局
  lichtblick-ai layout import <json | @file.json>   # 导入布局

  # 快速创建布局（参考 autodrive-layouts.json 模式）
  lichtblick-ai layout quick-create <name> <panelsJson> [direction]
    panelsJson: [{"type":"Plot","topic":"/pnc/control.speed"},{"type":"Image","topic":"/cam/image"}]
    direction: row | column (default: column)
  lichtblick-ai layout plan <name> <panelsJson> [direction]   # 只读生成布局计划
  lichtblick-ai layout validate <planJson>                     # 校验计划
  lichtblick-ai layout diff <planJson>                         # 与当前布局对比
  lichtblick-ai layout apply-plan <planJson> --confirm         # 校验并应用（写）

  # 面板操作
  lichtblick-ai panel add <type> [configJson]
  lichtblick-ai panel remove <panelId>
  lichtblick-ai panel select <panelId...>
  lichtblick-ai panel config <panelId> [configJson]
  lichtblick-ai panel schema <type>
  lichtblick-ai panel describe <panelId>
  lichtblick-ai panel settings-fields <panelId>
  lichtblick-ai panel settings-set <panelId> <path> <valueJson> [input]
  lichtblick-ai panel settings-action <panelId> <actionJson>
  lichtblick-ai panel templates                     # 查看面板配置模板
  lichtblick-ai panel create-for-topic <topic> [type] [configJson]

  # 批处理 workflow
  lichtblick-ai run '{"steps":[{"command":"source status"},{"command":"playback seek","args":[12.5]}]}'
  lichtblick-ai run @workflow.json
`);
}

function normalizeArg(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  return JSON.stringify(value);
}

function getByPath(value: unknown, path: string[]): unknown {
  let current = value;
  for (const segment of path) {
    if (current == undefined || typeof current !== "object") {
      return undefined;
    }
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

function resolveWorkflowReference(
  value: string,
  stepResults: readonly WorkflowResultEntry[],
  workflowVars: Readonly<Record<string, unknown>>,
): unknown {
  const trimmed = value.trim();
  const stepMatch = /^\$steps\[(.+?)\](?:\.(.+))?$/.exec(trimmed);
  if (stepMatch) {
    const stepKey = stepMatch[1]!;
    const path = stepMatch[2]?.split(".").filter(Boolean) ?? [];
    const referencedStep =
      /^\d+$/.test(stepKey)
        ? stepResults[Number(stepKey)]
        : stepResults.find((step) => step.id === stepKey);

    if (!referencedStep) {
      throw new Error(`Workflow reference not found: ${value}`);
    }

    return path.length === 0 ? referencedStep : getByPath(referencedStep, path);
  }

  const varsMatch = /^\$vars\[(.+?)\](?:\.(.+))?$/.exec(trimmed);
  if (varsMatch) {
    const varKey = varsMatch[1]!;
    if (!(varKey in workflowVars)) {
      throw new Error(`Workflow variable not found: ${value}`);
    }
    const path = varsMatch[2]?.split(".").filter(Boolean) ?? [];
    const variable = workflowVars[varKey];
    return path.length === 0 ? variable : getByPath(variable, path);
  }

  return value;
}

function resolveWorkflowArgs(
  value: unknown,
  stepResults: readonly WorkflowResultEntry[],
  workflowVars: Readonly<Record<string, unknown>>,
): unknown {
  if (typeof value === "string") {
    return resolveWorkflowReference(value, stepResults, workflowVars);
  }
  if (Array.isArray(value)) {
    return value.map((item) => resolveWorkflowArgs(item, stepResults, workflowVars));
  }
  if (value != undefined && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        resolveWorkflowArgs(item, stepResults, workflowVars),
      ]),
    );
  }
  return value;
}

function sleep(delayMs: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, delayMs));
}

function assertWorkflowExpectation(
  result: unknown,
  expectation:
    | {
        path: string;
        equals?: unknown;
        truthy?: boolean;
        defined?: boolean;
        notEmpty?: boolean;
      }
    | undefined,
): void {
  if (!expectation) {
    return;
  }

  const path = expectation.path.split(".").filter(Boolean);
  const actual = getByPath(result, path);

  if (expectation.defined === true && actual === undefined) {
    throw new Error(`Workflow expectation failed: ${expectation.path} is undefined`);
  }
  if (expectation.truthy === true && !actual) {
    throw new Error(`Workflow expectation failed: ${expectation.path} is not truthy`);
  }
  if (expectation.notEmpty === true) {
    const isEmpty =
      actual == undefined ||
      actual === "" ||
      (Array.isArray(actual) && actual.length === 0) ||
      (typeof actual === "object" &&
        actual != undefined &&
        !Array.isArray(actual) &&
        Object.keys(actual as Record<string, unknown>).length === 0);
    if (isEmpty) {
      throw new Error(`Workflow expectation failed: ${expectation.path} is empty`);
    }
  }
  if ("equals" in expectation && expectation.equals !== undefined) {
    const expected = expectation.equals;
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new Error(
        `Workflow expectation failed: ${expectation.path} expected ${JSON.stringify(
          expected,
        )} but got ${JSON.stringify(actual)}`,
      );
    }
  }
}

async function readJsonInput(raw: string): Promise<unknown> {
  if (raw.startsWith("@")) {
    const fs = await import("fs");
    return JSON.parse(fs.readFileSync(raw.slice(1), "utf8"));
  }
  return JSON.parse(raw);
}

function parseTimeArg(raw: string): { sec: number; nsec: number } | number {
  return raw.startsWith("{") ? JSON.parse(raw) : Number(raw);
}

async function executeCommand(command: string, rest: string[]): Promise<unknown> {
  switch (command) {
    case "status":
      return await runCapabilityWithFallback(CAPABILITY_ID.APP_STATUS, undefined, getStatus);
    case "topics":
      return await runCapabilityWithFallback(CAPABILITY_ID.TOPIC_LIST, undefined, listTopics);
    case "call": {
      const capability = rest[0];
      if (!capability) {
        throw new Error("Missing capability id");
      }
      const inputRaw = rest.slice(1).join(" ");
      const input = inputRaw ? (JSON.parse(inputRaw) as Record<string, unknown>) : undefined;
      return await callCapability(capability, input);
    }
    case "topic":
      if (rest[0] === "list") {
        return await runCapabilityWithFallback(CAPABILITY_ID.TOPIC_LIST, undefined, listTopics);
      }
      if (rest[0] === "schema") {
        const topicName = rest[1];
        if (!topicName) {
          throw new Error("Missing topic name");
        }
        return await runCapabilityWithFallback(
          CAPABILITY_ID.TOPIC_SCHEMA,
          { topic: topicName },
          async () => await getTopicSchema(topicName),
        );
      }
      if (rest[0] === "describe") {
        const topicName = rest[1];
        if (!topicName) {
          throw new Error("Missing topic name");
        }
        return await describeTopic(topicName);
      }
      if (rest[0] === "sample") {
        const topicName = rest[1];
        if (!topicName) {
          throw new Error("Missing topic name");
        }
        const optionsRaw = rest.slice(2).join(" ");
        const options = optionsRaw ? (JSON.parse(optionsRaw) as Record<string, unknown>) : {};
        return await callCapability(CAPABILITY_ID.TOPIC_SAMPLE, { topic: topicName, ...options });
      }
      if (rest[0] === "latest") {
        const topicName = rest[1];
        if (!topicName) {
          throw new Error("Missing topic name");
        }
        return await callCapability(CAPABILITY_ID.TOPIC_LATEST, { topic: topicName });
      }
      if (rest[0] === "query-range") {
        const topicName = rest[1];
        const rangeRaw = rest.slice(2).join(" ");
        if (!topicName || !rangeRaw) {
          throw new Error("Missing topic name or range JSON");
        }
        const range = JSON.parse(rangeRaw) as Record<string, unknown>;
        return await callCapability(CAPABILITY_ID.TOPIC_QUERY_RANGE, {
          topic: topicName,
          ...range,
        });
      }
      if (rest[0] === "aggregate") {
        const topicName = rest[1];
        if (!topicName) {
          throw new Error("Missing topic name");
        }
        return await callCapability(CAPABILITY_ID.TOPIC_AGGREGATE, { topic: topicName });
      }
      throw new Error("Unknown topic subcommand");
    case "layouts":
      return await listLayouts();
    case "inspect":
      return await inspect();
    case "capabilities":
      return await runCapabilityWithFallback(
        CAPABILITY_ID.CAPABILITIES,
        undefined,
        getCapabilities,
      );
    case "doctor":
      return await getHealth();
    case "diagnostics":
      if (rest[0] === "visibility-explain") {
        const topicName = rest[1];
        if (!topicName) {
          throw new Error("Missing topic name");
        }
        const fieldPath = rest[2];
        return await callCapability(CAPABILITY_ID.DIAGNOSTICS_VISIBILITY_EXPLAIN, {
          topic: topicName,
          ...(fieldPath != undefined ? { fieldPath } : {}),
        });
      }
      throw new Error("Unknown diagnostics subcommand");
    case "sources":
      return await runCapabilityWithFallback(
        CAPABILITY_ID.DATA_SOURCE_LIST,
        undefined,
        listSources,
      );
    case "source":
      if (rest[0] === "status") {
        return await runCapabilityWithFallback(
          CAPABILITY_ID.DATA_SOURCE_STATUS,
          undefined,
          getSourceStatus,
        );
      }
      if (rest[0] === "schema") {
        const sourceId = rest[1];
        if (!sourceId) {
          throw new Error("Missing sourceId");
        }
        return await getSourceSchema(sourceId);
      }
      if (rest[0] === "connect") {
        const sourceId = rest[1];
        if (!sourceId) {
          throw new Error("Missing sourceId");
        }
        const paramsRaw = rest.slice(2).join(" ");
        const params = paramsRaw
          ? (JSON.parse(paramsRaw) as Record<string, string | undefined>)
          : undefined;
        return await connectSource(sourceId, params);
      }
      throw new Error("Unknown source subcommand");
    case "open":
      if (rest.length === 0) {
        throw new Error("Missing file path");
      }
      return await openDesktopFiles(rest.map((value) => path.resolve(value)));
    case "playback":
      if (rest[0] === "status") {
        return await runCapabilityWithFallback(
          CAPABILITY_ID.PLAYBACK_STATUS,
          undefined,
          getPlaybackStatus,
        );
      }
      if (rest[0] === "play") {
        return await startPlayback();
      }
      if (rest[0] === "pause") {
        return await pausePlayback();
      }
      if (rest[0] === "seek") {
        const raw = rest[1];
        if (!raw) {
          throw new Error("Missing time");
        }
        return await seekPlayback(parseTimeArg(raw));
      }
      if (rest[0] === "play-until") {
        const raw = rest[1];
        if (!raw) {
          throw new Error("Missing time");
        }
        return await playUntil(parseTimeArg(raw));
      }
      if (rest[0] === "speed") {
        const raw = rest[1];
        if (!raw) {
          throw new Error("Missing speed");
        }
        return await setPlaybackSpeed(Number(raw));
      }
      throw new Error("Unknown playback subcommand");
    case "workspace":
      if (rest[0] === "state") {
        return await getWorkspaceState();
      }
      if (rest[0] === "sidebar") {
        const side = rest[1];
        if (side !== "left" && side !== "right") {
          throw new Error("Missing sidebar side");
        }
        const paramsRaw = rest.slice(2).join(" ");
        const params = paramsRaw ? (JSON.parse(paramsRaw) as Record<string, unknown>) : {};
        return await setWorkspaceSidebar({ side, ...params });
      }
      if (rest[0] === "dialog") {
        const dialog = rest[1];
        const action = rest[2];
        if (
          (dialog !== "dataSource" && dialog !== "preferences") ||
          (action !== "open" && action !== "close")
        ) {
          throw new Error("Invalid workspace dialog command");
        }
        const paramsRaw = rest.slice(3).join(" ");
        const params = paramsRaw ? (JSON.parse(paramsRaw) as Record<string, unknown>) : {};
        return await updateWorkspaceDialog({ dialog, action, ...params });
      }
      if (rest[0] === "open-panel-settings") {
        return await openPanelSettings();
      }
      if (rest[0] === "open-layout-browser") {
        return await openLayoutBrowser();
      }
      throw new Error("Unknown workspace subcommand");
    case "layout":
      if (rest[0] === "create") {
        return await createLayout(rest.slice(1).join(" ") || "AI Layout");
      }
      if (rest[0] === "apply") {
        const layoutId = rest[1];
        if (!layoutId) {
          throw new Error("Missing layoutId");
        }
        return await applyLayout(layoutId);
      }
      if (rest[0] === "data") {
        return await getLayoutData();
      }
      if (rest[0] === "import") {
        const raw = rest.slice(1).join(" ");
        if (!raw) {
          throw new Error("Missing layout JSON or @file path");
        }
        return await importLayout(await readJsonInput(raw));
      }
      if (rest[0] === "quick-create") {
        const name = rest[1];
        if (!name) {
          throw new Error("Missing layout name");
        }
        const panelsRaw = rest[2];
        if (!panelsRaw) {
          throw new Error("Missing panels JSON array");
        }
        const panels = JSON.parse(panelsRaw) as Array<{
          type?: string;
          topic?: string;
          config?: Record<string, unknown>;
        }>;
        const direction = (rest[3] ?? "column") as "row" | "column";
        return await quickCreateLayout({ name, panels, direction });
      }
      if (rest[0] === "plan") {
        const name = rest[1];
        const panelsRaw = rest[2];
        if (!name || !panelsRaw) {
          throw new Error("Missing layout name or panels JSON array");
        }
        const panels = JSON.parse(panelsRaw) as Array<Record<string, unknown>>;
        const direction = rest[3] === "row" ? "row" : "column";
        return await callCapability(CAPABILITY_ID.LAYOUT_PLAN, { name, panels, direction });
      }
      if (rest[0] === "validate" || rest[0] === "diff" || rest[0] === "apply-plan") {
        const args = rest.slice(1);
        const confirmed = args.includes("--confirm");
        const planRaw = args.filter((arg) => arg !== "--confirm").join(" ");
        if (!planRaw) {
          throw new Error("Missing plan JSON");
        }
        const plan = JSON.parse(planRaw) as Record<string, unknown>;
        if (rest[0] === "validate") {
          return await callCapability(CAPABILITY_ID.LAYOUT_VALIDATE, { plan });
        }
        if (rest[0] === "diff") {
          return await callCapability(CAPABILITY_ID.LAYOUT_DIFF, { plan });
        }
        return await callCapability(CAPABILITY_ID.LAYOUT_APPLY_PLAN, {
          plan,
          confirm: confirmed,
          ...(typeof plan.planId === "string" ? { planId: plan.planId } : {}),
          ...(typeof plan.confirmationToken === "string"
            ? { confirmationToken: plan.confirmationToken }
            : {}),
        });
      }
      throw new Error("Unknown layout subcommand");
    case "panel":
      if (rest[0] === "add") {
        const type = rest[1];
        if (!type) {
          throw new Error("Missing panel type");
        }
        const configRaw = rest.slice(2).join(" ");
        const config = configRaw ? (JSON.parse(configRaw) as Record<string, unknown>) : undefined;
        return await addPanel(type, config);
      }
      if (rest[0] === "remove") {
        const panelId = rest[1];
        if (!panelId) {
          throw new Error("Missing panelId");
        }
        return await removePanel(panelId);
      }
      if (rest[0] === "select") {
        if (rest.length < 2) {
          throw new Error("Missing panelId");
        }
        return await selectPanels(rest.slice(1));
      }
      if (rest[0] === "config") {
        const panelId = rest[1];
        if (!panelId) {
          throw new Error("Missing panelId");
        }
        const configRaw = rest.slice(2).join(" ");
        if (configRaw) {
          return await setPanelConfig(panelId, JSON.parse(configRaw) as Record<string, unknown>);
        }
        return await getPanelConfig(panelId);
      }
      if (rest[0] === "schema") {
        const type = rest[1];
        if (!type) {
          throw new Error("Missing panel type");
        }
        return await getPanelSchema(type);
      }
      if (rest[0] === "describe") {
        const panelId = rest[1];
        if (!panelId) {
          throw new Error("Missing panelId");
        }
        return await describePanel(panelId);
      }
      if (rest[0] === "settings-fields") {
        const panelId = rest[1];
        if (!panelId) {
          throw new Error("Missing panelId");
        }
        return await getPanelSettingsFields(panelId);
      }
      if (rest[0] === "settings-set") {
        const panelId = rest[1];
        const rawPath = rest[2];
        const rawValue = rest[3];
        const input = rest[4];
        if (!panelId || !rawPath || !rawValue) {
          throw new Error("Missing panelId, path, or valueJson");
        }
        const pathValue = rawPath.startsWith("[") ? JSON.parse(rawPath) : rawPath;
        return await setPanelSetting(panelId, pathValue, JSON.parse(rawValue), input);
      }
      if (rest[0] === "settings-action") {
        const panelId = rest[1];
        const actionRaw = rest.slice(2).join(" ");
        if (!panelId || !actionRaw) {
          throw new Error("Missing panelId or actionJson");
        }
        return await applyPanelSettingsAction(
          panelId,
          JSON.parse(actionRaw) as Record<string, unknown>,
        );
      }
      if (rest[0] === "templates") {
        return await getPanelTemplates();
      }
      if (rest[0] === "create-for-topic") {
        const topic = rest[1];
        if (!topic) {
          throw new Error("Missing topic");
        }
        const type = rest[2];
        const configRaw = rest.slice(3).join(" ");
        const config = configRaw ? (JSON.parse(configRaw) as Record<string, unknown>) : undefined;
        return await createPanelForTopic(topic, type, config);
      }
      throw new Error("Unknown panel subcommand");
    default:
      throw new Error(`Unknown command: ${command}`);
  }
}

async function runWorkflow(raw: string): Promise<unknown> {
  const input = await readJsonInput(raw);
  const workflow = Array.isArray(input)
    ? ({ vars: {}, steps: input } satisfies WorkflowInput)
    : typeof input === "object" &&
        input != undefined &&
        Array.isArray((input as { steps?: unknown }).steps)
      ? ({
          vars:
            typeof (input as { vars?: unknown }).vars === "object" &&
            (input as { vars?: unknown }).vars != undefined &&
            !Array.isArray((input as { vars?: unknown }).vars)
              ? ((input as { vars?: unknown }).vars as Record<string, unknown>)
              : {},
          steps: (input as { steps: unknown[] }).steps,
        } satisfies WorkflowInput)
      : undefined;

  if (!workflow) {
    throw new Error("Workflow must be an array or an object with a steps array");
  }
  const { vars: workflowVars, steps } = workflow;

  const results: WorkflowResultEntry[] = [];
  let hadErrors = false;
  for (let index = 0; index < steps.length; index++) {
    const step = steps[index];
    if (typeof step !== "object" || step == undefined) {
      throw new Error(`Workflow step ${index + 1} must be an object`);
    }

    const {
      id,
      command,
      args = [],
      label,
      continueOnError = false,
      retryCount = 0,
      delayMs = 0,
      expect,
    } = step as WorkflowStep;
    if (id != undefined && !/^[A-Za-z0-9_]+$/.test(id)) {
      throw new Error(
        `Workflow step ${index + 1} id must match ^[A-Za-z0-9_]+$ for reference usage`,
      );
    }
    if (typeof command !== "string" || command.trim().length === 0) {
      throw new Error(`Workflow step ${index + 1} is missing command`);
    }
    if (!Array.isArray(args)) {
      throw new Error(`Workflow step ${index + 1} args must be an array`);
    }
    if (!Number.isInteger(retryCount) || retryCount < 0) {
      throw new Error(`Workflow step ${index + 1} retryCount must be a non-negative integer`);
    }
    if (!Number.isFinite(delayMs) || delayMs < 0) {
      throw new Error(`Workflow step ${index + 1} delayMs must be a non-negative number`);
    }
    if (expect != undefined && (typeof expect !== "object" || typeof expect.path !== "string")) {
      throw new Error(`Workflow step ${index + 1} expect.path must be a string`);
    }

    const tokens = command.trim().split(/\s+/);
    const [stepCommand, ...stepRest] = tokens;
    const resolvedArgs = args.map((arg) => resolveWorkflowArgs(arg, results, workflowVars));
    const normalizedArgs = resolvedArgs.map(normalizeArg);
    const finalRest = [...stepRest, ...normalizedArgs];
    const resolvedExpect = expect
      ? (resolveWorkflowArgs(expect, results, workflowVars) as typeof expect)
      : undefined;
    let attempts = 0;

    while (true) {
      attempts += 1;
      try {
        const result = await executeCommand(stepCommand!, finalRest);
        if (isFailureResponse(result)) {
          throw new CommandFailure(result);
        }
        assertWorkflowExpectation(result, resolvedExpect);
        results.push({
          index,
          id,
          label,
          command,
          args: resolvedArgs,
          attempts,
          ok: true,
          result,
        });
        break;
      } catch (error) {
        const isBusinessFailure = error instanceof CommandFailure;
        const failureCode = isBusinessFailure ? extractErrorCode(error.result) : undefined;
        const retryable = !isBusinessFailure
          ? true
          : failureCode != undefined && isRetryableByDefault(failureCode);
        const canRetry = attempts <= retryCount && retryable;
        if (canRetry) {
          if (delayMs > 0) {
            await sleep(delayMs);
          }
          continue;
        }

        hadErrors = true;
        const formatted = isBusinessFailure
          ? describeFailure(error.result)
          : formatClientError(error);
        results.push({
          index,
          id,
          label,
          command,
          args: resolvedArgs,
          attempts,
          ok: false,
          error: formatted,
        });
        if (!continueOnError) {
          return {
            ok: false,
            stoppedAt: index,
            results,
          };
        }
        break;
      }
    }
  }

  return {
    ok: !hadErrors,
    steps: results.length,
    results,
  };
}

async function main(argv: string[]): Promise<void> {
  const [command = "status", ...rest] = argv.slice(2);

  if (command === "--help" || command === "-h") {
    printHelp();
    return;
  }

  // MCP mode speaks newline-delimited JSON-RPC on stdin/stdout, so it must not
  // emit the normal CLI JSON result.
  if (command === "mcp") {
    await runMcpServer();
    return;
  }

  const result =
    command === "run"
      ? await runWorkflow(rest.join(" "))
      : await executeCommand(command, rest);

  console.log(JSON.stringify(result, null, 2));

  // Business failures (capability envelopes or stopped workflows) must not look
  // like success to shell-driven automation.
  if (isFailureResponse(result)) {
    process.exitCode = 1;
  }
}

void main(process.argv).catch((error: unknown) => {
  console.log(
    JSON.stringify(
      {
        ok: false,
        error: formatClientError(error),
      },
      null,
      2,
    ),
  );
  process.exitCode = 1;
});
