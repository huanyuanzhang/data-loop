// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { makeStyles } from "tss-react/mui";

import { useCrash } from "@lichtblick/hooks";
import { PanelExtensionContext } from "@lichtblick/suite";
import { CaptureErrorBoundary } from "@lichtblick/suite-base/components/CaptureErrorBoundary";
import Panel from "@lichtblick/suite-base/components/Panel";
import { PanelExtensionAdapter } from "@lichtblick/suite-base/components/PanelExtensionAdapter";
import { createSyncRoot } from "@lichtblick/suite-base/panels/createSyncRoot";
import ThemeProvider from "@lichtblick/suite-base/theme/ThemeProvider";
import { SaveConfig } from "@lichtblick/suite-base/types/panels";

type TimePoint = { sec: number; nsec: number };

type EvidenceRef = {
  capability: string;
  topic?: string;
  fieldPath?: string;
  time?: TimePoint;
  value?: unknown;
  sourceRevision?: string;
  truncated?: boolean;
};

type ToolDef = { id: string; name: string; summary: string; inputSchema: unknown };

type AiBridge = {
  call?: (capability: string, input?: Record<string, unknown>) => Promise<unknown>;
  handle?: (request: { path: string; payload?: Record<string, unknown> }) => Promise<unknown>;
  listTools?: () => ToolDef[];
};

function getBridge(): AiBridge | undefined {
  // eslint-disable-next-line no-underscore-dangle
  return (window as unknown as { __lichtblickAIControl?: AiBridge }).__lichtblickAIControl;
}

type ModelConfig = { baseUrl: string; apiKey: string; model: string };

type ToolRun = {
  id: number;
  capability: string;
  label: string;
  status: "running" | "ok" | "error";
  args?: Record<string, unknown>;
  summary?: string;
  evidence: EvidenceRef[];
};

type ChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content?: string;
  name?: string;
  tool_call_id?: string;
  tool_calls?: Array<{ id: string; type: "function"; function: { name: string; arguments: string } }>;
};

const MAX_AGENT_STEPS = 6;
const MAX_TOOL_RESULT_CHARS = 4000;
const MAX_HISTORY_MESSAGES = 20;

let nextRunId = 1;

const DEFAULT_CONFIG: ModelConfig = { baseUrl: "", apiKey: "", model: "" };

const useStyles = makeStyles()((theme) => ({
  root: {
    display: "flex",
    flexDirection: "column",
    height: "100%",
    fontSize: 12,
    gap: theme.spacing(0.5),
    padding: theme.spacing(1),
    overflow: "hidden",
  },
  meta: { opacity: 0.7 },
  row: { display: "flex", flexWrap: "wrap", gap: theme.spacing(0.5), alignItems: "center" },
  field: { display: "flex", gap: 4, alignItems: "center" },
  input: { flex: 1, minWidth: 0, fontFamily: "monospace" },
  textarea: { width: "100%", resize: "vertical", minHeight: 48, fontFamily: "monospace" },
  list: {
    flex: 1,
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: theme.spacing(0.5),
  },
  run: {
    border: `1px solid ${theme.palette.divider}`,
    borderRadius: 4,
    padding: theme.spacing(0.5),
  },
  running: { borderColor: theme.palette.info.main },
  error: { borderColor: theme.palette.error.main },
  button: { cursor: "pointer", padding: "2px 8px" },
  answer: {
    border: `1px solid ${theme.palette.primary.main}`,
    borderRadius: 4,
    padding: theme.spacing(0.5),
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
  },
  pre: {
    whiteSpace: "pre-wrap",
    wordBreak: "break-all",
    margin: 0,
    maxHeight: 160,
    overflow: "auto",
  },
  evidence: { display: "flex", flexWrap: "wrap", gap: 4, marginTop: 2 },
  chip: {
    border: `1px solid ${theme.palette.divider}`,
    borderRadius: 999,
    padding: "0 6px",
    cursor: "pointer",
    background: "none",
    font: "inherit",
  },
}));

function extractEvidence(raw: unknown): EvidenceRef[] {
  const data = (raw as { ok?: boolean; data?: unknown } | undefined)?.ok === true
    ? (raw as { data: unknown }).data
    : raw;
  if (data == undefined || typeof data !== "object") {
    return [];
  }
  const record = data as Record<string, unknown>;
  if (Array.isArray(record.evidence)) {
    return record.evidence as EvidenceRef[];
  }
  const topic = typeof record.topic === "string" ? record.topic : undefined;
  const revision = typeof record.sourceRevision === "string" ? record.sourceRevision : undefined;
  if (Array.isArray(record.samples) && record.samples.length > 0) {
    const sample = record.samples[0] as { receiveTime?: TimePoint; topic?: string };
    return [
      {
        capability: "topic.sample",
        topic: sample.topic ?? topic,
        ...(sample.receiveTime != undefined ? { time: sample.receiveTime } : {}),
        ...(revision != undefined ? { sourceRevision: revision } : {}),
      },
    ];
  }
  if (record.lastEventTime != undefined) {
    return [
      {
        capability: "topic.aggregate",
        topic,
        time: record.lastEventTime as TimePoint,
        ...(revision != undefined ? { sourceRevision: revision } : {}),
      },
    ];
  }
  return [];
}

