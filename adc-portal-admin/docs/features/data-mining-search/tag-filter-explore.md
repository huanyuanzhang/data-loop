# 标签筛选：左侧标签树 + 右侧条件组表达式

> 实际落盘路径：`docs/features/data-mining-search/tag-filter-explore.md`
>
> 状态：调研与方案设计，不含实现代码。本次未新增、修改 `src/` 下任何文件，也未运行构建或测试。
>
> 调研基线：当前工作区 `f490bdb9d`，2026-11-11。外部组件信息核验时间同为 2026-11-11；仓库内行号均基于该工作区。本文是临时探索文档，待方案确认后再拆为正式 `README.md` / `design.md` / `impl.md`，因此暂未登记 `docs/INDEX.md`。

## 结论

| # | 结论 | 关键证据 |
|---|---|---|
| 1 | `data-mining/search` 是**本地页面**，不是 Wujie 子应用入口。`main.ts` 里的 `microNavigationPaths` 只是“子应用可以要求主应用跳到哪些本地路径”的白名单，不决定该路由由谁渲染。 | `src/main.ts:77-83`；动态菜单组件 `data/mining/search/index`（`docs/dataset-menu-test-config.md:13`）；`src/utils/routerHelper.ts:8,166-173`；`src/views/data/mining/search/index.vue:2-8` |
| 2 | 真实组件链是 `DataSearchPage.vue` → `TagFilterDialog.vue` → `tag-filter.ts` + `/mining/tag-tree/published`。不是只找到 `index.vue` 就结束。 | `DataSearchPage.vue:664,1087-1094`；`TagFilterDialog.vue:219-231,476-486` |
| 3 | 当前弹窗虽然视觉上像“表格逐行填条件”，实际是 CSS Grid 的 `condition-row`，不是 `<el-table>`；一行由「目录树选 + 标签键树选 + 运算符 + 值控件」组成。 | `TagFilterDialog.vue:10-207`；`.condition-row` 样式 `TagFilterDialog.vue:1143-1153` |
| 4 | 现有模型**只能表达“组内统一且、组间且/或”**：`TagGroupDraft` 没有 `logic`/`children`；序列化时每组 `logic` 固定为 `'AND'`，组间关系放 `joiner`。因此“组内或”和“任意层括号”目前无法在前端模型中表达。 | `tag-filter.ts:52-56,165-185`；`buildTagChips` 组内连接词硬编码为“且” `tag-filter.ts:234-241` |
| 5 | **后端契约不是平铺 tagKey/value 列表**：请求里每个条件有 `categoryCode`、`tagPath`、`field`、`operator`、`value`、`valueType`，组里有 `logic`、`joiner`、`conditions`、`children`。但当前前端只发送一层组（`logic:'AND'`、`children:[]`、组间 `joiner`），**从未发送非空 `children`**。所以“任意层括号”是前端可设计、后端未证实的 P0 契约风险。 | `src/api/data/slice/index.ts:152-167,205-214`；`tag-filter.ts:170-185`；业务调用点只给 `ClipConditionGroup.children` 赋 `[]`，另有未引用的 `ConditionGroup` 递归组件 |
| 6 | 参考图的表达式本身可以扁平化为「3 个顶层 OR 组 + `joiner:AND`」，即使后端只支持一层组也能先交付截图形态；但“任意层括号”不能只靠前端承诺。 | 见 §3.5 的 `legacy-flat` 编译示例 |
| 7 | **结论：自研，不直接引入查询构造器库。** 复用现有标签树加载/索引、运算符矩阵、区间校验、值树 Worker；新增 AST、左侧树面板、右侧 chips 表达式面板，旧表格保留为「条件组模式」Tab。 | 见 §2.9、§3 |
| 8 | `TagFilterDialog` 是数据搜索与数据集版本详情共用的组件，改造必须**加法式**，不能直接替换 `TagGroupDraft`。否则会同时影响 `/dataset` 版本页。 | `src/views/data/dataset/components/DatasetVersionDetailPanel.vue:1242`；`useDatasetVersionDetail.ts:250-257` |

**一句话结论：** 先做契约验证，再自研“AST + 编译器 + 树/chips 双面板”，用旧 Tab 和特性开关兜底；不要为了通用查询构造器把截图级交互改造成第三方库的树形表单。

---

## 0. 调研口径与限制

- **源码检查**：已读路由、页面、弹窗、序列化、URL、任务快照、数据集共用方、标签目录接口与类型。行号均为当前工作区。
- **外部调研**：通过 npm registry、GitHub API、Bundlephobia、组件官方文档核实版本、许可证、更新时间、体积和表达能力；未凭记忆给结论。
- **未执行**：没有调用真实后端接口；没有打开浏览器做视觉验收；没有运行 `pnpm check:ui`、类型检查、构建或测试；仓库内没有后端源码，因此后端对 `children` / `joiner` 的真实求值语义未验证。
- **未验证项单列在 §4.2**，不与“已确认结论”混写。

---

## 1. 现状勘察

### 1.1 路由：本地页面还是微前端入口？

先看 `src/main.ts:77-83`：

```ts
// 子应用 → 主应用跨应用导航。仅放行明确支持的门户内部页面，
// 避免子应用传入任意地址；仿真平台可跳转数据集详情或数据搜索。
const microNavigationPaths = new Set(['/dataset', '/data-mining/search'])
WujieVue.bus.$on('micro:navigate', (payload) => {
  if (!payload?.path || !microNavigationPaths.has(payload.path)) return
  void router.push({ path: payload.path, query: payload.query })
})
```

这段代码的语义是：**某个 Wujie 子应用通过事件总线请求主应用跳转**时，只允许 `/dataset` 和 `/data-mining/search` 两个地址。它不是路由注册表，也不是“这个路径属于子应用”的标记。

真实路由来自后端菜单动态生成：

- 测试环境菜单配置：`docs/dataset-menu-test-config.md:13`，二级菜单「数据搜索」，路由地址 `search`，组件地址 `data/mining/search/index`，组件名 `DataMiningSearch`；父级为「数据挖掘」。
- 路由解析：`src/utils/routerHelper.ts:8` 用 `import.meta.glob('../views/**/*.{vue,tsx}')` 收集本地页面；`:166-173` 用后端 `component` 或 `path` 做**精确匹配**，拼出懒加载组件。
- 页面入口：`src/views/data/mining/search/index.vue:2-8`，只渲染 `DataSearchPage`，并声明 `defineOptions({ name: 'DataMiningSearch' })`。
- `src/micro-apps.ts` 中没有 `data-mining` 配置；`microApps` 里只有 data-collection、data-management、data-labeling、data-visualization 等。

因此链路是：

```mermaid
flowchart LR
  A["URL /data-mining/search"] --> B["后端菜单<br/>component=data/mining/search/index"]
  B --> C["src/utils/routerHelper.ts<br/>import.meta.glob + 精确匹配"]
  C --> D["src/views/data/mining/search/index.vue"]
  D --> E["components/DataSearchPage.vue"]
  E --> F["TagFilterDialog.vue"]
  F --> G["tag-filter.ts<br/>序列化 / chips / 反序列化"]
  F --> H["GET /mining/tag-tree/published"]
  H --> I["标签目录树 + 标签值"]
  F --> J["VirtualTagValueSelect.vue<br/>+ tag-value-tree.worker.ts"]
```

> 结论：不要按目录名把 `data-mining/search` 当子应用；它是主应用本地页面，样式和组件改造都在主应用内完成。

### 1.2 当前弹窗的真实结构

入口按钮在 `DataSearchPage.vue:235-240`：

```vue
<button class="smart-tab is-active" @click="tagFilterVisible = true">
  <Icon icon="ep:collection-tag" />标签查询
  <span v-if="tagConditionCount" class="tab-badge">{{ tagConditionCount }}</span>
</button>
```

弹窗挂载在 `DataSearchPage.vue:664`：

```vue
<TagFilterDialog v-model="tagFilterVisible" :groups="tagGroups" @apply="applyTagGroups" />
```

`TagFilterDialog.vue` 目前的结构：

| 区域 | 现状 | 行号 |
|---|---|---|
| 弹窗 | `AppDialog`，标题「标签筛选」，宽 1200，top 6vh | `TagFilterDialog.vue:2` |
| 顶部说明 | 「且：条件组内及组间同时满足所选标签条件；或：条件组之间满足任意一组即可查询」 | `TagFilterDialog.vue:3-8` |
| 条件组卡片 | `v-for draftGroups`，组间用一条横线 + 「且/或」按钮连接 | `TagFilterDialog.vue:10-30` |
| 条件行 | 拖拽手柄、减号、`当/且`、目录 `el-tree-select`、标签键 `el-tree-select`、运算符 `el-select`、值控件 | `TagFilterDialog.vue:31-181` |
| 添加条件/组 | `添加条件`、`新增条件组关系`、`添加条件组` | `TagFilterDialog.vue:183-206` |
| 底部 | `清除` / `应用` | `TagFilterDialog.vue:209-212` |
| 行布局 | CSS Grid：`22px 28px 20px minmax(120px,.8fr) minmax(120px,.8fr) 84px minmax(390px,2fr)` | `TagFilterDialog.vue:1143-1153` |

它不是 `<el-table>`，但交互模型确实是“每组若干行，每行选目录/标签/运算符/值”。需求中说的“table + form 表格逐行填条件”在体验上是准确的。

### 1.3 现有数据结构

`tag-filter.ts:31-56`：

```ts
interface TagConditionDraft {
  id: string
  categoryCode: string
  categoryName: string
  field: string              // 标签编码 tagCode
  fieldName: string          // 标签名称
  tagPath: string            // 完整路径
  operator: ClipOperator
  value: string | number | boolean | Array<string | number | undefined> | NumericRangeValue | undefined
  valueType: ClipValueType
  tagOptions: TagOptionDraft[]   // 弹窗运行时选项
  valueOptions: TagValueOption[] // 弹窗运行时选项
  valueUnit?: string
}

interface TagGroupDraft {
  id: string
  relationToPrevious: 'AND' | 'OR'
  conditions: TagConditionDraft[]
}
```

关键事实：

- `TagGroupDraft` **没有** `logic`，也**没有** `children`。组内关系在类型层不存在。
- `relationToPrevious` 只表示“本组与前一组”的组间关系。
- `tagOptions` / `valueOptions` 是运行时选项，URL 序列化时被刻意丢弃（`DataSearchPage.vue:1468-1490`）。
- `valueType` 是后端 `ClipValueType`（`STRING | INT | NUMBER | BOOLEAN | TIMESTAMP`），但当前弹窗把目录的 `ENUM` 值统一落成 `STRING`（`TagFilterDialog.vue:1075-1081`，`tag-filter.ts:397`）。
- 目录的 `valueType` 只有 `ENUM | NUMBER`（`src/types/label/catalog.d.ts:42-74`）。`ENUM` 的多值能力靠 `valueConfig` 的枚举数组表达，没有独立的 `multiple` 字段。

### 1.4 标签来源：不是字典，是已发布标签树

当前弹窗用 `getMiningPublishedTagTree()`：

