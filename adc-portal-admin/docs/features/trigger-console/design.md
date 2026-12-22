# Trigger 控制台 - Design

## 设计目标

参考 `docs/features/trigger-console/trigger-cloud-ui-complete.html` 中的《事件中心》、《上传任务》部分,在 adc-portal-admin 中实现两个业务页面,严格遵循项目 skills 约束:

- `project-feature-implementation`:API 层 + 列表页 + 详情组件模式
- `project-api-change`:`src/api/<domain>/<entity>/index.ts` 标准模式
- `documentation-rules`:feature 三件套 + 任务文档

## 关键设计决策

### 1. 菜单结构

```
trigger 控制台 (dir, /trigger, parentId=0)
├── Trigger配置 (dir, config, icon=ep:operation)
│   ├── 配置管理 (menu, management, component=trigger/config-management/index, componentName=TriggerConfigManagement, icon=ep:setting)
│   ├── 规则管理 (menu, rules, component=trigger/rule-management/index, componentName=TriggerRuleManagement, icon=ep:list)
│   ├── 配置版本（内嵌于配置管理；不注册独立 menu / route）
│   └── 发布管理 (menu, releases, component=trigger/release-management/index, componentName=TriggerReleaseManagement, icon=ep:promotion)
├── 事件中心 (menu, event-center, component=trigger/event-center/index, componentName=TriggerEventCenter)
└── 上传任务 (menu, upload-task, component=trigger/upload-task/index, componentName=TriggerUploadTask)
```

- 一级菜单为目录类型(type=1),`path` 必须以 `/` 开头
- 非顶级目录和页面菜单的 `path` 都使用相对路径(不以 `/` 开头)
- `component` 路径对应 `src/views/<component>.vue`,由 `import.meta.glob('../views/**/*.{vue,tsx}')` 自动解析
- 路由完全由后端菜单树驱动,前端无需在 `remaining.ts` 注册
- `Trigger配置` 设置 `alwaysShow=true`,确保稳定显示二级目录层级

### 2. API 路径规范

遵循 `/{domain}/{entity}/{action}` 模式:

- 事件中心:`/trigger/event/page`、`/trigger/event/get`、`/trigger/event/retry-upload` 等
- 上传任务:`/trigger/upload-task/page`、`/trigger/upload-task/get`、`/trigger/upload-task/refresh-status` 等

### 3. 页面布局

#### 事件中心(split 布局)

```
┌──────────────────────────────────┬──────────────┐
│ ContentWrap                      │              │
│  ┌────────────────────────────┐  │ EventDetail  │
│  │ el-form (查询条件)          │  │ Panel        │
│  └────────────────────────────┘  │              │
│  ┌────────────────────────────┐  │ 状态 / Event │
│  │ el-table (事件列表)         │  │ ID / Trigger │
│  │  - Event ID                │  │ / 车辆 / 优先│
│  │  - Trigger / 车辆 / 优先级  │  │ 级 / 车辆状 │
│  │  - 状态 / PingCode / 文件数 │  │ 态 / 配置 /  │
│  │  - 创建时间 / 操作(任务)   │  │ PingCode /  │
│  └────────────────────────────┘  │ 文件 / 时间 │
│  Pagination                      │ 线           │
└──────────────────────────────────┴──────────────┘
```

- 左侧为列表(自适应宽度),右侧为详情面板(固定 390px)
- 点击行即更新右侧详情
- 默认选中第一行
- 响应式:屏幕宽度 < 1160px 时,详情面板移至下方

#### 上传任务(列表 + 下方详情)

```
┌──────────────────────────────────────────────┐
│ ContentWrap                                  │
│  ┌────────────────────────────────────────┐  │
│  │ el-form (查询条件)                      │  │
│  └────────────────────────────────────────┘  │
│  panel-header: 上传任务 | 刷新状态/重发Token │
│  ┌────────────────────────────────────────┐  │
│  │ el-table (任务列表)                     │  │
│  │  - Task ID / Event ID / 车辆 / 文件 /   │  │
│  │    完成 / 进度 / 状态 / STS 到期        │  │
│  └────────────────────────────────────────┘  │
│  Pagination                                  │
└──────────────────────────────────────────────┘
┌──────────────────────────────────────────────┐
│ TaskDetailPanel                              │
│  ┌────────────────┐ ┌────────────────────┐   │
│  │ 文件状态表格    │ │ STS 授权摘要       │   │
│  │ (文件名/大小/   │ │ (bucket/prefix/权  │   │
│  │  类型/OSS/状态) │ │  限/限速/到期)     │   │
│  └────────────────┘ └────────────────────┘   │
└──────────────────────────────────────────────┘
```

- 上方为任务列表,下方为文件状态表格 + STS 授权摘要(左右并排)
- 点击行即更新下方详情
- 进度条使用 `el-progress` 组件,根据状态显示不同颜色

### 4. 字典设计

新增 4 个 DICT_TYPE 常量,字典数据通过 dict-management skill 创建:

| DICT_TYPE | 用途 | 字典值 |
|---|---|---|
| `TRIGGER_EVENT_PRIORITY` | 事件优先级 | critical(danger) / high(warning) / medium(info) / low(info) |
| `TRIGGER_EVENT_STATUS` | 事件状态 | uploading(primary) / completed(success) / failed(danger) / ingesting(warning) / pending(info) |
| `TRIGGER_UPLOAD_TASK_STATUS` | 上传任务/文件状态 | uploading(primary) / completed(success) / failed(danger) / pending(info) |
| `TRIGGER_FILE_TYPE` | 文件类型 | rosbag / mcap / image / snapshot |

### 5. 车辆 ID 脱敏

参考 HTML 中的 `***3456` 格式,前端对车辆 ID 做脱敏处理:保留后 4 位,前缀用 `***` 替代。

### 6. 事件中心 → 上传任务跳转

事件中心列表的操作列提供「任务」按钮,点击后跳转到上传任务页面,并通过 URL query 携带 `eventId` 参数,上传任务页面在 `onMounted` 时读取该参数并自动填充到搜索条件中。

### 7. i18n 策略

暂用中文硬编码,与 `data-slice` 模块保持一致。后续如需国际化,可统一抽取到 `src/locales/zh-CN.ts` 的 `trigger` 命名空间。

### 8. URL 状态同步

上传任务页面使用 `useUrlQuery` hook 同步筛选参数到 URL,支持从事件中心跳转时携带 `eventId`。事件中心页面暂不使用 URL 同步(参考 HTML 行为)。

## 非目标

- 不接入外部微应用(本仓库原生页面)
- 不实现 OpenAPI 未提供的 JSON Diff、发布暂停和失败重试动作
- 不在列表页内嵌详情区域；规则、配置和版本详情使用抽屉，发布详情使用与新建发布一致的只读全页流水线

## 配置与发布管理

- `trigger.openapi.json` 是配置域功能范围和字段定义的主契约，HTML 原型只补充信息层级。
- Trigger 定义与 Trigger 配置是两个独立实体：定义描述单条触发规则，配置通过 `triggerIds` 聚合规则。
- 配置版本由后端根据配置生成 `configJson` 与 checksum，前端只提交配置、灰度规则和备注。
- 发布面向明确的车辆 VIN 列表；车辆来自心跳分页接口，发布详情展示批次汇总及逐车下发、ACK 状态。
- 接口未提供独立详情查询时，详情使用当前列表完整行作为发布主数据；配置抽屉额外查询其关联规则，发布全页详情按配置、版本和发布ID补查上下文及逐车下发记录。