function AiControlSidebar({ context }: { context: PanelExtensionContext }): React.JSX.Element {
  const { t } = useTranslation("panels");
  const { classes, cx } = useStyles();
  const [runs, setRuns] = useState<ToolRun[]>([]);
  const [input, setInput] = useState("");
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [config, setConfig] = useState<ModelConfig>(() => {
    const initial = context.initialState as { modelConfig?: ModelConfig } | undefined;
    return { ...DEFAULT_CONFIG, ...(initial?.modelConfig ?? {}) };
  });
  const [pendingWrite, setPendingWrite] = useState<{ plan: unknown; diff: unknown } | undefined>();

  const bridge = getBridge();
  const stopRef = useRef<boolean>(false);
  const isStopped = useCallback(() => stopRef.current, []);
  const abortRef = useRef<AbortController | undefined>(undefined);
  const historyRef = useRef<ChatMessage[]>([]);

  useEffect(() => {
    context.saveState({ modelConfig: config });
  }, [config, context]);

  const toolDefs = useMemo(
    () =>
      (bridge?.listTools?.() ?? []).map((tool) => ({
        type: "function" as const,
        function: {
          name: tool.name,
          description: tool.summary,
          parameters: tool.inputSchema,
        },
      })),
    [bridge],
  );
  const nameToId = useMemo(() => {
    const map = new Map<string, string>();
    for (const tool of bridge?.listTools?.() ?? []) {
      map.set(tool.name, tool.id);
    }
    return map;
  }, [bridge]);

  const pushRun = useCallback((run: ToolRun) => {
    setRuns((previous) => [run, ...previous].slice(0, 100));
  }, []);

  const describeResult = useCallback((raw: unknown): string => {
    const record = raw as { ok?: boolean; data?: unknown; error?: unknown } | undefined;
    if (record?.ok === false) {
      return JSON.stringify(record.error) ?? "";
    }
    const data = record?.ok === true ? record.data : raw;
    const text = JSON.stringify(data) ?? "";
    return text.length > 600 ? `${text.slice(0, 600)}…` : text;
  }, []);

  const executeTool = useCallback(
    async (capability: string, args: Record<string, unknown>, label: string): Promise<unknown> => {
      if (bridge?.call == undefined) {
        pushRun({
          id: nextRunId++,
          capability,
          label,
          status: "error",
          summary: t("aiControlDesktopOnly"),
          evidence: [],
        });
        return undefined;
      }
      const id = nextRunId++;
      pushRun({ id, capability, label, status: "running", args, evidence: [] });
      try {
        const raw = await bridge.call(capability, args);
        const failed = (raw as { ok?: boolean } | undefined)?.ok === false;
        const evidence = failed ? [] : extractEvidence(raw);
        setRuns((previous) =>
          previous.map((run) =>
            run.id === id
              ? { ...run, status: failed ? "error" : "ok", summary: describeResult(raw), evidence }
              : run,
          ),
        );
        return raw;
      } catch (error) {
        setRuns((previous) =>
          previous.map((run) =>
            run.id === id
              ? {
                  ...run,
                  status: "error",
                  summary: error instanceof Error ? error.message : String(error),
                }
              : run,
          ),
        );
        return undefined;
      }
    },
    [bridge, describeResult, pushRun, t],
  );

  const isConfigured =
    config.baseUrl.trim().length > 0 && config.model.trim().length > 0;

  const callModel = useCallback(
    async (messages: ChatMessage[]): Promise<ChatMessage | undefined> => {
      const controller = new AbortController();
      abortRef.current = controller;
      const response = await fetch(`${config.baseUrl.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(config.apiKey.length > 0 ? { authorization: `Bearer ${config.apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: config.model,
          messages,
          tools: toolDefs.length > 0 ? toolDefs : undefined,
          tool_choice: toolDefs.length > 0 ? "auto" : undefined,
          temperature: 0,
        }),
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(`Model request failed: HTTP ${response.status}`);
      }
      const json = (await response.json()) as {
        choices?: Array<{ message?: ChatMessage }>;
      };
      return json.choices?.[0]?.message;
    },
    [config, toolDefs],
  );

  const runAgent = useCallback(async () => {
    const text = input.trim();
    if (text.length === 0 || busy) {
      return;
    }
    setInput("");
    setAnswer("");
    stopRef.current = false;
    setBusy(true);
    const conversation: ChatMessage[] = [
      {
        role: "system",
        content:
          "You operate the Lichtblick robotics visualization app. Use the provided read-only tools to find evidence before answering. Always cite topic, field and time; do not invent data. Layout writes are not available to you.",
      },
      ...historyRef.current,
      { role: "user", content: text },
    ];
    try {
      for (let step = 0; step < MAX_AGENT_STEPS && !isStopped(); step++) {
        const message = await callModel(conversation);
        if (message == undefined) {
          break;
        }
        if (message.tool_calls != undefined && message.tool_calls.length > 0) {
          conversation.push({ role: "assistant", content: message.content, tool_calls: message.tool_calls });
          for (const toolCall of message.tool_calls) {
            const capability = nameToId.get(toolCall.function.name) ?? toolCall.function.name;
            let args: Record<string, unknown> = {};
            try {
              args = JSON.parse(toolCall.function.arguments || "{}") as Record<string, unknown>;
            } catch {
              args = {};
            }
            const raw = await executeTool(capability, args, capability);
            conversation.push({
              role: "tool",
              tool_call_id: toolCall.id,
              content: (JSON.stringify(raw) ?? "").slice(0, MAX_TOOL_RESULT_CHARS),
            });
            if (isStopped()) {
              break;
            }
          }
          continue;
        }
        setAnswer(message.content ?? "");
        conversation.push({ role: "assistant", content: message.content });
        break;
      }
    } catch (error) {
      setAnswer(`${t("aiControlAgentError")}: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      historyRef.current = conversation
        .filter((message) => message.role === "user" || message.role === "assistant" || message.role === "tool")
        .slice(-MAX_HISTORY_MESSAGES);
      abortRef.current = undefined;
      setBusy(false);
    }
  }, [busy, callModel, executeTool, input, isStopped, nameToId, t]);

  const onStop = useCallback(() => {
    stopRef.current = true;
    abortRef.current?.abort();
    setBusy(false);
  }, []);

  const seekToEvidence = useCallback(
    async (time: TimePoint) => {
      await bridge?.handle?.({ path: "/playback/seek", payload: { time } });
    },
    [bridge],
  );

  const inspectTopic = useCallback(
    async (topic: string) => {
      await executeTool("topic.schema", { topic }, `${t("aiControlEvidenceTopic")} ${topic}`);
    },
    [executeTool, t],
  );

  const onPlanLayout = useCallback(async () => {
    const panels = input
      .split(/\s+/)
      .filter((token) => token.startsWith("/") || token.startsWith("@"))
      .map((token) => ({ topic: token.replace(/^@/, "").replace(/[.,;)]+$/, "") }));
    if (panels.length === 0) {
      setPendingWrite(undefined);
      return;
    }
    const planResponse = (await bridge?.call?.("layout.plan", {
      name: t("aiControlPlanName"),
      panels,
    })) as { ok?: boolean; data?: unknown } | undefined;
    const plan = planResponse?.ok === true ? planResponse.data : undefined;
    if (plan == undefined) {
      return;
    }
    const diffResponse = (await bridge?.call?.("layout.diff", { plan })) as
      | { ok?: boolean; data?: unknown }
      | undefined;
    const diff = diffResponse?.ok === true ? diffResponse.data : undefined;
    if (diff != undefined) {
      setPendingWrite({ plan, diff });
    }
  }, [bridge, input, t]);

  const onApproveWrite = useCallback(async () => {
    if (pendingWrite == undefined) {
      return;
    }
    setBusy(true);
    try {
      await bridge?.call?.("layout.apply-plan", { plan: pendingWrite.plan, confirm: true });
    } finally {
      setPendingWrite(undefined);
      setBusy(false);
    }
  }, [bridge, pendingWrite]);

  return (
    <div className={classes.root}>
      <div className={classes.meta}>
        {bridge?.call != undefined ? t("aiControlConnected") : t("aiControlDesktopOnly")}
      </div>
      <div className={classes.meta}>{t("aiControlScope")}</div>

      <fieldset className={classes.row}>
        <legend>{t("aiControlSettings")}</legend>
        <label className={classes.field}>
          {t("aiControlBaseUrl")}
          <input
            className={classes.input}
            value={config.baseUrl}
            onChange={(event) => { setConfig({ ...config, baseUrl: event.target.value }); }}
          />
        </label>
        <label className={classes.field}>
          {t("aiControlModel")}
          <input
            className={classes.input}
            value={config.model}
            onChange={(event) => { setConfig({ ...config, model: event.target.value }); }}
          />
        </label>
        <label className={classes.field}>
          {t("aiControlApiKey")}
          <input
            className={classes.input}
            type="password"
            value={config.apiKey}
            onChange={(event) => { setConfig({ ...config, apiKey: event.target.value }); }}
          />
        </label>
      </fieldset>

      <textarea
        className={classes.textarea}
        placeholder={t("aiControlInputPlaceholder")}
        value={input}
        onChange={(event) => { setInput(event.target.value); }}
      />
      <div className={classes.row}>
        <button
          type="button"
          className={classes.button}
          disabled={busy || !isConfigured}
          onClick={() => {
            void runAgent();
          }}
        >
          {t("aiControlSend")}
        </button>
        <button type="button" className={classes.button} disabled={!busy} onClick={onStop}>
          {t("aiControlStop")}
        </button>
        <button
          type="button"
          className={classes.button}
          onClick={() => {
            setRuns([]);
            setAnswer("");
            historyRef.current = [];
          }}
        >
          {t("aiControlClear")}
        </button>
        <button
          type="button"
          className={classes.button}
          onClick={() => {
            void onPlanLayout();
          }}
        >
          {t("aiControlPlan")}
        </button>
        {!isConfigured ? <span className={classes.meta}>{t("aiControlNotConfigured")}</span> : undefined}
      </div>

      {pendingWrite != undefined ? (
        <div className={classes.run}>
          <div>{t("aiControlPendingWrite")}</div>
          <pre className={classes.pre}>{JSON.stringify(pendingWrite.diff) ?? ""}</pre>
          <div className={classes.row}>
            <button
              type="button"
              className={classes.button}
              disabled={busy}
              onClick={() => {
                void onApproveWrite();
              }}
            >
              {t("aiControlApprove")}
            </button>
            <button type="button" className={classes.button} onClick={() => { setPendingWrite(undefined); }}>
              {t("aiControlReject")}
            </button>
          </div>
        </div>
      ) : undefined}

      {answer.length > 0 ? <div className={classes.answer}>{answer}</div> : undefined}

      <div className={classes.list}>
        {runs.map((run) => (
          <div
            key={run.id}
            className={cx(
              classes.run,
              run.status === "running" && classes.running,
              run.status === "error" && classes.error,
            )}
          >
            <div>
              <strong>{run.label}</strong> · <code>{run.capability}</code> · {run.status}
            </div>
            {run.args != undefined ? (
              <div className={classes.meta}>{JSON.stringify(run.args)}</div>
            ) : undefined}
            {run.summary != undefined ? <pre className={classes.pre}>{run.summary}</pre> : undefined}
            {run.evidence.length > 0 ? (
              <div className={classes.evidence}>
                {run.evidence.map((item, index) => (
                  <span key={`${run.id}-${index}`} className={classes.evidence}>
                    {item.topic != undefined ? (
                      <button
                        type="button"
                        className={classes.chip}
                        onClick={() => {
                          void inspectTopic(item.topic!);
                        }}
                      >
                        {item.topic}
                      </button>
                    ) : undefined}
                    {item.time != undefined ? (
                      <button
                        type="button"
                        className={classes.chip}
                        onClick={() => {
                          void seekToEvidence(item.time!);
                        }}
                      >
                        {t("aiControlEvidenceSeek")} {item.time.sec}.{String(item.time.nsec).padStart(9, "0")}
                      </button>
                    ) : undefined}
                    {item.fieldPath != undefined ? (
                      <span className={classes.meta}>{item.fieldPath}</span>
                    ) : undefined}
                  </span>
                ))}
              </div>
            ) : undefined}
          </div>
        ))}
      </div>
    </div>
  );
}

function initPanel(crash: ReturnType<typeof useCrash>, context: PanelExtensionContext) {
  return createSyncRoot(
    <CaptureErrorBoundary onError={crash}>
      <ThemeProvider isDark>
        <AiControlSidebar context={context} />
      </ThemeProvider>
    </CaptureErrorBoundary>,
    context.panelElement,
  );
}

type AiControlPanelAdapterProps = {
  config: Record<string, unknown>;
  saveConfig: SaveConfig<Record<string, unknown>>;
};

function AiControlPanelAdapter({ config, saveConfig }: AiControlPanelAdapterProps) {
  const crash = useCrash();
  const boundInitPanel = useMemo(
    () => (context: PanelExtensionContext) => initPanel(crash, context),
    [crash],
  );
  return (
    <PanelExtensionAdapter
      config={config}
      saveConfig={saveConfig}
      initPanel={boundInitPanel}
      highestSupportedConfigVersion={1}
    />
  );
}

/** AI Control 侧栏面板 */
export default Panel(
  Object.assign(AiControlPanelAdapter, {
    panelType: "AiControl",
    defaultConfig: {},
  }),
);