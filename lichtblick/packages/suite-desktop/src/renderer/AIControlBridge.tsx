import { useCallback, useEffect, useRef } from "react";

import {
  buildCapabilityManifest,
  implementedCapabilityVersions,
  listImplementedCapabilities,
  type DataSourceStatusResult,
  type LayoutApplyResult,
  type LayoutPlan,
  type PlaybackStatusResult,
  type TimePoint,
} from "@lichtblick/ai-contracts";
import { Time } from "@lichtblick/rostime";
import {
  Immutable,
  MessageEvent,
  SettingsTree,
  SettingsTreeField,
  SettingsTreeNode,
} from "@lichtblick/suite";
import type { OsContext } from "@lichtblick/suite-base";
import { useDataSourceInfo } from "@lichtblick/suite-base/PanelAPI";
import {
  useMessagePipelineGetter,
  useMessagePipelineSubscribe,
} from "@lichtblick/suite-base/components/MessagePipeline";
import { buildSettingsTree } from "@lichtblick/suite-base/components/PanelSettings/settingsTree";
import {
  Field,
  usePlayerSelection,
} from "@lichtblick/suite-base/context/PlayerSelectionContext";
import {
  useCurrentLayoutActions,
  useCurrentLayoutSelector,
  useSelectedPanels,
} from "@lichtblick/suite-base/context/CurrentLayoutContext";
import {
  getExtensionPanelSettings,
  useExtensionCatalog,
} from "@lichtblick/suite-base/context/ExtensionCatalogContext";
import { useLayoutManager } from "@lichtblick/suite-base/context/LayoutManagerContext";
import { usePanelCatalog } from "@lichtblick/suite-base/context/PanelCatalogContext";
import { usePanelStateStore } from "@lichtblick/suite-base/context/PanelStateContext";
import { useWorkspaceStore } from "@lichtblick/suite-base/context/Workspace/WorkspaceContext";
import { useWorkspaceActions } from "@lichtblick/suite-base/context/Workspace/useWorkspaceActions";
import { getPanelIdForType, getPanelTypeFromId } from "@lichtblick/suite-base/util/layout";

import { executeCapability, type RawTopicMessage, type ReadOnlyAdapterDeps } from "./aiControlCapabilities";
import { stableHash, type PlannerContext } from "./aiLayoutPlanner";
import type { Desktop } from "../common/types";

const ctxbridge = (global as { ctxbridge?: OsContext }).ctxbridge;
const desktopBridge = (global as { desktopBridge?: Desktop }).desktopBridge;

declare global {
  interface Window {
    __lichtblickAIControl?: {
      handle: (request: {
        path: string;
        payload?: Record<string, unknown>;
      }) => Promise<unknown>;
      call?: (capability: string, input?: Record<string, unknown>) => Promise<unknown>;
      listTools?: () => Array<{
        id: string;
        name: string;
        summary: string;
        inputSchema: unknown;
      }>;
    };
  }
}

type LayoutDataPayload = {
  configById?: Record<string, Record<string, unknown>>;
  layout?: unknown;
  globalVariables?: Record<string, unknown>;
  playbackConfig?: { speed?: number };
  userNodes?: Record<string, unknown>;
  version?: number;
};

type SampleBuffer = {
  topic: string;
  limit: number;
  messages: RawTopicMessage[];
  appended: WeakSet<object>;
  resolve: (messages: RawTopicMessage[]) => void;
  timer: ReturnType<typeof setTimeout>;
  settled: boolean;
};

function toTimePoint(time: Time): TimePoint {
  return { sec: time.sec, nsec: time.nsec };
}

function layoutTreeContains(node: unknown, targetId: string): boolean {
  if (node === targetId) {
    return true;
  }
  if (node != undefined && typeof node === "object") {
    const record = node as Record<string, unknown>;
    for (const key of ["first", "second"]) {
      const child = record[key];
      if (child != undefined && layoutTreeContains(child, targetId)) {
        return true;
      }
    }
  }
  return false;
}

function toRawTopicMessage(event: Readonly<MessageEvent>, topic: string): RawTopicMessage {
  const sizeBytes = (event as { sizeInBytes?: number }).sizeInBytes;
  return {
    topic,
    receiveTime: toTimePoint(event.receiveTime),
    ...(event.publishTime != undefined ? { publishTime: toTimePoint(event.publishTime) } : {}),
    schemaName: event.schemaName,
    message: event.message,
    ...(sizeBytes != undefined ? { sizeBytes } : {}),
  };
}

function settleSampleBuffer(
  id: string,
  buffer: SampleBuffer,
  registry: Map<string, SampleBuffer>,
): void {
  if (buffer.settled) {
    return;
  }
  buffer.settled = true;
  clearTimeout(buffer.timer);
  registry.delete(id);
  buffer.resolve(buffer.messages);
}

function processSampleFrame(
  eventsBySubscriberId: ReadonlyMap<string, readonly Readonly<MessageEvent>[]>,
  registry: Map<string, SampleBuffer>,
): void {
  for (const [id, buffer] of registry) {
    const events = eventsBySubscriberId.get(id);
    if (!events) {
      continue;
    }
    for (const event of events) {
      if (buffer.appended.has(event)) {
        continue;
      }
      buffer.appended.add(event);
      buffer.messages.push(toRawTopicMessage(event, buffer.topic));
      if (buffer.messages.length >= buffer.limit) {
        settleSampleBuffer(id, buffer, registry);
        break;
      }
    }
  }
}

// ── 面板配置模板（提取自 autodrive-layouts.json） ──────────────
// 每种面板类型都有一套默认配置骨架，AI 创建面板时自动套用

const DEFAULT_3D_CONFIG = {
  cameraState: {
    perspective: true,
    distance: 200,
    phi: 0,
    thetaOffset: 45,
    targetOffset: [0, 0, 0],
    target: [0, 0, 0],
    targetOrientation: [0, 0, 0, 1],
    fovy: 45,
    near: 0.1,
    far: 5000,
  },
  followMode: "follow-pose",
  fixedFrame: "vehicle",
  scene: {},
  transforms: {},
  topics: {},
  layers: {},
  publish: {},
  imageMode: {},
  followTf: "vehicle",
};

const DEFAULT_IMAGE_CONFIG = {
  cameraState: {
    distance: 20,
    perspective: true,
    phi: 60,
    target: [0, 0, 0],
    targetOffset: [0, 0, 0],
    targetOrientation: [0, 0, 0, 1],
    thetaOffset: 60,
    fovy: 45,
    near: 0.5,
    far: 5000,
  },
  followMode: "follow-pose",
  scene: {},
  transforms: {},
  topics: {},
  layers: {},
  publish: {},
  imageMode: {},
};

const DEFAULT_PLOT_CONFIG = {
  paths: [] as Array<{
    timestampMethod: string;
    value: string;
    enabled: boolean;
    label?: string;
    showLine?: boolean;
    color?: string;
  }>,
  showXAxisLabels: true,
  showYAxisLabels: true,
  showLegend: false,
  legendDisplay: "floating",
  showPlotValuesInLegend: false,
  isSynced: true,
  xAxisVal: "timestamp",
  sidebarDimension: 240,
  lichtblickPanelTitle: "",
};

const DEFAULT_TABLE_CONFIG = {
  topicPath: "",
};

const DEFAULT_DYNAMIC_CHARTS_CONFIG = {
  topicPath: "",
  chartHeight: 300,
  maxChartsPerRow: 3,
  showPolygons: true,
};

