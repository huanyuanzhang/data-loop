// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { MessageEvent } from "@lichtblick/suite-base/players/types";

/** GPS 定位消息（foxglove.LocationFix 兼容结构） */
export type LocationFixMsg = {
  latitude: number;
  longitude: number;
  altitude?: number;
  position_covariance?: number[];
  position_covariance_type?: number;
};

export type BMapPanelMessage = MessageEvent<LocationFixMsg>;

/** 面板持久化配置 */
export type BMapConfig = {
  /** 地图中心点，首次定位后自动保存 */
  center?: { lat: number; lng: number };
  /** 初始缩放级别 */
  zoomLevel: number;
  /** 禁用的 topic 列表（UI 工作状态，向后兼容） */
  disabledTopics: string[];
  /** 正向记录要展示的 topic 列表，恢复布局时优先使用 */
  enabledTopics?: string[];
  /** 跟随的 topic（地图中心随该 topic 最新点移动） */
  followTopic: string;
  /** 每个 topic 的轨迹颜色，hex 字符串 */
  topicColors: Record<string, string>;
};

/** BMapGL 全局类型声明（避免 TS 报错，实际由 script 标签注入） */
export interface BMapGLStatic {
  Map: new (container: string | HTMLElement, opts?: unknown) => BMapGLMap;
  Point: new (lng: number, lat: number) => BMapGLPoint;
  Marker: new (point: BMapGLPoint, opts?: unknown) => BMapGLOverlay;
  Polyline: new (points: BMapGLPoint[], opts?: unknown) => BMapGLOverlay;
  Icon: new (url: string, size: BMapGLSize, opts?: unknown) => unknown;
  Size: new (w: number, h: number) => BMapGLSize;
}

export interface BMapGLMap {
  centerAndZoom(point: BMapGLPoint, zoom: number): void;
  enableScrollWheelZoom(flag?: boolean): void;
  addOverlay(overlay: BMapGLOverlay): void;
  removeOverlay(overlay: BMapGLOverlay): void;
  getOverlays(): BMapGLOverlay[];
  setViewport(points: BMapGLPoint[] | { lng: number; lat: number }[]): void;
  getCenter(): BMapGLPoint;
  getZoom(): number;
  addEventListener(event: string, handler: (e: unknown) => void): void;
  removeEventListener(event: string, handler: (e: unknown) => void): void;
  destroy(): void;
}

export interface BMapGLPoint {
  lng: number;
  lat: number;
}

export interface BMapGLSize {
  width: number;
  height: number;
}

export interface BMapGLOverlay {
  [key: string]: unknown;
}
