# Trigger 控制台 - Implementation

## 车辆信息（2026-08-12）

- 页面组件：`src/views/trigger/vehicle-info/index.vue`，组件名 `TriggerVehicleInfo`。
- 菜单位置：`Trigger 中心 / 数据观测 / 车辆信息`；页面组件配置为 `trigger/vehicle-info/index`。
- 已接入 `GET /collection/trigger/vehicle`、`GET /collection/trigger/vehicle/vehicle-types`、车辆在线状态和下发状态字典。
- 已按最新 OpenAPI 接入车辆完整筛选和聚合字段：车辆 ID、当前配置、发布 ID、最近下发状态、下发结果、当前/上一次配置版本、软件版本及下发次数统计。
- 指标卡使用 `GET /collection/trigger/vehicle/stats` 获取全量总车辆、在线、离线和异常车辆统计；不再根据分页列表推算。
- 在线历史使用 `GET /collection/trigger/vehicle/online-detail/{vin}`。最新接口按上线会话直接返回 VIN 码、车辆 ID、日期、上线时间、下线时间和在线时长；时间戳格式化为 `HH:mm:ss`，毫秒时长转换为 `h/m/s` 展示，仍在线或缺失字段显示 `-`。
- 车辆分页接口已直接返回聚合字段，页面删除逐车查询下发记录的 N+1 请求。
- 车辆列表表头严格按照产品 HTML：VIN 码、车辆ID、车端版本、在线状态、Trigger 配置、Trigger 配置版本、Trigger 配置发布ID、最近一次下发状态、变更次数、成功、失败/暂停、成功率、操作；VIN 使用普通文本展示，详情与在线历史统一放在操作列。
- 车端版本使用车辆接口的 `softwareVersions` 对象，按 `k1:v1;k2:v2` 格式展示；对象为空时显示 `-`。
- 发布流程的关联规则卡片清单固定最多展示两行，按两行纵向填充后向右延展；内容溢出时显示左右导航按钮并平滑横向翻页，新建发布和发布详情共用该交互。
- 灰度与正式发布结果恢复为 HTML 版逐车表格交互，直接展示车辆、当前生效配置/版本、目标版本、下发与 ACK 状态、重试次数、错误原因及发送/ACK 时间；保留后端分页、筛选、刷新和汇总指标联动。
- 新建灰度发布不再展示或提交发布 ID、灰度标识，由后端直接生成发布 ID；发布完成后的详情不再展示灰度标识，后端生成的发布 ID 继续作为后续正式发布和查询标识。

## 实现清单

### 1. API 层

#### `src/api/trigger/event/index.ts`

- `TriggerEventRespVO`:事件响应 VO,含 eventId、triggerId、triggerName、vehicleId、priority、status、pingCodeNo、pingCodeUrl、fileCount、configVersion、vehicleStatus、fileList、timeline、createTime
- `EventFileItem`:事件文件项(fileName、fileSize、fileType、ossKey、status、etag)
- `EventTimelineItem`:时间线项(time、text)
- `EventPageParam extends PageParam`:分页查询参数(eventId、priority、status 等)
- `EventStatusStatsVO`:状态统计 VO
- API 函数:`getEventPage`、`getEvent`、`getEventByEventId`、`retryEventUpload`、`getEventStatusStats`、`exportEvent`

#### `src/api/trigger/uploadTask/index.ts`

- `UploadTaskRespVO`:任务响应 VO,含 taskId、eventId、vehicleId、fileTotal、fileCompleted、progress、status、stsExpireTime、fileList、stsAuth、createTime、updateTime
- `UploadTaskFileItem`:任务文件项
- `StsAuthSummary`:STS 授权摘要(bucket、prefix、permissions、rateLimitKbps、maxConcurrent、expireTime)
- `UploadTaskPageParam extends PageParam`:分页查询参数
- API 函数:`getUploadTaskPage`、`getUploadTask`、`refreshUploadTaskStatus`、`resendStsToken`

### 2. 页面组件

#### `src/views/trigger/event-center/index.vue`

