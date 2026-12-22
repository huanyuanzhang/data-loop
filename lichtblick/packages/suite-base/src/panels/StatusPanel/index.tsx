// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { Box, Tooltip, Typography, useTheme } from "@mui/material";
import { useMemo } from "react";

import { useMessagesByTopic } from "@lichtblick/suite-base/PanelAPI";
import Panel from "@lichtblick/suite-base/components/Panel";
import PanelToolbar from "@lichtblick/suite-base/components/PanelToolbar";
import { SaveConfig } from "@lichtblick/suite-base/types/panels";

export type StatusPanelConfig = Record<string, never>;
export type Status = "normal" | "warning" | "fault" | "pending";
type MessageRecord = Record<string, unknown>;

export type DiagnosticDetail = { key: string; value: string; unit?: string };

type PanelItemBase = {
  id: string;
  section: string;
  label: string;
  value: string;
  details: DiagnosticDetail[];
  parentName?: string;
  updatedAtUs?: number;
};

export type StatusItem = PanelItemBase & {
  kind: "status";
  status: Status;
  reason: string;
};

export type InfoItem = PanelItemBase & { kind: "info" };
export type PanelItem = StatusItem | InfoItem;

export type StatusSection = {
  id: string;
  title: string;
  description: string;
  items: PanelItem[];
};

export type StatusPanelData = {
  sections: StatusSection[];
  vehicleId?: string;
  rulesetVersion?: string;
};

const SUMMARY_TOPIC = "/diagnose_bridge_msg";
const CATEGORY_TITLE_WIDTH = 100;
const STATUS_ITEM_WIDTH = 160;
const INFO_ITEM_WIDTH = 250;
const DISPLAY_VALUE_MAX_LENGTH = 1_000;
const DISPLAY_VALUE_ELLIPSIS = "...";

type ItemMeta = { id: string; section: string; label: string };

const SENSOR_META: ItemMeta = {
  id: "sensor_vehicle",
  section: "车辆与传感器",
  label: "车辆与传感器",
};
const MODULE_META: ItemMeta = { id: "module_node", section: "模块节点", label: "模块节点" };
const FUNCTION_META: ItemMeta = { id: "function_status", section: "功能状态", label: "功能状态" };
const SYSTEM_META: ItemMeta = { id: "system_resource", section: "系统资源", label: "系统资源" };
const RECORD_META: ItemMeta = { id: "record", section: "记录", label: "记录" };
const INFO_META: ItemMeta = { id: "vehicle_info", section: "车辆信息", label: "车辆信息" };
const UNKNOWN_META: ItemMeta = { id: "unknown", section: "其他诊断", label: "未知项目" };

const CATEGORY_META: Record<number, ItemMeta> = {
  0: SENSOR_META,
  1: MODULE_META,
  2: SYSTEM_META,
  3: FUNCTION_META,
  4: RECORD_META,
  5: INFO_META,
  6: UNKNOWN_META,
};

const TYPE_META: Record<number, ItemMeta> = {
  0: SENSOR_META,
  1: SENSOR_META,
  2: SENSOR_META,
  3: SENSOR_META,
  4: SENSOR_META,
  5: SENSOR_META,
  6: MODULE_META,
  7: MODULE_META,
  8: MODULE_META,
  9: MODULE_META,
  10: MODULE_META,
  11: MODULE_META,
  12: SYSTEM_META,
  13: FUNCTION_META,
  14: FUNCTION_META,
  15: RECORD_META,
  16: INFO_META,
  17: INFO_META,
  18: INFO_META,
  19: INFO_META,
};

// The backend currently sends the semantic name as well. Prefer it because newer
// ItemType values have been added and some deployed enum numbers shifted.
const NAME_META: Record<string, ItemMeta> = {
  CAMERA: SENSOR_META,
  OBU: SENSOR_META,
  PBOX: SENSOR_META,
  DOMAIN_CONTROL: SENSOR_META,
  EBS_VEHICLE_MASS: SENSOR_META,
  EHPS: SENSOR_META,
  CANBUS: MODULE_META,
  MAP: MODULE_META,
  LOCALIZATION: MODULE_META,
  NN: MODULE_META,
  EM: MODULE_META,
  PNC: MODULE_META,
  CPU_STATUS: SYSTEM_META,
  PLATOON: FUNCTION_META,
  PLATOON_INFO: FUNCTION_META,
  PLATOON_ERROR: FUNCTION_META,
  MRC: FUNCTION_META,
  RECORD_DATA: RECORD_META,
  SOFTWARE_VERSION: INFO_META,
  LEADER_VEHICLE_LEN: INFO_META,
  LEADER_VEHICLE_MASS: INFO_META,
};

