---
status: in-progress
owner: frontend
source_paths:
  - src/api/trigger/event/index.ts
  - src/api/trigger/uploadTask/index.ts
  - src/api/trigger/config/index.ts
  - src/views/trigger/event-center/index.vue
  - src/views/trigger/event-center/components/EventDetailPanel.vue
  - src/views/trigger/upload-task/index.vue
  - src/views/trigger/upload-task/components/TaskDetailPanel.vue
  - src/views/trigger/rule-management/index.vue
  - src/views/trigger/config-management/index.vue
  - src/views/trigger/version-management/index.vue
  - src/views/trigger/release-management/index.vue
  - src/views/trigger/release-management/components/ReleaseDetailView.vue
  - src/utils/dict.ts
related_tasks:
  - docs/90-tasks/trigger-console-menus/plan.md
  - docs/90-tasks/trigger-config-management/plan.md
  - docs/90-tasks/link-upload-task-to-trigger-data/plan.md
  - docs/90-tasks/optimize-release-detail-delivery-loading/plan.md
last_updated: 2026-08-11
---

# Trigger 控制台 (Trigger Console)

Trigger 云端控制台模块提供规则、配置、版本、发布、车辆信息、事件中心和上传任务管理，用于覆盖 Trigger 配置生成、版本发布、逐车 ACK、车辆观测、事件与文件上传链路。

## Feature Overview

- 一级菜单:Trigger 控制台(`/trigger`)
- 数据观测
  - 车辆信息(`/trigger/observation/vehicle-info`)：车辆概览、筛选、配置与下发结果、详情抽屉
- 二级菜单:
  - Trigger配置(`/trigger/config`):配置域目录
    - 配置管理(`/trigger/config/management`):配置 CRUD、关联规则与配置版本生命周期
    - 规则管理(`/trigger/config/rules`):Trigger 定义 CRUD
    - 配置版本不再注册独立菜单或路由；版本能力由配置管理页面内嵌提供
    - 发布管理(`/trigger/config/releases`):创建发布、批次进度与逐车 ACK
  - 事件中心(`/trigger/event-center`):事件列表 + 抽屉详情
  - 上传任务(`/trigger/upload-task`):任务列表 + 抽屉详情
- 路由由后端菜单树动态生成,无需手动注册
- 接口契约以 `trigger.openapi.json` 为准，交互 HTML 仅作辅助参考
- 规则、配置和版本详情使用抽屉；发布详情切换为与新建发布一致的全页流水线，灰度成功后可继续正式发布
- 正式发布自动排除已灰度成功车辆；灰度、正式车辆列表展示当前生效配置和当前生效版本

## Architecture

```
src/api/trigger/event/index.ts                            ← API 层:事件分页/详情/重试/统计/导出
src/api/trigger/uploadTask/index.ts                       ← API 层:任务分页/详情/刷新状态/重发Token
src/api/trigger/config/index.ts                           ← API 层:规则/配置/版本/发布/车辆
src/views/trigger/event-center/index.vue                  ← 事件中心页面:Filter + Table + Pagination + split 详情面板
src/views/trigger/event-center/components/EventDetailPanel.vue  ← 事件详情面板(状态/车辆/PingCode/时间线)
src/views/trigger/upload-task/index.vue                   ← 上传任务页面:Filter + Table + Pagination + 下方详情面板
src/views/trigger/upload-task/components/TaskDetailPanel.vue    ← 任务详情面板(文件状态/STS授权摘要)
src/views/trigger/rule-management/index.vue               ← 配置规则 CRUD + 抽屉详情
src/views/trigger/config-management/index.vue             ← Trigger 配置 CRUD + 关联规则抽屉
src/views/trigger/version-management/index.vue            ← 配置版本列表/创建/回滚 + 抽屉详情
src/views/trigger/release-management/index.vue            ← 发布列表/新建发布/全页详情入口
src/views/trigger/release-management/components/ReleaseDetailView.vue ← 四步发布详情/灰度转正式/逐车 ACK
src/utils/dict.ts                                         ← DICT_TYPE 扩展(4 个 trigger 字典类型)
```

## Design Decisions

见 [design.md](./design.md)

## Implementation

见 [impl.md](./impl.md)

## API Contract

### 事件中心

- `GET /admin-api/trigger/event/page` — 分页查询事件列表
- `GET /admin-api/trigger/event/get?id={id}` — 查询事件详情
- `GET /admin-api/trigger/event/get-by-event-id?eventId={eventId}` — 根据 eventId 查询详情
- `POST /admin-api/trigger/event/retry-upload?id={id}` — 重试事件上传
- `GET /admin-api/trigger/event/status-stats` — 查询事件状态统计
- `GET /admin-api/trigger/event/export-excel` — 导出事件列表

### 上传任务

- `GET /admin-api/trigger/upload-task/page` — 分页查询上传任务列表
- `GET /admin-api/trigger/upload-task/get?id={id}` — 查询上传任务详情
- `POST /admin-api/trigger/upload-task/refresh-status?id={id}` — 刷新任务状态
- `POST /admin-api/trigger/upload-task/resend-token?id={id}` — 重发 STS Token

## Dictionary

| Dict Type | 说明 | 值示例 |
|---|---|---|
| `trigger_event_priority` | 事件优先级 | critical / high / medium / low |
| `trigger_event_status` | 事件状态 | uploading / completed / failed / ingesting / pending |
| `trigger_upload_task_status` | 上传任务状态 | uploading / completed / failed / pending |
| `trigger_file_type` | 文件类型 | rosbag / mcap / image / snapshot |
