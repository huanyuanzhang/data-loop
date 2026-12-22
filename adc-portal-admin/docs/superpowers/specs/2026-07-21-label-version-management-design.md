# 标签版本管理模块设计

## 概述

标签版本管理是标签管理系统的核心模块之一，负责标签树版本的**全生命周期管理**：从草稿创建、提交审核、审核发布到废弃下线，确保标签体系变更可追溯、可管控。

---

## 文件结构

```
src/
├── types/label/version.d.ts                    — 类型定义（VO / Params / Diff）
├── api/label/version/index.ts                 — API 请求层（7 个接口）
└── views/label/version/
    ├── index.vue                              — 页面编排层
    └── components/
        ├── VersionCreateDialog.vue            — 新建/编辑草稿对话框
        └── VersionDetailDialog.vue            — 版本详情 + 差异对比对话框
```

---

## 类型定义层

文件：`src/types/label/version.d.ts`

### 版本状态枚举

```typescript
export const enum VersionStatus {
  DRAFT = 0,       // 草稿
  PENDING = 1,     // 待审核
  PUBLISHED = 2,   // 已发布
  REJECTED = 3,    // 已驳回
  DEPRECATED = 4,  // 已废弃
}
```

### 状态映射表（局部常量，不依赖全局字典）

```typescript
// 定义在页面层或独立 constants 文件中
const VERSION_STATUS_MAP: Record<number, { text: string; type: 'info' | 'warning' | 'success' | 'danger' }> = {
  [VersionStatus.DRAFT]:       { text: '草稿',   type: 'info' },
  [VersionStatus.PENDING]:     { text: '待审核', type: 'warning' },
  [VersionStatus.PUBLISHED]:   { text: '已发布', type: 'success' },
  [VersionStatus.REJECTED]:    { text: '已驳回', type: 'danger' },
  [VersionStatus.DEPRECATED]:  { text: '已废弃', type: 'info' },
}
```

### 核心 VO

```typescript
export interface VersionVO {
  id: number
  versionCode: string
  versionName: string
  status: VersionStatus
  isActive: boolean
  description: string
  creator: string
  createTime: string
  reviewer: string | null
  reviewTime: string | null
  publishedTime: string | null
  rejectReason: string | null
  totalCategories: number
  totalTags: number
}
```

### 查询参数

```typescript
export interface VersionPageParams extends PageParam {
  versionCode?: string
  versionName?: string
}
```

### 差异对比

```typescript
export interface VersionDiff {
  added:     { tags: BaseDiffItem[] }
  modified:  { tags: ModifiedDiffItem[] }
  removed:   { tags: BaseDiffItem[] }
}

interface BaseDiffItem {
  tagName: string
  tagCode: string
}

interface ModifiedDiffItem extends BaseDiffItem {
  changes: Record<string, { old: string; new: string }>
}
```

---

## API 请求层

文件：`src/api/label/version/index.ts`

遵循项目统一 Axios 封装模式，每个接口对应一个后端 Controller 方法。

| 接口 | 方法 | URL | 说明 |
|------|------|-----|------|
| getVersionPage | GET | `/label/version/page` | 分页查询列表 |
| createVersion | POST | `/label/version/create` | 新建草稿 |
| submitReview | PUT | `/label/version/submit-review` | 提交审核 |
| approveVersion | PUT | `/label/version/approve` | 审核通过 |
| rejectVersion | PUT | `/label/version/reject` | 驳回（含原因） |
| deprecateVersion | PUT | `/label/version/deprecate` | 废弃 |
| deleteVersion | DELETE | `/label/version/delete` | 删除草稿 |
| getVersionDiff | GET | `/label/version/diff` | 获取版本差异 |

**边界规则**：
- 不引用任何 UI 组件、路由
- 只返回 Promise
- 不做业务逻辑判断

---

## 页面编排层

文件：`src/views/label/version/index.vue`

### 页面布局

