# 切片数据 — 实现细节

## 文件结构

```
src/api/data/slice/index.ts          # API 层
src/views/data/slice/index.vue       # 页面组件
src/views/data/slice/components/DetailDialog.vue  # 详情弹窗组件
src/hooks/web/useUrlQuery.ts         # URL query 同步 hook
```

## API 层 (`src/api/data/slice/index.ts`)

### 类型定义

- `SliceDataRespVO` — 33 个字段，与 Apifox 数据模型 `SliceDataRespVO` 基本一致；前端对下载地址兼容 `downloadUrlList`（新）和 `downloadUrl`（旧）
- `VizDataItem` — 可视化数据项（18 个字段），包含 `type`、`convertStartTime`、`convertEndTime`、`foxgloveUrl`、`convertStatus` 等
- `SlicePageParam` — 继承 `PageParam`，新增 12 个可选筛选字段，并支持 `sortField` / `sortOrder`

### 接口

- `getSlicePage(params: SlicePageParam)` — `GET /admin-api/data/slice/page`

## 页面组件 (`src/views/data/slice/index.vue`)

页面样式对齐 `docs/03-design/630门户交互式网页初稿.html` 中的切片数据区域。

### 组件名

`defineOptions({ name: 'DataSlice' })` — 用于 Vue DevTools 调试和 keep-alive 缓存

### 搜索区域（Filter）

10 个筛选字段，inline 布局，label 对齐设计稿：

| 字段 | 组件 | 说明 |
|---|---|---|
| sliceDataNo | el-input | 数据编号（切片编号/数据包名称/文件名） |
| vehicleId | el-input | 车辆 ID |
| collectDateRange | el-date-picker (daterange) | 采集/切片时间范围，格式化为 YYYYMMDD |
| fileName | el-input | 文件名 |
| pingCodeId | el-input | PingCode 编号 |
| pingCodeTitle | el-input | PingCode 标题（支持模糊搜索） |
| fileType | el-select | BOS 数据格式：mcap / bag / db3 |
| dataType | el-select | 数据类型：bag / ebag / log / can |
| qcStatus | el-select | 质检状态：pending / pass / fail / warning |
| moduleName | el-select | L4 模块：alg / pnc / em / nn |

> 设计稿中还有路线、PingCode 状态、优先级、道路类型、软件版本、标签、送标状态等筛选项，当前 API 不支持这些字段，后续迭代补充。

### 表格列（Table）

展示 13 列 + 单选 + 操作列，所有列均不换行（`show-overflow-tooltip`），列宽可拖动（`border` 属性启用 resize 手柄），移除 line-clamp 自定义样式：

| 列 | 说明 |
|---|---|
| 单选列 | el-radio 单行选择，固定左侧，使用 `@row-click` 联动选中 |
| 数据编号 | sliceDataNo，加粗展示，不换行溢出 tooltip |
| 文件名称 | fileName，点击后优先读取 `downloadUrlList` 并一次触发全部下载链接，兼容旧字段 `downloadUrl`，不换行溢出 tooltip |
| 车辆 ID | vehicleId，不换行溢出 tooltip |
| 采集日期 | collectDate，不换行溢出 tooltip |
| 文件格式 | fileType（原 BOS 数据格式改名），el-tag 展示，不换行溢出 tooltip |
| 数据类型 | dataType，不换行溢出 tooltip |
| 关联 PingCode | 显示 pingCodeNo，点击跳转 pingCodeUrl，不换行溢出 tooltip |
| PingCode 标题 | pingCodeTitle，单独列展示，不换行溢出 tooltip |
| BOS | filePath，点击复制地址到剪贴板，不换行溢出 tooltip |
| 状态 | 仅 status 单标签（移除 qcStatus 优先级），不换行溢出 tooltip |
| L4 模块 | moduleName，不换行溢出 tooltip |
| 操作 | "详情" + "可视化" + "加入抽屉" 三个按钮，固定右侧 |

> 原先的 BOS object key、切片时段、qcStatus 优先级、BOS 复制、下载链接等均已移除。可视化按钮已合并到操作列中。

支持服务端排序的列：
- `sliceDataNo`
- `fileName`
- `vehicleId`
- `collectDate`
- `pingCodeNo`

### 可视化下拉

操作列中的"可视化"按钮为 `el-dropdown`：
- 有 `vizDataList` 数据时显示下拉菜单，每项 label 格式为 `NN  06-23 20:55 ~ 21:02`（类型 + 日期 + 开始时间 ~ 结束时间）
- 点击时基于 `foxgloveUrl` 构造最终链接，附加 `downloadUrl`、`downloadUrlList`、`pingCodeUrl`、`fileName` 四个上下文参数，既保留下载能力，也方便可视化页回跳 PingCode 并展示当前文件名
- `convertStatus !== 'completed'` 的项 disabled
- 无 `vizDataList` 时显示 disabled 按钮

### 筛选参数同步 URL