const DEFAULT_TAB_CONFIG = {
  activeTabIdx: 0,
  tabs: [] as Array<{ title: string; layout: unknown }>,
};

const DEFAULT_GAUGE_CONFIG = {
  colorMap: "RED_YELLOW_GREEN",
  colorMode: "COLORMAP",
  gradient: ["#0000ff", "#ff00ff"],
  maxValue: 1,
  minValue: 0,
  path: "",
  reverse: false,
};

const DEFAULT_INDICATOR_CONFIG = {
  path: "",
  style: "bulb",
  fallbackColor: "#a0a0a0",
  fallbackLabel: "False",
  rules: [{ operator: "=", rawValue: "true", color: "#68e24a", label: "True" }],
};

const DEFAULT_RAW_MESSAGES_CONFIG = {
  diffEnabled: false,
  diffMethod: "CUSTOM",
  diffTopicPath: "",
  showFullMessageForDiff: false,
  topicPath: "",
  fontSize: undefined,
};

const DEFAULT_LOG_CONFIG = {
  searchTerms: [] as string[],
  minLogLevel: 1,
};

const DEFAULT_STATE_TRANSITIONS_CONFIG = {
  paths: [] as Array<{
    timestampMethod: string;
    value: string;
    enabled: boolean;
    label?: string;
  }>,
  isSynced: true,
};

const DEFAULT_PUBLISH_CONFIG = {
  buttonText: "Publish",
  buttonTooltip: "",
  advancedView: true,
  value: "{}",
};

const DEFAULT_PIE_CHART_CONFIG = {
  topic: "",
  field: "",
};

const DEFAULT_DIAGNOSTIC_CONFIG = {
  topicToRender: "/diagnostics",
};

const DEFAULT_TELEOP_CONFIG = {
  topic: "",
  publishTopic: "",
};

const DEFAULT_PARAMETERS_CONFIG = {
  parameters: {},
};

const DEFAULT_SOURCE_INFO_CONFIG = {};

const DEFAULT_PLAYBACK_PERF_CONFIG = {};

const DEFAULT_TOPIC_GRAPH_CONFIG = {};

const DEFAULT_BMAP_CONFIG = {};

const DEFAULT_CALL_SERVICE_CONFIG = {};

const DEFAULT_GLOBAL_VARIABLE_SLIDER_CONFIG = {};

const DEFAULT_NODE_PLAYGROUND_CONFIG = {};

// ── 面板类型 → 默认配置映射 ─────────────────────────────
const PANEL_TEMPLATES: Record<string, Record<string, unknown>> = {
  "3D": DEFAULT_3D_CONFIG,
  Image: DEFAULT_IMAGE_CONFIG,
  Plot: DEFAULT_PLOT_CONFIG,
  Table: DEFAULT_TABLE_CONFIG,
  DynamicCharts: DEFAULT_DYNAMIC_CHARTS_CONFIG,
  Tab: DEFAULT_TAB_CONFIG,
  Gauge: DEFAULT_GAUGE_CONFIG,
  Indicator: DEFAULT_INDICATOR_CONFIG,
  RawMessages: DEFAULT_RAW_MESSAGES_CONFIG,
  RawMessagesVirtual: DEFAULT_RAW_MESSAGES_CONFIG,
  RosOut: DEFAULT_LOG_CONFIG,
  StateTransitions: DEFAULT_STATE_TRANSITIONS_CONFIG,
  Publish: DEFAULT_PUBLISH_CONFIG,
  PieChart: DEFAULT_PIE_CHART_CONFIG,
  DiagnosticStatusPanel: DEFAULT_DIAGNOSTIC_CONFIG,
  DiagnosticSummary: DEFAULT_DIAGNOSTIC_CONFIG,
  Teleop: DEFAULT_TELEOP_CONFIG,
  Parameters: DEFAULT_PARAMETERS_CONFIG,
  SourceInfo: DEFAULT_SOURCE_INFO_CONFIG,
  PlaybackPerformance: DEFAULT_PLAYBACK_PERF_CONFIG,
  TopicGraph: DEFAULT_TOPIC_GRAPH_CONFIG,
  BMap: DEFAULT_BMAP_CONFIG,
  CallService: DEFAULT_CALL_SERVICE_CONFIG,
  GlobalVariableSliderPanel: DEFAULT_GLOBAL_VARIABLE_SLIDER_CONFIG,
  NodePlayground: DEFAULT_NODE_PLAYGROUND_CONFIG,
  map: DEFAULT_BMAP_CONFIG,
};

/** 根据 topic 名称推断最佳面板类型 */
function guessPanelType(topicName: string): string {
  const lower = topicName.toLowerCase();
  // 摄像头 / 图像 topic → Image
  if (/image|compressed|camera|h265|h264|mjpeg|raw_image/.test(lower)) {
    return "Image";
  }
  // 点云 / 雷达 → 3D
  if (/pointcloud|points_raw|lidar|sonar/.test(lower)) {
    return "3D";
  }
  // 雷达检测 → 3D
  if (/radar/.test(lower) && !/diagnostic/.test(lower)) {
    return "3D";
  }
  // 规划/控制/感知调试图表 → DynamicCharts
  if (/\.charts$/.test(topicName)) {
    return "DynamicCharts";
  }
  // 诊断信息 → DiagnosticStatus
  if (/\/diagnostics/.test(topicName) && !/\./.test(topicName.split("/").pop() ?? "")) {
    return "DiagnosticStatusPanel";
  }
  // 错误/事件 → Table
  if (/error|fault|warning/.test(topicName.split("/").pop() ?? "") && !/debug/.test(lower)) {
    return "Table";
  }
  // 状态机 → StateTransitions
  if (/state|transition|status/.test(lower) && !/debug/.test(lower)) {
    return "StateTransitions";
  }
  // 日志 → RosOut
  if (/rosout|log|diag/.test(lower)) {
    return "RosOut";
  }
  // 默认 Plot（最常见的数值监控场景）
  return "Plot";
}

/** 根据 topic 和面板类型生成默认配置（套用模板 + 填入 topic） */
function buildDefaultConfig(
  panelType: string,
  topicName: string,
  overrides?: Record<string, unknown>,
): Record<string, unknown> {
  // 深拷贝模板
  const template = PANEL_TEMPLATES[panelType] ?? {};
  const config = JSON.parse(JSON.stringify(template) ?? "{}") as Record<string, unknown>;

  if (!topicName) {
    return { ...config, ...overrides };
  }

  // 按面板类型填入 topic
  switch (panelType) {
    case "3D":
      (config.topics as Record<string, unknown>)[topicName] = { visible: true };
      break;
    case "Image":
      config.imageMode = { imageTopic: topicName };
      break;
    case "Plot":
      config.paths = [
        {
          timestampMethod: "receiveTime",
          value: topicName,
          enabled: true,
          label: topicName.split("/").pop() ?? topicName,
          showLine: true,
        },
      ];
      config.lichtblickPanelTitle = topicName.split("/").pop() ?? topicName;
      break;
    case "Table":
      config.topicPath = topicName;
      break;
    case "DynamicCharts":
      config.topicPath = topicName;
      break;
    case "Gauge":
      config.path = topicName;
      break;
    case "Indicator":
      config.path = topicName;
      break;
    case "RawMessages":
    case "RawMessagesVirtual":
      config.topicPath = topicName;
      break;
    case "PieChart":
      config.topic = topicName;
      break;
    case "StateTransitions":
      config.paths = [
        {
          timestampMethod: "receiveTime",
          value: topicName,
          enabled: true,
          label: topicName.split("/").pop() ?? topicName,
        },
      ];
      break;
    case "Publish":
      config.topicName = topicName;
      break;
    case "Teleop":
      config.topic = topicName;
      break;
    case "DiagnosticStatusPanel":
      config.topicToRender = topicName;
      break;
    case "DiagnosticSummary":
      config.topicToRender = topicName;
      break;
    // RosOut / Parameters / SourceInfo / PlaybackPerformance / TopicGraph / BMap / CallService / map
    // 这些面板不需要 topic 或使用默认值即可
    default:
      break;
  }

  return { ...config, ...overrides };
}