- `defineOptions({ name: 'TriggerEventCenter' })`
- 查询区:`ContentWrap` + `el-form(:inline)` + eventId/priority/status 三个筛选字段
- 列表:`el-table`(highlight-current-row) + 8 列(Event ID、Trigger、车辆、优先级、状态、PingCode、文件数、创建时间、操作)
- 操作列「任务」按钮:跳转到 `/trigger/upload-task?eventId=xxx`
- 分页:`Pagination` 组件
- split 布局:左侧列表 + 右侧 `EventDetailPanel`(固定 390px)
- 行点击更新右侧详情;默认选中第一行
- 响应式:< 1160px 时详情面板移至下方

#### `src/views/trigger/event-center/components/EventDetailPanel.vue`

- `defineOptions({ name: 'TriggerEventDetailPanel' })`
- props:`row: TriggerEventRespVO | null`
- emits:`retry`(id)
- 展示:状态、Event ID、Trigger、车辆、优先级、车辆状态、配置、PingCode、文件摘要、时间线
- 空状态:`el-empty`
- 重试上传按钮:emit retry 事件

#### `src/views/trigger/upload-task/index.vue`

- `defineOptions({ name: 'TriggerUploadTask' })`
- 查询区:taskId、eventId、vehicleId、status 四个筛选字段
- 使用 `useUrlQuery` 同步筛选参数到 URL
- `onMounted` 时从 `route.query.eventId` 读取并填充到搜索条件(支持从事件中心跳转)
- 列表:`el-table` + 8 列(Task ID、Event ID、车辆、文件、完成、进度、状态、STS 到期)
- 进度列使用 `el-progress`,根据状态显示 success/warning/exception 颜色
- 面板头部:刷新状态、重发 Token 按钮
- 下方:`TaskDetailPanel` 组件

#### `src/views/trigger/upload-task/components/TaskDetailPanel.vue`

- `defineOptions({ name: 'TriggerTaskDetailPanel' })`
- props:`row: UploadTaskRespVO | null`
- 文件状态表格:文件名、大小、类型、OSS Key、状态、ETag
- STS 授权摘要:bucket、prefix、权限、限速、到期时间
- 空状态:`el-empty`

### 3. 字典扩展

在 `src/utils/dict.ts` 的 `DICT_TYPE` 枚举中新增:

```ts
// ========== TRIGGER 模块 ==========
TRIGGER_EVENT_PRIORITY = 'trigger_event_priority',
TRIGGER_EVENT_STATUS = 'trigger_event_status',
TRIGGER_UPLOAD_TASK_STATUS = 'trigger_upload_task_status',
TRIGGER_FILE_TYPE = 'trigger_file_type',
```

### 4. 关键实现细节

#### 车辆 ID 脱敏

```ts
const maskVehicleId = (vehicleId: string | undefined): string => {
  if (!vehicleId) return '-'
  const len = vehicleId.length
  if (len <= 4) return vehicleId
  return '***' + vehicleId.slice(-4)
}
```

#### 字典标签类型映射

复用 `getDictOptions` + `colorType` 字段,与 data-slice 模块保持一致:

```ts
const getStatusTagType = (status: string): TagType => {
  const options = getDictOptions(DICT_TYPE.TRIGGER_EVENT_STATUS)
  const option = options.find((opt: DictDataType) => String(opt.value) === String(status))
  return (option?.colorType as TagType) || 'info'
}
```

#### 进度条状态映射

```ts
const getProgressStatus = (status: string): '' | 'success' | 'warning' | 'exception' => {
  if (status === 'completed') return 'success'
  if (status === 'failed') return 'exception'
  if (status === 'uploading') return 'warning'
  return ''
}
```

## 验证

- `pnpm build:dev` 编译通过
- 字典标签渲染正常(依赖后端字典数据创建)
- 菜单跳转、事件中心 → 上传任务跳转正常

## 配置域实现（2026-07-29）

