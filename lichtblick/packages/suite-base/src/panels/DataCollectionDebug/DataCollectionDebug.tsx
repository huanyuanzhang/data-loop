// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import {
  Circle,
  ErrorOutline,
  ExpandLess,
  ExpandMore,
  Flag,
  PlayArrow,
  RadioButtonUnchecked,
  Stop,
  WarningAmber,
} from "@mui/icons-material";
import {
  Button,
  Collapse,
  FormControl,
  IconButton,
  MenuItem,
  Select,
  Stack as MuiStack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
  useTheme,
} from "@mui/material";
import { enqueueSnackbar } from "notistack";
import { useCallback, useLayoutEffect, useRef, useState } from "react";

import { PanelExtensionContext } from "@lichtblick/suite";
import type { MessageEvent } from "@lichtblick/suite";
import Stack from "@lichtblick/suite-base/components/Stack";
import ThemeProvider from "@lichtblick/suite-base/theme/ThemeProvider";

type CollectionType = "All" | "Pnc" | "Em" | "MapCollect" | "Localization" | "DataRecord" | "Calib";

const COLLECTION_TYPES: ReadonlyArray<{ value: CollectionType; label: string }> = [
  { value: "All", label: "全部 (All)" },
  { value: "Pnc", label: "路径规划 (Pnc)" },
  { value: "Em", label: "感知 (Em)" },
  { value: "MapCollect", label: "地图采集 (MapCollect)" },
  { value: "Localization", label: "定位数据 (Localization)" },
  { value: "DataRecord", label: "数据采集 (DataRecord)" },
  { value: "Calib", label: "传感器标定 (Calib)" },
];

const RECORD_STATUS_TOPIC = "/record_bag_st";

type CollectionCommand =
  | { op: "startCollect"; type: CollectionType }
  | { op: "stopCollect" }
  | { op: "markPoint" };

type RecordStatus = "RUNING" | "ERROR" | "IDLE";

type TriggerPoint = {
  timestr: string;
  active: number;
};

type BagInfoData = {
  key: string;
  isMainBoard: boolean;
  recordStatus: RecordStatus;
  bagName: string;
  configName: string;
  diskSpace: number;
  diskFreeSpace: number;
  triggerPoints: TriggerPoint[];
};

type HmiTriggerState = {
  trigger_point_time?: unknown;
  trigger_point_st?: unknown;
};

type HmiBagState = {
  record_st?: unknown;
  hostname?: unknown;
  current_bag_name?: unknown;
  current_conf_name?: unknown;
  disk_space?: unknown;
  dist_free_space?: unknown;
  data_err_st?: unknown;
  trigger_point_list?: unknown;
};

type Props = {
  context: PanelExtensionContext;
};

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "发送采集指令失败";
}