- API：`src/api/data/mining/tag.ts:13-23`，`GET /mining/tag-tree/published`，返回 `PublishedTagTreeResponse { versionCode, totalCategories, totalTags, tree }`。
- 弹窗打开时加载并缓存：`TagFilterDialog.vue:476-486`，`publishedTree` 只加载一次。
- 同时把整棵树索引成三类映射：`categoryMap`、`tagEntries`、`valueEntries`，并按 category/tagPath 建索引（`TagFilterDialog.vue:389-474`）。
- 值搜索不是每次调接口，而是把值条目发给 Web Worker，由 `tag-value-tree.worker.ts` 构建可搜索的树（`TagFilterDialog.vue:294-298,452-471`）。
- 反序列化历史条件时才会逐级调 `/mining/tag-tree/nodes` 和 `/mining/tag-tree/tags/page` 补目录名/标签名/值选项（`tag-filter.ts:330-403`）。

因此新左树应当继续使用 `GET /mining/tag-tree/published` 的完整树，而不是字典接口，也不要每个节点都打 `/nodes`。现有 `getMiningCategoryChildren` 只适合懒加载或历史条件回填。

### 1.5 提交参数形状与请求拼装

单条件（`src/api/data/slice/index.ts:152-159`）：

```ts
interface ClipCondition {
  categoryCode?: string
  tagPath?: string
  field?: string
  operator?: ClipOperator
  value?: unknown
  valueType?: ClipValueType
}
```

条件组（`src/api/data/slice/index.ts:161-167`）：

```ts
interface ClipConditionGroup {
  logic?: 'AND' | 'OR'
  /** 组间连接关系：第一个组不传，后续组承接原 logic 的值（AND/OR） */
  joiner?: 'AND' | 'OR'
  conditions?: ClipCondition[]
  children?: ClipConditionGroup[]
}
```

请求体（`src/api/data/slice/index.ts:205-214`）：

```ts
interface ClipQueryRequest {
  collectTime: ClipTimeRange
  dataset?: ClipDatasetScope
  metadataFilter?: ClipMetadataFilter
  tagFilter?: ClipConditionGroup[]
  page: ClipPageRequest
  sort?: ClipSortRequest[]
  querySource?: ClipQuerySource
}
```

能力缺口：`ClipOperator` 没有 `NE`、`NOT_BETWEEN`，`ClipConditionGroup` 没有 `not`。因此 v1 UI 不应直接暴露这些运算符；要么后端扩展，要么前端做等价映射（`NE` → `NOT_IN` / `LT|GT`，`NOT_BETWEEN` → `LT|GT`，见 §3.5.1）。

接口：`POST /admin-api/mining/clips/query`（`src/api/data/slice/index.ts:340-343`，由 `VITE_BASE_URL` 拼接；注释说明网关前缀已含 `admin-api`）。

当前序列化器（`tag-filter.ts:165-185`）：

```ts
const toRequestGroup = (group, conditions, groupIndex) => {
  const result: ClipConditionGroup = {
    logic: 'AND',
    conditions,
    children: []
  }
  if (groupIndex > 0) {
    result.joiner = group.relationToPrevious
  }
  return result
}
```

所以实际发出的是：

```json
[
  {
    "logic": "AND",
    "conditions": [
      {
        "categoryCode": "cate_road",
        "tagPath": "...",
        "field": "tag_road_type",
        "operator": "EQ",
        "value": "城市道路",
        "valueType": "STRING"
      }
    ],
    "children": []
  },
  {
    "logic": "AND",
    "conditions": [
      {
        "...": "..."
      }
    ],
    "children": [],
    "joiner": "OR"
  }
]
```

**这不是平铺的 `tagKey/value` 列表，但它也只是“一层组”。** `children` 始终是空数组；当前 UI 无法发出嵌套组，也没有任何调用点发送非空 `children`。

同一份 `serializeTagGroups` 被多处复用：

| 用途 | 位置 | 说明 |
|---|---|---|
| `/clips/query` 列表 | `DataSearchPage.vue:1419-1431` | `tagFilter` 直接进请求 |
| `/distribution/all` 分布 | `DataSearchPage.vue:1433-1439` | 同形状，影响标签/质量/时间分布 |
| 存为挖掘任务 | `DataSearchPage.vue:1406-1413` | `condition.tagFilter` 写快照 |
| 命中帧 | `DataSearchPage.vue:1962-1969` | `tagHitFrameRange` 复用条件 |
| 导出 | `DataSearchPage.vue:2095-2100` | 导出条件复用 |
| 挖掘任务回填 | `DataSearchPage.vue:2049-2075` | `deserializeTagGroups` 反序列化 |
| URL | `DataSearchPage.vue:1569-1575` | `tagConditions` JSON 字符串 |

> 改造边界：**不能只改弹窗 UI 而另起一套请求形状**。要么让新 AST 编译成现有 `ClipConditionGroup[]`，要么同时改这 7 个消费点；前者风险低得多。

### 1.6 当前校验、判重与表达式能力

#### 校验

`TagFilterDialog.vue:1029-1058` 的 `applyGroups` 只有两类校验：

1. `BETWEEN` 区间：`min > max`，或 `min === max` 但边界未同时包含 → 警告（`:1030-1044`）。
2. 已填了目录/标签/值但 `serializeTagGroups` 产出为空 → 警告「请完善已添加的标签条件」（`:1045-1055`）。

没有：

- 空组的显式提示（空组会被 `serializeTagGroups` 过滤）；
- 条件数上限、组数上限、嵌套深度上限；
- 同组内重复条件的统一校验；
- 运算符与值类型不匹配的兜底（目前靠 `getOperators` 下拉限制，历史数据可能绕过）；
- 关闭弹窗的 dirty 提示（`v-model` 关闭即丢弃草稿，没有确认）。

#### 判重

- 同组枚举值重复：`mergeDuplicateEnumConditions` 会按 `tagPath` 合并（`TagFilterDialog.vue:777-792`）。
- 从值树选择多个标签值时：`setTreeValueSelection` 会按标签路径拆分成多条条件（`:828-862`），插入到当前条件之后。
- **跨组不判重**：同一个标签值可以出现在两个组里，这是有意义的（OR 分支），当前没有阻止。
- 数值条件不参与枚举合并。

#### 表达式能力

当前 UI 能表达的：

- 每个条件一个运算符：`EQ / IN / IN_ALL / NOT_IN / GT / LT / GTE / LTE / LIKE / BETWEEN / EXISTS / CONTAINS`（`TagFilterDialog.vue:864-884`，`src/api/data/slice/index.ts:111-124`）。
- 组内所有条件固定用「且」连接（`buildTagChips` 硬编码，`tag-filter.ts:234-241`）。
- 组与组之间用 `joiner` 表达「且/或」（`tag-filter.ts:175-177`）。
- 没有嵌套组、没有组内 OR、没有组级 NOT。

当前 UI **不能**表达的：

- `A 或 B 且 C` 这种同层混合；
- `(A 或 B) 且 (C 或 D)` 这种括号嵌套（除非拆成两个组 + 组间 AND，但组内 OR 不成立）；
- `NOT (A 且 B)`；
- 任意层括号。

> 这直接命中需求的核心：不是“再加一个树控件”，而是“补一层能表达布尔树的模型 + 编译器”。

### 1.7 可复用资产盘点

| 资产 | 已有能力 | 可复用部分 | 结论 |
|---|---|---|---|
| `src/components/TagFilter/TagFilterDialog.vue` | 弹窗壳、顶部说明、已发布树加载/索引、运算符矩阵、数值区间校验、打开时回填、值树 Worker | 数据加载、索引、operator matrix、range validation、AppDialog/footer、`hydrateConditionFromPublishedTree` | **复用**；拆出 legacy 面板，新增 tree/expression 面板 |
| `src/components/TagFilter/tag-filter.ts` | `TagGroupDraft` / `TagConditionDraft`、序列化、chips、反序列化、克隆/删除 | 类型与序列化骨架、`resolveFieldCode`、`normalizeValueOptions`、`deserializeConditionValue` | **扩展**为可递归；不要另起一套完全不兼容的模型 |
| `src/components/TagFilter/VirtualTagValueSelect.vue` | `el-tree-v2` + 搜索 + 多选 + 虚拟滚动 | 值搜索/高亮/树节点渲染思路；`tag-value-tree.worker.ts` 的扁平索引 | 左树值搜索可复用其 Worker/索引思路，但组件本身是 popover，不直接当左树 |
| `src/components/TagFilter/tag-value-tree.worker.ts` | 大值集搜索树构建 | 搜索/展开/过滤算法 | **借鉴**，避免重写性能逻辑 |
| `src/views/data/dataset/components/clipFilter/DatasetFilterCard.vue` | 智能搜索 chip 的视觉（`ds-ssb-chip`、关系分隔、×） | chip 外观、关系词样式 | **借鉴视觉**；没有树/条件组 AST |
| `src/views/data/dataset/components/clipFilter/useDatasetFilter.ts` | 扁平筛选状态、`smartChips` | 状态组织方式 | 不直接复用；它没有布尔组 |
| `src/views/data/dataset/composables/useLabelDistribution.ts:224-293` | 把下钻条件拼成 `ClipConditionGroup[]`，同键分桶 OR、键间 AND、数值 GTE/LT | 编译器测试用例、数值分桶语义 | **借鉴 + 作为回归样本** |
| `src/views/data/dataset/components/DatasetLabelDistribution.vue` | 左侧目录导航 + 右侧标签分布卡片 | 左栏搜索/目录选中态、布局比例 | **借鉴布局**，不是树，也没有勾选计数 |
| `src/views/data/mining/search/components/ConditionBuilder.vue` / `ConditionGroup.vue` / `ConditionRow.vue` | 递归条件组 UI，`maxDepth` 思路，`disable-add-group="depth >= 2"` | 递归渲染、组删除/新增的组件边界 | **只借鉴结构**；它用静态 `TAG_FIELDS`、行式表单、无 chips/树，且当前没有调用点 |
| `src/views/label/catalog/components/CategoryTree.vue` | 懒加载目录树、搜索过滤、节点图标、版本 scope | 搜索/展开/节点渲染 | 只借鉴目录树交互；它没有标签值复选框和已选计数 |
| Element Plus `el-tree` / `el-tree-v2` | 复选、半选、过滤、虚拟滚动 | 左树基础能力 | 直接用；大树用 `el-tree-v2` |

一个容易忽略的复用点：`useLabelDistribution.buildTagFilter` 已经证明“同键多值 OR、键间 AND、数值 GTE/LT”能拼成当前 `ClipConditionGroup[]`，可以直接拿它的输出当编译器的黄金样本。

---

## 2. 组件调研（联网核实）

### 2.1 调研方法

- 版本/许可证/发布时间：npm registry 的 `latest` / `dist-tags` / 单版本元数据。
- 维护状态：GitHub API 的 `pushed_at`、`stargazers_count`、`open_issues_count`；同时看 npm 最新发布时间。
- 体积：Bundlephobia `size` / `gzip`（2026-11-11 查询；实际项目体积会受 tree-shaking、样式和依赖影响）。
- 表达能力：官方文档 / README / 对比页，不凭印象。
- 结论只针对“本需求”：左侧树 + 右侧 chips + 条件组内/组间且或 + 任意层括号 + 数值比较 + Vue3/Element Plus。