const TYPE_NAMES: Record<string, number> = {
  CAMERA: 0,
  OBU: 1,
  PBOX: 2,
  DOMAIN_CONTROL: 3,
  EBS_VEHICLE_MASS: 4,
  EHPS: 5,
  CANBUS: 6,
  MAP: 7,
  LOCALIZATION: 8,
  NN: 9,
  EM: 10,
  PNC: 11,
  CPU_STATUS: 12,
  PLATOON: 13,
  MRC: 14,
  RECORD_DATA: 15,
  SOFTWARE_VERSION: 16,
};

const STATUS_META: Record<Status, { label: string; color: string }> = {
  fault: { label: "故障", color: "#ff6d72" },
  warning: { label: "预警", color: "#efbd54" },
  normal: { label: "正常", color: "#56d37d" },
  pending: { label: "待接入", color: "#9aa9b7" },
};

function asRecord(value: unknown): MessageRecord | undefined {
  return value != undefined && typeof value === "object" && !Array.isArray(value)
    ? (value as MessageRecord)
    : undefined;
}

function asRecordArray(value: unknown): MessageRecord[] {
  return Array.isArray(value)
    ? value.map(asRecord).filter((item): item is MessageRecord => item != undefined)
    : [];
}

function asFiniteNumber(value: unknown): number | undefined {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : undefined;
  }
  if (typeof value === "bigint") {
    const numberValue = Number(value);
    return Number.isFinite(numberValue) ? numberValue : undefined;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const numberValue = Number(value);
    return Number.isFinite(numberValue) ? numberValue : undefined;
  }
  return undefined;
}

function displayValue(value: unknown, fallback = ""): string {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Number.isInteger(value) ? String(value) : value.toFixed(1);
  }
  if (typeof value === "bigint" || typeof value === "boolean" || typeof value === "string") {
    return String(value);
  }

  return fallback;
}

function truncateDisplayValue(value: string): string {
  const characters = Array.from(value);
  if (characters.length <= DISPLAY_VALUE_MAX_LENGTH) {
    return value;
  }

  return `${characters
    .slice(0, DISPLAY_VALUE_MAX_LENGTH - DISPLAY_VALUE_ELLIPSIS.length)
    .join("")}${DISPLAY_VALUE_ELLIPSIS}`;
}

function normalizeName(value: unknown): string {
  return displayValue(value)
    .toUpperCase()
    .replace(/^ITEM_TYPE\./, "");
}

function normalizeItemType(value: unknown): number | undefined {
  const name = normalizeName(value);
  return TYPE_NAMES[name] ?? asFiniteNumber(value);
}

function getItemMeta(item: MessageRecord): {
  category: number | undefined;
  type: number | undefined;
  name: string;
  meta: ItemMeta;
} {
  const category = asFiniteNumber(item.category);
  const name = normalizeName(item.name);
  const type = normalizeItemType(item.type);
  return {
    category,
    type,
    name,
    meta: CATEGORY_META[category ?? -1] ?? NAME_META[name] ?? TYPE_META[type ?? -1] ?? UNKNOWN_META,
  };
}

function normalizeDiagnosticStatus(value: unknown): Status {
  if (typeof value === "string") {
    switch (value.toUpperCase()) {
      case "DIAG_NORMAL":
      case "NORMAL":
        return "normal";
      case "DIAG_WARNING":
      case "WARNING":
      case "WARN":
        return "warning";
      case "DIAG_ERROR":
      case "DIAG_FAULT":
      case "FAULT":
      case "ERROR":
        return "fault";
      case "DIAG_PENDING":
      case "PENDING":
      case "DIAG_UNKNOWN":
      case "UNKNOWN":
      default:
        return "pending";
    }
  }

  return (
    ({ 1: "normal", 2: "warning", 3: "fault", 4: "pending" } as Record<number, Status>)[
      asFiniteNumber(value) ?? 0
    ] ?? "pending"
  );
}

