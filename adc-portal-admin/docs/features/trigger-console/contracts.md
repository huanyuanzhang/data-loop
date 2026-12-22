---
status: in-progress
owner: frontend
source_paths:
  - src/api/trigger/event/index.ts
  - src/api/trigger/uploadTask/index.ts
  - src/api/trigger/uploadFile/index.ts
  - src/views/trigger/event-center/index.vue
  - src/views/trigger/event-center/components/EventDetailPanel.vue
  - src/views/trigger/upload-task/index.vue
  - src/views/trigger/upload-task/components/TaskDetailPanel.vue
  - src/utils/dict.ts
related_tasks:
  - docs/90-tasks/trigger-console-menus/plan.md
last_updated: 2026-07-15
---

# Trigger 控制台 — 接口契约与开发规范

本文档定义 Trigger 控制台业务模块的**接口契约、路由规范、字典枚举、组件结构和交互约束**,确保后续修改严格对齐既有约定,避免字段错位、路径不匹配、字典不一致等问题。

> Trigger 控制台是 adc-portal-admin 中的一个一级菜单,包含「事件中心」和「上传任务」两个二级菜单,用于管理自动驾驶数据采集触发链路:从事件触发 → 上传任务下发 → 文件上传完成的全流程可视化。

## Architecture

```
Trigger 控制台 (/trigger)
├── 事件中心 (/trigger/event-center)        ── 列表页 + 右侧详情面板
│   ├── API: /collection/trigger/events
│   ├── API: /collection/trigger/events/{eventId}/detail
│   └── 详情面板独立调用详情接口(列表 VO 与详情 VO 字段不同)
│
└── 上传任务 (/trigger/upload-task)          ── 列表页 + 下方详情面板
    ├── API: /collection/trigger/tasks
    ├── API: /collection/trigger/tasks/refresh-token (批量重发,POST body)
    ├── API: /collection/trigger/files (详情面板右侧文件列表)
    └── projectLevel 参数取自头部租户下拉框选中项的 name
```

## 路由规范

### 菜单配置(后端 system_menu 表)

| 菜单层级 | name           | path           | component                       | type |
|----------|----------------|----------------|---------------------------------|------|
| 一级     | Trigger 控制台 | /trigger       | (空,目录)                      | 目录  |
| 二级     | 事件中心       | event-center   | trigger/event-center/index      | 菜单  |
| 二级     | 上传任务       | upload-task    | trigger/upload-task/index       | 菜单  |

**关键约束**:
- 二级菜单的 `component` 字段**必须带 `/index` 后缀**(例如 `trigger/event-center/index`),不能写成 `trigger/event-center`。
- 原因:`src/utils/routerHelper.ts` 中 `import.meta.glob('../views/**/*.{vue,tsx}')` 使用 `item.includes(componentPath)` 匹配,不带 `/index` 会同时命中 `index.vue` 和 `components/EventDetailPanel.vue`,导致路由指向错误组件。
- 一级目录 `component` 留空,使用 ParentLayout 透传。

### 页面间跳转

事件中心 → 上传任务:通过 `router.push` 携带 `eventId` 查询参数:

```ts
router.push({
  path: '/trigger/upload-task',
  query: { eventId: row.eventId }
})
```

上传任务页 `onMounted` 检测 URL 是否带 `eventId`:
- **带 eventId**(从事件中心跳转):不固定默认时间范围,由后端按 eventId 查询
- **不带 eventId**(直接访问菜单):默认近 24 小时时间范围

## API 契约

### 1. 事件中心

#### `GET /admin-api/collection/trigger/events` — 分页查询事件列表

文件: `src/api/trigger/event/index.ts`

**Query 参数** (`EventPageParam extends PageParam`):
| 字段 | 类型 | 说明 |
|------|------|------|
| pageNo | number | 页码 |
| pageSize | number | 每页条数 |
| createTimeStart | string | 创建时间起 (YYYY-MM-DD HH:mm:ss) |
| createTimeEnd | string | 创建时间止 |
| eventStatus | string | 事件状态 |
| triggerId | string | Trigger ID |
| vehicleId | string | 车辆 ID (UI 显示为"VIN码") |

**响应** (`TriggerEventRespVO[]`):含 `eventId / vehicleId / triggerId / configId / configVersion / triggerTime / priority / sceneDesc / vehicleStateJson / fileListJson / eventStatus / pingcodeId / pingcodeNo / pingcodeCreateReason / uploadTaskCreated / createTime` 等字段。