/** 将面板列表排成布局树（水平/垂直分割） */
function buildLayoutTree(
  panelIds: string[],
  direction: "row" | "column" = "column",
): unknown {
  if (panelIds.length === 0) {
    return null;
  }
  if (panelIds.length === 1) {
    return panelIds[0];
  }
  // 递归二分：first 是第一个面板，second 是剩余面板的布局树
  const mid = Math.ceil(panelIds.length / 2);
  const first = buildLayoutTree(panelIds.slice(0, mid), direction === "row" ? "column" : "row");
  const second = buildLayoutTree(panelIds.slice(mid), direction === "row" ? "column" : "row");
  return {
    first,
    second,
    direction,
    splitPercentage: 100 / panelIds.length,
  };
}

function guessTopicSemantics(topicName: string, schemaName: string | undefined): Record<string, unknown> {
  const lower = topicName.toLowerCase();
  const panelType = guessPanelType(topicName);
  let category = "numeric";
  let reason = "Fallback classification for generic numeric or structured topics";

  if (/image|camera|compressed|h26[45]|mjpeg/.test(lower)) {
    category = "image";
    reason = "Topic name suggests an image or camera stream";
  } else if (/pointcloud|points_raw|lidar|radar|sonar/.test(lower)) {
    category = "spatial";
    reason = "Topic name suggests point clouds, lidar, radar, or other spatial sensor data";
  } else if (/diagnostic|fault|warning|error/.test(lower)) {
    category = "diagnostic";
    reason = "Topic name suggests diagnostics, faults, warnings, or error reporting";
  } else if (/state|transition|status/.test(lower)) {
    category = "state";
    reason = "Topic name suggests finite-state or status-machine style data";
  } else if (/planning|control|speed|steer|brake|throttle|accel|velocity/.test(lower)) {
    category = "control";
    reason = "Topic name suggests planning or control signals";
  }

  return {
    category,
    suggestedPanelType: panelType,
    reason,
    schemaName,
  };
}

function sanitizeForTransport(value: unknown): unknown {
  if (typeof value === "function" || typeof value === "symbol") {
    return undefined;
  }
  if (value == undefined || typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeForTransport(item)).filter((item) => item !== undefined);
  }
  if (value instanceof Map) {
    return Object.fromEntries(
      [...value.entries()]
        .map(([key, item]) => [String(key), sanitizeForTransport(item)] as const)
        .filter(([, item]) => item !== undefined),
    );
  }
  if (value instanceof Set) {
    return [...value].map((item) => sanitizeForTransport(item)).filter((item) => item !== undefined);
  }
  if (typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .map(([key, item]) => [key, sanitizeForTransport(item)] as const)
        .filter(([, item]) => item !== undefined),
    );
  }
  return String(value);
}

function flattenSettingsTreeFields(
  tree: Immutable<SettingsTree> | undefined,
): Array<Record<string, unknown>> {
  if (!tree) {
    return [];
  }

  const result: Array<Record<string, unknown>> = [];

  function visitNode(path: string[], node: Immutable<SettingsTreeNode> | undefined): void {
    if (!node) {
      return;
    }

    for (const [fieldKey, field] of Object.entries(node.fields ?? {})) {
      if (!field) {
        continue;
      }
      const fullPath = [...path, fieldKey];
      const options =
        "options" in field &&
        Array.isArray((field as unknown as { options?: readonly unknown[] }).options)
          ? sanitizeForTransport((field as unknown as { options?: readonly unknown[] }).options)
          : undefined;
      result.push({
        path: fullPath,
        pathString: fullPath.join("."),
        key: fieldKey,
        label: field.label,
        input: field.input,
        value: sanitizeForTransport((field as SettingsTreeField & { value?: unknown }).value),
        readonly: field.readonly === true,
        disabled: field.disabled === true,
        error: field.error,
        help: field.help,
        tooltip: field.tooltip,
        options,
      });
    }

    for (const [childKey, childNode] of Object.entries(node.children ?? {})) {
      if (childNode) {
        visitNode([...path, childKey], childNode);
      }
    }
  }

  for (const [rootKey, rootNode] of Object.entries(tree.nodes)) {
    if (rootNode) {
      visitNode([rootKey], rootNode);
    }
  }

  return result;
}

function parseTimeInput(value: unknown): Time {
  if (typeof value === "number" && Number.isFinite(value)) {
    const sec = Math.trunc(value);
    const nsec = Math.round((value - sec) * 1_000_000_000);
    return { sec, nsec };
  }
  if (
    value != undefined &&
    typeof value === "object" &&
    typeof (value as { sec?: unknown }).sec === "number" &&
    typeof (value as { nsec?: unknown }).nsec === "number"
  ) {
    return {
      sec: (value as { sec: number }).sec,
      nsec: (value as { nsec: number }).nsec,
    };
  }
  throw new Error("Invalid time input");
}