function isInfoKind(value: unknown): boolean {
  if (typeof value === "string") {
    return value.toUpperCase() === "ITEM_INFO" || value.toUpperCase() === "INFO";
  }
  return asFiniteNumber(value) === 2;
}

function formatUpdatedAtUs(updatedAtUs: number | undefined): string | undefined {
  if (updatedAtUs == undefined || updatedAtUs <= 0) {
    return undefined;
  }
  const date = new Date(Math.floor(updatedAtUs / 1_000));
  return Number.isNaN(date.getTime()) ? String(updatedAtUs) : date.toLocaleString();
}

function makeDetails(item: MessageRecord): DiagnosticDetail[] {
  const details: DiagnosticDetail[] = [];
  const socId = displayValue(item.soc_id);
  if (socId !== "") {
    details.push({ key: "SOC ID", value: socId });
  }
  return details;
}

function getParentName(item: MessageRecord): string | undefined {
  const parentName = displayValue(item.parent_name ?? item.parentName).trim();
  return parentName === "" ? undefined : parentName;
}

/** Converts the flat VehicleDiagnosticSummary from /diagnose_bridge_msg into the panel view model. */
export function buildSummaryPanelData(message: unknown): StatusPanelData | undefined {
  const summary = asRecord(message);
  if (!summary || !Array.isArray(summary.items)) {
    return undefined;
  }

  const sectionMap = new Map<string, StatusSection>();
  for (const [itemIndex, item] of asRecordArray(summary.items).entries()) {
    const { type, meta } = getItemMeta(item);
    let section = sectionMap.get(meta.id);
    if (!section) {
      section = { id: meta.id, title: meta.section, description: "", items: [] };
      sectionMap.set(meta.id, section);
    }

    const itemName = displayValue(item.name, meta.label);
    const socId = displayValue(item.soc_id);
    const itemId = `${meta.id}:${type ?? "unknown"}:${socId || itemName}:${itemIndex}`;
    const stampUs = asFiniteNumber(item.stamp_us);
    const parentName = getParentName(item);
    const common = {
      id: itemId,
      section: meta.section,
      label: itemName,
      value: displayValue(item.value),
      details: makeDetails(item),
      parentName,
      updatedAtUs: stampUs,
    };

    if (isInfoKind(item.kind)) {
      section.items.push({ kind: "info", ...common });
      continue;
    }

    const status = normalizeDiagnosticStatus(item.status);
    section.items.push({
      kind: "status",
      ...common,
      status,
      reason: status === "normal" ? "" : displayValue(item.reason),
    });
  }

  return {
    sections: [...sectionMap.values()],
    vehicleId: displayValue(summary.vehicle_id) || undefined,
    rulesetVersion: displayValue(summary.ruleset_version) || undefined,
  };
}

function hasItemDetails(item: PanelItem): boolean {
  return (
    item.details.length > 0 ||
    item.updatedAtUs != undefined ||
    (item.kind === "status" && item.reason !== "")
  );
}

function StatusDot({ status }: { status: Status }): React.JSX.Element {
  const meta = STATUS_META[status];
  return (
    <Box
      aria-label={meta.label}
      component="span"
      role="img"
      sx={{ backgroundColor: meta.color, borderRadius: "50%", flex: "none", height: 8, width: 8 }}
    />
  );
}

function DiagnosticItemTooltip({ item }: { item: PanelItem }): React.JSX.Element {
  const updatedAt = formatUpdatedAtUs(item.updatedAtUs);
  const displayedValue = truncateDisplayValue(item.value);
  return (
    <Box
      sx={{
        display: "grid",
        gap: 0.35,
        minWidth: 0,
        maxWidth: "100%",
        overflowWrap: "anywhere",
        wordBreak: "break-word",
      }}
    >
      <Typography sx={{ fontSize: 12, fontWeight: 700, minWidth: 0, overflowWrap: "anywhere" }}>
        {item.label}
      </Typography>
      {item.kind === "status" && item.reason !== "" && (
        <Typography
          sx={{
            color: STATUS_META[item.status].color,
            fontSize: 11,
            fontWeight: 700,
            minWidth: 0,
            overflowWrap: "anywhere",
          }}
        >
          {item.reason}
        </Typography>
      )}
      {item.value !== "" && (
        <Typography
          color="text.secondary"
          sx={{ fontSize: 10, minWidth: 0, overflowWrap: "anywhere" }}
        >
          当前值：{displayedValue}
        </Typography>
      )}
      {item.details.map((detail, index) => (
        <Typography
          key={`${detail.key}-${index}`}
          color="text.secondary"
          sx={{ fontSize: 10, minWidth: 0, overflowWrap: "anywhere" }}
        >
          {detail.key || "详情"}：{detail.value}
          {detail.unit ? ` ${detail.unit}` : ""}
        </Typography>
      ))}
      {updatedAt != undefined && (
        <Typography
          color="text.secondary"
          sx={{ fontSize: 10, minWidth: 0, overflowWrap: "anywhere" }}
        >
          更新时间：{updatedAt}
        </Typography>
      )}
    </Box>
  );
}