#### `GET /admin-api/collection/trigger/events/{eventId}/detail` — 查询事件详情

**响应** (`TriggerEventDetailRespVO`):字段更丰富,含 `configSummary / triggerTime(number,毫秒) / vehicleState / fileCount / fileSummary / fileTypes[] / histories[]` 等详情独有字段。

**注意**:列表 VO 与详情 VO 字段不同,详情面板必须独立调用详情接口,不能复用列表行数据。

### 2. 上传任务

#### `GET /admin-api/collection/trigger/tasks` — 分页查询上传任务

文件: `src/api/trigger/uploadTask/index.ts`

**Query 参数** (`UploadTaskPageParam extends PageParam`):
| 字段 | 类型 | 说明 |
|------|------|------|
| createTimeStart | string | 创建时间起 |
| createTimeEnd | string | 创建时间止 |
| eventId | string | 事件 ID(从事件中心跳转时携带) |
| projectLevel | string | **项目级别,取自头部租户下拉框选中项的 name(例如 "L4")** |
| taskId | string | 任务 ID |
| taskStatus | string | 任务状态 |
| vehicleId | string | 车辆 ID (UI 显示为"VIN码") |

**响应** (`UploadTaskRespVO[]`):含 `taskId / eventId / vehicleId / uploadPriority / uploadStrategyJson / stsMetaJson / taskStatus / totalFiles / completedFiles / failedFiles / tenantId / createTime / completedAt` 等。

**projectLevel 获取方式**:
```ts
import * as TenantApi from '@/api/system/tenant'
import { getVisitTenantId } from '@/utils/auth'

const syncProjectLevelFromTenant = async () => {
  const tenantId = getVisitTenantId()
  if (!tenantId) return
  const tenants = await TenantApi.getTenantList()
  const current = tenants.find((t) => t.id === tenantId)
  if (current?.name) queryParams.projectLevel = current.name
}
```
- `TenantVisit` 切换租户后会 `refreshPage()`,`onMounted` 重新执行自动同步,无需额外监听。
- 搜索栏**不要**再单独放项目级别输入框。

#### `POST /admin-api/collection/trigger/tasks/refresh-token` — 批量重发 STS Token

**Request Body**: `{ "taskIds": "id1,id2,id3" }` (逗号分隔字符串)

**关键约束**:
- `taskIds` 必须放在 body 中,不能作为 path 参数
- 选中多个任务时只调用一次此接口,**不要**调用单个任务的 refresh-token 接口
- 此业务不需要调用 `/system/auth/refresh-token`(那是 axios 拦截器在 401 时自动触发的认证刷新,与此业务无关,不能移除)
- 成功后不自动刷新列表,只清空选中状态

### 3. 上传文件

#### `GET /admin-api/collection/trigger/files` — 分页查询上传文件

文件: `src/api/trigger/uploadFile/index.ts`

**Query 参数** (`UploadFilePageParam extends PageParam`):
| 字段 | 类型 | 说明 |
|------|------|------|
| fileName | string | 文件名,模糊匹配 |
| fileType | string | 文件类型 |
| taskId | string | 任务 ID |
| uploadStatus | string | 上传状态 |

**响应** (`UploadFileRespVO[]`):含 `filePath / fileName / fileSize / fileType / sensorModulesJson / checksum / ossBucket / ossKey / uploadStatus / etag / errorMessage / completedTime` 等。

**使用场景**:TaskDetailPanel 右侧文件列表,按当前选中任务的 `taskId` 查询。

### 4. 配置发布阶段汇总

#### `GET /admin-api/collection/trigger/configs/releases/{releaseBatch}/stage-summary` — 查询发布阶段车辆状态汇总

文件: `src/api/trigger/config/index.ts`

**Path 参数**: `releaseBatch`，发布ID。

**响应** (`TriggerReleaseStageSummaryVO`):

- 发布信息：`releaseBatch / configId / version / releasePhase / status`
- 灰度阶段 `gray` 与正式阶段 `formal` 均返回：`total / successCount / failedCount / runningCount / pausedCount`

**关键约束**:

- 发布流程第 3 步和第 4 步的概览统计必须使用本接口，不得根据逐车下发分页列表自行汇总。
- `GET /configs/releases/{releaseBatch}/deliveries` 仅负责逐车明细展示；其当前页数据不能代表整个发布阶段。
- 发布详情中的当前阶段和状态优先使用本接口返回的 `releasePhase`、`status`。