- API 统一位于 `src/api/trigger/config/index.ts`，严格覆盖 OpenAPI 暴露的 Trigger 定义、配置、版本、发布、下发记录和车辆接口。
- 页面组件名分别为 `TriggerRuleManagement`、`TriggerConfigManagement`、`TriggerVersionManagement`、`TriggerReleaseManagement`。
- Trigger 定义和配置支持新增、编辑、删除；配置编辑通过定义分页接口加载可关联规则。
- 配置版本支持创建和回滚，版本详情抽屉展示后端生成的配置 JSON 与灰度规则。
- 发布创建从可发布版本中选择配置版本，通过车辆心跳接口圈选 VIN，并以结构化表单提交失败暂停阈值及重试策略。
- 发布详情使用全页流水线，按发布ID分页加载逐车 delivery 与 ACK；已提交步骤只读，灰度成功后可继续配置并提交正式发布。OpenAPI 未提供暂停和重试接口，因此页面不展示无效操作。
- 发布详情展示发布ID、配置版本、创建与更新时间、阶段策略、目标/成功/失败/进行中/暂停统计及逐车下发结果。
- 新建发布与发布详情的第 3、4 步概览统一调用 `GET /collection/trigger/configs/releases/{releaseBatch}/stage-summary`，分别读取 `gray`、`formal` 全量汇总；逐车 delivery 分页接口仅用于明细表格，不再参与概览计算。
- 新建发布和发布详情均在发布管理菜单内部切换为全页工作台，离开后返回原列表并刷新数据。
- 新建发布的配置版本下拉通过版本分页接口查询，`status` 以数组传入 `['active', 'released']`，同时包含生效和已发布版本。
- JSON 对象字段提交前会在前端校验，非法 JSON 不会发出请求。
- `pnpm build:dev` 已通过。

### 配置域字典

- `trigger_def_type`：Trigger 规则类型
- `trigger_def_status`：Trigger 规则状态
- `trigger_config_version_status`：Trigger 配置版本状态
- `trigger_config_release_status`：Trigger 发布状态

以上字段的查询下拉、表单选项和列表/抽屉标签均从后端字典缓存读取，不保留前端硬编码枚举。

配置管理的 `status` 字段使用独立字典 `trigger_config_status`，覆盖筛选、表单、列表和详情抽屉；配置版本管理使用 `trigger_config_version_status`，两者不能混用。

### 配置域菜单层级

- 一级：`Trigger 控制台`，path=`/trigger`
- 二级目录：`Trigger配置`，path=`config`，icon=`ep:operation`
- 三级页面：`management` / `rules` / `versions` / `releases`
- 三级页面组件继续指向 `trigger/*-management/index`，无需移动源文件。

### 上传任务查看入湖数据

- 上传任务状态为 `completed` 时，进度列显示“查看”按钮。
- 点击跳转到 `/data/trigger`，URL 同时携带 `taskId`、`eventId`。
- Trigger 数据页通过 `useUrlQuery` 恢复这两个搜索条件并查询对应入湖数据。
- 按钮使用 `@click.stop`，不会触发上传任务行点击和详情抽屉。
- 上传任务详情抽屉的“任务状态”在 `completed` 时同样显示“查看”，复用相同的 Trigger 数据跳转参数。

### 事件中心 Event ID 查询与失败重试

- 事件中心搜索栏支持按 `eventId` 精确筛选，列表和详情抽屉均展示 Event ID。
- 事件中心详情抽屉在文件类型统计下方增加“上传文件”模块，通过 `GET /collection/trigger/files` 携带 `eventId` 进行后端分页查询；支持文件名、文件类型和上传状态筛选，并展示任务 ID、OSS 信息、错误及完成时间。
- 事件详情内容顶部提供“全部 / 基本信息 / 历史记录 / 上传文件 / 合并文件”固定 Tab 导航；点击平滑滚动到对应纵向模块，手动滚动时 Tab 自动跟随当前位置。
- 事件详情的历史记录采用 macOS Console 风格的浅色日志面板，按行号、时间、日志级别和消息分栏展示，并支持独立滚动及关键字级别着色。
- 事件详情基本信息在宽抽屉中按每行两个键值项平铺，窄屏自动回落单列；历史日志视窗增高以提升连续阅读效率。
- 事件详情“上传文件 / 合并文件”Tab 展示阶段状态：上传阶段将事件状态归并为待上传、上传中、上传完成、上传失败、拒绝上传；合并阶段仅展示合并成功或待合并。
- 事件详情“合并文件”复用数据资产 Trigger 数据的分页接口与交互，仅保留由详情事件带入的只读 Event ID 条件；列表支持下载、路径复制、上传任务跳转、详情和可视化，并同步查询该事件的关联上传任务数量。
- 事件状态为 `failed` 时，操作列展示“重试”按钮。
- 重试直接使用 Event ID 调用 `POST /collection/trigger/trigger-events/{eventId}/upload-task`，不依赖上传任务 ID。
- 重试成功后刷新事件列表，按钮提交期间显示独立加载状态。