function PanelItemView({ item }: { item: PanelItem }): React.JSX.Element {
  const clickable =
    item.kind === "status" ? item.reason !== "" || item.value !== "" : hasItemDetails(item);
  const displayedValue = truncateDisplayValue(item.value);
  const content = (
    <Box
      sx={{
        alignItems: "center",
        cursor: "default",
        display: item.kind === "status" ? "flex" : "inline-flex",
        gap: 0.5,
        ...(item.kind === "info"
          ? {
              columnGap: 0,
            }
          : {}),
        minHeight: 26,
        minWidth: item.kind === "status" ? 0 : INFO_ITEM_WIDTH,
        maxWidth: item.kind === "status" ? "100%" : undefined,
        width:
          item.kind === "status" && item.value !== ""
            ? "max-content"
            : item.kind === "status"
              ? STATUS_ITEM_WIDTH
              : "auto",
        flex:
          item.kind === "status"
            ? item.value !== ""
              ? "0 1 auto"
              : `0 0 ${STATUS_ITEM_WIDTH}px`
            : "0 0 auto",
        paddingX: 0.75,
        paddingY: 0.35,
        ...(item.kind === "info" ? { marginRight: 1.5 } : {}),
        "&:hover": { backgroundColor: "action.hover" },
      }}
    >
      {item.kind === "status" ? (
        <>
          <StatusDot status={item.status} />
          <Typography
            sx={{
              fontSize: 11,
              fontWeight: 600,
              overflowWrap: "break-word",
              minWidth: 0,
              lineHeight: 1.2,
              whiteSpace: "normal",
            }}
          >
            {item.value === "" ? item.label : `${item.label}：${displayedValue}`}
          </Typography>
        </>
      ) : (
        <>
          <Typography
            sx={{
              color: "text.primary",
              fontSize: 11,
              fontWeight: 600,
              minWidth: 0,
              whiteSpace: "nowrap",
            }}
          >
            {item.label}：
          </Typography>
          <Typography
            sx={{
              fontSize: 11,
              fontWeight: 600,
              justifySelf: "start",
              textAlign: "left",
              whiteSpace: "nowrap",
            }}
          >
            {displayedValue}
          </Typography>
        </>
      )}
    </Box>
  );

  return !clickable ? (
    content
  ) : (
    <Tooltip
      arrow
      placement="top-start"
      title={<DiagnosticItemTooltip item={item} />}
      disableFocusListener
      disableTouchListener
      slotProps={{
        popper: {
          modifiers: [
            {
              name: "flip",
              options: {
                fallbackPlacements: ["bottom-start", "top-end", "bottom-end"],
                padding: 8,
              },
            },
            {
              name: "preventOverflow",
              options: { boundary: "viewport", padding: 8 },
            },
          ],
        },
      }}
    >
      {content}
    </Tooltip>
  );
}

type ParentItemGroup = { parentName?: string; items: PanelItem[] };

