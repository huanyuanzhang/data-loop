// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// Bring in global modules and overrides required by studio source files
// This adds type declarations for bag, etc imports
// This adds type declarations for global react
// See typings/index.d.ts for additional included references
/// <reference types="./typings" />

/** 显式依赖注入的根应用组件。宿主直接传入配置、数据源、布局加载器等依赖，适合桌面端等需要精确控制根级依赖的入口。 */
export { App } from "./App";
/** 跨平台共享的根环境组件。放置配置、主题、错误边界等最外层环境，不直接装配 Workspace 运行时。 */
export { SharedRoot } from "./SharedRoot";
/** SharedRoot 之后的共享应用装配层。读取宿主通过 SharedRootContext 注入的环境能力，按固定顺序组装 Provider 并挂载 Workspace。 */
export { StudioApp } from "./StudioApp";

/** 操作系统网络接口信息 */
export type { NetworkInterface } from "./OsContext";
/** 通过 Electron context bridge 暴露给渲染进程的 OS 能力集合 */
export type { OsContext } from "./OsContext";
/** 应用配置读写接口，用于读取和写入用户可配置选项及其他持久化应用状态 */
export type { IAppConfiguration, AppConfigurationValue, ChangeHandler } from "./context/AppConfigurationContext";
/** 应用的全局上下文，承载工作区扩展、侧边栏、事件创建等能力 */
export { AppContext } from "./context/AppContext";
/** 应用的全局上下文接口定义 */
export type { IAppContext } from "./context/AppContext";
/** 对旧布局数据执行必要的迁移转换 */
export { migratePanelsState } from "./services/migrateLayout";
/** 原生应用菜单事件类型 */
export type { INativeAppMenu, NativeAppMenuEvent } from "./context/NativeAppMenuContext";
/** 原生窗口上下文，暴露 Electron 原生窗口能力 */
export { default as NativeWindowContext } from "./context/NativeWindowContext";
/** 原生窗口接口及事件类型 */
export type { INativeWindow, NativeWindowEvent } from "./context/NativeWindowContext";
/** 数据源工厂接口，定义数据源的元信息、表单配置和 Player 构造逻辑 */
export type { IDataSourceFactory } from "./context/PlayerSelectionContext";

/** 安装 Chrome DevTools 自定义格式化器，优化 ROS Time 等对象的控制台显示 */
export { default as installDevtoolsFormatters } from "./util/installDevtoolsFormatters";
/** 覆写全局 fetch 以提供更详细的网络错误信息 */
export { default as overwriteFetch } from "./util/overwriteFetch";
/** 等待浏览器加载已添加到文档中的自定义字体 */
export { default as waitForFonts } from "./util/waitForFonts";
/** 初始化 i18next 国际化框架，支持浏览器和 Electron 主进程两种上下文 */
export { DEFAULT_LANGUAGE, initI18n } from "./i18n";
/** 命名空间类型："local" 表示本地，"org" 表示组织 */
export type { Namespace } from "./types";

/** 远程扩展加载器：从服务器端获取、安装和管理扩展 */
export { RemoteExtensionLoader } from "./services/extension/RemoteExtensionLoader";
/** 扩展加载器接口及配套类型定义 */
export type { IExtensionLoader, TypeExtensionLoader, InstallExtensionProps } from "./services/extension/IExtensionLoader";
/** 本地布局加载器接口 */
export type { LayoutLoader } from "./services/ILayoutLoader";
/** 布局元信息类型 */
export type { LayoutInfo } from "./types/layouts";
/** 布局数据结构类型 */
export type { LayoutData } from "./context/CurrentLayoutContext";
/** 扩展元信息类型 */
export type { ExtensionInfo } from "./types/Extensions";
/** 应用设置枚举，定义所有可持久化的用户配置项键名 */
export { AppSetting } from "./AppSetting";

/** EBAG (Apollo) 数据源工厂：读取本地 .ebag 文件 */
export { default as EbagLocalDataSourceFactory } from "./dataSources/EbagLocalDataSourceFactory";
/** Foxglove WebSocket 数据源工厂：通过 ws:// 连接 ROS 1/2 或自定义系统 */
export { default as FoxgloveWebSocketDataSourceFactory } from "./dataSources/FoxgloveWebSocketDataSourceFactory";
/** ROS 1 Bag 文件数据源工厂：读取本地 .bag 文件 */
export { default as Ros1LocalBagDataSourceFactory } from "./dataSources/Ros1LocalBagDataSourceFactory";
/** ROS 1 Socket 数据源工厂：直接连接 ROS 1 主节点 */
export { default as Ros1SocketDataSourceFactory } from "./dataSources/Ros1SocketDataSourceFactory";
/** ROS 2 Bag 文件数据源工厂：读取本地 ROS 2 .bag 文件 */
export { default as Ros2LocalBagDataSourceFactory } from "./dataSources/Ros2LocalBagDataSourceFactory";
/** Rosbridge 数据源工厂：通过 rosbridge WebSocket 协议连接 */
export { default as RosbridgeDataSourceFactory } from "./dataSources/RosbridgeDataSourceFactory";
/** ULog 文件数据源工厂：读取 PX4/ArduPilot 等飞控的 .ulg 日志文件 */
export { default as UlogLocalDataSourceFactory } from "./dataSources/UlogLocalDataSourceFactory";
/** 远程数据源工厂：从远端 HTTP 服务加载数据 */
export { default as RemoteDataSourceFactory } from "./dataSources/RemoteDataSourceFactory";
/** Velodyne LiDAR 数据源工厂：通过 UDP 接收 Velodyne 激光雷达数据 */
export { default as VelodyneDataSourceFactory } from "./dataSources/VelodyneDataSourceFactory";
/** MCAP 文件数据源工厂：读取本地 .mcap 文件 */
export { default as McapLocalDataSourceFactory } from "./dataSources/McapLocalDataSourceFactory";
/** nuScenes 示例数据源工厂：加载 nuScenes 示例数据集 */
export { default as SampleNuscenesDataSourceFactory } from "./dataSources/SampleNuscenesDataSourceFactory";

/** 启动偏好枚举：链接应通过 Web 应用还是桌面应用打开 */
export { LaunchPreferenceValue } from "@lichtblick/suite-base/types/LaunchPreferenceValue";
/** 上报已逃逸正常错误处理流程的错误，供诊断和分析 */
export { reportError } from "./reportError";
/** 设置全局错误报告处理器 */
export { setReportErrorHandler } from "./reportError";
/** 生成工作区 UI 状态的默认初始值 */
export { makeWorkspaceContextInitialState } from "./providers/WorkspaceContextProvider";
/** 顶部应用栏组件属性类型 */
export type { AppBarProps } from "./components/AppBar";
/** IndexedDB 扩展加载器：负责将 .foxe 扩展包解压、校验并持久化到浏览器 IndexedDB */
export { IdbExtensionLoader } from "./services/extension/IdbExtensionLoader";
/** 浏览器 localStorage 中应用配置的存储键前缀 */
export { LOCAL_STORAGE_APP_CONFIGURATION } from "./constants/browserStorageKeys";
