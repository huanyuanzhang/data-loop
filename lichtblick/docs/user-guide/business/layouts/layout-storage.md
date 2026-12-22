---
title: 布局存储与同步
feature_id: layout
order: 2
source_paths:
  - packages/suite-base/src/services/LayoutManager/
  - packages/suite-base/src/IdbLayoutStorage.ts
ai:
  capabilities:
    - layout.create
---

# 布局存储与同步

![布局 Tab 与布局操作入口](../../images/layouts.png)

## 功能是什么

布局的双层存储体系：本地永远可编辑可保存（IndexedDB / 桌面端本地文件）；登录门户账号后自动启用**云端同步**，同一账号在不同机器/浏览器打开同一布局。类 Git 的 working/baseline 模型保证"编辑中的草稿"与"最后保存版本"不互相覆盖。

## 入口与按钮位置

- **保存 / 另存为 / 删除**：AppBar 中间布局名下拉内操作。
- **导入 / 导出 JSON**：「视图 → 从文件导入布局… / 导出布局到文件…」。
- **同步状态**：布局列表中每项带有同步状态标记（新 / 已更新 / 已同步 / 本地已删除 / 远端已删除）。

## 展示逻辑与"为什么看不到"排查

1. **云端没有同步选项**：远程同步**以登录为前提**——未登录时只有本地布局。右上角登录，见[登录](../data-connectivity/login)。
2. **刷新后布局丢失（Web 端）**：Web 端本地布局存在浏览器 IndexedDB，清缓存/无痕模式会丢；重要布局请导出 JSON 或登录同步。
3. **另一台机器看不到已保存布局**：确认两边登录同一账号；离线期间的改动会保持 `updated` 状态，联网后自动推送。
4. **删除的布局又出现/消失**：留意同步状态机——本地删除与远端删除是两种状态，另一端的既有副本按状态收敛。
5. **应用配置（主题/语言等）没有同步**：面板 key-value 类 AppConfiguration 设计为仅本地，不走远程。

## 技术备注

- 分层：`NamespacedLayoutStorage`（namespace 统一 `"local"`，登录/退出不丢布局）→ `WriteThroughLayoutCache` → `IdbLayoutStorage`。
- 远程：`RemoteLayoutStorageGate` 依 `currentUser` 条件注入 `DeepWayLayoutStorage`（`/admin-api/data/visual/layout/*`）。
- 功能文档：`docs/features/layout/`（存储结构、远程协议细节见 impl-storage / impl-remote-integration）
