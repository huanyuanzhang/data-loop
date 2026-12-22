---
status: draft
owner: AI
source_paths:
  - packages/suite-base/src/panels/StatusPanel/
  - docs/features/cece/VehicleDiagnosticSummary.proto
last_updated: 2026-09-09
---

# 诊断面板设计

> 技术实现见 [README.md](./README.md) 和 [impl.md](./impl.md)。

## 设计目标

后端将车辆诊断结果汇总到 `/diagnose_bridge_msg`，前端只订阅并展示完整快照，不重新订阅各个原始 Topic，也不复制后端的车型规则和阈值逻辑。

## 设计决策

| 决策                                               | 原因                                                          |
| -------------------------------------------------- | ------------------------------------------------------------- |
| 固定订阅 `/diagnose_bridge_msg`                    | 避免旧布局配置继续指向旧 Topic                                |
| 以 `items[]` 为唯一数据入口                        | 实际消息是扁平列表                                            |
| HTTP 车端提供、HTTPS 云端隐藏面板                    | 车辆诊断依赖现场调试数据源，云端 Web 不提供该入口                |
| `category` 优先分类                                | 分类标题显示中文，项目名称和内容保持后端原始值                |
| 未知类型归入“其他诊断”                             | 新增后端项目不会被丢弃                                        |
| 前端只映射 status                                  | 状态、reason 和业务规则由后端负责                             |
| 状态项按值自适应宽度，`value` 最多显示 1000 个字符 | 控制异常长诊断值对面板高度和布局的影响，超出部分以 `...` 表示 |

## 局限

- 协议文件当前只定义到 `SOFTWARE_VERSION=16`，但线上样例已出现 `LEADER_VEHICLE_LEN` 和 `LEADER_VEHICLE_MASS`；面板已兼容显示，正式协议仍建议补充枚举。
- 项目分组由前端映射决定；新增名称时应同步更新 `NAME_META`。
- `stamp_us=0` 被视为未提供，不显示 1970 年时间。