function getString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function getNumber(value: unknown): number {
  if (typeof value !== "number" && typeof value !== "string" && typeof value !== "bigint") {
    return 0;
  }

  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function getBoolean(value: unknown): boolean {
  return value === true || value === 1 || value === "1" || value === "true";
}

function getRecordStatus(message: HmiBagState): RecordStatus {
  if (!getBoolean(message.record_st)) {
    return "IDLE";
  }

  return getBoolean(message.data_err_st) ? "ERROR" : "RUNING";
}

function getBagInfoFromMessage(message: MessageEvent): BagInfoData {
  const data = message.message as HmiBagState;
  const hostname = getString(data.hostname).trim();
  const isMainBoard = hostname === "Master";
  const boardKey = hostname || (isMainBoard ? "Master" : "Slave");
  const triggerPoints = Array.isArray(data.trigger_point_list)
    ? data.trigger_point_list.map((triggerPoint) => {
        const point = triggerPoint as HmiTriggerState;
        return {
          timestr: getString(point.trigger_point_time),
          active: getNumber(point.trigger_point_st),
        };
      })
    : [];

  return {
    key: `board:${boardKey}`,
    isMainBoard,
    recordStatus: getRecordStatus(data),
    bagName: getString(data.current_bag_name),
    configName: getString(data.current_conf_name),
    diskSpace: getNumber(data.disk_space),
    diskFreeSpace: getNumber(data.dist_free_space),
    triggerPoints,
  };
}

function getBagInfoSignature(bagInfoList: readonly BagInfoData[]): string {
  return bagInfoList
    .map((info) =>
      [
        info.key,
        info.isMainBoard ? "1" : "0",
        info.recordStatus,
        info.bagName,
        info.configName,
        info.diskSpace,
        info.diskFreeSpace,
        info.triggerPoints.map((point) => `${point.timestr}:${point.active}`).join("|"),
      ].join("~"),
    )
    .join("||");
}

function getStatusLabel(status: RecordStatus | "EMPTY"): string {
  switch (status) {
    case "RUNING":
      return "运行中";
    case "ERROR":
      return "错误";
    case "IDLE":
      return "空闲";
    case "EMPTY":
      return "无数据";
  }
}

function StatusIndicator({ status }: { status: RecordStatus | "EMPTY" }): React.JSX.Element {
  const theme = useTheme();
  const isIdle = status === "IDLE";
  const icon =
    status === "RUNING" ? (
      <Circle fontSize="inherit" />
    ) : status === "ERROR" ? (
      <ErrorOutline fontSize="inherit" />
    ) : isIdle ? (
      <WarningAmber fontSize="inherit" />
    ) : (
      <RadioButtonUnchecked fontSize="inherit" />
    );
  const color =
    status === "RUNING"
      ? "success.main"
      : status === "ERROR"
        ? "error.main"
        : isIdle
          ? "warning.main"
          : "text.secondary";

  return (
    <MuiStack
      direction="row"
      alignItems="center"
      gap={0.5}
      style={
        isIdle
          ? {
              backgroundColor: theme.palette.warning.main,
              borderRadius: theme.shape.borderRadius,
              color: theme.palette.warning.contrastText,
              padding: theme.spacing(0.25, 0.75),
              whiteSpace: "nowrap",
            }
          : { whiteSpace: "nowrap" }
      }
    >
      <Typography
        component="span"
        color={isIdle ? "inherit" : color}
        style={{ display: "inline-flex", fontSize: 14 }}
      >
        {icon}
      </Typography>
      <Typography
        variant="body2"
        component="span"
        color={isIdle ? "inherit" : color}
        fontWeight={isIdle ? 700 : undefined}
      >
        {getStatusLabel(status)}
      </Typography>
    </MuiStack>
  );
}

function getCollectionStatus(bagInfoList: readonly BagInfoData[]): RecordStatus | "EMPTY" {
  if (bagInfoList.length === 0) {
    return "EMPTY";
  }

  if (bagInfoList.every((info) => info.recordStatus === "RUNING")) {
    return "RUNING";
  }

  if (bagInfoList.some((info) => info.recordStatus === "ERROR")) {
    return "ERROR";
  }

  return "IDLE";
}

function bytesToGigabytes(bytes: number): string {
  return (bytes / (1024 * 1024 * 1024)).toFixed(2);
}

function getDiskUsagePercent(total: number, free: number): number {
  if (total <= 0) {
    return 0;
  }

  return Math.max(0, Math.min(100, Math.round(((total - free) / total) * 100)));
}

function getDiskUsageColor(percent: number): string {
  if (percent >= 80) {
    return "#ff4d4f";
  }
  if (percent >= 50) {
    return "#faad14";
  }
  return "#52c41a";
}

function getTriggerStatusLabel(active: number): string {
  switch (active) {
    case 1:
      return "运行";
    case 2:
      return "完成";
    default:
      return "未知";
  }
}

function getTriggerStatusColor(active: number): string {
  switch (active) {
    case 1:
      return "info.main";
    case 2:
      return "success.main";
    default:
      return "text.secondary";
  }
}

function DataCollectionDebug({ context }: Props): React.JSX.Element {
  const [selectedType, setSelectedType] = useState<CollectionType>("All");
  const [colorScheme, setColorScheme] = useState<"dark" | "light">("light");
  const [bagInfoList, setBagInfoList] = useState<BagInfoData[]>([]);
  const [expandedRowKeys, setExpandedRowKeys] = useState<string[]>([]);
  const bagInfoByKeyRef = useRef(new Map<string, BagInfoData>());
  const lastBagInfoSignatureRef = useRef("");

  useLayoutEffect(() => {
    context.subscribe([
      {
        topic: RECORD_STATUS_TOPIC,
        preload: false,
        sampling: { mode: "latest-per-render-tick" },
      },
    ]);
    context.watch("colorScheme");
    context.watch("currentFrame");
    context.watch("didSeek");
    context.onRender = (renderState, done) => {
      setColorScheme(renderState.colorScheme ?? "light");

      if (renderState.didSeek === true) {
        bagInfoByKeyRef.current.clear();
        lastBagInfoSignatureRef.current = "";
        setBagInfoList([]);
        setExpandedRowKeys([]);
      }

      for (const message of renderState.currentFrame ?? []) {
        if (message.topic === RECORD_STATUS_TOPIC) {
          const bagInfo = getBagInfoFromMessage(message);
          bagInfoByKeyRef.current.set(bagInfo.key, bagInfo);
        }
      }

      const nextBagInfoList = [...bagInfoByKeyRef.current.values()].sort(
        (left, right) => Number(right.isMainBoard) - Number(left.isMainBoard),
      );
      const nextSignature = getBagInfoSignature(nextBagInfoList);
      if (nextSignature !== lastBagInfoSignatureRef.current) {
        lastBagInfoSignatureRef.current = nextSignature;
        setBagInfoList(nextBagInfoList);
        setExpandedRowKeys((previousKeys) =>
          previousKeys.filter((key) => nextBagInfoList.some((info) => info.key === key)),
        );
      }

      done();
    };

    return () => {
      context.unsubscribeAll();
      context.onRender = undefined;
    };
  }, [context]);

  const sendCommand = useCallback(
    (command: CollectionCommand, actionLabel: string) => {
      if (!context.sendSocketMessage) {
        enqueueSnackbar("当前数据源不支持控制 socket", { variant: "error" });
        return;
      }

      try {
        const payload = JSON.stringify(command);
        if (payload == undefined) {
          throw new Error("采集指令序列化失败");
        }

        context.sendSocketMessage(payload);
        enqueueSnackbar(actionLabel, { variant: "success" });
      } catch (sendError: unknown) {
        enqueueSnackbar(getErrorMessage(sendError), { variant: "error" });
      }
    },
    [context],
  );

  const canSend = context.sendSocketMessage != undefined;
  const collectionStatus = getCollectionStatus(bagInfoList);

  return (
    <ThemeProvider isDark={colorScheme === "dark"}>
      <Stack fullHeight overflow="hidden">
        <Stack flex="auto" gap={1} padding={1} overflow="auto">
          <MuiStack direction="row" alignItems="center" justifyContent="space-between" gap={0.5}>
            <Typography variant="body1" component="h2">
              数据采集
            </Typography>
            <StatusIndicator status={collectionStatus} />
          </MuiStack>

          <MuiStack direction="row" alignItems="center" gap={0.75}>
            <Typography variant="body2" style={{ whiteSpace: "nowrap" }}>
              采集类型
            </Typography>
            <FormControl size="small" style={{ flex: 1, minWidth: 0 }}>
              <Select
                value={selectedType}
                inputProps={{ "aria-label": "采集类型" }}
                onChange={(event) => {
                  setSelectedType(event.target.value as CollectionType);
                }}
              >
                {COLLECTION_TYPES.map((option) => (
                  <MenuItem key={option.value} value={option.value}>
                    {option.label}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </MuiStack>

          <MuiStack direction="row" flexWrap="wrap" gap={0.5}>
            <Button
              size="small"
              variant="contained"
              startIcon={<PlayArrow />}
              disabled={!canSend}
              onClick={() => {
                sendCommand({ op: "startCollect", type: selectedType }, "已发送开始采集");
              }}
            >
              开始采集
            </Button>
            <Button
              size="small"
              variant="outlined"
              startIcon={<Stop />}
              disabled={!canSend}
              onClick={() => {
                sendCommand({ op: "stopCollect" }, "已发送结束采集");
              }}
            >
              结束采集
            </Button>
            <Button
              size="small"
              variant="outlined"
              color="warning"
              startIcon={<Flag />}
              disabled={!canSend}
              onClick={() => {
                sendCommand({ op: "markPoint" }, "已发送打点指令");
              }}
            >
              打点
            </Button>
          </MuiStack>

          <TableContainer style={{ flex: "1 1 auto", minHeight: 120 }}>
            <Table size="small" stickyHeader>
              <TableHead>
                <TableRow>
                  <TableCell padding="checkbox" />
                  <TableCell>板卡</TableCell>
                  <TableCell>状态</TableCell>
                  <TableCell>磁盘使用</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {bagInfoList.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} align="center">
                      <Typography variant="body2" color="text.secondary">
                        暂无数据
                      </Typography>
                    </TableCell>
                  </TableRow>
                ) : (
                  bagInfoList.map((info) => {
                    const usagePercent = getDiskUsagePercent(info.diskSpace, info.diskFreeSpace);
                    const hasTriggers = info.triggerPoints.length > 0;
                    const isExpanded = expandedRowKeys.includes(info.key);

                    return (
                      <FragmentRows
                        key={info.key}
                        info={info}
                        usagePercent={usagePercent}
                        hasTriggers={hasTriggers}
                        isExpanded={isExpanded}
                        onToggle={() => {
                          setExpandedRowKeys((previousKeys) =>
                            previousKeys.includes(info.key)
                              ? previousKeys.filter((key) => key !== info.key)
                              : [...previousKeys, info.key],
                          );
                        }}
                      />
                    );
                  })
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </Stack>
      </Stack>
    </ThemeProvider>
  );
}

function FragmentRows({
  info,
  usagePercent,
  hasTriggers,
  isExpanded,
  onToggle,
}: {
  info: BagInfoData;
  usagePercent: number;
  hasTriggers: boolean;
  isExpanded: boolean;
  onToggle: () => void;
}): React.JSX.Element {
  return (
    <>
      <TableRow hover>
        <TableCell padding="checkbox">
          {hasTriggers && (
            <IconButton
              size="small"
              aria-label={isExpanded ? "收起触发点" : "展开触发点"}
              onClick={onToggle}
            >
              {isExpanded ? <ExpandLess /> : <ExpandMore />}
            </IconButton>
          )}
        </TableCell>
        <TableCell>
          <Tooltip
            title={
              <div>
                <Typography variant="body2">{info.isMainBoard ? "主板" : "从板"}</Typography>
                <Typography variant="caption" display="block">
                  录包名称：{info.bagName || "-"}
                </Typography>
                <Typography variant="caption" display="block">
                  配置名称：{info.configName || "-"}
                </Typography>
              </div>
            }
            placement="right"
          >
            <Typography component="span" variant="body2">
              {info.isMainBoard ? "主板" : "从板"}
            </Typography>
          </Tooltip>
        </TableCell>
        <TableCell>
          <StatusIndicator status={info.recordStatus} />
        </TableCell>
        <TableCell style={{ minWidth: 150 }}>
          <MuiStack gap={0.25}>
            <MuiStack direction="row" alignItems="center" gap={1}>
              <div
                role="progressbar"
                aria-label="磁盘使用率"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={usagePercent}
                style={{
                  flex: 1,
                  height: 6,
                  overflow: "hidden",
                  borderRadius: 3,
                  backgroundColor: "rgba(127, 127, 127, 0.25)",
                }}
              >
                <div
                  style={{
                    width: `${usagePercent}%`,
                    height: "100%",
                    backgroundColor: getDiskUsageColor(usagePercent),
                  }}
                />
              </div>
              <Typography variant="caption" style={{ minWidth: 32, textAlign: "right" }}>
                {usagePercent}%
              </Typography>
            </MuiStack>
            <MuiStack direction="row" justifyContent="space-between" gap={1}>
              <Typography variant="caption" color="text.secondary">
                总：{bytesToGigabytes(info.diskSpace)} GB
              </Typography>
              <Typography variant="caption" color="text.secondary">
                剩：{bytesToGigabytes(info.diskFreeSpace)} GB
              </Typography>
            </MuiStack>
          </MuiStack>
        </TableCell>
      </TableRow>
      {hasTriggers && (
        <TableRow>
          <TableCell colSpan={4} padding="none">
            <Collapse in={isExpanded} timeout="auto" unmountOnExit>
              <div style={{ padding: "8px 16px" }}>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>时间戳</TableCell>
                      <TableCell>状态</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {info.triggerPoints.map((triggerPoint, index) => (
                      <TableRow key={`${triggerPoint.timestr}-${index}`}>
                        <TableCell>{triggerPoint.timestr || "-"}</TableCell>
                        <TableCell>
                          <Typography
                            variant="body2"
                            component="span"
                            color={getTriggerStatusColor(triggerPoint.active)}
                          >
                            {getTriggerStatusLabel(triggerPoint.active)}
                          </Typography>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </Collapse>
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

export default DataCollectionDebug;