function groupItemsByParent(items: PanelItem[]): ParentItemGroup[] {
  const groups: ParentItemGroup[] = [];
  const namedGroups = new Map<string, ParentItemGroup>();
  for (const item of items) {
    if (item.parentName == undefined) {
      groups.push({ items: [item] });
      continue;
    }
    let group = namedGroups.get(item.parentName);
    if (group == undefined) {
      group = { parentName: item.parentName, items: [] };
      namedGroups.set(item.parentName, group);
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
}

function sortItemsForDisplay(items: PanelItem[]): PanelItem[] {
  return [...items].sort((left, right) => {
    const leftIsInfo = left.kind === "info" ? 1 : 0;
    const rightIsInfo = right.kind === "info" ? 1 : 0;
    return leftIsInfo - rightIsInfo;
  });
}

function ParentItemRow({ group }: { group: ParentItemGroup }): React.JSX.Element {
  return (
    <Box
      sx={{
        alignItems: "center",
        display: "flex",
        flex: "1 1 100%",
        flexWrap: "wrap",
        gap: 0.25,
        minWidth: 0,
        paddingX: 0.25,
        rowGap: 0.5,
      }}
    >
      <Typography
        sx={{
          flex: "none",
          fontSize: 11,
          fontWeight: 700,
          whiteSpace: "nowrap",
          paddingRight: 0.5,
        }}
        title={group.parentName}
      >
        {group.parentName}
      </Typography>
      {group.items.map((item) => (
        <PanelItemView key={item.id} item={item} />
      ))}
    </Box>
  );
}

function StatusPanel(_props: {
  config: StatusPanelConfig;
  saveConfig: SaveConfig<StatusPanelConfig>;
}) {
  const theme = useTheme();
  const messagesByTopic = useMessagesByTopic({ topics: [SUMMARY_TOPIC], historySize: 1 });
  const latestSummaryEvent = messagesByTopic[SUMMARY_TOPIC]?.at(-1);
  const panelData = useMemo(
    () =>
      latestSummaryEvent == undefined
        ? undefined
        : buildSummaryPanelData(latestSummaryEvent.message),
    [latestSummaryEvent],
  );
  const summaryState =
    latestSummaryEvent == undefined ? "waiting" : panelData == undefined ? "invalid" : "ready";
  const data = panelData ?? { sections: [] };

  return (
    <Box
      sx={{ backgroundColor: theme.palette.background.default, height: "100%", overflow: "auto" }}
    >
      <PanelToolbar />
      <Box sx={{ padding: 0.5 }}>
        {summaryState !== "ready" ? (
          <Box sx={{ color: "text.secondary", padding: 2, textAlign: "center" }}>
            <Typography sx={{ fontSize: 12 }}>
              {summaryState === "waiting" ? `等待 ${SUMMARY_TOPIC} 消息` : "诊断消息格式无法识别"}
            </Typography>
          </Box>
        ) : (
          <Box
            sx={{
              columnGap: 0.5,
              containerType: "inline-size",
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 194px), 1fr))",
              rowGap: 0.25,
            }}
          >
            {data.sections.map((section) => {
              return (
                <Box
                  key={section.id}
                  sx={{
                    alignItems: "start",
                    columnGap: 1.5,
                    display: "grid",
                    gridColumn: "1 / -1",
                    gridTemplateColumns: `${CATEGORY_TITLE_WIDTH}px minmax(0, 1fr)`,
                    minWidth: 0,
                    paddingX: 0.5,
                    paddingY: 0.35,
                  }}
                >
                  <Typography
                    sx={{
                      flex: `0 0 ${CATEGORY_TITLE_WIDTH}px`,
                      fontSize: 11,
                      fontWeight: 700,
                      marginRight: 0.75,
                      whiteSpace: "nowrap",
                      paddingRight: 1.25,
                      width: CATEGORY_TITLE_WIDTH,
                    }}
                  >
                    {section.title}
                  </Typography>
                  <Box
                    sx={{
                      alignItems: "center",
                      columnGap: 0.5,
                      display: "flex",
                      flexWrap: "wrap",
                      minWidth: 0,
                      rowGap: 0.5,
                    }}
                  >
                    {groupItemsByParent(sortItemsForDisplay(section.items)).map(
                      (group, groupIndex) =>
                        group.parentName != undefined ? (
                          <ParentItemRow
                            key={`${section.id}:parent:${group.parentName}`}
                            group={group}
                          />
                        ) : (
                          group.items.map((item) => (
                            <PanelItemView
                              key={`${section.id}:${groupIndex}:${item.id}`}
                              item={item}
                            />
                          ))
                        ),
                    )}
                  </Box>
                </Box>
              );
            })}
          </Box>
        )}
      </Box>
    </Box>
  );
}

export default Panel(
  Object.assign(StatusPanel, {
    panelType: "StatusPanel",
    defaultConfig: {} as StatusPanelConfig,
  }),
);