```
┌─ ContentWrap ─────────────────────────────────────────┐
│  [版本号搜索]  [版本名称搜索]  [查询]  [重置]  [新增版本]  │
├───────────────────────────────────────────────────────┤
│  ┌─ el-table ──────────────────────────────────────┐  │
│  │ 版本号 │ 名称 │ 状态 │ 生效 │ 创建人 │ 时间 │ 操作 │  │
│  ├─────────────────────────────────────────────────┤  │
│  │ v1.1   │ xx   │ 已发布 │ 是  │ 张三  │ ... │ [详情]│  │
│  │ v2.0   │ xx   │ 待审核 │ 否  │ 王五  │ ... │ [通过]│  │
│  └─────────────────────────────────────────────────┘  │
│  ┌─ Pagination ─────────────────────────────────────┐  │
│  └──────────────────────────────────────────────────┘  │
└───────────────────────────────────────────────────────┘
```

### 编排逻辑

```typescript
// 状态驱动
const loading = ref(false)
const list = ref<VersionVO[]>([])
const total = ref(0)
const queryParams = reactive<VersionPageParams>({ pageNo: 1, pageSize: 10 })

// 组件引用
const createDialogRef = ref()
const detailDialogRef = ref()

// 操作函数：委托给 API 层，成功后刷新列表
const handleSubmitReview = async (id: number) => { ... }
const handleApprove = async (id: number) => { ... }
// 等
```

### 行内操作按钮（按 status 条件渲染）

| 状态 | 按钮 |
|------|------|
| DRAFT | 提交审核、删除 |
| PENDING | 审核通过、驳回 |
| PUBLISHED | 废弃 |
| REJECTED | 重新提交 |
| DEPRECATED | （仅查看） |

---

## 对话框组件

### VersionCreateDialog.vue

- 使用项目 `Dialog` 组件包裹
- 表单字段：版本号、版本名称、版本说明
- 表单校验规则：版本号/名称必填
- `open(type, id?)` 方法控制显隐，`@success` 事件通知父级刷新

### VersionDetailDialog.vue

- 使用 `el-dialog`（因内容较复杂）
- 上半部分：`el-descriptions` 展示版本完整信息
- 下半部分：差异对比统计（新增/修改/删除计数）+ 变更标签列表
- 差异数据通过 `getVersionDiff(id)` 异步加载
- 三种变更以不同背景色区分（绿/橙/红）

---

## 关键状态机规则

版本状态转换参考设计 demo：

```
[草稿] ──提交审核──► [待审核] ──审核通过──► [已发布]
   ▲                    │     │                  │
   │                    │     └──驳回──► [已驳回]  │
   │                    │                        │
   │                    └────── 重新提交 ◄────────┘
   │                                              │
   └──── 废弃 ◄───────────────────────────────────┘
```

**核心业务约束**：
- 同一时间仅允许一个版本 `isActive = true`（当前生效）
- 新版本审核通过时，后端自动将原已发布版本标记为 `DEPRECATED`
- 仅 `DRAFT` 状态的版本可编辑、可删除

---

## 错误与边界处理

| 场景 | 处理方式 |
|------|----------|
| API 请求失败 | try/catch + message.error 提示 |
| 删除草稿 | el-popconfirm 二次确认 |
| 驳回版本 | 必须填写驳回原因，空值阻止提交 |
| 空列表 | el-table 默认空状态展示 |
| 差异加载失败 | 详情弹窗内显示错误提示，可重试 |

---

## 与项目现有模式的一致性

| 现有模式 | 本方案 |
|----------|--------|
| `defineOptions({ name })` 命名组件 | `LabelVersion`, `LabelVersionCreateDialog`, `LabelVersionDetailDialog` |
| `ContentWrap` 包裹内容 | 搜索栏 + 表格各一个 ContentWrap |
| `useMessage()` 消息弹窗 | 全量使用 |
| `Pagination` 分页组件 | 复用 |
| `Icon` 图标组件 | 操作按钮使用 `ep:search/plus/delete` 等 |
| `dateFormatter` 日期格式化 | 时间列使用 |
| 对话框使用 `Dialog` 组件 | VersionCreateDialog 使用 |
| 复杂对话框独立组件 | 拆为 VersionCreateDialog / VersionDetailDialog |
| SCSS BEM 样式 | 按 workbench 风格 scoped 书写 |
