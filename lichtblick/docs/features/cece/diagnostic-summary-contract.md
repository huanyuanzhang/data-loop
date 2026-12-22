---
status: draft
owner: AI
source_paths:
  - packages/suite-base/src/panels/StatusPanel/
  - docs/features/cece/VehicleDiagnosticSummary.proto
last_updated: 2026-08-11
---

# 诊断汇总 Topic 契约

> 产品与功能背景见 [README.md](./README.md)。技术实现见 [impl.md](./impl.md)。

## Topic

```text
/diagnose_bridge_msg
```

消息定义见 [VehicleDiagnosticSummary.proto](./VehicleDiagnosticSummary.proto)，顶层消息包含 `items[]`。

## 字段

```text
VehicleDiagnosticSummary
  uint32 schema_version
  string vehicle_id
  DiagnosticItem[] items
  string ruleset_version

DiagnosticItem
  ItemType type
  string name
  string soc_id
  DiagnosticItemKind kind
  DiagnosticStatus status
  string value
  string reason
  uint64 stamp_us
  string parent_name
  Category category
```

## 当前线上样例

除 proto 中的 0～16 外，线上消息还出现：

| type | name                | 分组     | kind        |
| ---: | ------------------- | -------- | ----------- |
|   13 | PLATOON_INFO        | 功能状态 | ITEM_INFO   |
|   14 | PLATOON_ERROR       | 功能状态 | ITEM_STATUS |
|   15 | MRC                 | 功能状态 | ITEM_STATUS |
|   16 | RECORD_DATA         | 记录     | ITEM_STATUS |
|   17 | SOFTWARE_VERSION    | 车辆信息 | ITEM_INFO   |
|   18 | LEADER_VEHICLE_LEN  | 车辆信息 | ITEM_INFO   |
|   19 | LEADER_VEHICLE_MASS | 车辆信息 | ITEM_INFO   |

由于这些名称比数字更能表达业务含义，面板名称优先于编号。

## 状态枚举

|  值 | 名称         | 面板表现   |
| --: | ------------ | ---------- |
|   0 | DIAG_UNKNOWN | 灰色待接入 |
|   1 | DIAG_NORMAL  | 绿色正常   |
|   2 | DIAG_WARNING | 黄色预警   |
|   3 | DIAG_ERROR   | 红色故障   |
|   4 | DIAG_PENDING | 灰色待接入 |

## 面板行为

1. 固定订阅 `/diagnose_bridge_msg`，保留最后一条消息。
2. 遍历所有 `items[]`，不根据字段是否为空过滤项目。
3. 使用 `category` 映射分组：0 车辆与传感器、1 模块节点、2 系统资源、3 功能状态、4 记录、5 车辆信息、6 其他。
4. `category` 缺失时，名称和编号作为兼容兜底；仅分类标题显示中文，item 名称和值保持原始值。
5. 相同 `parent_name` 的项目在同一行紧凑展示，父名称不再单独占一行。
6. `ITEM_INFO` 不计入状态数量，但仍然显示。
7. `stamp_us=0` 视为未提供，不展示时间。