### 配置域列表时间字段与搜索提示

- 配置管理、规则管理、版本管理和发布管理均支持按创建时间范围筛选，使用 `createTimeStart`、`createTimeEnd` 参数。
- 配置管理与配置版本管理按最新交互合并：配置作为主列表，点击“版本管理”进入配置版本子页；子页顶部展示配置基础信息，横向版本卡片负责切换版本，下方联动展示关联规则和 JSON 配置，并集中提供新建、复制、编辑、状态变更和回滚。`trigger/version-management/index` 仅作为配置管理的内嵌组件保留，动态路由生成时过滤，不注册独立“版本管理”菜单或路由。
- 四个管理列表均展示创建时间和更新时间；发布详情的逐车下发列表同样展示接口返回的创建、更新时间。
- 各管理页搜索栏的文本框、数字框和下拉框均补充了与字段语义匹配的 placeholder，更新时间不作为查询条件。
- 配置域各级列表的空字段统一显示 `-`；数值 `0` 与布尔值 `false` 保留其真实业务含义，不作为空值处理。

### Trigger 控制台状态数组查询

- Trigger 控制台所有列表查询的状态参数均按后端新契约使用字符串数组。
- 覆盖事件、上传任务、上传文件、规则、配置、版本、发布、逐车下发和车辆在线状态查询。
- 状态筛选组件统一启用多选与折叠标签；未选择时提交空数组，已选择时直接提交字典值数组。
- 列表响应中的单条状态字段仍为字符串，不影响字典标签渲染。

### 配置发布生效时间限制

- 新增配置发布的生效时间不能选择当前时刻之前的日期和时间。
- 日期面板禁用历史日期，时间面板在选择当天时禁用已经过去的小时、分钟和秒。
- 选择变更和最终提交时都会再次校验时间，防止弹窗停留期间时间流逝造成过期值提交。
- 创建发布弹框底部采用左右布局：车辆分页位于左侧，取消和创建发布操作位于右侧。
- 生效时间默认填充未来最近的 5 分钟整点，界面只选择到分钟；点击日期组件“此刻”产生的毫秒级时间差会自动修正到下一分钟，不再误报为历史时间。
- 日期选择器内部使用 `Date` 对象，提交时才转换为毫秒时间戳，避免毫秒字符串被组件误解析成年份。

### 创建配置版本的配置范围

- 创建配置版本时展示全部配置，但仅允许选择状态为 `active` 的生效配置。
- 配置下拉每行同时展示配置名称、配置 ID 和配置状态字典标签；非生效配置置灰禁用。
- 下拉占位符和表单校验错误均明确提示“仅生效配置可以创建版本”。
- 规则管理列表与详情抽屉的优先级统一通过 `trigger_priority` 字典标签展示。
- 配置、规则、版本、发布四个详情抽屉均覆盖对应主列表字段；创建时间和更新时间统一使用与列表一致的时间格式化规则。

### 配置版本状态手工更新