## 字典枚举

所有 Trigger 相关字典在 `src/utils/dict.ts` 的 `DICT_TYPE` 枚举中定义,**必须使用这些常量名,不要自创**:

| 枚举常量 | dictType 值 | 用途 |
|---------|-------------|------|
| `TRIGGER_PRIORITY` | trigger_priority | 事件/规则优先级(通用) |
| `TRIGGER_EVENT_STATUS` | trigger_event_status | 事件处理状态 |
| `TRIGGER_UPLOAD_TASK_STATUS` | trigger_upload_task_status | 上传任务状态 |
| `TRIGGER_FILE_TYPE` | trigger_file_type | 上报文件类型 |
| `TRIGGER_UPLOAD_FILE_STATUS` | trigger_upload_file_status | 上传文件状态 |
| `TRIGGER_DATA_FILE_STATUS` | trigger_data_file_status | 数据文件入湖状态 |
| `TRIGGER_UPLOAD_PRIORITY` | trigger_upload_priority | 上传任务下发优先级 |
| `TRIGGER_VEHICLE_ONLINE_STATUS` | trigger_vehicle_online_status | 车辆心跳在线状态 |
| `TRIGGER_ACK_STATUS` | trigger_ack_status | 车端确认响应状态 |
| `TRIGGER_DELIVERY_STATUS` | trigger_delivery_status | 配置版本下发记录状态 |
| `TRIGGER_LIFECYCLE_STATUS` | trigger_lifecycle_status | 定义、配置、配置版本状态 |

**常见命名陷阱**(后端字典名与直觉不一致,必须按上表):
- 优先级是 `trigger_priority`,**不是** `trigger_event_priority`
- 上传文件状态是 `trigger_upload_file_status`,**不是** `trigger_file_upload_status`(语序不同)

**使用方式**:
```ts
import { DICT_TYPE, getStrDictOptions, getDictLabel, getDictOptions } from '@/utils/dict'

// 搜索栏下拉选项
getStrDictOptions(DICT_TYPE.TRIGGER_EVENT_STATUS)

// 表格列展示标签
getDictLabel(DICT_TYPE.TRIGGER_UPLOAD_TASK_STATUS, row.taskStatus)

// 获取 Tag 颜色
getDictOptions(DICT_TYPE.TRIGGER_UPLOAD_TASK_STATUS).find(opt => opt.value === status)?.colorType
```

## 组件结构规范

### 文件组织

```
src/views/trigger/
├── event-center/
│   ├── index.vue                       ── 列表页 + 右侧详情面板(单文件 split 布局)
│   └── components/
│       └── EventDetailPanel.vue        ── 事件详情面板
└── upload-task/
    ├── index.vue                       ── 列表页 + 下方详情面板
    └── components/
        └── TaskDetailPanel.vue         ── 任务详情面板(左右分栏)
```

### 列表页标准结构

```
ContentWrap (搜索区域)
  └── el-form (:inline, label-width="90px")
      ├── Task ID / Event ID / VIN码 等 el-input
      ├── 状态 el-select (getStrDictOptions)
      ├── 创建时间 el-date-picker (datetimerange)
      └── 查询 / 重置 按钮

ContentWrap (列表区域)
  ├── panel-header (标题 + 批量操作按钮)
  ├── el-table (border, highlight-current-row, @row-click, @selection-change)
  │   ├── el-table-column type="selection" (仅 upload-task)
  │   ├── 业务列
  │   └── 分页 Pagination
  └── 下方/右侧:DetailPanel
```

### 布局约束

- **事件中心**:左右 split 布局(左列表 + 右详情),使用 flex + `min-width:0`,**不要用 grid**(grid 会导致内容压缩)
- **上传任务**:上下布局(上列表 + 下详情),详情面板内部再左右分栏:
  - 左侧 360px 固定:任务详情 + 上传策略 + STS 元数据
  - 右侧自适应:上传文件列表
  - 屏幕 < 1160px 时切换为上下布局

### 详情面板交互

**EventDetailPanel**:
- 接收 `eventId: string | undefined` prop
- 内部 watch eventId,变化时调用 `getEventDetail(eventId)`
- 无选中事件时显示空状态:"请选择左侧列表中的事件查看详情"
- **不要**默认激活第一个事件
- **不要**包含重试上传按钮(已移除)
- Event ID 列为可点击链接,当前选中项紫色,未选中项蓝色