使用 `useUrlQuery` hook 将筛选条件同步到 URL query：
- `onMounted` 时从 URL 恢复筛选参数
- 查询时调用 `syncToUrl()` 将当前参数推送到 URL（`router.replace`，不产生历史记录）
- 空值和默认值（`pageNo=1`）不写入 URL
- `collectDateRange` 拆为 `collectDateStart`/`collectDateEnd` 两个参数

### 表头按钮

- "查看抽屉箱"：打开抽屉箱面板（移除"加入已勾选"批量按钮）

### 交互细节

- 所有列使用 `show-overflow-tooltip` 替代 `line-clamp`，内容溢出时显示 tooltip 完整内容
- 表格启用 `border` 属性，每列标题栏出现拖拽手柄，支持拖动调整列宽
- 单选列通过 `@row-click` 行点击联动选中，无需先点 radio 再操作
- 查询按钮使用 `type="primary"`，查询和重置按钮均无图标
- 操作列按钮使用更紧凑的最小宽度和 padding，避免“详情 / 可视化 / 加入抽屉”三组按钮占用过多横向空间

### 分页

使用 `<Pagination>` 组件，绑定 `v-model:page` 和 `v-model:limit`，监听 `@pagination` 事件。

### 服务端排序

- 表格通过 `sortable="custom"` + `@sort-change` 启用服务端排序
- 排序参数写入 `queryParams.sortField` 和 `queryParams.sortOrder`
- `sortOrder` 按后端约定透传 `asc` / `desc`
- 排序状态会同步到 URL query，刷新页面后仍可保留
- 当排序时需要把页码重置为 `1`，由分页组件负责触发那次查询，避免排序事件和分页事件重复请求
- 表格箭头状态通过 `tableRef.sort()` / `clearSort()` 与当前查询参数同步，并屏蔽程序触发的 `sort-change`

### BOS 复制

```typescript
const handleCopyBos = async (filePath: string) => {
  await navigator.clipboard.writeText(filePath)
  message.success(t('dataSlice.bosCopied'))
}

### 文件批量下载

- 下载地址优先读取 `downloadUrlList`，若不存在则回退到旧字段 `downloadUrl`
- 两个字段都兼容三种形态：单个 URL 字符串、`string[]`、JSON 字符串化数组
- 列表页和详情弹窗都通过 `download.normalizeUrlList()` 解析地址，并在一次点击中依次触发所有下载
```

## 国际化

新增 `dataSlice` 命名空间，包含：

- 字段标签：sliceDataNo, fileName, fileType, dataType, size, vehicleId, collectDate, moduleName, status, qcStatus, pingCodeId, pingCodeTitle, associatedPingCode, filePath, timeRange, downloadUrl, statusPriority
- 操作：addToDrawer, viewDrawer, details, visualization, bosCopied, bosCopyFailed（移除 addCheckedToDrawer、download）
- 表头：listTitle
- 下拉选项：bosDataFormatMap（mcap/bag/db3）
- 状态映射：statusMap（8 个状态），qcStatusMap（4 个状态）
- 详情弹窗标签：basicInfo（基本信息）、topicList（topic列表）

## DetailDialog 组件 (`src/views/data/slice/components/DetailDialog.vue`)

组件名：`SliceDetailDialog`

### 封装目的

将详情弹窗从主页面拆分为独立组件，便于后续扩展和维护。

### 结构

- 使用 `el-dialog` + `el-descriptions` 平铺展示所有基础字段（数据编号、文件名、文件格式、数据类型、文件大小、文件路径、车辆 ID、采集日期、L4 模块、Agent 名称、开始/结束时间、时长、切片 Job ID、切片总耗时、解压后大小、状态、质检状态、质检报告、PingCode 编号、PingCode 标题、创建时间、原始数据 ID）
- 当 `dataType === 'bag'` 且有 topic 数据时，底部展示 `el-tabs` 包含 **topic列表** tab：以 `el-table` 展示 metadata 中解析出的 topic 信息（topic名称、类型、消息数），表格设置 `max-height="420"` 超过约 10 行后自动滚动

### 弹窗高度控制

- `top="3vh"` 减少弹窗距顶部距离
- 弹窗 body 设置 `max-height: 65vh; overflow-y: auto` 防止内容过高

### 扩展方式

后续添加新的详情维度时，只需在 `el-tabs` 中新增 `<el-tab-pane>` 即可，无需改动主页面。

## 已知坑

- `collectDateRange` 使用独立的 `ref` 管理，查询时手动同步到 `queryParams.collectDateStart/collectDateEnd`；URL 同步使用 `useUrlQuery` 的 `parsers` 处理 `pageNo`/`pageSize` 的类型转换
- `rawDataId` 在 queryParams 中类型为 `undefined`，传递给后端时为空时不会发送该参数
- 文件大小 `size` 和 `unzipSize` 可能为 0 或 null，格式化函数做了空值保护
- `vizDataList` 来自后端返回，前端不处理其生成逻辑；`convertStartTime`/`convertEndTime` 为毫秒时间戳