- 版本列表状态列使用原始字典 Tag 展示，并在旁边提供纯图标编辑入口；详情抽屉状态字段复用相同入口和状态修改弹框。
- 点击编辑后打开状态修改弹框；下拉数据与搜索栏使用同一份完整状态字典。
- 手工目标状态仅包含 `draft`、`active`、`archived`；`released`、`rolling_back` 等状态在下拉中置灰，并标记“自动状态”。
- 修改前提示“是否确认修改为‘目标状态’”，确认后调用 `PUT /collection/trigger/configs/versions/{id}`，请求体为 `{ status }`。
- 更新成功后刷新版本列表；若详情抽屉正在展示同一版本，同步更新详情数据。
- 新增 Trigger 规则时，从 `trigger_def_type` 字典按“事件”标签解析真实字典值并默认选中，同时执行必填校验；字典异步加载完成后会自动回填。
- 规则新增/编辑共用弹框在每次打开前和关闭后都会重置表单数据、JSON 编辑字段及校验状态，避免编辑记录的 `id` 残留导致新增时 Trigger ID 被禁用。
- Trigger 控制台配置新增/编辑、版本创建/回滚/状态修改、发布创建弹框均在关闭后重置业务数据、候选项、JSON 文本、选择状态和表单校验；再次打开前也先执行对应重置函数。
- Trigger 车型字段统一使用 `vehicleType`，不再保留语义不准确的 `carId`；全量车型通过 `GET /collection/trigger/vehicle/vehicle-types` 获取。
- 一个配置必须且只能绑定一个车型，一个车型也只能对应一个配置。配置新增/编辑将车型作为必填首项；已被其他配置占用的车型禁用并标注绑定配置，提交前再次校验避免重复绑定。
- 配置列表与详情、版本列表与详情、车辆查询、下发记录及发布车辆筛选统一展示和传递 `vehicleType`。
- 创建发布从已加载的配置列表直接读取 `vehicleType`，并锁定车辆筛选范围，只允许选择该车型车辆；无需为车型选项额外请求全量车型接口。
- 发布弹框重置范围包含车辆筛选条件、分页、车辆列表与跨页勾选结果，关闭后再次打开会完整恢复默认状态。
- 发布车辆的在线状态筛选与列表标签统一使用 `trigger_vehicle_online_status` 字典。
- 配置详情的关联 Trigger 规则表中，类型、优先级、状态分别使用规则类型、Trigger 优先级、规则状态字典 Tag；Trigger ID 可跳转到规则管理并自动带入查询条件。
- 规则管理的 `ownerTeam` 字段在列表、表单和详情中统一使用“负责团队”文案。
- 规则、配置、版本详情抽屉统一展示创建人 `creator` 和操作人 `updater`，空值显示 `-`。
- Trigger 控制台详情、创建和编辑弹框及抽屉中的表格时间字段统一格式化；发布车辆最近心跳、下发发送时间与 ACK 时间均使用 `dateFormatter`。
- 规则、配置、版本和发布主列表统一展示创建人 `creator` 与操作人 `updater`。
- 新建配置发布将失败暂停阈值和单车重试策略从 JSON 文本改为结构化数字表单；界面明确展示“实际值 ≥ 配置值”的暂停规则、数值单位、0 的含义及 30 秒默认间隔，并对失败率限制 0–100、次数和秒数限制为非负数字。
- 新建发布工作台的标题、流程说明和发布ID放在左侧；发布详情标题下方直接展示发布ID与状态 Tag，不再展示流程说明和“只读详情”Tag；两者的“返回列表”按钮均独立放在右侧。
- 新建发布选择配置后，通过 `active`、`released` 状态查询可发布版本，并自动选中返回列表中的第一条；没有可用版本时保持未选择状态。
- 发布流程“选择配置”卡片使用“最新版本”描述配置的新旧关系；“当前生效版本”仅用于车辆当前生效状态，不用于配置卡片。
- 新建发布和发布详情采用步骤级数据刷新：配置、指定版本与关联规则、阶段汇总、目标车辆及下发明细分别保留各自的页面缓存；每次进入对应步骤时，使用当前筛选和分页参数重新请求接口，避免复用其他步骤提前加载的旧数据。发布记录的车型直接使用接口返回的 `vehicleType`。
- 发布流程的新建与详情页面统一使用白色标题区；上一步、下一步及发布操作集中放在右上角“返回列表”按钮左侧，不再占用整条底部固定操作栏。
- 新建发布与发布详情的白色标题操作区使用主内容滚动容器内的吸顶定位，标题、步骤操作和返回列表始终可见；步骤条与各步骤业务内容继续正常滚动。
- 新建与详情的灰度、正式发布表单统一使用固定 `96px` 标签宽度并左对齐，确保发布ID、灰度标识、生效时间等字段标题和输入区域保持整齐一致。
- 发布流程“选择配置”中的发布版本由下拉框改为矩形小卡片：卡片展示版本徽标、版本状态、创建人和创建时间，选中项使用蓝色边框与勾选标识；详情页复用同一卡片进行只读展示。
- 版本卡片根据配置接口返回的 `currentVersion` 标记“最新”，不根据当前可见卡片数量推断，避免历史发布详情被错误标为最新版本。
- 发布流程的配置卡片采用约 `300px × 116px` 的紧凑矩形布局，略大于版本卡片；多配置横向排列并自动换行，不再以两列形式铺满内容区。
- “发布版本”区域采用上下布局：标题与说明位于上方，版本卡片列表位于下方，不再左右分栏。
- 发布详情的“发布版本”展示该配置的全部版本卡片，并以蓝色选中态激活本次发布实际使用的版本；“最新”标识仍根据配置的 `currentVersion` 独立判断。
- 发布流程“校验版本”中的关联 Trigger 规则使用卡片展示，覆盖规则名称、Trigger ID、类型、优先级、状态、负责团队和说明；整张卡片支持跳转规则管理，并保留所有字典 Tag 语义。
- 灰度与正式阶段的“选择目标车辆”使用紧凑表格，自定义复选框列支持当前页全选与跨页累计；在线状态筛选、版本展示，以及正式阶段自动禁用并排除灰度成功车辆的逻辑保持不变。
- 灰度发布结果与正式发布结果使用 `88 × 88px` 车辆状态方块：等待为灰、进行中为蓝、成功为绿、超时为橙、失败为红、暂停为紫；方块仅展示接口已有的车辆 ID，悬浮后展示逐车下发、版本、ACK、重试、错误和时间详情。
- 新建发布与发布详情的灰度、正式阶段汇总指标支持联动筛选下发结果：点击总数清空状态，点击成功、失败、进行中或暂停同步更新“下发状态”、回到第 1 页并请求一次列表；失败包含超时，进行中兼容发送中、待重试和重试中。
- 正式发布允许不选择新增下发车辆：提交前明确提示本次仅推进发布ID进入正式阶段，用户确认后以空 `vehicleIds` 调用正式发布接口；适配单车车型已完成灰度、无需重复下发但仍需闭环正式阶段的场景。灰度发布仍要求至少选择一辆车。
- 新建发布和发布详情第 2 步的“关联 Trigger 规则”表格将 Trigger ID 渲染为链接；点击后跳转 `/trigger/config/rules?triggerId=...`，规则管理页监听路由参数并自动按该 Trigger ID 查询。
- 发布流程第 2 步的关联规则表将类型、优先级、状态分别通过 `trigger_def_type`、`trigger_priority`、`trigger_def_status` 字典 Tag 展示，与规则管理和配置详情保持一致。
- 灰度或正式发布提交后隐藏“选择目标车辆”列表，仅保留阶段指标和逐车下发结果，避免同一批车辆同时在选择表与结果表重复展示；灰度成功但尚未正式发布的详情会在进入第 4 步后渲染正式发布车辆选择器。
- 发布步骤条将当前查看步骤与后端发布状态解耦。灰度、正式步骤在接口已有状态后显式绑定状态和 `trigger_config_release_status` 字典 Tag/颜色；切换查看其他步骤不会再通过 `el-steps` 的完成规则把前一阶段强制改成绿色，只有接口状态为 `*_success` 时才显示成功色。
- 发布流程进一步区分“当前查看步骤”和“已到达步骤”：新建发布点击“上一步”仅切换内容，头部始终保持已到达的最远进度；灰度提交后前两步不回退，进入正式发布后前三步不回退。详情默认使用后端阶段作为进度；灰度成功后主动进入正式发布配置时，第 4 步成为已到达步骤，回看历史步骤不会使进度回退。
- 配置发布按最新接口拆分为四步全页流程：选择配置、校验版本、灰度发布、正式发布。灰度阶段调用 `POST /collection/trigger/configs/versions/gray-release` 创建发布ID，发布ID达到 `gray_success` 后才允许调用 `POST /collection/trigger/configs/versions/formal-release` 推进正式发布；两阶段分别维护生效时间、失败暂停阈值和重试策略，并通过发布ID下发接口展示逐车 ACK。
- 发布列表和详情适配 `releasePhase` 以及灰度、正式两套策略字段；列表、详情与正式发布车辆筛选直接使用发布接口返回的 `vehicleType`，不再按 `configId` 二次查询车型；详情仍会加载配置、版本和规则以展示其余信息。
- 发布详情不再使用抽屉，而是在发布管理菜单内切换到与新建发布一致的四步全页流水线。进入详情时灰度记录激活“灰度发布”第 3 步、正式记录激活“正式发布”第 4 步；用户可点击任一步骤查看当时的配置、版本、策略、车辆和下发结果，已提交内容不可回退修改。当 `stage-summary.status` 为 `gray_success` 且尚未进入正式阶段时，详情允许进入第 4 步；正式发布限定同车型车辆，并排除已灰度成功的车辆。旧数据缺少 `releasePhase` 时优先根据状态中的阶段语义判断，无法识别则按灰度阶段兼容展示。
- 发布详情的灰度、正式逐车下发表采用按阶段懒加载：首次进入详情只挂载当前阶段，第一次点击另一发布阶段时才请求对应明细；阶段组件首次挂载后保持缓存，来回切换不重复请求。
- 新建发布在发布ID达到 `gray_success` 后，直接使用本次灰度选择的 `grayVehicleIds` 作为正式阶段排除名单，避免重新按单车状态查询造成 VIN 丢失；仅在原选择状态缺失时回退查询该发布ID全部灰度阶段下发记录。详情页没有原选择状态，因此按 `releasePhase='gray'` 分页查询全部灰度下发记录并提取车辆 ID。车辆 ID 匹配统一去除首尾空格并忽略大小写；灰度车辆在正式车辆表中禁选、全选时跳过，并在提交前再次从 `vehicleIds` 排除。
- 灰度、正式发布结果子页不再提供车型筛选：目标车型已由所选配置唯一确定，不会混入其他车型；逐车结果表仍保留车型列用于核对，同时不再额外请求全量车型接口或传递空 `vehicleType` 参数。
- 新建发布和发布详情均提供显式上一步、下一步按钮；下一步只在后续步骤真实可达时展示，灰度未成功时仅允许刷新结果。正式发布是末步骤，不展示下一步。
- 新建发布移除底部“取消”按钮；灰度发布提交前点击右上角“返回列表”需确认放弃已填写内容，已经获得发布ID后直接返回。
- 正式发布的车辆选择表和下发结果表展示当前生效配置 `activeConfigId`；灰度阶段因接口暂未返回该字段，暂时隐藏“当前生效配置”列。灰度、正式均展示当前生效版本 `activeConfigVersion`，使用蓝色 `V{版本}` 徽标，并兼容下发历史数据旧字段 `activeVersion`。下发结果中的“目标版本”使用相同的蓝色版本徽标，便于直接比较目标版本和当前生效版本。
- 配置版本的新建、编辑和详情统一支持“全局配置”与“信号源配置”JSON 对象，分别对应接口字段 `globalSetting`、`signalSources`；提交前校验必须为合法 JSON 对象，发布向导的版本校验步骤同步展示两项配置。

### Trigger 规则版本接口（2026-09-07）

- 规则版本使用独立接口：`GET/POST /collection/trigger/defs/versions`、`PUT /collection/trigger/defs/versions/{id}`。
- 首次新建规则采用两步调用：先通过 `POST /collection/trigger/defs` 创建规则主体，再使用返回的 `triggerId` 调用 `POST /collection/trigger/defs/versions` 创建 V1；后续新增版本只调用 versions 接口。
- 版本内容字段为 `conditions`、`dataCollection`、`topicGroups`、`uploadPolicy`、`logConfig` 和 `comment`。
- 规则版本状态枚举为 `draft`、`effective`；规则新增表单不再提交规则主体状态。
- 规则列表操作只保留“版本详情”和“删除”；版本详情使用规则管理菜单内子页，不再使用详情抽屉或规则编辑入口。
- 规则基础信息在版本详情中只允许修改描述和启用状态。
- 已生效版本只读；草稿版本支持编辑 JSON 内容和版本备注；任意版本均可复制为新的草稿版本。

## 待办

- [ ] 后端创建 4 个字典类型及字典数据
- [ ] 后端创建菜单(一级目录 + 两个二级菜单)
- [ ] 后端实现 API 接口