### 2.2 对比总表

> 体积单位均为 **gzip**；`—` 表示没有可比的 UI 包或不适用。许可证以 npm/仓库元数据为准。

| 组件/库 | 许可证 | 最近更新 | 体积量级 | 逻辑表达能力 | Vue3 + Element Plus 适配成本 | 结论 |
|---|---|---|---|---|---|---|
| [react-awesome-query-builder (RAQB)](https://github.com/ukrbublik/react-awesome-query-builder) | MIT | npm `6.7.0-alpha.0` 2025-05-23；仓库 push 2026-03-05 | UI ≈205 KB | 组内且/或 ✔（组级统一）；组间且/或 ✔（嵌套组）；任意层括号 ✔；`== != > < in between` ✔；取反 ✔（组 NOT） | **不可用**：React only，官方无 Vue 适配 | 只借鉴配置模型/导出能力 |
| [vue-awesome-query-builder（npm 检索）](https://www.npmjs.com/search?q=vue-awesome-query-builder) | — | **未检索到该 npm 包**（registry 搜索无同名包；GitHub 同名路径 404） | — | — | — | 不存在可用的官方 Vue 适配，不能作为选型 |
| [@react-querybuilder/vue（RQB 官方 Vue port）](https://github.com/react-querybuilder/vue-querybuilder) | MIT | `0.3.0` 2026-09-22 | ≈62 KB（另 core ≈50 KB） | 组内且/或 ✔（含独立 combinator）；组间且/或 ✔；任意层括号 ✔（`maxLevels`）；`== != > < in between` ✔；取反 ✔（组 NOT） | **中高**：Vue 3.5+，无 Element Plus 控件，所有 field/operator/value 控件要自绘；0.3.0 很年轻 | 最可信的库，但不直接引入；借鉴 plain JSON 模型与 `formatQuery` |
| [@mvtcode/vue3-querybuilder](https://github.com/mvtcode/vue3-querybuilder) | MIT（npm/README；仓库未识别 LICENSE 文件） | `0.1.21` 2026-04-25 | ≈24 KB | 组内且/或 ✔（组级统一）；组间且/或 ✔（嵌套组）；任意层括号 ✔（`maxDepth`）；`== != > < in between` ✔；取反 △（只有 `NOT_*` 叶子，无组 NOT） | **低接入 / 高定制**：原生 Element Plus，但 UI 是行式条件树，不是 chips/括号；单维护者、4 stars、无 release | 可作为 EP 备选/对照，不直接满足截图形态 |
| [vue3-query-builder](https://github.com/agileago/vue3-query-builder) | MIT（npm 声明；仓库未识别 LICENSE） | `0.0.3` 2022-04-25 | ≈0.4 KB | 未形成可用组件（无表达式能力） | **不可用**：依赖 `vue3-oop`/`injection-js`，无 EP，3 stars，2022 后无维护 | 否决 |
| [@fragaria/address-formatter 等 fragaria 系](https://github.com/fragaria/address-formatter) | MIT | `7.1.2` 2026-10-01 | ≈49 KB（address formatter） | 无（地址格式化库；npm `@fragaria` scope 检索不到 query builder） | 不适用 | 否决；与本需求无关 |
| [json-logic-js](https://github.com/jwadhams/json-logic-js) | MIT | `2.0.5` 2024-07-09 | ≈1.6 KB | 组内/组间且或 ✔（`and/or` 嵌套）；任意层括号 ✔（嵌套）；`== != > < in` ✔；`between` △（用 `and` 组合）；取反 ✔（`!`）；无 UI | **无 UI**；可作为 AST/调试/导出目标 | 只借鉴 JSON 形状；不要为了 UI 引入 |
| [mongo-query-builder](https://www.npmjs.com/package/mongo-query-builder) | ISC | `0.0.2` 2017-12-06 | ≈0.45 KB | 无（JSON→Mongo 字符串函数，无布尔组/无 UI） | 不适用 | 否决 |
| [antd ProComponents QueryFilter / ProForm](https://procomponents.ant.design/en-US/components/query-filter) | MIT | `2.8.10` 2025-07-17；仓库 push 2026-11-01 | ≈261 KB | 无布尔组（只有表单布局/折叠/校验） | **不可用**：React + antd | 否决；只能借鉴“折叠筛选”交互 |
| [react-sql-editor](https://www.npmjs.com/package/react-sql-editor) | 未声明（npm 元数据无 license） | `0.0.6` 2022-03-10 | ≈374 KB | 文本 SQL（Ace），非可视化条件树；理论可表达但不是 chips/组树 | **不可用** | 否决 |
| [elastic-builder](https://github.com/sudo-suhas/elastic-builder) | MIT | `4.1.0` 2025-11-24 | ≈22 KB | 组内/组间/嵌套 ✔（ES bool）；`== != > < in` ✔；取反 ✔（must_not）；无 UI | **无 UI**；仅在后端确实用 ES 时有参考价值 | 否决（当前后端是 tagFilter，不是 ES DSL） |
| [Syncfusion EJ2 Vue QueryBuilder](https://www.npmjs.com/package/@syncfusion/ej2-vue-querybuilder) | 商业许可（npm `SEE LICENSE IN license`） | `35.1.42` 2026-10-27 | ≈325 KB | 组内/组间/嵌套 ✔（官方）；`== != > < in between` ✔；取反 未逐项验证；Vue 3 原生 | **低接入 / 非 EP / 商业授权** | 不选；如企业已有 Syncfusion 可另行评估 |
| [jQuery QueryBuilder](https://github.com/mistic100/jQuery-QueryBuilder) | MIT | `3.0.0` 2024-01-31 | ≈49 KB | 组内/组间/嵌套 ✔；比较/IN ✔；取反 未逐项验证；jQuery 插件 | **高**：jQuery/Bootstrap，不适合 Vue3/EP | 只借鉴 JSON 数据模型 |

> 说明：RAQB 的 npm `latest` 是 `6.7.0-alpha.0`；对比页写的是 6.6.15（2025-05）。RQB 的 `react-querybuilder` 本体 8.26.0 是 React；Vue 用户应看 `@react-querybuilder/vue`，不要误装 React 包。
>
> 体积数据来自 Bundlephobia，属于“包入口 + 依赖”的量级，不等于最终业务 chunk；但相对大小可用于判断引入成本。

### 2.3 RAQB 与 Vue 适配：为什么不能直接选

`react-awesome-query-builder` 是一个成熟的 React 查询构造器：

- 树形嵌套组、组级 `AND/OR`、组级 `NOT`、字段级运算符、值来源（value/field/func）；
- 可导出 SQL、MongoDB、JsonLogic、SpEL、ElasticSearch（部分）；
- 但它的核心树用 Immutable.js，UI 绑定 React；官方没有 Vue 3 适配。
- `vue-awesome-query-builder` 在当前 npm registry 搜索不到，GitHub 同名路径也 404；社区历史项目是 Vue 2 的 `vue-query-builder`，不能作为 Vue 3 方案。
- 即使强行用 React 渲染器嵌进 Vue，也会带来 React/ReactDOM、antd/MUI 主题、事件桥接、弹窗层级和包体积问题，和“Vue3 + Element Plus 门户主应用”的约束冲突。

**判断：只借鉴它的“字段配置 + 组树 + 导出器”思想，不引入。**

### 2.4 RQB 官方 Vue port：最可信，但仍不适合直接套

`@react-querybuilder/vue` 是 React Query Builder 的官方 Vue port：

- 共享 `@react-querybuilder/core` 的 plain JSON 模型：`RuleGroupType` / `RuleGroupTypeIC`；支持独立 combinator、组 NOT、`maxLevels`、校验、20+ 导出格式；
- 但 0.3.0 发布于 2026-09-22，仓库 2 stars、月下载约 107，属于很早期；
- 它默认 unstyled，只有 class-compatible 样式；没有 Element Plus 控件包；
- 要满足截图中的“树 + chips + 括号 chip + 已选计数 + 复制此组”，所有控件和布局都要自己实现，等于“用它的 core + 自己写 UI”。

**判断：可以作为 POC 备选，但不作为主方案。** 借鉴它的 plain JSON 模型、`RuleGroupTypeIC` 的“运算符在兄弟之间”表达，以及 `formatQuery` 的导出边界。

### 2.5 `@mvtcode/vue3-querybuilder`：Element Plus 里最接近的现成件

它是本次检索中**明确以 Element Plus 为 peer**、且仍在维护的查询构造器：

- `QueryBuilderGroup { condition: 'AND' | 'OR', rules: (Rule | Group)[] }`，支持嵌套组、`maxDepth`、SQL/Mongo 转换；
- 字段类型、运算符、动态 slot、EN/VI i18n；
- 但 UI 是“行式条件树”（字段下拉 + 运算符下拉 + 值输入），不是左树 + 行内 chips；也不支持同层独立且/或（只能靠嵌套表达）。
- 4 stars、单维护者、无 GitHub release；把它的源码改成截图形态，成本和自研接近，还要背上后续升级成本。

**判断：可作为“数据模型/运算符矩阵”的对照，不作为直接依赖。**

### 2.6 `vue3-query-builder` / fragaria / mongo-query-builder

- `vue3-query-builder` 0.0.3 基本是模板产物，Bundlephobia 仅 627 B，依赖 `vue3-oop`；2022 年后无维护。**否决。**
- `@fragaria` 是地址格式化库（`@fragaria/address-formatter`），不是查询构造器；npm scope 检索不到 query builder，`@fragaria/address-form` 也不存在。**否决。**
- `mongo-query-builder` 只是一个 2017 年的 JSON→Mongo 字符串函数，没有 UI、没有组、没有维护。**否决。**

### 2.7 ProComponents QueryFilter / ProForm

QueryFilter 的官方 API 是 `collapsed`、`defaultColsNumber`、`span`、`split` 等**表单布局/折叠**能力；ProForm 是表单 schema。它们没有 AND/OR 条件组、没有组间逻辑、没有括号、没有任意层嵌套。它是“把筛选字段排成一行并可折叠”，不是“布尔表达式构造器”。

**判断：不适用。** 只借鉴“折叠更多筛选”的交互。

### 2.8 SQL / ES 可视化构造器

- `react-sql-editor` 本质是 Ace 文本编辑器 + SQL formatter/parser，输入的是 SQL 文本，不是 chip 表达式；体积 374 KB，React 16，2022 年后无更新。**否决。**
- `elastic-builder` 是 Node.js 侧的 ES DSL 构造器（bool/must/should/must_not），没有 UI；只有当前后端改成 ES 查询时才值得考虑。**否决。**
- 当前后端已经有 `tagQuerySql` 响应字段（`src/api/data/slice/index.ts:305-306`），说明 SQL 由服务端生成；前端更不应该自己拼 SQL 或把 SQL 当请求参数。

### 2.9 选型结论：自研

**决定：自研。** 理由按优先级：

1. **后端契约已经是“条件组”，不是通用 SQL/ES 表达式。** 我们要解决的是 `AST → ClipConditionGroup[]` 的映射、以及截图级可视化，不是通用查询语言。
2. **截图形态是强约束。** 左树 + 右侧 chips + 括号 chip + 已选计数 + 复制组 + 新旧 Tab；RAQB/RQB/MVT 都是行式/树形表单，改成这个形态的成本大于自研。
3. **Element Plus 主题和项目弹窗约束。** 引入库要么带 React，要么带一套自己的样式/主题，要么重写所有控件；自研可以直接用 `AppDialog`、`el-tree`、`el-tag`、`--app-*` 语义变量。
4. **包体积和维护风险。** RAQB ≈205 KB gzip；ProComponents ≈261 KB；RQB Vue 仍很年轻；MVT 单维护者。自研只增加一个纯 TS 编译器和几个 Vue 组件，体积和可控性更好。
5. **兼容旧数据和共用方。** 现有 `TagGroupDraft`、URL、任务快照、数据集版本页都在用；自研可以加法式扩展，第三方库的模型反而需要双向转换。

**借鉴清单（不引入依赖）：**

- RQB 的 plain JSON 组树、独立 combinator 思路；
- MVT 的 `maxDepth`、运算符矩阵、SQL/Mongo 导出边界；
- `json-logic-js` 的 JSON Logic 形状，作为调试/可选导出；
- `useLabelDistribution.buildTagFilter` 的数值分桶/同键 OR 组编译样本；
- `VirtualTagValueSelect` 的 Worker + `el-tree-v2` 大树性能经验。

---

## 3. 方案设计

### 3.1 设计原则

1. **语义精确优先于“看起来像”。** 括号必须由 AST 生成，不能靠字符串拼接；每个 `(` 都能找到配对的 `)`。
2. **同层统一运算符，混合必须嵌套。** 一个组只有一个 `AND` 或 `OR`，顶层组之间的 `joiner` 也只允许统一值；想要 `A 且 B 或 C`，必须写成 `A 且 (B 或 C)` 或 `(A 且 B) 或 C`。这与后端 `logic` 的组级语义一致，也避免“同一层运算符优先级”争议。
3. **旧数据零破坏。** 旧 `TagGroupDraft[]`、旧 URL、旧任务快照、数据集版本页继续工作；新模型是加法式的。
4. **先能扁平，再谈嵌套。** 参考图表达式可以编译成一层 `ClipConditionGroup[]`；任意层嵌套作为下一阶段能力，由后端契约测试决定。
5. **左树负责“选”，右栏负责“组”。** 勾选只产生叶子条件，不直接产生括号；括号/分组在右栏显式操作，避免树操作隐式改变布尔结构。

### 3.2 目标线框（ASCII）

```text
┌─ 标签筛选 ─────────────────────────────────────────────────────────────────────┐
│  [ 标签树模式 ]  [ 条件组模式 ]                                                   │
│                                                                                │
│  且：条件组内及组间同时满足所选标签条件；或：条件组之间满足任意一组即可查询         │
│  （截图原文；组内“或”能力见 §3.6，实现时建议在 tooltip 补充“组内同层同样适用”）     │
├──────────────────────────────┬─────────────────────────────────────────────────┤
│ 🔍 搜索目录 / 标签键 / 标签值  │  查询条件                          1组 · 9 个条件 │
│                              │                                                 │
│ ▾ 基础道路网          已选 7  │ ┌ 条件组 1   组内 [且|或]   复制此组   删除此组 ┐ │
│   ▾ 道路基础属性      已选 3  │ │ ( ( 道路等级 城市道路 × 或 高速公路 × 或       │ │
│   ▾ 道路类型          已选 3  │ │     匝道 × ) 且 ( road_level 主干道 × 或      │ │
│     ▾ 道路要素                │ │     road_level 次干道 × ) ) 且 ( 路面状态      │ │
│       ☑ 城市道路  ☑ 高速公路  │ │     干燥 × 或 潮湿 × 或 积水 × 或 积雪 × )     │ │
│       ☑ 匝道      ☐ 隧道      │ │                                                 │ │
│       ☐ 停车场    ☐ 十字路口  │ │  [+ 添加条件]                                   │ │
│   ▸ 道路表面          已选 4  │ └─────────────────────────────────────────────────┘ │
│   ▸ 路侧结构                  │                                                 │
│   ▸ 临时道路变更              │  [ + 新增条件组 ]       组间： [且] [或]          │
│                              │                                                 │
├──────────────────────────────┴─────────────────────────────────────────────────┤
│ [清除]                                                                    [应用] │
└────────────────────────────────────────────────────────────────────────────────┘
```

说明：

- 左栏建议 `320px` 固定；右栏 `minmax(0, 1fr)`；弹窗宽 `1200px`（沿用当前），`top: 6vh`。
- 树节点右侧的「已选 N」是**去重后的叶子数**；根节点统计所有后代，父节点统计子树。
- 右栏顶部 `1组 · 9 个条件`：`组` 是顶层条件组数，`条件` 是叶子条件数（不含括号/关系 chip）。
- 每个条件 chip 带 `×`；每个括号 chip 可点击并成对高亮；组间关系 chip 在两张组卡之间。

### 3.3 AST / 数据模型

#### 3.3.1 TypeScript 定义

```ts
export type TagFilterOperator =
  | 'EQ' | 'NE'
  | 'IN' | 'NOT_IN' | 'IN_ALL'
  | 'GT' | 'GTE' | 'LT' | 'LTE'
  | 'BETWEEN' | 'NOT_BETWEEN'
  | 'LIKE' | 'EXISTS'

export type TagFilterType = 'ENUM' | 'NUMBER' | 'BOOLEAN' | 'STRING' | 'TIMESTAMP'

export interface TagFilterExpressionV1 {
  version: 1
  /** 顶层条件组；顺序即组卡顺序，组间关系由每个组的 relationToPrevious 表达 */
  groups: TagGroupNode[]
}

export interface TagGroupNode {
  type: 'group'
  id: string
  op: 'AND' | 'OR'
  /** 预留给未来组级取反；v1 UI 不暴露，编译器按 De Morgan 处理或拒绝 */
  not?: boolean
  /** 仅顶层组使用：与前一组的关系；第一组不填。同一层顶层组必须一致，混用需先加括号包成父组 */
  relationToPrevious?: 'AND' | 'OR'
  children: TagFilterNode[]   // 顺序即展示顺序
}

export interface TagConditionNode {
  type: 'condition'
  id: string
  categoryCode: string
  categoryName?: string
  tagPath: string             // 完整路径，唯一键
  field: string               // 标签编码 tagCode
  fieldName: string           // 标签显示名
  tagType: TagFilterType      // 决定控件和可用运算符
  operator: TagFilterOperator
  value:
    | string
    | number
    | boolean
    | string[]
    | number[]
    | NumericRange
    | null
  valueUnit?: string
  source?: 'TREE' | 'MANUAL' | 'LEGACY'
}

export interface NumericRange {
  min: number
  max: number
  minInclusive: boolean
  maxInclusive: boolean
}

export type TagFilterNode = TagGroupNode | TagConditionNode
```

设计说明：

- **组是 n 叉、同层同运算符**。`children` 的顺序就是视觉顺序；括号由 `TagGroupNode` 的嵌套关系生成，不单独存括号 token。
- `TagConditionNode` 的 `tagType` 是 UI 类型；编译时再映射成后端 `valueType`。这样 `ENUM` 可以决定“单值/多值/枚举控件”，但请求仍可发 `STRING`（保持当前行为）。
- `not` 预留给未来组级取反；当前 `ClipConditionGroup` 没有 `not` 字段，v1 不展示组级取反，只支持叶子 `NE / NOT_IN / NOT_BETWEEN`。不要给用户一个后端无法执行的按钮。
- `value` 的区间用对象而不是数组，保留 `minInclusive` / `maxInclusive`，与现有 `NumericRangeValue` 和区间校验一致。
- `categoryName`、`fieldName` 只用于显示；URL 可省略，重新打开时从标签树补。

#### 3.3.2 示例一：参考图的 1组 · 9 个条件

> 示例中的 `categoryCode` / `field` / `tagPath` 是形态示例；落地时用真实 `tagCode` 替换，不能把示例编码当接口常量。

目标图原文（逐字保留）：

```text
( ( 道路等级 城市道路 或 高速公路 或 匝道 ) 且 road_level 主干道 或 road_level 次干道 ) 且 路面状态 干燥 或 路面状态 潮湿 或 积水 或 积雪
```

说明：截图原文中部分括号没有成对闭合，`road_level` 与 `路面状态` 两段也省略了分组括号。为了让 AST 可执行、括号 chip 可成对高亮，下面按语义补全为：

```text
( ( 道路等级 城市道路 或 高速公路 或 匝道 )
  且 ( road_level 主干道 或 road_level 次干道 ) )
且 ( 路面状态 干燥 或 路面状态 潮湿 或 积水 或 积雪 )
```

AST：

```json
{
  "version": 1,
  "groups": [
    {
      "type": "group",
      "id": "g-root",
      "op": "AND",
      "children": [
        {
          "type": "group",
          "id": "g-left",
          "op": "AND",
          "children": [
            {
              "type": "group",
              "id": "g-road-class",
              "op": "OR",
              "children": [
                {
                  "type": "condition",
                  "id": "c1",
                  "categoryCode": "cate_road_type",
                  "tagPath": "cate_road_type.tag_road_grade",
                  "field": "tag_road_grade",
                  "fieldName": "道路等级",
                  "tagType": "ENUM",
                  "operator": "EQ",
                  "value": "城市道路"
                },
                {
                  "type": "condition",
                  "id": "c2",
                  "categoryCode": "cate_road_type",
                  "tagPath": "cate_road_type.tag_road_grade",
                  "field": "tag_road_grade",
                  "fieldName": "道路等级",
                  "tagType": "ENUM",
                  "operator": "EQ",
                  "value": "高速公路"
                },
                {
                  "type": "condition",
                  "id": "c3",
                  "categoryCode": "cate_road_type",
                  "tagPath": "cate_road_type.tag_road_grade",
                  "field": "tag_road_grade",
                  "fieldName": "道路等级",
                  "tagType": "ENUM",
                  "operator": "EQ",
                  "value": "匝道"
                }
              ]
            },
            {
              "type": "group",
              "id": "g-road-level",
              "op": "OR",
              "children": [
                {
                  "type": "condition",
                  "id": "c4",
                  "categoryCode": "cate_road_type",
                  "tagPath": "cate_road_type.road_level",
                  "field": "road_level",
                  "fieldName": "road_level",
                  "tagType": "ENUM",
                  "operator": "EQ",
                  "value": "主干道"
                },
                {
                  "type": "condition",
                  "id": "c5",
                  "categoryCode": "cate_road_type",
                  "tagPath": "cate_road_type.road_level",
                  "field": "road_level",
                  "fieldName": "road_level",
                  "tagType": "ENUM",
                  "operator": "EQ",
                  "value": "次干道"
                }
              ]
            }
          ]
        },
        {
          "type": "group",
          "id": "g-surface",
          "op": "OR",
          "children": [
            {
              "type": "condition",
              "id": "c6",
              "categoryCode": "cate_road_surface",
              "tagPath": "cate_road_surface.tag_surface",
              "field": "tag_surface",
              "fieldName": "路面状态",
              "tagType": "ENUM",
              "operator": "EQ",
              "value": "干燥"
            },
            {
              "type": "condition",
              "id": "c7",
              "categoryCode": "cate_road_surface",
              "tagPath": "cate_road_surface.tag_surface",
              "field": "tag_surface",
              "fieldName": "路面状态",
              "tagType": "ENUM",
              "operator": "EQ",
              "value": "潮湿"
            },
            {
              "type": "condition",
              "id": "c8",
              "categoryCode": "cate_road_surface",
              "tagPath": "cate_road_surface.tag_surface",
              "field": "tag_surface",
              "fieldName": "路面状态",
              "tagType": "ENUM",
              "operator": "EQ",
              "value": "积水"
            },
            {
              "type": "condition",
              "id": "c9",
              "categoryCode": "cate_road_surface",
              "tagPath": "cate_road_surface.tag_surface",
              "field": "tag_surface",
              "fieldName": "路面状态",
              "tagType": "ENUM",
              "operator": "EQ",
              "value": "积雪"
            }
          ]
        }
      ]
    }
  ]
}
```

这个例子覆盖：

- 9 个叶子条件；
- 顶层组 `g-root` 为 `AND`；
- 两个嵌套 `OR` 组；
- 左右括号成对；
- 全部 ENUM。

#### 3.3.3 示例二：数值比较 + 纯或组 + 三层嵌套

语义：

```text
( 车速 >= 60 且 置信度 between 0.80 and 0.95 )
或
( 行人数量 == 0 且 ( 天气 == 雨 或 天气 == 雪 ) )
```

AST（省略重复的显示名，保留关键字段）：

```json
{
  "version": 1,
  "groups": [
    {
      "type": "group",
      "id": "g-root-or",
      "op": "OR",
      "children": [
        {
          "type": "group",
          "id": "g-speed-conf",
          "op": "AND",
          "children": [
            {
              "type": "condition",
              "id": "n1",
              "categoryCode": "cate_road_base",
              "tagPath": "cate_road_base.tag_speed",
              "field": "tag_speed",
              "fieldName": "车速",
              "tagType": "NUMBER",
              "valueUnit": "km/h",
              "operator": "GTE",
              "value": 60
            },
            {
              "type": "condition",
              "id": "n2",
              "categoryCode": "cate_quality",
              "tagPath": "cate_quality.tag_confidence",
              "field": "tag_confidence",
              "fieldName": "置信度",
              "tagType": "NUMBER",
              "operator": "BETWEEN",
              "value": {
                "min": 0.8,
                "max": 0.95,
                "minInclusive": true,
                "maxInclusive": true
              }
            }
          ]
        },
        {
          "type": "group",
          "id": "g-ped-weather",
          "op": "AND",
          "children": [
            {
              "type": "condition",
              "id": "n3",
              "categoryCode": "cate_object",
              "tagPath": "cate_object.tag_pedestrian_count",
              "field": "tag_pedestrian_count",
              "fieldName": "行人数量",
              "tagType": "NUMBER",
              "operator": "EQ",
              "value": 0
            },
            {
              "type": "group",
              "id": "g-weather",
              "op": "OR",
              "children": [
                {
                  "type": "condition",
                  "id": "n4",
                  "categoryCode": "cate_environment",
                  "tagPath": "cate_environment.tag_weather",
                  "field": "tag_weather",
                  "fieldName": "天气",
                  "tagType": "ENUM",
                  "operator": "EQ",
                  "value": "雨"
                },
                {
                  "type": "condition",
                  "id": "n5",
                  "categoryCode": "cate_environment",
                  "tagPath": "cate_environment.tag_weather",
                  "field": "tag_weather",
                  "fieldName": "天气",
                  "tagType": "ENUM",
                  "operator": "EQ",
                  "value": "雪"
                }
              ]
            }
          ]
        }
      ]
    }
  ]
}
```

这个例子覆盖：

- 顶层组 `g-root-or` 为 `OR`；
- 数值 `GTE`、`BETWEEN`；
- 三层嵌套（顶层组 OR → AND → OR）；
- 同一个 `天气` 标签的两个值分别成 chip，用 OR 连接。

### 3.4 `tagType` 如何决定运算符和值控件

| `tagType` | 值控件 | 可用运算符（UI） | `value` 形状 | 编译后的 `valueType` |
|---|---|---|---|---|
| `ENUM`（单值） | `el-select` | `EQ`、`NE`、`EXISTS` | `string` | `STRING` |
| `ENUM`（多值） | `el-select multiple` 或逐值 chip | `EQ`、`NE`、`IN`、`NOT_IN`、`IN_ALL`、`EXISTS` | `string` / `string[]` | `STRING` |
| `NUMBER` | `el-input-number`；`BETWEEN` 用两个 number | `EQ`、`NE`、`GT`、`GTE`、`LT`、`LTE`、`BETWEEN`、`NOT_BETWEEN`、`EXISTS` | `number` / `NumericRange` | `NUMBER` |
| `BOOLEAN` | `el-radio-group`（是/否） | `EQ`、`NE`、`EXISTS` | `boolean` | `BOOLEAN` |
| `STRING`（兜底） | `el-input` | `EQ`、`NE`、`LIKE`、`IN`、`NOT_IN`、`EXISTS` | `string` / `string[]` | `STRING` |
| `TIMESTAMP` | `el-date-picker` | `EQ`、`GT`、`GTE`、`LT`、`LTE`、`BETWEEN`、`EXISTS` | `number` / `NumericRange` | `TIMESTAMP` |

规则：

- 当前目录只会返回 `ENUM | NUMBER`；`BOOLEAN/STRING/TIMESTAMP` 是兜底，不要为了它们造新的目录接口。
- 切换标签键时，运算符重置为该类型的第一个合法项，值清空；不能把旧的 `BETWEEN` 对象留给 `ENUM`。
- `EXISTS` 不显示值控件，`value` 固定为 `true`。
- `IN` / `IN_ALL` 是“多值条件”的紧凑表达；参考图的默认交互是**每个值一个叶子 chip**，这样 9 个条件、每个 chip 可单独删除，和截图一致。`IN` / `IN_ALL` 只用于历史数据导入或用户显式切换“合并为多值条件”。
- 显示时：`EQ` 显示 `==`（NUMBER 也可按设计稿显示 `=`，语义相同），`NE` 显示 `!=`，`BETWEEN` 显示 `min ≤ x ≤ max`。请求里仍用 `EQ` / `NE` / `BETWEEN` 等枚举。

### 3.5 AST → 后端参数：三条路线

#### 路线 A：JSON Logic

```json
{
  "and": [
    { "or": [
      { "==": [{ "var": "tag_road_grade" }, "城市道路"] },
      { "==": [{ "var": "tag_road_grade" }, "高速公路"] }
    ] },
    { ">=": [{ "var": "tag_speed" }, 60] }
  ]
}
```

| 优点 | 缺点 |
|---|---|
| 标准 JSON 表达式，任意层括号/AND/OR/NOT 天然支持 | 当前后端请求是 `ClipConditionGroup[]`，不是 JSON Logic；后端要新增解析/求值 |
| `json-logic-js` 只有 1.6 KB gzip，前端可本地校验/调试 | Java 侧是否有等价实现、类型/空值/多值语义是否一致，需要后端确认 |
| 易于日志、快照、跨语言 | `between` 没有原生 op，要展开成 `and(gte,lte)`；IN/NOT_IN 也要映射 |

**结论：不作为主请求格式。** 可以作为 AST 的调试导出、前端本地校验或未来后端统一表达式格式。

#### 路线 B：自定义 `{ logic, conditions, children }` 嵌套结构（推荐）

直接复用现有 `ClipConditionGroup`：

```json
[
  {
    "logic": "AND",
    "children": [
      {
        "logic": "OR",
        "conditions": [
          { "categoryCode": "cate_road_type", "tagPath": "cate_road_type.tag_road_grade", "field": "tag_road_grade", "operator": "EQ", "value": "城市道路", "valueType": "STRING" }
        ],
        "children": []
      }
    ],
    "joiner": "AND"
  }
]
```

| 优点 | 缺点 |
|---|---|
| 类型已存在，前端不用新协议；目标表达式可先扁平化，不依赖后端嵌套 | 后端对 `children` / `joiner` 的求值语义未证实；`logic` 是组级，不能表达同层混合 |
| 与旧任务快照、数据集版本页、导出、命中帧全部兼容 | 没有组级 `not`；`NE` / `NOT_BETWEEN` 需要映射 |
| 服务端可继续生成 `tagQuerySql`，前端不拼 SQL | 需要严格规范化（空组、单子组、混合节点） |

**结论：主路线。** 先编译成“一层组”，目标图即可上线；嵌套能力等 P0 契约测试通过后再打开。

#### 路线 C：字符串 DSL / ES bool query

例如生成 `((tag_road_grade == "城市道路" OR ...) AND ...)` 或 ES：

```json
{
  "bool": {
    "must": [
      { "bool": { "should": [ { "term": { "tag_road_grade": "城市道路" } } ] } }
    ]
  }
}
```

| 优点 | 缺点 |
|---|---|
| 服务端日志直观；ES 原生 bool 表达力强 | 需要 parser/转义/防注入；当前后端不是 ES 入口 |
| 可直接复用 `elastic-builder` 之类的 DSL 构造器 | 前端生成 SQL 字符串容易被注入或与后端字段语义漂移；`tagQuerySql` 已由服务端生成，不应反向作为请求 |
| 适合作为调试/预览 | 不适合作为业务请求契约 |

**结论：不采用。** 只把服务端返回的 `tagQuerySql` 作为只读调试信息展示。

#### 3.5.1 与现有平铺参数的兼容与回退

编译器提供两种模式：

```ts
type CompileMode = 'nested' | 'legacy-flat'
```

- **`nested`**：严格按 AST 生成 `ClipConditionGroup[]`，保留 `children`。用于后端确认支持嵌套后。
- **`legacy-flat`**：只生成一层组；要求 AST 能安全扁平化：
  - 顶层组只有子组，或只有条件；
  - 每个子组只含条件；
  - 所有组间关系一致（顶层组 `op` 与各子组 `joiner` 一致）。
  - 参考图表达式满足：顶层组 `AND` → 3 个 OR 子组，扁平为 `[OR, OR, OR]`，`joiner` 分别为无、`AND`、`AND`。

> 以下扁平化假设后端组间 `AND` 是经典布尔 AND（可结合）。如果后端按“同一 Clip 内标签集合/出现次数”等非经典语义实现，扁平化可能改变结果；此时必须保留嵌套或由后端确认。

参考图表达式的 `legacy-flat` 结果示例：

```json
[
  {
    "logic": "OR",
    "conditions": [
      { "field": "tag_road_grade", "operator": "EQ", "value": "城市道路", "valueType": "STRING" },
      { "field": "tag_road_grade", "operator": "EQ", "value": "高速公路", "valueType": "STRING" },
      { "field": "tag_road_grade", "operator": "EQ", "value": "匝道", "valueType": "STRING" }
    ],
    "children": []
  },
  {
    "logic": "OR",
    "conditions": [
      { "field": "road_level", "operator": "EQ", "value": "主干道", "valueType": "STRING" },
      { "field": "road_level", "operator": "EQ", "value": "次干道", "valueType": "STRING" }
    ],
    "children": [],
    "joiner": "AND"
  },
  {
    "logic": "OR",
    "conditions": [
      { "field": "tag_surface", "operator": "EQ", "value": "干燥", "valueType": "STRING" },
      { "field": "tag_surface", "operator": "EQ", "value": "潮湿", "valueType": "STRING" },
      { "field": "tag_surface", "operator": "EQ", "value": "积水", "valueType": "STRING" },
      { "field": "tag_surface", "operator": "EQ", "value": "积雪", "valueType": "STRING" }
    ],
    "children": [],
    "joiner": "AND"
  }
]
```

- **不能扁平化**（例如 `(A OR B) AND (C OR (D AND E))` 的深层嵌套）在 `legacy-flat` 下直接报“当前后端不支持该嵌套”，不要静默改语义或做指数级 DNF 展开。

兼容策略：

1. 旧 `TagGroupDraft[]` → 适配器包成 `groups: [{ op: 'AND', children: oldGroups }]`；旧组的 `relationToPrevious` 变成组间 `joiner`。
2. 旧 `serializeTagGroups` 的输出对旧输入保持**逐字段不变**（`logic:'AND'`, `children:[]`, `joiner` 规则不变），用快照测试锁住。
3. 新 AST 编译结果在 `legacy-flat` 下也必须只使用现有 `ClipOperator`；`NE`、`NOT_BETWEEN` 先映射：
   - ENUM `NE` → `NOT_IN [value]`；
   - NUMBER `NE` → `{ logic:'OR', conditions:[{LT value},{GT value}] }`（注意空值语义，需后端确认）；
   - `NOT_BETWEEN` → `OR(LT min, GT max)`；
   - 组级 `not` 不编译，v1 不展示。
4. 后端未确认 `children` 前，**默认 `legacy-flat`**；只有特性开关 + 契约测试通过才切 `nested`。

#### 3.5.2 编译伪代码

```ts
function compile(ast: TagFilterExpressionV1, mode: CompileMode): ClipConditionGroup[] {
  const groups = ast.groups.map(normalize) // 去空组、单子组提升、混合节点包一层
  if (mode === 'legacy-flat') return groups.flatMap(compileFlat)
  return groups.map((group, index) => ({
    ...compileGroup(group),
    ...(index > 0 ? { joiner: group.relationToPrevious || 'OR' } : {})
  }))
}

function compileGroup(group: TagGroupNode): ClipConditionGroup {
  const direct = group.children.filter(isCondition).map(compileCondition)
  const children = group.children.filter(isGroup).map((child, index) => ({
    ...compileGroup(child),
    ...(index > 0 ? { joiner: group.op } : {})
  }))
  return {
    logic: group.op,
    conditions: direct,
    children
  }
}

function compileCondition(node: TagConditionNode): ClipCondition {
  return {
    categoryCode: node.categoryCode,
    tagPath: node.tagPath,
    field: node.field,
    operator: mapOperator(node),
    value: normalizeValue(node),
    valueType: mapValueType(node.tagType)
  }
}
```

注意：`joiner` 放在顶层组还是子组，最终以 P0 契约测试为准；上面的伪代码只固定“父子关系由父组 op 决定”这一层语义，不假设后端实现细节。编译器在入口先校验顶层 `relationToPrevious` 是否一致；混用直接报错，不交给后端猜。

### 3.6 交互规格

#### 3.6.1 弹窗与 Tabs

- 标题：`标签筛选`。
- Tabs：`标签树模式`（新，默认）/ `条件组模式`（旧表格）。
- 顶部说明：按截图原文展示；建议在说明右侧加一个 `?` tooltip，补充「同层条件也支持且/或；不同层用括号表达」。
- 底部左侧 `清除`，右侧 `应用`；应用期间 `loading`，禁止关闭；`清除` 二次确认（有内容时）。
- 宽度 1200，`top: 6vh`；`body` 高约 `68vh`，内部滚动，footer 固定可见。
- 窄屏（≤960px）：左右改上下；左树高 260px；Tabs 保持顶部；footer 仍在底部。

#### 3.6.2 左侧标签树

- 搜索框 placeholder：`搜索目录 / 标签键 / 标签值`，300ms 防抖。
- 数据：`GET /mining/tag-tree/published` 的完整树；根节点显示 `基础道路网`（如果后端返回多个根，用一个合成根包住）。
- 节点层级：
  - 目录节点：`categoryName`，可展开；
  - 标签键节点：`tagName` / `tagCode`，显示值类型徽标；
  - 值节点：`ENUM` 的每个值一个 checkbox；`NUMBER` 的标签键节点本身可勾选。
- 计数：节点右侧 `已选 N`；只统计该子树下去重后的叶子，N=0 不显示。
- 勾选：
  - 当前有 active group → 加到 active group；
  - 没有 → 创建 `条件组 1`，设为 active；
  - 已存在于任一组的同一个 `tagPath + operator + value` → 不重复添加，滚动/高亮到已有 chip，并 toast「已存在于条件组 N」；
  - 取消勾选 → 从所有组移除该叶子（若有跨组重复，先确认），并清理空组。
- `NUMBER` 标签键勾选：新增一个 `value: null` 的 chip，自动聚焦数值输入；未填写时 chip 红色边框，`应用` 拦截。
- 搜索：
  - 本地过滤，不请求 `/nodes`；命中标签名/编码/值都保留祖先路径；
  - 搜索时保留已勾选节点；清空后恢复完整树；
  - 过滤结果为空显示 `暂无匹配的标签`，不要显示空白树。
- 性能：
  - 节点数 < 1500 用 `el-tree`；
  - ≥1500 用 `el-tree-v2`（已有 `VirtualTagValueSelect.vue:42-66` 的使用经验），`height` 固定为左栏可用高度；
  - 树数据用 `shallowRef`，索引/计数用普通 `Map`，避免深层 reactive。

#### 3.6.3 右侧条件组与 chips

**组卡：**

- 顶部：拖拽手柄、`条件组 N`、`组内 [且|或]` 分段控件、`复制此组`、`删除此组`（仅剩一组时禁用删除）。
- 组间：右栏顶部提供全局 `组间 [且|或]`，同时每两张组卡之间显示同步的 `且` / `或` chip；点击任一 chip 切换**全部顶层组**的 `relationToPrevious`，不支持同层混用。需要局部不同时，先把相邻条件/组用“加括号”包成子组，再放进同一个顶层组内。
- `+ 新增条件组` 在最后一张组卡下方；新组默认继承当前顶层组间关系；没有现有关系时才用 `或`（沿用当前 `newGroupRelation` 的默认值）。
- 组数上限 20；超过禁用新增并提示。

**chips 行内表达式：**

- 条件 chip：`字段名 运算符 值 ×`；ENUM 的 `EQ` 按截图省略 `==`，显示为 `道路等级 城市道路 ×`（`title`/`aria-label` 仍保留 `==`）。字段名可省略重复（同一字段连续出现时只在首个 chip 显示字段名），但 DOM 中仍保留完整 label 供读屏。
- 关系 chip：`且`（primary 浅底）/ `或`（warning 浅底）；同一组内所有关系 chip 必须一致，点击任意一个 = 切换整组，弹确认「将整组改为或？」。
- 括号 chip：`(` / `)`，由 AST 组的嵌套生成；点击任意一个，成对高亮；再次点击打开小菜单：
  - `选中这个括号对`（用于后续加括号/移动）；
  - `取消括号`（把该组 children 提升到父组，保持顺序）；
  - `删除此组`（删除整组及其子条件，需确认）。
- 括号不参与 `条件数`；括号不显示 ×，避免误解为删除单个括号。
- chip 顺序：拖拽手柄在 chip 左侧；支持同组拖拽、跨组拖拽；拖拽后保持 AST 顺序。键盘用户用 `Alt+↑/↓` 移动，`Delete` 删除。
- `×`：只删除该叶子条件；如果组变空，保留空组占位（不自动删除，除非用户离开或应用）；如果删除的是最后一个条件且组存在，显示空态。
- 主页面 `DataSearchPage` 的 `tagChips` 继续复用同一个递归 `buildTagChips`：弹窗内成对括号，主页面 chips 也应按组输出括号，避免“弹窗里是嵌套、主页面看起来是平的”。
- 值编辑：点击 chip 的运算符/值部分打开 popover；ENUM 用 `el-select`，NUMBER 用 `el-input-number` / 双输入，BOOLEAN 用 radio；编辑后立即更新 AST 和计数。
- 长值：chip 内单行省略，`title` 提供全文；不要用 tooltip 才能看到全部值。

**加括号（嵌套上限）：**

- 选择：单击 chip 选中；`Ctrl/Cmd+单击` 多选；`Shift+单击` 连续范围；选中的 chip 出现描边。组卡本身也可 `Ctrl/Cmd+单击` 多选，用于把相邻组包成父组。
- 点击工具栏 `加括号`：
  - 若选中的是同一组内连续 ≥2 个节点，且它们之间的关系一致 → 用该关系包成一个子组；
  - 若关系混用 → 弹出「选择括号内关系：且/或」，并显示变更预览；确认后才执行；
  - 若选中 1 个节点 → 允许包成单子组，但视觉塌陷（不显示括号），主要用于后续拖入兄弟。
- 组卡包成父组时，弹出选择父组关系（且/或）；父组内部所有子组用该关系，父组与外层组再用全局组间关系。
- 嵌套上限 5 层（根为第 1 层）；达到上限时按钮禁用，tooltip「最多 5 层括号」。
- 括号始终成对；禁止手工输入 `(` / `)` 字符串。

**空组与单条组塌陷：**

- 空组：虚线边框 + `从左侧勾选标签，或拖入条件`；不计入 `条件数`；`应用` 时忽略；如果所有组为空，`应用` 等价于清除（有旧条件时先确认）。
- 单条条件组：不显示组内括号；仍保留组卡（便于组间关系）。
- 单子组：视觉上提升为父组（不显示多余括号），但 AST 可以保留；应用前 normalize 掉单子组，避免无意义嵌套。
- 只有一个条件且只有一个组：顶部显示 `1 组 · 1 个条件`，不要显示 `1 组 · 1 个条件` 之外的冗余括号。

**且或混用告警：**

- 正常编辑不会出现同层混用（组内统一 op）。
- 从旧数据/外部 JSON 导入时，如果发现同层同时有 `且/或`：组卡红色边框 + 顶部 `el-alert`「同一层级同时存在且/或，请加括号明确优先级」，`应用` 禁用，提供「一键加括号」建议。
- 不要用颜色作为唯一提示；同时给文字和 `aria-invalid`。

**底部动作：**

- `清除`：清空所有组/选中，重置为 1 个空组；有内容时 `ElMessageBox.confirm`；焦点回到搜索框。
- `应用`：
  1. normalize AST（去空组、单子组、无效节点）；
  2. 校验（§3.7）；
  3. `emit('apply', cloneExpression)`；
  4. 关闭弹窗；主页面更新 chips/计数；
  5. 不自动触发查询，保持当前「应用后点查询」的行为（`DataSearchPage.vue:1796-1798`）。
- `应用` 失败：滚动到第一个错误组/条件，聚焦；toast 只给摘要，具体错误在 chip 上标记。

**重新打开回填：**

- 打开时把外部 `TagGroupDraft[]` 转成 AST；旧扁平组转成根 `AND` + 每组子组。
- 反序列化顺序：先读 AST（如果已有 `tagFilterExpr`）→ 否则读旧 `groups` → 否则空组。
- 补全显示名/值选项：优先用已加载的 published tree；找不到的标签保留原始 `tagPath/field/value`，显示 `未知标签` 警告，不静默丢弃。
- 恢复 active group（第一个非空组）、滚动位置、Tab 模式（会话内记忆）；如果旧表达式含嵌套而 legacy 面板不支持，切到 legacy 时给只读摘要 + 警告，不自动改数据。

#### 3.6.4 键盘与可访问性

- 树：Element Plus 自带键盘；搜索框 `Esc` 清空。
- chips：`Tab` 聚焦；`Enter/Space` 打开编辑器；`Delete/Backspace` 删除；`Alt+↑/↓` 移动。
- 括号：`aria-label="左括号，第 2 层"`，成对关系通过 `aria-describedby` 关联。
- 关系 chip：`role="button"`，`aria-pressed` 表示当前且/或。
- 不能只靠拖拽：所有拖拽操作都有键盘/菜单替代。
- 颜色对比：AND/OR 用浅底 + 深色文字，不能只用颜色区分；文字始终有「且/或」。

#### 3.6.5 视觉规格（沿用 portal-ui）

- 弹窗：`AppDialog`；标题 16px/600；Tabs 使用 `el-tabs`，不要自绘 tab 头。
- 顶部说明：13px/1.5，secondary；`el-alert` 的 info 语义。
- 左栏：宽 320px；搜索框 32px；树节点 32px 行高；计数徽标 12px，primary 浅底，圆角 4px。
- 右栏：组卡圆角 4px（`--app-radius`），内边距 12px；嵌套组左边 2px 竖线（AND primary / OR warning），不要卡片套卡片。
- chips：高 28px，圆角 4px，`el-tag` effect light；条件 chip 用 `--app-color-fill-quaternary` 底，关系 chip 用 primary/warning 浅底；括号 chip 透明底、hover 浅底。
- 字号：正文 14px/22px；chip 13px；说明 13px；计数 12px。
- 颜色只用 `--app-*` 语义变量；不要写死 `#165dff` / `#faad14`。
- 暗色：`--app-color-fill-quaternary`、`--app-color-border-secondary` 已由主题接管；弹窗 teleport 到 body 也要继承主题（项目已有约定）。
- 动效：chip 增删 150ms；括号高亮 120ms；不要做布局抖动的大动画。

### 3.7 校验与边界

| 场景 | 规则 | 用户反馈 |
|---|---|---|
| 空组 | 允许存在；不计条件数；应用时忽略；全空 = 清除 | 组内虚线占位；应用时如有旧值先确认 |
| 单条组 | 正常；不显示括号；单子组 normalize 提升 | 无 |
| 重复条件（同组） | 同 `tagPath + operator + 规范化 value` 禁止 | chip 红边 + 「该条件已存在」；阻止添加 |
| 重复条件（跨组） | 允许（OR 分支有意义），但树勾选不重复添加 | 树 toast「已存在于条件组 N」；`已选` 去重 |
| 顶层组间混用且/或 | 不允许；所有顶层组共享同一 `relationToPrevious` | 组间 chip 红色 + 顶部告警「组间且/或混用，请加括号」；`应用` 禁用 |
| 运算符与类型不匹配 | 切换 tagType 时重置 operator/value；历史数据标错 | 红边 + 「该运算符不适用于当前类型」；阻止应用 |
| 数值区间 | `min <= max`；相等时两端都必须 inclusive；NaN/空值不允许 | 与现有文案一致：「区间下限不能大于上限，且相等边界必须同时包含」 |
| 数值比较空值 | `GT/LT/GTE/LTE/BETWEEN` 必须有值；`EXISTS` 不需要 | chip 显示「请输入数值」；应用拦截 |
| 多值空数组 | `IN/NOT_IN/IN_ALL` 至少 1 个值；去重、trim | 阻止应用 |
| 嵌套深度 | 最大 5 层 | 加括号按钮禁用 + tooltip |
| 条件数 | 建议上限 200；超过时禁止新增 | toast「单个查询最多 200 个标签条件」 |
| 组数 | 最大 20 | 新增按钮禁用 |
| 未知标签/值 | 保留原始字段，标 `未知`，不静默丢弃 | 黄色警告 chip；允许应用但提示可能无结果 |
| URL 过长 | 紧凑序列化；> 8 KB 时改用 `sessionStorage` + 短 key | 提示「条件较大，已保存为临时会话」 |
| 应用时后端不支持嵌套 | `legacy-flat` 编译；无法扁平化则阻止 | 「当前后端不支持该嵌套，请联系管理员」；不要静默降级 |
| 关闭未应用 | 有改动时确认丢弃 | `ElMessageBox.confirm` |
| 删除标签树节点 | 不动态删除已选；保留未知条件 | 同「未知标签」 |

补充：

- `buildTagChips` 现有实现组内连接词硬编码「且」（`tag-filter.ts:234-241`），新实现必须由 `group.op` 决定；否则会出现“模型是 OR、chips 显示 且”的严重不一致。
- `tagConditionCount` 只统计 `kind === 'condition'`（`DataSearchPage.vue:1793-1795`）；新实现不要把括号/关系 chip 计入。
- 旧 `applyGroups` 只校验区间和不完整条件；新实现要复用它的文案，避免用户感知变化。

#### 3.7.1 性能

- 目标规模：200 个条件、20 个组、5 层；标签树 2,000 节点、5,000 个值。
- 计数：不要在每个节点上 `filter` 全量 selected；用 `Map<nodeKey, Set<leafKey>>` 预计算子树，勾选时只更新祖先链，O(depth)。
- 树：`shallowRef` + 扁平索引；≥1500 节点用 `el-tree-v2`；搜索防抖 250-300ms。
- chips：默认全渲染；单组 > 50 个 chip 时折叠为「显示前 50 个，展开剩余 N 个」，但计数和校验仍用完整 AST；不要用虚拟滚动破坏行内换行/括号成对。
- 组卡：`content-visibility: auto`（可选），避免长列表初始布局；不要用 `v-if` 销毁未激活组，否则滚动位置和编辑状态会丢。
- 大对象：不要把 `tagOptions/valueOptions` 放进 AST/URL；这些是运行时数据，放 `Map`。
- 渲染：`computed` 只依赖 AST 和 selected index；避免在模板里调用会遍历全树的函数（如 `getSelectedCount(node)` 每次都 DFS）。

### 3.8 迁移、灰度与回滚

#### 3.8.1 分阶段

| 阶段 | 内容 | 开关/验收 |
|---|---|---|
| P0 契约验证 | 用 Apifox/curl 构造 3 组样例：①一层 3 个 OR 组 + joiner；②`children` 嵌套；③数值 BETWEEN/NE。核对返回 total、`tagQuerySql`、命中帧 | 后端确认 `children` 是否求值、`joiner` 与 `logic` 的优先级、`NE` 是否支持；产出接口样例 |
| P1 模型与编译器 | 新增 AST、normalize、compile、legacy adapter、单元测试；旧 `serializeTagGroups` 输出快照不变 | 单测：3 个 AST 样例、空组/单子组/重复/深度/NE 映射 |
| P2 双面板 | 抽 legacy 面板；新增左树 + 右 chips；Tabs/底部；默认仍走 legacy（隐藏开关） | 打开/关闭/回填/清除；旧表格行为不变 |
| P3 数据搜索灰度 | 只对 `/data-mining/search` 打开 `标签树模式`；`legacy-flat` 编译；观察请求/错误/性能 | 目标表达式 9 chips 可应用；旧 URL/任务快照可打开 |
| P4 嵌套能力 | 后端确认后打开 `nested`；`条件组模式` 仍保留 | 嵌套样例与后端 total 一致；`tagQuerySql` 合理 |
| P5 收口 | 数据集版本页回归；文档回写；监控 | 数据集页无回归；旧数据可回填；无 P1/P2 缺陷 |

#### 3.8.2 接口字段命名建议

优先“不改协议”：

- `tagFilter?: ClipConditionGroup[]` 保持原样，新 AST 编译后继续放这里。
- 若后端确认支持嵌套，再加可选字段，**不要改 `tagFilter` 的类型**：

```ts
interface ClipQueryRequest {
  // 旧：一层组，永远保留，供旧服务/回滚
  tagFilter?: ClipConditionGroup[]
  // 新：完整 AST；后端优先读它，读不到回退 tagFilter
  tagFilterExpr?: TagFilterExpressionV1
  // 可选：显式告诉后端用哪套，避免灰度期歧义
  tagFilterMode?: 'FLAT' | 'EXPRESSION'
  tagFilterVersion?: 1 | 2
}
```

建议顺序：

1. 先只发 `tagFilter`（`legacy-flat`），零协议变更；
2. 后端支持后再发 `tagFilterExpr`，同时保留 `tagFilter` 作为 fallback；
3. 后端明确“`tagFilterExpr` 优先、`tagFilter` 忽略”后，才考虑去掉重复；
4. 任务快照 `conditionSnapshot` 同时存 `tagFilter`（兼容旧任务）和 `tagFilterExpr`（新 UI 回填）；旧任务没有 `tagFilterExpr` 时走 `deserializeTagGroups`；
5. URL 的 `tagConditions` 保持参数名，内容兼容 v1 数组 / v2 `{version:1, groups:[...]}`；新增 `tagFilterVersion=2` 便于排查。不要新增一个完全不同名的 URL 参数，否则旧链接全断。

#### 3.8.3 回滚点

- **R1（UI）**：特性开关关掉 → 只显示旧「条件组模式」；新组件不挂载。
- **R2（编译）**：`nested` 出问题 → 切 `legacy-flat`；目标表达式仍可用。
- **R3（协议）**：后端不识别 `tagFilterExpr` → 只发 `tagFilter`；`tagFilterExpr` 作为可选字段不参与请求。
- **R4（URL）**：v2 解析失败 → 尝试 v1 数组；都失败 → 清空并提示，不把错误 JSON 带进查询。
- **R5（共用方）**：数据集版本页先保持旧 Tab/旧模型；确认无回归后再开放新 UI。

#### 3.8.4 影响面清单

| 文件/区域 | 影响 |
|---|---|
| `src/components/TagFilter/TagFilterDialog.vue` | 拆壳 + Tabs；保留旧表格为 legacy 面板 |
| `src/components/TagFilter/tag-filter.ts` | 加法扩展 `logic`/`children`/递归序列化/chips/删除；旧输出快照不变 |
| `src/components/TagFilter/` 新文件 | `tag-expression.ts`、`TagTreePanel.vue`、`TagExpressionPanel.vue`、`TagChip.vue`、`TagFilterLegacyPanel.vue` |
| `DataSearchPage.vue` | 基本不动；`applyTagGroups` 继续接收 `TagGroupDraft[]`；URL/preset 兼容 |
| `DatasetVersionDetailPanel.vue` / `useDatasetVersionDetail.ts` | 共用 dialog；需回归，必要时只开旧模式 |
| `mining/task/index.vue` | 任务摘要 `formatTagGroup` 目前只渲染一层（`:257-261`）；嵌套 AST 要补递归摘要，否则任务列表显示不全 |
| `clipSearchPreset.ts` | 可选增加 `tagFilterExpr`，保持 `tagFilter` |
| 导出/分布/命中帧 | 复用同一编译器；不能各自拼条件 |

### 3.9 任务拆分（可派发、可验收）

1. **契约验证**：用 Apifox/curl 验证 `ClipConditionGroup[]` 的 `children`、`joiner`、`logic`、`NE`、`BETWEEN` 真实语义，产出请求/响应样例和 P0 结论。
2. **AST 与编译器**：新增 `tag-expression.ts`（类型、normalize、compile、legacy adapter），让 3 个 AST 样例分别编译成 `nested` / `legacy-flat`，并用快照锁住旧 `serializeTagGroups` 输出。
3. **左树面板**：实现已发布树加载、搜索、勾选、已选计数、NUMBER 勾选后聚焦数值输入，验收「已选 7/3/4」与搜索命中路径。
4. **右栏 chips**：实现条件 chip、且/或关系 chip、成对括号、加括号、复制组、新增组、组间关系、拖拽/键盘排序，验收目标表达式 `1组 · 9 个条件`。
5. **弹窗与旧 Tab**：把现有表格抽成 `条件组模式`，新增 Tabs、清除/应用、dirty 确认、重新打开回填，验收旧表格行为不变。
6. **主页面接线**：让 URL、任务快照、导出、分布、命中帧继续拿到编译后的 `tagFilter`；验收旧链接/旧任务可打开且请求形状不变。
7. **灰度与回归**：加 `TAG_FILTER_EXPRESSION_ENABLED` 开关，数据集版本页回归，200 条件/2000 节点性能测试，验收关闭开关时零行为变化。
8. **视觉与文档**：按 portal-ui 做明暗/窄屏/键盘走查，补 `README/design/impl` 或把本文并入正式 feature 文档，验收无硬编码颜色/字号、括号可读、对比度合格。

### 3.10 验收清单

- [ ] `data-mining/search` 打开「标签查询」，Tabs 为 `标签树模式` / `条件组模式`，标题和说明文案与截图一致。
- [ ] 左树显示根/二级/三级与「已选 N」；搜索目录/标签键/标签值都能命中并展开祖先。
- [ ] 勾选 9 个值后，右栏显示 `1组 · 9 个条件`，每个条件 chip 有 `×`，括号成对可点击。
- [ ] 组内切换且/或会同步组内所有关系 chip；组间切换会同步全部顶层组，混用时给出告警并阻止应用。
- [ ] 加括号最多 5 层；单子组/空组/单条组的显示符合 §3.6。
- [ ] 数值 `== / > / >= / < / <= / between` 可编辑；`between` 边界校验与现有文案一致。
- [ ] 重复条件（同组）被拦截；跨组重复有提示且不重复增加树计数。
- [ ] 复制此组生成新 ID、插入到当前组之后、组间关系正确；删除组/条件后空组处理正确。
- [ ] `应用` 后主页面 chips/计数更新；`清除` 二次确认；重新打开完整回填。
- [ ] 旧 URL（v1 数组）、旧任务快照、数据集版本页仍可用；关闭开关完全回到旧行为。
- [ ] 目标表达式在 `legacy-flat` 下请求形状与现有后端兼容；`nested` 仅在契约通过后开启。
- [ ] 200 条件/2000 节点下无卡顿；单组 >50 chip 可折叠展开；无模板内 O(n²) 计数。
- [ ] 明暗主题、1200/1440/960 宽度、键盘操作、括号 aria 均通过走查。

---

## 4. 风险、未验证项与开放问题

### 4.1 风险清单

| # | 风险 | 影响 | 缓解 |
|---|---|---|---|
| R1 | 后端只实现一层组，`children` 被忽略 | 任意层括号无法下发；目标图可扁平化，但深层嵌套不可用 | P0 契约测试；默认 `legacy-flat`；无法扁平化时明确报错 |
| R2 | `joiner` 与 `logic` 优先级/语义与前端理解不同 | 组间 AND/OR 结果错误，且难以从 UI 发现 | 用 3 组 golden case 对比 total/`tagQuerySql`；编译器只生成一种解释并在文档固定 |
| R3 | `NE`/`NOT_BETWEEN` 后端不支持 | UI 展示的运算符无法执行 | 先不展示；或映射为 `NOT_IN` / `OR(LT,GT)`，并写清空值语义 |
| R4 | 同层混用且/或的导入数据 | 语义歧义 | 组内统一 op；混用红色告警 + 强制加括号；应用禁用 |
| R5 | URL 过长 | 分享链接失败 | 紧凑 AST + 8KB 阈值 + sessionStorage 回退；兼容 v1 数组 |
| R6 | 共用 dialog 影响数据集版本页 | 回归 | 加法式扩展；数据集页先保持旧模式；开关可回滚 |
| R7 | 已发布树很大/值很多 | 打开卡顿 | `el-tree-v2` 阈值；Worker/索引；搜索本地防抖；chips 折叠 |
| R8 | 历史值已下线 | 回填显示未知/查询无结果 | 保留原值 + 黄色警告；不静默丢弃；应用前提示 |
| R9 | 任务列表摘要只支持一层 | 嵌套条件显示不全 | 更新 `formatTagGroup` 递归；或任务列表只显示“N 组/N 条件”摘要 |
| R10 | 拖拽/键盘/括号可访问性不足 | 无法用键盘完成 | 所有拖拽提供 Alt+方向/菜单替代；括号 aria；焦点管理 |

### 4.2 未验证项（必须如实标注）

- **未调用后端**：`children` 是否真正参与查询、`joiner` 与 `logic` 的优先级、`IN_ALL` 语义、`NE`/`NOT_BETWEEN` 是否存在，均未通过真实接口验证。
- **未打开浏览器**：目标截图是文字描述，未做像素级视觉比对；左树 320px、右栏 chip 换行、括号成对高亮等需要在真实页面走查。
- **未运行构建/类型检查/测试**：本文只做源码阅读和方案设计；新增 AST/编译器后需要补单测和 `pnpm check:ui`。
- **外部信息时效**：npm/GitHub/Bundlephobia 数据为 2026-11-11；库版本、体积、维护状态会变化，选型前应再次核对。
- **未读后端源码**：仓库只有前端；`src/api/data/slice/index.ts` 的类型是前端契约，不等于后端实现。
- **未验证 `tagQuerySql`**：服务端返回的 SQL 只作为调试展示，本文不假设其生成规则。

### 4.3 开放问题（给产品/后端）

1. 「组内且/或」与「顶层组间且/或」是否允许同层混用？本文建议**都不允许**，必须嵌套；如果产品坚持同层混用，需要引入运算符优先级规则并让后端支持。
2. `NE`、`NOT_BETWEEN`、组级 `NOT` 是否在近期后端能力内？如果否，v1 UI 是否接受不展示？
3. `IN_ALL` 的语义是“同时包含所有值”还是“值集合完全相等”？目标图不需要它，但历史数据可能有。
4. 目标图的 `road_level` 与 `道路等级` 是否是同一个标签的两种展示？如果是，UI 应统一字段名；如果不是，需要确认两个标签的 `tagPath`，避免视觉像重复条件。
5. 「已选 N」是全局去重计数还是当前组计数？本文按全局去重；如果产品要按组计数，需在节点上标 `组 1: 3 / 组 2: 2`。
6. 应用后是否自动查询？当前行为是只更新条件、等用户点「查询」；截图未说明。本文保持当前行为。
7. 旧「条件组模式」是否长期保留？本文建议至少保留一个释放周期，作为回滚点。

---

## 5. 外部资料链接

**数据口径：** [npm registry](https://registry.npmjs.org/)、[GitHub API](https://api.github.com/)、[Bundlephobia](https://bundlephobia.com/)（2026-11-11 查询）。

**查询构造器 / 组件：**

- react-awesome-query-builder：<https://github.com/ukrbublik/react-awesome-query-builder>
- RAQB 6.7.0-alpha.0（npm）：<https://www.npmjs.com/package/@react-awesome-query-builder/ui>
- RQB 与 RAQB 对比（含 Vue port 说明）：<https://react-querybuilder.js.org/docs/next/tips/comparison>
- React Query Builder 文档：<https://react-querybuilder.js.org/docs/next/intro>
- `@react-querybuilder/vue`：<https://github.com/react-querybuilder/vue-querybuilder>
- `@mvtcode/vue3-querybuilder`：<https://github.com/mvtcode/vue3-querybuilder>
- `vue3-query-builder`：<https://github.com/agileago/vue3-query-builder>
- Fragaria address formatter：<https://github.com/fragaria/address-formatter>
- ProComponents QueryFilter：<https://procomponents.ant.design/en-US/components/query-filter>
- ProComponents 仓库：<https://github.com/ant-design/pro-components>
- Syncfusion Vue QueryBuilder：<https://www.npmjs.com/package/@syncfusion/ej2-vue-querybuilder>
- jQuery QueryBuilder：<https://github.com/mistic100/jQuery-QueryBuilder>

**表达式 / DSL：**

- json-logic-js：<https://github.com/jwadhams/json-logic-js>
- JSON Logic 官网：<https://jsonlogic.com/>
- mongo-query-builder：<https://www.npmjs.com/package/mongo-query-builder>
- react-sql-editor：<https://www.npmjs.com/package/react-sql-editor>
- elastic-builder：<https://github.com/sudo-suhas/elastic-builder>

**项目内参考：**

- `docs/features/label-catalog/proposal-flat-tree.md`（标签目录全量树/扁平化经验）
- `docs/features/data-slice/impl.md`（数据检索/切片筛选背景）
- `docs/features/layout-system/gi-theme.md`（主题/弹窗/语义变量）
- `.agents/skills/portal-ui/SKILL.md`（主应用 UI 实施约束）

---

## 6. 附：最小实现切片建议

如果要把风险压到最低，先做**一条垂直切片**，不要一次做全：

1. 只实现 `legacy-flat` 编译器 + 目标图 9 条件；
2. 左树先只支持 ENUM 值勾选，不做 NUMBER/搜索虚拟化；
3. 右栏只读展示 + 删除 + 组内且/或 + 组间且/或，不做拖拽/加括号；
4. 旧表格保留为 Tab；
5. 上线后再补：NUMBER、加括号/嵌套、复制组、搜索、性能优化。

这条切片能在一周左右验证“树选 → 9 chips → 后端 total 正确”的核心闭环，同时不阻塞在“任意层括号”的后端契约上。
