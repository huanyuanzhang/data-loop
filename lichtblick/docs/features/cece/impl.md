---
status: draft
owner: AI
source_paths:
  - packages/suite-base/src/panels/StatusPanel/index.tsx
  - docs/features/cece/VehicleDiagnosticSummary.proto
  - packages/suite-web/public/autodrive-layouts.json
last_updated: 2026-08-20
---

# 诊断面板实现

> 产品思考见 [design.md](./design.md)。契约入口见 [README.md](./README.md)。

## 数据流

```text
DataSource
  -> useMessagesByTopic(["/diagnose_bridge_msg"], historySize: 1)
  -> latest MessageEvent.message
  -> buildSummaryPanelData()
  -> StatusPanel 分组网格
```

面板直接订阅固定 Topic，不依赖 Topic 列表做前置过滤，也不使用 mock。没有消息时显示等待状态。

## 平台可见性

- `packages/suite-base/src/panels/index.ts` 将 `StatusPanel` 标记为 `hideOnHttps`。
- `PanelCatalogProvider` 在 HTTPS 环境过滤该面板，因此 HTTPS 云端的 Add Panel 目录不会显示它；HTTP 车端仍可见。
- `CurrentLayoutProvider` 根据当前环境汇总 `desktopOnly` 和 `hideOnHttps` 面板类型，调用 `removePanelTypesFromLayout`，加载默认布局或已有布局时移除不可用的 `StatusPanel` 及其 Tab 内嵌引用。
- Electron 端通常使用 `file://`，不会触发 `hideOnHttps`；若 Electron 加载 HTTPS 页面，则按 HTTPS 规则隐藏。

## 适配规则

`buildSummaryPanelData(message)` 接收运行时 protobuf 反序列化后的 `unknown`：

1. 要求顶层对象存在且 `items` 是数组。
2. 优先读取 `category`，按 0～5 映射六个大类，6 固定归入“其他诊断”。
3. `category` 缺失时，再使用 `name` 语义名称和 `type` 数值兼容旧消息；item 名称和值保持后端原始显示。
4. 每个项目都创建一个面板项，不因 `status=0`、`value=""`、`stamp_us="0"` 而丢弃。
5. `ITEM_INFO` 显示值；状态项映射 `DIAG_NORMAL/WARNING/ERROR/PENDING/UNKNOWN`。
6. `parent_name`（同时兼容运行时的 `parentName`）相同的项目合并到同一父项目行，父名称作为行首，子项目紧跟其后并保留间距；可用宽度不足时子项目自动换行。
7. 正常状态不显示 `reason`；故障和预警状态的 `reason` 在悬停详情中使用对应状态颜色强调，`soc_id` 和大于 0 的 `stamp_us` 也在详情中显示。
8. 有 `reason` 或 `value` 的状态项和有详情的信息项支持 hover 查看详情；`reason` 与 `value` 均为空的状态项不创建 tooltip。`value` 在项目本体和 tooltip 中最多显示 1000 个字符，超出部分以 `...` 代替；tooltip 内容仍限制在自身可用宽度内，并允许长的连续字符串换行。统一使用默认鼠标光标，不切换为帮助光标。
9. 分类标题使用固定宽度，item 列表在剩余空间内自动换行；无值状态项使用 160px 宽度，有值状态项按内容自适应宽度，空间不足时换行；info item 自身保持单行，避免名称和值被拆开。
10. 分组按项目首次出现的顺序生成，未知项目归入“其他诊断”。

## 维护边界

后端负责诊断聚合、状态判定、错误码解释、阈值和时间戳；前端负责 Topic 订阅、结构校验、名称/编号兼容、分组和展示。线上新增项目时先保证不丢项，再补充名称映射和 proto 定义。
