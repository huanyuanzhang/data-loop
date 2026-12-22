// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

export const appBar = {
  about: "关于",
  addPanel: "添加面板",
  autonomyVersion: "智驾版本",
  boardModeAriaLabel: "选择板卡可视化模式",
  boardModeMain: "主",
  boardModeSlave: "从",
  boardModeTooltipEffect: "切换查看主板或从板数据；缺失的从板 topic 不显示。",
  boardModeTooltipTitle: "板卡数据",
  documentation: "文档",
  downloadOriginFile: "下载原始文件",
  dvizVersion: "dviz版本",
  exploreSampleData: "探索示例数据",
  exportLayoutToFile: "导出布局到文件…",
  extensions: "扩展",
  file: "文件",
  help: "帮助",
  hideLeftSidebar: "隐藏左侧栏",
  hideRightSidebar: "隐藏右侧栏",
  importLayoutFromFile: "从文件导入布局…",
  messageTimeBasisAriaLabel: "切换消息时间基准",
  messageTimeBasisBusiness: "业务",
  messageTimeBasisReceive: "到达",
  messageTimeBasisTooltipAudience:
    "适用于仿真回灌时 common_header 时间没有同步改写，导致消息被误判为过期的场景。",
  messageTimeBasisTooltipEffect:
    "开启后，文件消息使用落盘时间，实时消息使用数据到达时间。common_header 中的原始时间仍会保留，但不再参与过期、TF 或渲染时间判断。",
  messageTimeBasisTooltipReconnect: "切换后会自动重新加载当前文件或连接。",
  messageTimeBasisTooltipTitle: "使用落盘 / 到达时间",
  networkStatusOffline: "离线",
  networkStatusOfflineDescription:
    "您当前处于离线状态。来自命名空间 '{{namespace}}' 的远程功能（如布局、扩展和 MCAP 文件）可能无法正常工作。请检查您的网络连接。",
  networkStatusOnline: "在线",
  noDataSource: "无数据源",
  open: "打开…",
  openConnection: "打开连接…",
  openDataSources: "打开数据源",
  openPingCode: "打开 PingCode",
  openLocalFiles: "打开本地文件…",
  recentDataSources: "最近的数据源",
  recentlyViewed: "最近浏览",
  resetDefaultLayout: "恢复默认布局",
  settings: "可视化设置",
  showLeftSidebar: "显示左侧栏",
  showRightSidebar: "显示右侧栏",
  signIn: "登录",
  signOut: "退出登录",
  unknown: "未知",
  userProfile: "用户资料",
  version: "版本",
  view: "视图",
  viewData: "查看数据",
};
