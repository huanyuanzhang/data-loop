// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// BMapPanel —— 百度地图面板
// 使用 BMapGL WebGL 版本渲染车辆轨迹，替代不可访问的 OpenStreetMap。
// SDK 通过 webpackConfigs.ts 中的 headScripts 注入，面板内只做懒等待。

import { produce } from "immer";
import * as _ from "lodash-es";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import {
  MessageEvent,
  PanelExtensionContext,
  SettingsTreeAction,
  Subscription,
  Topic,
} from "@lichtblick/suite";
import EmptyState from "@lichtblick/suite-base/components/EmptyState";
import Stack from "@lichtblick/suite-base/components/Stack";

import { buildSettingsTree, BMapConfig, isSupportedSchema, TRACK_COLORS } from "./config";
import { BMapGLMap, BMapGLPoint, BMapGLStatic, LocationFixMsg } from "./types";

/** 百度地图 SDK 代理地址（与 fe-iov-op 保持一致） */
const BMAP_SERVICE_HOST = "//proxy.deepway.com/_BMapService/";

type BMapPanelProps = {
  context: PanelExtensionContext;
};

type TrackPoint = BMapGLPoint & { t: number }; // t = sec * 1e9 + nsec，用于排序

// 各 topic 的轨迹点缓存
type TrackState = {
  allPoints: TrackPoint[];
  currentPoint?: BMapGLPoint;
  color: string;
};

/** 从 window 取 BMapGL，未加载时返回 undefined */
function getBMapGL(): BMapGLStatic | undefined {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (window as any).BMapGL as BMapGLStatic | undefined;
}

// 全局 SDK 加载 Promise，避免并发重复加载
let sdkLoadPromise: Promise<void> | undefined;

/** 从 document.write 拦截的 HTML 片段中提取 src 或 href */
function extractAttr(html: string, attr: "src" | "href"): string | undefined {
  const re = new RegExp(`${attr}=['"]([^'"]+)['"]`);
  return re.exec(html)?.[1];
}

/** 动态注入百度地图 SDK（document.write 拦截方案）
 *
 * 百度地图 api 接口执行时会调用：
 *   document.write('<script src="https://...getscript..."></script>')
 *   document.write('<link href="https://...bmap.css"/>')
 *
 * SPA 中 document.write 在页面 complete 后无效，所以在加载第一层 script 前
 * 临时替换 document.write，拦截输出内容，手动插入真正的 script/link 标签。
 */
function ensureBMapSDK(): Promise<void> {
  if (getBMapGL()) {
    return Promise.resolve();
  }
  if (sdkLoadPromise) {
    return sdkLoadPromise;
  }

  // 安全配置必须在 SDK 加载前设置
  (window as unknown as Record<string, unknown>)._BMapSecurityConfig = {
    serviceHost: BMAP_SERVICE_HOST,
  };

  sdkLoadPromise = new Promise<void>((resolve, reject) => {
    // Step 1: 拦截 document.write，收集百度地图 api 脚本写入的内容
    const captured: string[] = [];
    const origWrite = document.write.bind(document);
    document.write = (content: string) => {
      captured.push(content);
    };

    const apiScript = document.createElement("script");
    apiScript.src = `https:${BMAP_SERVICE_HOST}api?v=1.0&type=webgl`;
    apiScript.async = false;

    apiScript.onload = () => {
      // 还原 document.write
      document.write = origWrite;

      // 注入 CSS
      for (const chunk of captured) {
        const cssUrl = extractAttr(chunk, "href");
        if (cssUrl) {
          const link = document.createElement("link");
          link.rel = "stylesheet";
          link.href = cssUrl;
          document.head.appendChild(link);
        }
      }

      // Step 2: 找到真实 SDK script URL 并注入
      let sdkUrl: string | undefined;
      for (const chunk of captured) {
        sdkUrl = extractAttr(chunk, "src");
        if (sdkUrl) {
          break;
        }
      }

      if (!sdkUrl) {
        reject(new Error(`BMapGL: 未能从 api 响应中提取 SDK URL，captured: ${JSON.stringify(captured)}`));
        return;
      }

      const sdkScript = document.createElement("script");
      sdkScript.src = sdkUrl;
      sdkScript.async = false;
      sdkScript.onload = () => {
        // 等待 window.BMapGL 就绪（SDK 内部可能还有异步初始化）
        let attempts = 0;
        const check = () => {
          if (getBMapGL()) {
            resolve();
            return;
          }
          if (++attempts > 50) {
            reject(new Error("BMapGL SDK 加载超时，window.BMapGL 未就绪"));
            return;
          }
          setTimeout(check, 100);
        };
        check();
      };
      sdkScript.onerror = (e) => {
        reject(new Error(`BMapGL SDK 加载失败: ${sdkUrl} — ${String(e)}`));
      };
      document.head.appendChild(sdkScript);
    };

    apiScript.onerror = (e) => {
      document.write = origWrite;
      reject(new Error(`BMapGL api script 加载失败: ${String(e)}`));
    };

    document.head.appendChild(apiScript);
  }).catch((err: unknown) => {
    sdkLoadPromise = undefined; // 失败后允许重试
    throw err;
  });

  return sdkLoadPromise;
}