export default function AIControlBridge(): null {
  const layoutManager = useLayoutManager();
  const actions = useCurrentLayoutActions();
  const selectedPanels = useSelectedPanels();
  const dataSourceInfo = useDataSourceInfo();
  const getMessagePipelineState = useMessagePipelineGetter();
  const subscribePipeline = useMessagePipelineSubscribe();
  const sampleRegistryRef = useRef(new Map<string, SampleBuffer>());
  const panelCatalog = usePanelCatalog();
  const extensionSettings = useExtensionCatalog(getExtensionPanelSettings);
  const panelSettingsTrees = usePanelStateStore((store) => store.settingsTrees);
  const playerSelection = usePlayerSelection();
  const selectedLayout = useCurrentLayoutSelector((state) => state.selectedLayout);
  const workspaceState = useWorkspaceStore((store) => ({
    dialogs: store.dialogs,
    sidebars: store.sidebars,
    playbackControls: store.playbackControls,
  }));
  const workspaceActions = useWorkspaceActions();

  function serializeField(field: Field): Record<string, unknown> {
    return {
      id: field.id,
      label: field.label,
      defaultValue: field.defaultValue,
      placeholder: field.placeholder,
      description: field.description,
      hasValidator: typeof field.validate === "function",
    };
  }

  function getDataSourceDescriptor(sourceId: string): Record<string, unknown> {
    const source = playerSelection.availableSources.find(
      (item) => item.id === sourceId || item.legacyIds?.includes(sourceId) === true,
    );
    if (!source) {
      throw new Error(`Unknown data source: ${sourceId}`);
    }

    return {
      id: source.id,
      legacyIds: source.legacyIds,
      type: source.type,
      displayName: source.displayName,
      iconName: source.iconName,
      description: source.description,
      docsLinks: source.docsLinks,
      disabledReason:
        typeof source.disabledReason === "string" ? source.disabledReason : undefined,
      badgeText: source.badgeText,
      hidden: source.hidden === true,
      warning: typeof source.warning === "string" ? source.warning : undefined,
      supportedFileTypes: source.supportedFileTypes,
      supportsMultiFile: source.supportsMultiFile === true,
      formConfig: source.formConfig
        ? {
            fields: source.formConfig.fields.map(serializeField),
          }
        : undefined,
    };
  }

  function validateConnectionParams(
    sourceId: string,
    params: Record<string, string | undefined> | undefined,
  ): void {
    const source = playerSelection.availableSources.find(
      (item) => item.id === sourceId || item.legacyIds?.includes(sourceId) === true,
    );
    if (!source) {
      throw new Error(`Unknown data source: ${sourceId}`);
    }

    for (const field of source.formConfig?.fields ?? []) {
      const value = params?.[field.id] ?? field.defaultValue ?? "";
      if (field.validate) {
        const error = field.validate(value);
        if (error) {
          throw error;
        }
      }
    }
  }

  function getCompletePanelConfig(panelId: string): Record<string, unknown> | undefined {
    const panelType = getPanelTypeFromId(panelId);
    const layoutConfig = actions.getCurrentLayoutState().selectedLayout?.data?.configById?.[panelId] as
      | Record<string, unknown>
      | undefined;

    const customSettingsByTopic = Object.fromEntries(
      dataSourceInfo.topics.flatMap((topic) => {
        if (!topic.schemaName) {
          return [];
        }
        const defaultConfig = extensionSettings[panelType]?.[topic.schemaName]?.defaultConfig;
        return defaultConfig == undefined ? [] : [[topic.name, defaultConfig]];
      }),
    );

    const customTopicConfig = layoutConfig?.topics as Record<string, unknown> | undefined;
    const mergedTopics =
      Object.keys(customSettingsByTopic).length === 0 && !customTopicConfig
        ? undefined
        : {
            ...customSettingsByTopic,
            ...customTopicConfig,
          };

    return mergedTopics ? { ...layoutConfig, topics: mergedTopics } : layoutConfig;
  }

  async function getPanelTypeDescriptor(panelType: string): Promise<Record<string, unknown>> {
    const panelInfo = panelCatalog.getPanelByType(panelType);
    if (!panelInfo) {
      throw new Error(`Unknown panel type: ${panelType}`);
    }

    const panelModule = await panelInfo.module();
    return {
      type: panelInfo.type,
      title: panelInfo.title,
      description: panelInfo.description,
      hasCustomToolbar: panelInfo.hasCustomToolbar === true,
      extensionNamespace: panelInfo.extensionNamespace,
      defaultConfig: sanitizeForTransport(panelModule.default.defaultConfig) ?? {},
      templateConfig: sanitizeForTransport(PANEL_TEMPLATES[panelType]),
    };
  }

  async function describePanel(panelId: string): Promise<Record<string, unknown>> {
    const panelType = getPanelTypeFromId(panelId);
    const panelDescriptor = await getPanelTypeDescriptor(panelType);
    const config = getCompletePanelConfig(panelId);
    const storedSettingsTree = panelSettingsTrees[panelId];
    const settingsTree = buildSettingsTree({
      config,
      extensionSettings,
      messagePipelineState: getMessagePipelineState,
      panelType,
      settingsTree: storedSettingsTree,
    });

    return {
      panelId,
      ...panelDescriptor,
      config: sanitizeForTransport(config) ?? {},
      hasLiveSettingsTree: storedSettingsTree != undefined,
      settingsTree: sanitizeForTransport(settingsTree),
      settingsFields: flattenSettingsTreeFields(settingsTree),
    };
  }

  function getPlaybackStatus(): Record<string, unknown> {
    const pipeline = getMessagePipelineState();
    return {
      presence: pipeline.playerState.presence,
      playerId: pipeline.playerState.playerId,
      name: pipeline.playerState.name,
      capabilities: pipeline.playerState.capabilities,
      urlState: sanitizeForTransport(pipeline.playerState.urlState),
      alerts: sanitizeForTransport(pipeline.playerState.alerts),
      activeData: sanitizeForTransport(pipeline.playerState.activeData),
      subscriptions: sanitizeForTransport(pipeline.subscriptions),
    };
  }

  function getSourceStatus(): Record<string, unknown> {
    const pipeline = getMessagePipelineState();
    const sourceId = pipeline.playerState.urlState?.sourceId;
    const source =
      typeof sourceId === "string"
        ? getDataSourceDescriptor(sourceId)
        : undefined;

    return {
      currentSourceId: sourceId,
      source,
      presence: pipeline.playerState.presence,
      playerId: pipeline.playerState.playerId,
      playerName: pipeline.playerState.name,
      profile: pipeline.playerState.profile,
      urlState: sanitizeForTransport(pipeline.playerState.urlState),
      topicCount: dataSourceInfo.topics.length,
      topicsPreview: dataSourceInfo.topics.slice(0, 20).map((topic) => ({
        name: topic.name,
        schemaName: topic.schemaName,
      })),
      capabilities: sanitizeForTransport(dataSourceInfo.capabilities),
      alerts: sanitizeForTransport(pipeline.playerState.alerts),
    };
  }

  function describeTopic(topicName: string): Record<string, unknown> {
    const topic = dataSourceInfo.topics.find((item) => item.name === topicName);
    if (!topic || !topic.schemaName) {
      throw new Error(`Topic not found or no schema: ${topicName}`);
    }

    const schema = dataSourceInfo.datatypes.get(topic.schemaName);
    if (!schema) {
      throw new Error(`Schema not found for: ${topic.schemaName}`);
    }

    function expandFields(
      defs: ReadonlyArray<{ name: string; type: string; isArray?: boolean; isComplex?: boolean }>,
      depth: number,
    ): Array<Record<string, unknown>> {
      if (depth > 3) {
        return [];
      }
      return defs.map((field) => {
        const result: Record<string, unknown> = {
          name: field.name,
          type: field.type,
          isArray: field.isArray === true,
        };
        if (field.isComplex) {
          const nested = dataSourceInfo.datatypes.get(field.type);
          if (nested) {
            result.fields = expandFields(nested.definitions, depth + 1);
          }
        }
        return result;
      });
    }

    return {
      topic: topic.name,
      schemaName: topic.schemaName,
      semantics: guessTopicSemantics(topic.name, topic.schemaName),
      fields: expandFields(schema.definitions, 0),
    };
  }

  useEffect(() => {
    const unsubscribe = subscribePipeline((state) => {
      processSampleFrame(state.messageEventsBySubscriberId, sampleRegistryRef.current);
    });
    return () => {
      unsubscribe();
    };
  }, [subscribePipeline]);

  const getPlannerContext = useCallback((): PlannerContext => {
    const pipeline = getMessagePipelineState();
    const currentData = actions.getCurrentLayoutState().selectedLayout?.data;
    const configById = (currentData?.configById ?? {}) as Record<string, Record<string, unknown>>;
    const currentPanels = Object.keys(configById)
      .filter((id) => layoutTreeContains(currentData?.layout, id))
      .map((id) => {
        const config = configById[id];
        const topics = config?.topics;
        const firstTopic =
          topics != undefined && typeof topics === "object" && !Array.isArray(topics)
            ? Object.keys(topics as Record<string, unknown>)[0]
            : undefined;
        return {
          id,
          type: getPanelTypeFromId(id),
          config,
          ...(firstTopic != undefined ? { topic: firstTopic } : {}),
        };
      });
    const layoutRevision = stableHash({
      layoutId: actions.getCurrentLayoutState().selectedLayout?.id ?? "none",
      data: currentData,
    });
    return {
      availablePanelTypes: panelCatalog.getPanels().map((panel) => panel.type),
      topicNames: dataSourceInfo.topics.map((topic) => topic.name),
      resolvePanelType: (panelInput) => {
        if (panelInput.type != undefined && panelInput.type.length > 0) {
          return { type: panelInput.type, rationale: "explicit panel type" };
        }
        const topic = panelInput.topic ?? "";
        if (topic.length === 0) {
          return undefined;
        }
        const schemaName = dataSourceInfo.topics.find((item) => item.name === topic)?.schemaName;
        if (schemaName != undefined) {
          const settings = extensionSettings as Record<
            string,
            Record<string, unknown> | undefined
          >;
          for (const [panelType, schemaMap] of Object.entries(settings)) {
            if (schemaMap?.[schemaName] != undefined) {
              return {
                type: panelType,
                rationale: `schema ${schemaName} is supported by ${panelType}`,
              };
            }
          }
        }
        return { type: guessPanelType(topic), rationale: `topic-name fallback for ${topic}` };
      },
      defaultConfig: (type, topic) => buildDefaultConfig(type, topic),
      createPanelId: (type) => getPanelIdForType(type),
      currentPanels,
      sourceRevision: `${pipeline.playerState.playerId}:${
        pipeline.playerState.urlState?.sourceId ?? "none"
      }`,
      layoutRevision,
    };
  }, [
    actions,
    dataSourceInfo.topics,
    extensionSettings,
    getMessagePipelineState,
    panelCatalog,
  ]);

  const applyLayoutPlanImpl = useCallback(
    async (plan: LayoutPlan): Promise<LayoutApplyResult> => {
      const panelIds = plan.panels.map((panel) => panel.id);
      const current = actions.getCurrentLayoutState().selectedLayout;
      const currentData = current?.data;
      if (!currentData) {
        throw new Error("No current layout data available");
      }

      // Build the new layout data independently so approving a plan never
      // rewrites the currently selected layout's panels/configs.
      const configById: Record<string, Record<string, unknown>> = {};
      for (const panel of plan.panels) {
        configById[panel.id] = panel.config;
      }
      const nextLayout = buildLayoutTree(panelIds, plan.direction);
      // Deliberately does not copy plan.userNodes: script writes are not part of
      // generated layouts.
      const nextData = {
        ...currentData,
        configById,
        layout: (nextLayout ?? currentData.layout) as never,
      };
      const saved = await layoutManager.saveNewLayout({
        name: plan.name,
        data: nextData,
        permission: "CREATOR_WRITE",
      });
      actions.setSelectedLayoutId(saved.id);
      // Layout selection updates asynchronously; yield before reading it back so
      // the report reflects the post-apply state instead of a stale closure.
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
      const selected = actions.getCurrentLayoutState().selectedLayout;
      return {
        applied: true,
        layoutId: saved.id,
        name: saved.name,
        panelIds,
        readback: {
          layoutId: saved.id,
          selectedLayoutId: selected?.id,
          selectionApplied: selected?.id === saved.id,
          persistedPanelIds: panelIds,
          panelCount: panelIds.length,
          topicCount: dataSourceInfo.topics.length,
        },
      };
    },
    [actions, dataSourceInfo.topics.length, layoutManager],
  );

  const sampleTopicMessages = useCallback(
    async (
      topic: string,
      options: { limit: number; timeoutMs: number },
    ): Promise<RawTopicMessage[]> => {
      const pipeline = getMessagePipelineState();
      const id = `ai-control-sample-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const registry = sampleRegistryRef.current;
      return await new Promise<RawTopicMessage[]>((resolve) => {
        const buffer: SampleBuffer = {
          topic,
          limit: options.limit,
          messages: [],
          appended: new WeakSet<object>(),
          resolve,
          timer: setTimeout(() => {
            settleSampleBuffer(id, buffer, registry);
          }, options.timeoutMs),
          settled: false,
        };
        registry.set(id, buffer);
        pipeline.setSubscriptions(id, [{ topic }]);
      }).finally(() => {
        getMessagePipelineState().setSubscriptions(id, []);
      });
    },
    [getMessagePipelineState],
  );

  const queryTopicMessages = useCallback(
    async (
      topic: string,
      range: { start: TimePoint; end: TimePoint },
      options: { maxMessages: number; maxBytes: number; timeoutMs: number },
    ): Promise<{ messages: RawTopicMessage[]; truncated: boolean } | undefined> => {
      const pipeline = getMessagePipelineState();
      const iterator = pipeline.getBatchIterator(topic, {
        start: range.start as Time,
        end: range.end as Time,
      });
      if (!iterator) {
        return undefined;
      }
      const messages: RawTopicMessage[] = [];
      let accumulatedBytes = 0;
      let truncated = false;
      const deadline = Date.now() + options.timeoutMs;
      try {
        while (messages.length < options.maxMessages) {
          // Stop before reading more when the byte or time budget is exhausted
          // so large images/point clouds never pile up in memory.
          if (accumulatedBytes >= options.maxBytes) {
            truncated = true;
            break;
          }
          if (Date.now() > deadline) {
            truncated = true;
            break;
          }
          const result = await iterator.next();
          if (result.done === true) {
            break;
          }
          if (result.value.type === "message-event") {
            const raw = toRawTopicMessage(result.value.msgEvent, topic);
            accumulatedBytes += raw.sizeBytes ?? 0;
            if (messages.length > 0 && accumulatedBytes > options.maxBytes) {
              truncated = true;
              break;
            }
            messages.push(raw);
          }
        }
      } finally {
        await iterator.return?.(undefined as never);
      }
      return { messages, truncated };
    },
    [getMessagePipelineState],
  );

  useEffect(() => {
    const adapterDeps: ReadOnlyAdapterDeps = {
      getMessagePipelineState,
      getAppVersion: () => ctxbridge?.getAppVersion() ?? "unknown",
      listDataSources: () =>
        playerSelection.availableSources.map((source) => ({
          id: source.id,
          type: source.type,
          displayName: source.displayName,
          description: source.description,
          supportedFileTypes: source.supportedFileTypes,
        })),
      getDataSourceStatus: () => getSourceStatus() as unknown as DataSourceStatusResult,
      sampleTopicMessages,
      queryTopicMessages,
      getPanelVisibility: (panelId: string) => {
        const data = actions.getCurrentLayoutState().selectedLayout?.data;
        if (data == undefined || data.configById[panelId] == undefined) {
          return { known: false };
        }
        return { known: true, visible: layoutTreeContains(data.layout, panelId) };
      },
      getPlannerContext,
      applyLayoutPlan: applyLayoutPlanImpl,
      getAppStatusExtras: async () => ({
        currentLayout: selectedLayout
          ? {
              id: selectedLayout.id,
              name: selectedLayout.name ?? "Untitled",
              loading: selectedLayout.loading === true,
            }
          : undefined,
        selectedPanelIds: [...selectedPanels.selectedPanelIds],
        layoutCount: (await layoutManager.getLayouts()).length,
        isBusy: layoutManager.isBusy(),
        source: getSourceStatus() as unknown as DataSourceStatusResult,
        playback: getPlaybackStatus() as unknown as PlaybackStatusResult,
        workspace: (sanitizeForTransport(workspaceState) ?? {}) as Record<string, unknown>,
      }),
    };
    const handle = async (request: {
      path: string;
      payload?: Record<string, unknown>;
    }): Promise<unknown> => {
        switch (request.path) {
          case "/__health":
            return { ready: true };
          case "/rpc":
            return await executeCapability(
              adapterDeps,
              request.payload?.capability,
              request.payload?.input,
            );
          // ── 查询 ──────────────────────────────────────────
          case "/status":
            return {
              currentLayout: selectedLayout
                ? {
                    id: selectedLayout.id,
                    name: selectedLayout.name,
                    loading: selectedLayout.loading === true,
                  }
                : undefined,
              selectedPanelIds: selectedPanels.selectedPanelIds,
              layoutCount: (await layoutManager.getLayouts()).length,
              isBusy: layoutManager.isBusy(),
              source: getSourceStatus(),
              playback: getPlaybackStatus(),
              workspace: (sanitizeForTransport(workspaceState) ?? {}) as Record<string, unknown>,
            };
          case "/topics":
            return dataSourceInfo.topics.map((topic) => ({
              name: topic.name,
              schemaName: topic.schemaName,
            }));
          case "/topic/schema": {
            const topicName = request.payload?.topic;
            if (typeof topicName !== "string" || topicName.length === 0) {
              throw new Error("Missing topic name");
            }
            const description = describeTopic(topicName);
            return {
              topic: description.topic,
              schemaName: description.schemaName,
              fields: description.fields,
            };
          }
          case "/topic/describe": {
            const topicName = request.payload?.topic;
            if (typeof topicName !== "string" || topicName.length === 0) {
              throw new Error("Missing topic name");
            }
            return describeTopic(topicName);
          }
          case "/layouts":
            return (await layoutManager.getLayouts()).map((layout) => ({
              id: layout.id,
              name: layout.name,
              permission: layout.permission,
              edited: layout.working != undefined,
            }));

          // ── 布局数据读写 ──────────────────────────────────
          case "/layout/data": {
            const current = actions.getCurrentLayoutState().selectedLayout;
            const data = current?.data;
            if (!data) {
              throw new Error("No current layout data available");
            }
            return {
              configById: data.configById,
              layout: data.layout,
              globalVariables: data.globalVariables,
              playbackConfig: data.playbackConfig,
              userNodes: data.userNodes,
              version: data.version,
            };
          }
          case "/layout/import": {
            const layoutData = request.payload as LayoutDataPayload | undefined;
            if (!layoutData) {
              throw new Error("Missing layout data in payload");
            }

            // 1. Apply configById (panel configs)
            if (layoutData.configById) {
              const configs = Object.entries(layoutData.configById).map(([id, config]) => ({
                id,
                config,
                override: true,
              }));
              if (configs.length > 0) {
                actions.savePanelConfigs({ configs });
              }
            }

            // 2. Apply layout tree
            if (layoutData.layout != undefined) {
              actions.changePanelLayout({ layout: layoutData.layout as never });
            }

            // 3. Apply global variables
            if (layoutData.globalVariables) {
              actions.overwriteGlobalVariables(
                layoutData.globalVariables as Record<string, unknown> as never,
              );
            }

            // 4. Apply playback config
            if (layoutData.playbackConfig) {
              actions.setPlaybackConfig(layoutData.playbackConfig);
            }

            // 5. Apply user nodes
            if (layoutData.userNodes) {
              actions.setUserScripts(layoutData.userNodes as never);
            }

            return {
              imported: true,
              panelCount: layoutData.configById
                ? Object.keys(layoutData.configById).length
                : 0,
            };
          }

          // ── 布局管理 ────────────────────────────────────
          case "/layout/apply": {
            const layoutId = request.payload?.layoutId;
            if (typeof layoutId !== "string" || layoutId.length === 0) {
              throw new Error("Missing layoutId");
            }
            actions.setSelectedLayoutId(
              layoutId as Parameters<typeof actions.setSelectedLayoutId>[0],
            );
            return { layoutId };
          }
          case "/layout/create": {
            const name =
              typeof request.payload?.name === "string" && request.payload.name.length > 0
                ? request.payload.name
                : "AI Layout";
            const current = actions.getCurrentLayoutState().selectedLayout;
            const data = current?.data;
            if (!data) {
              throw new Error("No current layout data available");
            }
            const layout = await layoutManager.saveNewLayout({
              name,
              data,
              permission: "CREATOR_WRITE",
            });
            actions.setSelectedLayoutId(layout.id);
            return { layoutId: layout.id, name: layout.name };
          }

          // ── Panel 操作 ─────────────────────────────────────
          case "/panel/add": {
            const panelType = request.payload?.type;
            if (typeof panelType !== "string" || panelType.length === 0) {
              throw new Error("Missing panel type");
            }
            const panelId = getPanelIdForType(panelType);
            actions.addPanel({
              id: panelId,
              config: (request.payload?.config as Record<string, unknown>) ?? {},
            });
            return { panelId, type: panelType };
          }
          case "/panel/remove": {
            const panelId = request.payload?.panelId;
            if (typeof panelId !== "string" || panelId.length === 0) {
              throw new Error("Missing panelId");
            }
            const current = actions.getCurrentLayoutState().selectedLayout;
            const data = current?.data;
            if (!data?.layout) {
              throw new Error("No current layout");
            }

            // 从 layout tree 中找到 panel 的路径
            function findPanelPath(
              node: unknown,
              targetId: string,
              path: string[] = [],
            ): string[] | null {
              if (node === targetId) {
                return path;
              }
              if (node != null && typeof node === "object") {
                const n = node as Record<string, unknown>;
                for (const key of ["first", "second"]) {
                  const child = n[key];
                  if (child != undefined) {
                    const result = findPanelPath(child, targetId, [...path, key]);
                    if (result) {
                      return result;
                    }
                  }
                }
              }
              return null;
            }

            const path = findPanelPath(data.layout, panelId);
            if (!path) {
              throw new Error(`Panel ${panelId} not found in layout`);
            }
            actions.closePanel({
              root: data.layout as never,
              path: path as never,
            });
            return { removed: panelId };
          }
          case "/panel/config": {
            const panelId = request.payload?.panelId;
            if (typeof panelId !== "string" || panelId.length === 0) {
              throw new Error("Missing panelId");
            }
            const current = actions.getCurrentLayoutState().selectedLayout;
            const configById = current?.data?.configById;
            if (!configById) {
              throw new Error("No current layout data");
            }

            const newConfig = request.payload?.config;
            if (newConfig != undefined) {
              // SET: update panel config
              const existingConfig = configById[panelId] ?? {};
              actions.savePanelConfigs({
                configs: [
                  {
                    id: panelId,
                    config: { ...existingConfig, ...(newConfig as Record<string, unknown>) },
                    override: true,
                  },
                ],
              });
              return { panelId, config: { ...existingConfig, ...(newConfig as Record<string, unknown>) } };
            }

            // GET: return current panel config
            const config = configById[panelId];
            if (!config) {
              throw new Error(`Panel ${panelId} not found in configById`);
            }
            return { panelId, config, type: getPanelTypeFromId(panelId) };
          }
          case "/panel/schema": {
            const panelType = request.payload?.type;
            if (typeof panelType !== "string" || panelType.length === 0) {
              throw new Error("Missing panel type");
            }
            return await getPanelTypeDescriptor(panelType);
          }
          case "/panel/describe": {
            const panelId = request.payload?.panelId;
            if (typeof panelId !== "string" || panelId.length === 0) {
              throw new Error("Missing panelId");
            }
            return await describePanel(panelId);
          }
          case "/panel/settings-fields": {
            const panelId = request.payload?.panelId;
            if (typeof panelId !== "string" || panelId.length === 0) {
              throw new Error("Missing panelId");
            }
            const description = await describePanel(panelId);
            return {
              panelId,
              type: description.type,
              settingsFields: description.settingsFields,
            };
          }
          case "/panel/settings-set": {
            const panelId = request.payload?.panelId;
            if (typeof panelId !== "string" || panelId.length === 0) {
              throw new Error("Missing panelId");
            }
            const pathValue = request.payload?.path;
            const fieldPath = Array.isArray(pathValue)
              ? pathValue
              : typeof pathValue === "string"
                ? pathValue.split(".").filter(Boolean)
                : undefined;
            if (!fieldPath || fieldPath.some((item) => typeof item !== "string")) {
              throw new Error("Missing settings field path");
            }
            const description = await describePanel(panelId);
            const targetField = (description.settingsFields as Array<{ path: string[] }>).find(
              (field) => JSON.stringify(field.path) === JSON.stringify(fieldPath),
            );
            if (!targetField) {
              throw new Error(`Settings field not found: ${fieldPath.join(".")}`);
            }
            const storedSettingsTree = panelSettingsTrees[panelId];
            if (!storedSettingsTree || typeof storedSettingsTree.actionHandler !== "function") {
              throw new Error(`Panel ${panelId} settings tree does not support updates`);
            }
            const input = request.payload?.input ?? (targetField as { input?: string }).input;
            storedSettingsTree.actionHandler({
              action: "update",
              payload: {
                path: fieldPath,
                input,
                value: request.payload?.value,
              },
            } as never);
            return {
              applied: true,
              panelId,
              path: fieldPath,
              panel: await describePanel(panelId),
            };
          }
          case "/panel/settings-action": {
            const panelId = request.payload?.panelId;
            if (typeof panelId !== "string" || panelId.length === 0) {
              throw new Error("Missing panelId");
            }
            const storedSettingsTree = panelSettingsTrees[panelId];
            if (!storedSettingsTree) {
              throw new Error(`Panel ${panelId} does not expose a live settings tree`);
            }
            const actionHandler = storedSettingsTree.actionHandler;
            if (typeof actionHandler !== "function") {
              throw new Error(`Panel ${panelId} settings tree does not support actions`);
            }
            const action = request.payload?.action;
            if (typeof action !== "object" || action == undefined) {
              throw new Error("Missing settings action");
            }
            actionHandler(action as never);
            return {
              applied: true,
              panelId,
              action: sanitizeForTransport(action),
              panel: await describePanel(panelId),
            };
          }
          case "/panel/select": {
            const panelIds = Array.isArray(request.payload?.panelIds)
              ? request.payload?.panelIds
              : request.payload?.panelId != undefined
                ? [request.payload.panelId]
                : undefined;
            if (!Array.isArray(panelIds) || panelIds.some((value) => typeof value !== "string")) {
              throw new Error("Missing panelId or panelIds");
            }
            selectedPanels.setSelectedPanelIds(panelIds as string[]);
            return {
              selectedPanelIds: panelIds,
            };
          }

          // ── 探查 ────────────────────────────────────────
          case "/inspect":
            return {
              selectedPanelIds: selectedPanels.selectedPanelIds,
              panels: panelCatalog.getPanels().map((panel) => ({
                type: panel.type,
                title: panel.title,
                description: panel.description,
              })),
              dataSource: {
                playerId: dataSourceInfo.playerId,
                topics: dataSourceInfo.topics.length,
                capabilities: dataSourceInfo.capabilities,
              },
            };
          case "/playback/status":
            return getPlaybackStatus();
          case "/playback/play": {
            const pipeline = getMessagePipelineState();
            pipeline.startPlayback?.();
            return getPlaybackStatus();
          }
          case "/playback/pause": {
            const pipeline = getMessagePipelineState();
            pipeline.pausePlayback?.();
            return getPlaybackStatus();
          }
          case "/playback/seek": {
            const pipeline = getMessagePipelineState();
            pipeline.seekPlayback?.(parseTimeInput(request.payload?.time));
            return getPlaybackStatus();
          }
          case "/playback/play-until": {
            const pipeline = getMessagePipelineState();
            pipeline.playUntil?.(parseTimeInput(request.payload?.time));
            return getPlaybackStatus();
          }
          case "/playback/speed": {
            const speed = request.payload?.speed;
            if (typeof speed !== "number" || !Number.isFinite(speed)) {
              throw new Error("Missing playback speed");
            }
            const pipeline = getMessagePipelineState();
            pipeline.setPlaybackSpeed?.(speed);
            return getPlaybackStatus();
          }
          case "/workspace/state":
            return sanitizeForTransport(workspaceState) ?? {};
          case "/workspace/sidebar": {
            const side = request.payload?.side;
            if (side !== "left" && side !== "right") {
              throw new Error("Missing sidebar side");
            }
            const item = request.payload?.item;
            const open = request.payload?.open;
            const size = request.payload?.size;
            const sidebar = workspaceActions.sidebarActions[side];
            if (typeof open === "boolean") {
              sidebar.setOpen(open);
            }
            if (typeof item === "string" || item === undefined) {
              if (item !== undefined) {
                sidebar.selectItem(item as never);
              }
            }
            if (typeof size === "number") {
              sidebar.setSize(size);
            }
            return sanitizeForTransport(workspaceState) ?? {};
          }
          case "/workspace/dialog": {
            const dialog = request.payload?.dialog;
            const action = request.payload?.action;
            if (dialog === "dataSource") {
              if (action === "close") {
                workspaceActions.dialogActions.dataSource.close();
              } else if (action === "open") {
                const item = request.payload?.item;
                if (typeof item !== "string") {
                  throw new Error("Missing data source dialog item");
                }
                workspaceActions.dialogActions.dataSource.open(item as never);
              } else {
                throw new Error("Unsupported dialog action");
              }
            } else if (dialog === "preferences") {
              if (action === "close") {
                workspaceActions.dialogActions.preferences.close();
              } else if (action === "open") {
                workspaceActions.dialogActions.preferences.open(
                  request.payload?.initialTab as never,
                );
              } else {
                throw new Error("Unsupported dialog action");
              }
            } else {
              throw new Error("Unsupported dialog");
            }
            return sanitizeForTransport(workspaceState) ?? {};
          }
          case "/workspace/open-panel-settings":
            workspaceActions.openPanelSettings();
            return sanitizeForTransport(workspaceState) ?? {};
          case "/workspace/open-layout-browser":
            workspaceActions.openLayoutBrowser();
            return sanitizeForTransport(workspaceState) ?? {};

          case "/capabilities":
            return {
              ...buildCapabilityManifest({
                appVersion: adapterDeps.getAppVersion(),
                capabilities: implementedCapabilityVersions(),
              }),
              version: 1,
              desktop: {
                transport: "http-json",
                host: "127.0.0.1",
                port: "LICHTBLICK_AI_PORT|52631",
              },
              endpoints: [
                "/rpc",
                "/status",
                "/topics",
                "/topic/schema",
                "/topic/describe",
                "/layouts",
                "/layout/data",
                "/layout/import",
                "/layout/apply",
                "/layout/create",
                "/layout/quick-create",
                "/panel/add",
                "/panel/remove",
                "/panel/config",
                "/panel/schema",
                "/panel/describe",
                "/panel/settings-fields",
                "/panel/settings-set",
                "/panel/settings-action",
                "/panel/select",
                "/panel/templates",
                "/panel/create-for-topic",
                "/inspect",
                "/playback/status",
                "/playback/play",
                "/playback/pause",
                "/playback/seek",
                "/playback/play-until",
                "/playback/speed",
                "/workspace/state",
                "/workspace/sidebar",
                "/workspace/dialog",
                "/workspace/open-panel-settings",
                "/workspace/open-layout-browser",
                "/sources",
                "/source/status",
                "/source/schema",
                "/source/connect",
                "/desktop/open-files",
              ],
              panelTypes: panelCatalog.getPanels().map((panel) => panel.type),
              dataSourceIds: playerSelection.availableSources.map((source) => source.id),
            };

          case "/sources":
            return playerSelection.availableSources.map((source) =>
              getDataSourceDescriptor(source.id),
            );

          case "/source/status":
            return getSourceStatus();

          case "/source/schema": {
            const sourceId = request.payload?.sourceId;
            if (typeof sourceId !== "string" || sourceId.length === 0) {
              throw new Error("Missing sourceId");
            }
            return getDataSourceDescriptor(sourceId);
          }

          case "/source/connect": {
            const sourceId = request.payload?.sourceId;
            if (typeof sourceId !== "string" || sourceId.length === 0) {
              throw new Error("Missing sourceId");
            }
            const params = request.payload?.params as Record<string, string | undefined> | undefined;
            validateConnectionParams(sourceId, params);
            await playerSelection.selectSource(sourceId, {
              type: "connection",
              params,
            });
            return {
              connected: true,
              status: getSourceStatus(),
              params,
            };
          }

          // ── 模板与自动布局 ──────────────────────────────
          case "/panel/templates": {
            return {
              templates: PANEL_TEMPLATES,
              // topic → panelType 推断规则
              typeHints: {
                image: "Image",
                camera: "Image",
                compressed: "Image",
                h265: "Image",
                h264: "Image",
                pointcloud: "3D",
                lidar: "3D",
                radar: "3D",
                charts: "DynamicCharts",
                error: "Table",
                fault: "Table",
                diagnostic: "DiagnosticStatusPanel",
                state: "StateTransitions",
                log: "RosOut",
                rosout: "RosOut",
                speed: "Plot",
                velocity: "Plot",
                acceleration: "Plot",
                steering: "Plot",
                brake: "Plot",
                throttle: "Plot",
                control: "Plot",
                planning: "Plot",
                perception: "3D",
                gps: "Plot",
                temperature: "Plot",
                pressure: "Plot",
                voltage: "Plot",
                current: "Plot",
                power: "Plot",
                cpu: "Plot",
                memory: "Plot",
                latency: "Plot",
                distance: "Plot",
                angle: "Plot",
              },
            };
          }

          case "/panel/create-for-topic": {
            // 根据 topic 自动创建面板（参考 autodrive-layouts.json 配置模式）
            const topicName = request.payload?.topic;
            if (typeof topicName !== "string" || topicName.length === 0) {
              throw new Error("Missing topic");
            }
            const panelType =
              typeof request.payload?.type === "string" && request.payload.type.length > 0
                ? request.payload.type
                : guessPanelType(topicName);

            const panelId = getPanelIdForType(panelType);
            const config = buildDefaultConfig(
              panelType,
              topicName,
              request.payload?.config as Record<string, unknown> | undefined,
            );

            actions.addPanel({ id: panelId, config });
            return { panelId, type: panelType, topic: topicName, config };
          }

          case "/layout/quick-create": {
            // 快速创建布局：指定面板列表和布局名，自动配置并保存
            const name =
              typeof request.payload?.name === "string" && request.payload.name.length > 0
                ? request.payload.name
                : "AI Debug Layout";

            // 面板定义：{type, topic, config?}
            const panelDefs = (request.payload?.panels as Array<{
              type?: string;
              topic?: string;
              config?: Record<string, unknown>;
            }>) ?? [];

            if (panelDefs.length === 0) {
              throw new Error("Missing panels definition");
            }

            // 1. 为每个面板生成 config
            const configById: Record<string, Record<string, unknown>> = {};
            const panelIds: string[] = [];

            for (const def of panelDefs) {
              const topic = def.topic ?? "";
              const panelType = def.type ?? guessPanelType(topic);
              const panelId = getPanelIdForType(panelType);
              configById[panelId] = buildDefaultConfig(panelType, topic, def.config);
              panelIds.push(panelId);
            }

            // 2. 构建布局树
            const layoutDirection =
              typeof request.payload?.direction === "string"
                ? (request.payload.direction as "row" | "column")
                : "column";
            const layout = buildLayoutTree(panelIds, layoutDirection);

            // 3. 应用 configById
            const configs = Object.entries(configById).map(([id, config]) => ({
              id,
              config,
              override: true,
            }));
            if (configs.length > 0) {
              actions.savePanelConfigs({ configs });
            }

            // 4. 应用 layout tree
            if (layout != null) {
              actions.changePanelLayout({ layout: layout as never });
            }

            // 5. 保存为新布局
            const current = actions.getCurrentLayoutState().selectedLayout;
            const data = current?.data;
            if (data) {
              const layout = await layoutManager.saveNewLayout({
                name,
                data,
                permission: "CREATOR_WRITE",
              });
              actions.setSelectedLayoutId(layout.id);
              return {
                layoutId: layout.id,
                name: layout.name,
                panelCount: panelIds.length,
                panels: panelIds.map((id) => ({ id, type: getPanelTypeFromId(id) })),
              };
            }

            return {
              name,
              panelCount: panelIds.length,
              panels: panelIds.map((id) => ({ id, type: getPanelTypeFromId(id) })),
            };
          }
          default:
            throw new Error(`Unsupported AI control path: ${request.path}`);
        }
      };
    window.__lichtblickAIControl = {
      handle,
      call: async (capability, input) =>
        await executeCapability(adapterDeps, capability, input),
      listTools: () =>
        listImplementedCapabilities()
          .filter((capability) => capability.mode === "read")
          .map((capability) => ({
            id: capability.id,
            name: capability.id.replace(/[^A-Za-z0-9_-]/g, "_"),
            summary: capability.summary,
            inputSchema: capability.inputSchema,
          })),
    };

    let unregisterAIControl: (() => void) | undefined;
    if (desktopBridge != undefined) {
      unregisterAIControl = desktopBridge.addAIControlRequestListener(
        ({ requestId, request }) => {
          void handle(request).then(
            (response) => {
              desktopBridge.sendAIControlResponse(requestId, response);
            },
            (error: unknown) => {
              desktopBridge.sendAIControlResponse(requestId, {
                ok: false,
                error: {
                  code: "INTERNAL_ERROR",
                  message: error instanceof Error ? error.message : String(error),
                  retryable: false,
                },
              });
            },
          );
        },
      );
    }

    return () => {
      unregisterAIControl?.();
      delete window.__lichtblickAIControl;
    };
  }, [
    actions,
    dataSourceInfo.capabilities,
    dataSourceInfo.datatypes,
    dataSourceInfo.playerId,
    dataSourceInfo.topics,
    extensionSettings,
    getMessagePipelineState,
    getPlannerContext,
    applyLayoutPlanImpl,
    layoutManager,
    panelCatalog,
    panelSettingsTrees,
    playerSelection,
    queryTopicMessages,
    sampleTopicMessages,
    selectedLayout,
    selectedPanels.selectedPanelIds,
    workspaceActions,
    workspaceState,
  ]);

  return null;
}