**TaskDetailPanel**:
- 接收 `row: UploadTaskRespVO | null` prop
- 无选中任务时显示空状态
- 右侧文件列表按 `row.taskId` 调用 `getUploadFilePage`

## 业务交互约束(Hard Constraints)

以下约束来自用户明确反馈,修改时必须遵守:

1. **VIN码命名**:搜索栏标签、placeholder、表格列头、详情面板标签中,`vehicleId` 字段的显示文本统一为"VIN码",**不是**"车辆 ID"或"车辆"。

2. **车辆 ID 不脱敏**:车辆列表的 `vehicleId` 列必须显示完整值,**不要**隐藏或脱敏处理。

3. **事件 ID 可点击交互**:Event ID 列为可点击链接,点击后跳转详情面板;只有当前选中项的 Event ID 显示紫色,其他为蓝色。

4. **默认激活**:首次进入页面**不要**默认激活第一个事件/任务,详情面板显示空状态。

5. **上传中状态禁用重试**:事件状态为 `uploading` 时,重试上传按钮必须禁用(注:事件中心已移除重试按钮,此约束保留供未来恢复时参考)。

6. **时间范围默认值**:
   - 首次进入事件中心/上传任务页(非跳转),时间范围默认为近 24 小时
   - 点击"重置"按钮时,时间范围重置为近 24 小时(**不是**清空)
   - 时间格式必须为 `YYYY-MM-DD HH:mm:ss`(匹配 datetime picker 的 `value-format`)
   - **例外**:从事件中心跳转到上传任务(URL 带 eventId)时,不固定时间范围

7. **批量重发 Token**:
   - 支持多选任务(`el-table-column type="selection"`)
   - 按钮在选中数为 0 时禁用
   - 调用 `POST /collection/trigger/tasks/refresh-token`,body 为 `{ taskIds: "id1,id2" }`
   - 成功后清空选中,**不**自动刷新列表
   - 此业务不调用 `/system/auth/refresh-token`

8. **STS 到期时间**:取自 `stsMetaJson.expiration` 字段(毫秒时间戳),用 `formatDate` 转为 `YYYY-MM-DD HH:mm:ss`;转换失败(字段缺失或非数字)显示空字符串(**不是** "-")。

9. **projectLevel 来源**:取自头部租户下拉框选中项的 `name`(通过 `getVisitTenantId()` + `TenantApi.getTenantList()` 查到对应租户的 name),搜索栏**不要**单独放项目级别输入框。

## 常见错误与修复

| 错误现象 | 原因 | 修复方式 |
|---------|------|---------|
| 菜单点击后显示详情页而非列表页 | component 字段不带 /index | 配置为 `trigger/event-center/index` |
| 字典选项为空 | 字典名拼错(如 trigger_event_priority) | 改用 `TRIGGER_PRIORITY` (`trigger_priority`) |
| 事件详情字段缺失 | 复用了列表行数据 | 改为独立调用 `getEventDetail(eventId)` |
| 切换租户后 projectLevel 不更新 | 未在 onMounted 同步 | `onMounted` 中先 `await syncProjectLevelFromTenant()` 再 `getList()` |
| 从事件中心跳转后查询不到任务 | 默认近 24 小时过滤掉了旧任务 | 检测 URL `eventId`,有时不设默认时间范围 |
| 重发 Token 调了多次接口 | 选中多个任务循环调用单个接口 | 改为一次批量调用,body 传逗号分隔 taskIds |
| STS 到期时间显示 "-" | 历史代码返回 '-' | 改为返回空字符串 `''` |
| split 布局内容被压缩 | 使用了 grid 布局 | 改为 flex + `min-width:0` |

## 修改 Checklist

修改 Trigger 控制台相关代码时,逐项确认:

- [ ] API 路径与契约一致(`/collection/trigger/...`)
- [ ] 请求/响应 TS 类型与后端字段对齐
- [ ] 字典使用 `DICT_TYPE.TRIGGER_*` 常量,名称与上表一致
- [ ] vehicleId 显示文本为"VIN码"
- [ ] 时间范围默认近 24 小时(跳转场景除外),重置也回到近 24 小时
- [ ] 列表 component 路径带 `/index` 后缀
- [ ] 详情面板独立调用详情接口
- [ ] 批量接口 body 传 taskIds 字符串
- [ ] projectLevel 取自租户 name,无独立搜索框
- [ ] STS 到期时间转换失败显示空字符串
- [ ] split 布局使用 flex 而非 grid