/** BMapPanel 主组件 */
function BMapPanel({ context }: BMapPanelProps): React.JSX.Element {
  const mapContainerRef = useRef<HTMLDivElement>(ReactNull);
  const mapRef = useRef<BMapGLMap | undefined>(undefined);
  // 每个 topic → 覆盖物列表（用于清除重绘）
  const trackOverlaysRef = useRef<Map<string, unknown[]>>(new Map());
  const currentMarkerRef = useRef<Map<string, unknown>>(new Map());

  const [sdkReady, setSdkReady] = useState(() => getBMapGL() != undefined);
  const [sdkError, setSdkError] = useState<string | undefined>();
  const [topics, setTopics] = useState<readonly Topic[]>([]);
  const [renderDone, setRenderDone] = useState<() => void>(() => () => {});

  // topic → 轨迹点（全量历史）
  const trackStateRef = useRef<Map<string, TrackState>>(new Map());

  const [config, setConfig] = useState<BMapConfig>(() => {
    const c = context.initialState as Partial<BMapConfig>;
    return {
      center: c.center,
      zoomLevel: c.zoomLevel ?? 12,
      disabledTopics: c.disabledTopics ?? [],
      enabledTopics: c.enabledTopics,
      followTopic: c.followTopic ?? "",
      topicColors: c.topicColors ?? {},
    };
  });

  // ── SDK 加载 ──────────────────────────────────────────────────────────────
  useEffect(() => {
    if (sdkReady) {
      return;
    }
    ensureBMapSDK()
      .then(() => { setSdkReady(true); })
      .catch((err: unknown) => {
        setSdkError(String(err));
      });
  }, [sdkReady]);

  // ── 可用 topic 过滤 ───────────────────────────────────────────────────────
  const eligibleTopics = useMemo(() => {
    return topics.filter((t) => {
      if (isSupportedSchema(t.schemaName ?? "")) {
        return true;
      }
      if (t.convertibleTo) {
        return t.convertibleTo.some(isSupportedSchema);
      }
      return false;
    }).map((t) => {
      // 如果原始 schema 不支持但有 convertibleTo，返回转换后的 schemaName
      if (!isSupportedSchema(t.schemaName ?? "") && t.convertibleTo) {
        const targetSchema = t.convertibleTo.find(isSupportedSchema);
        if (targetSchema) {
          return { name: t.name, schemaName: targetSchema };
        }
      }
      return { name: t.name, schemaName: t.schemaName ?? "" };
    });
  }, [topics]);

  // 优先用正向列表 enabledTopics，回退到负向 disabledTopics
  const activeTopics = useMemo(() => {
    if (config.enabledTopics && config.enabledTopics.length > 0) {
      const enabledSet = new Set(config.enabledTopics);
      return eligibleTopics.filter((t) => enabledSet.has(t.name));
    }
    return eligibleTopics.filter((t) => !config.disabledTopics.includes(t.name));
  }, [eligibleTopics, config.enabledTopics, config.disabledTopics]);

  // ── 设置面板 ──────────────────────────────────────────────────────────────
  const settingsActionHandler = useCallback((action: SettingsTreeAction) => {
    if (action.action !== "update") {
      return;
    }
    const { path, input, value } = action.payload;

    if (path[0] === "topics" && input === "boolean") {
      const topic = path[1];
      if (topic) {
        setConfig(produce((draft) => {
          if (value === true) {
            draft.disabledTopics = _.difference(draft.disabledTopics, [topic]);
            if (draft.enabledTopics) {
              draft.enabledTopics = _.union(draft.enabledTopics, [topic]);
            }
          } else {
            draft.disabledTopics = _.union(draft.disabledTopics, [topic]);
            if (draft.enabledTopics) {
              draft.enabledTopics = _.difference(draft.enabledTopics, [topic]);
            }
          }
        }));
      }
    }

    if (path[1] === "followTopic" && input === "select") {
      setConfig((old) => ({ ...old, followTopic: String(value) }));
    }
  }, []);

  // ── 订阅 ─────────────────────────────────────────────────────────────────
  const enabledSyncedRef = useRef(false);

  useEffect(() => {
    const subscriptions: Subscription[] = activeTopics
      .map((t) => ({
        topic: t.name,
        convertTo: t.schemaName,
        preload: false,
      }));

    context.subscribe(subscriptions);

    const tree = buildSettingsTree(config, eligibleTopics);
    context.updatePanelSettingsEditor({
      actionHandler: settingsActionHandler,
      nodes: tree,
    });

    return () => {
      context.unsubscribeAll();
    };
  }, [config, context, eligibleTopics, activeTopics, settingsActionHandler]);

  // 首次加载且 enabledTopics 为空时，从当前激活 topic 推导并存盘
  useEffect(() => {
    if (!config.enabledTopics && activeTopics.length > 0 && !enabledSyncedRef.current) {
      enabledSyncedRef.current = true;
      setConfig((prev) => ({ ...prev, enabledTopics: activeTopics.map((t) => t.name) }));
    }
  }, [config.enabledTopics, activeTopics]);

  // ── 历史轨迹预加载 ────────────────────────────────────────────────────────
  useLayoutEffect(() => {
    // 清空历史轨迹状态
    trackStateRef.current.clear();

    const unsubscriptions: (() => void)[] = [];

    for (const topic of activeTopics) {

      const colorIdx = [...eligibleTopics].findIndex((t) => t.name === topic.name);
      const color = config.topicColors[topic.name] ?? TRACK_COLORS[colorIdx % TRACK_COLORS.length]!;

      const unsub = context.unstable_subscribeMessageRange({
        topic: topic.name,
        convertTo: topic.schemaName,
        onNewRangeIterator: async (batchIterator) => {
          for await (const messages of batchIterator) {
            for (const msg of messages) {
              const loc = msg.message as LocationFixMsg;
              if (
                loc.latitude == undefined ||
                loc.longitude == undefined ||
                !isFinite(loc.latitude) ||
                !isFinite(loc.longitude) ||
                loc.latitude === 0 ||
                loc.longitude === 0
              ) {
                continue;
              }
              const state = trackStateRef.current.get(topic.name);
              const t = msg.receiveTime.sec * 1e9 + msg.receiveTime.nsec;
              const pt: TrackPoint = { lng: loc.longitude, lat: loc.latitude, t };
              if (state) {
                state.allPoints.push(pt);
              } else {
                trackStateRef.current.set(topic.name, {
                  allPoints: [pt],
                  color,
                });
              }
            }
            // 批量完成后重绘
            drawAllTracks();
          }
        },
      });
      unsubscriptions.push(unsub);
    }

    return () => {
      for (const unsub of unsubscriptions) {
        unsub();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config, context, eligibleTopics]);

  // ── 地图初始化 ────────────────────────────────────────────────────────────
  useLayoutEffect(() => {
    if (!sdkReady || !mapContainerRef.current) {
      return;
    }

    const BMapGL = getBMapGL();
    if (!BMapGL) {
      return;
    }

    const map = new BMapGL.Map(mapContainerRef.current);
    map.enableScrollWheelZoom(true);

    const centerPoint = config.center
      ? new BMapGL.Point(config.center.lng, config.center.lat)
      : new BMapGL.Point(108.5525, 34.3227); // 默认：中国中部

    map.centerAndZoom(centerPoint, config.zoomLevel);
    mapRef.current = map;

    // 保存地图中心和缩放
    const onMoveEnd = () => {
      const center = map.getCenter();
      context.saveState({
        center: { lat: center.lat, lng: center.lng },
        zoomLevel: map.getZoom(),
      });
    };
    map.addEventListener("moveend", onMoveEnd);
    map.addEventListener("zoomend", onMoveEnd);

    // render 事件
    context.watch("topics");
    context.watch("currentFrame");
    context.watch("colorScheme");

    context.onRender = (renderState, done) => {
      setRenderDone(() => done);

      if (renderState.topics) {
        setTopics((old) =>
          _.isEqual(old, renderState.topics) ? old : (renderState.topics ?? []),
        );
      }

      if (renderState.currentFrame && renderState.currentFrame.length > 0) {
        handleCurrentFrame(renderState.currentFrame as MessageEvent<LocationFixMsg>[]);
      }
    };

    return () => {
      map.removeEventListener("moveend", onMoveEnd);
      map.removeEventListener("zoomend", onMoveEnd);
      context.onRender = undefined;
      mapRef.current = undefined;
      map.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sdkReady]);

  // ── 当前帧处理（更新最新位置点） ──────────────────────────────────────────
  const handleCurrentFrame = useCallback((messages: MessageEvent<LocationFixMsg>[]) => {
    const map = mapRef.current;
    const BMapGL = getBMapGL();
    if (!map || !BMapGL) {
      return;
    }

    let shouldFollow = false;
    let followPoint: BMapGLPoint | undefined;

    for (const msg of messages) {
      const loc = msg.message;
      if (
        loc.latitude == undefined ||
        loc.longitude == undefined ||
        !isFinite(loc.latitude) ||
        !isFinite(loc.longitude) ||
        loc.latitude === 0 ||
        loc.longitude === 0
      ) {
        continue;
      }

      const topicName = msg.topic;
      const colorIdx = [...trackStateRef.current.keys()].indexOf(topicName);
      const color = TRACK_COLORS[colorIdx >= 0 ? colorIdx % TRACK_COLORS.length : 0]!;
      const point: TrackPoint = { lng: loc.longitude, lat: loc.latitude, t: msg.receiveTime.sec * 1e9 + msg.receiveTime.nsec };

      // 更新当前位置 marker
      const prevMarker = currentMarkerRef.current.get(topicName);
      if (prevMarker) {
        map.removeOverlay(prevMarker as never);
      }
      const bPoint = new BMapGL.Point(point.lng, point.lat);
      const marker = new BMapGL.Marker(bPoint);
      map.addOverlay(marker);
      currentMarkerRef.current.set(topicName, marker);

      // 将新点追加到轨迹
      const state = trackStateRef.current.get(topicName);
      if (state) {
        state.allPoints.push(point);
        state.currentPoint = point;
      } else {
        trackStateRef.current.set(topicName, {
          allPoints: [point],
          currentPoint: point,
          color,
        });
        drawAllTracks();
      }

      if (config.followTopic === topicName || config.followTopic === "") {
        shouldFollow = true;
        followPoint = bPoint;
      }
    }

    if (shouldFollow && followPoint) {
      const center = map.getCenter();
      // 只在偏离超过一定范围时才重新居中，避免频繁抖动
      if (Math.abs(center.lat - followPoint.lat) > 0.001 ||
          Math.abs(center.lng - followPoint.lng) > 0.001) {
        map.centerAndZoom(followPoint, map.getZoom());
      }
    }
  }, [config.followTopic]);

  // ── 重绘所有轨迹线 ─────────────────────────────────────────────────────────
  function drawAllTracks() {
    const map = mapRef.current;
    const BMapGL = getBMapGL();
    if (!map || !BMapGL) {
      return;
    }

    // 清除旧的 polyline 覆盖物
    for (const [topic, overlays] of trackOverlaysRef.current) {
      for (const ov of overlays) {
        map.removeOverlay(ov as never);
      }
      trackOverlaysRef.current.set(topic, []);
    }

    for (const [topic, state] of trackStateRef.current) {
      if (state.allPoints.length < 2) {
        continue;
      }
      const sorted = [...state.allPoints].sort((a, b) => a.t - b.t);
      const bPoints = sorted.map((p) => new BMapGL.Point(p.lng, p.lat));
      const polyline = new BMapGL.Polyline(bPoints, {
        strokeColor: state.color,
        strokeWeight: 4,
        strokeOpacity: 0.85,
      });
      map.addOverlay(polyline);
      const overlays = trackOverlaysRef.current.get(topic) ?? [];
      overlays.push(polyline);
      trackOverlaysRef.current.set(topic, overlays);
    }
  }

  // ── render done ───────────────────────────────────────────────────────────
  useEffect(() => {
    renderDone();
  }, [renderDone]);

  // ── 持久化 config ─────────────────────────────────────────────────────────
  useEffect(() => {
    context.saveState(config);
  }, [config, context]);

  // ── 渲染 ─────────────────────────────────────────────────────────────────
  if (sdkError) {
    return (
      <Stack fullHeight fullWidth>
        <EmptyState>百度地图 SDK 加载失败：{sdkError}</EmptyState>
      </Stack>
    );
  }

  if (!sdkReady) {
    return (
      <Stack fullHeight fullWidth>
        <EmptyState>正在加载百度地图 SDK...</EmptyState>
      </Stack>
    );
  }

  return (
    <Stack fullHeight fullWidth position="relative">
      <div
        ref={mapContainerRef}
        style={{ width: "100%", height: "100%" }}
      />
    </Stack>
  );
}

export default BMapPanel;
