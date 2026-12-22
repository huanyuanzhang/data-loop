# 目录管理 设计文档

> **功能：** 标签管理 / 目录管理（新版扁平树）
> **视觉基准：** `docs/features/label-catalog/preview-flat-tree.html`
> **历史方案：** `docs/features/label-catalog/proposal-flat-tree.md`（与本文件冲突时以当前实现和任务书为准）

---

## 1. 问题陈述

目录管理用于维护标签目录层级与目录下的标签定义。旧页面采用“左侧 `el-tree` + 右侧目录详情 + 叶子标签 `el-table`”的两栏结构，标签只能分页查看，目录/标签写操作依赖全局选中节点，刷新会整树重建并清空选中。新版将页面改为单栏扁平树：

**一级分类卡片 → 目录树（可多层）→ 标签行 + 值 chip**

整页一次取全目录与标签，搜索在前端完成；写操作使用被点击行的显式 payload，不再依赖 `selectedCategory`；不再提供标签详情弹窗。

## 2. 目标与非目标

### 目标

- 单栏展示全部一级分类、目录和标签，层级用缩进表达。
- 一级分类、目录、标签的操作归属明确，按钮常显、可键盘操作。
- 目录数据递归拉全，标签按末级目录全量拉取，均按接口 `total` 循环翻页。
- scope（草稿 / 启用）、刷新、搜索、折叠、局部重载互不破坏。
- 保留 `TagTreeResponse.editable === false` 整页只读兜底。
- 沿用现有 API 与 `CategoryDialog` / `TagDialog`，不改后端契约、不新增依赖。

### 非目标

- 不引入拖拽排序、虚拟滚动、标签详情弹窗。
- 不展示“原名”（当前类型和接口没有该字段）。
- 不做国际化，不修改路由文件。
- 不在本页配置按钮权限码；`editable` 只做整页只读兜底。

## 3. 页面布局

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ [搜索目录名 / 标签名 / tagCode / 值名] [草稿|启用] [刷新] [＋ 新增一级分类]      │
├──────────────────────────────────────────────────────────────────────────────┤
│ ▾ 基础道路网        12 个标签 · 58 个值   [＋新增目录][编辑][下线][删除]        │
│   － 道路类型        3 标签              [＋新增标签][＋新增子目录][编辑][下线][删除] │
│      │ 高速公路/国道  tag_road_type_highway                    5 值  [编辑][删除] │
│      │   [高速公路] [非高速公路] [国道/省道] ...                               │
│      │ 城市道路      tag_road_type_urban                      6 值  [编辑][删除] │
│      │   [高架] [城市快速路] ...                                              │
│   ＋ 路面病害        2 个子目录          [＋新增子目录][编辑][下线][删除]        │
│      － 裂缝          1 标签              [＋新增标签][＋新增子目录][编辑][下线][删除] │
│         │ 裂缝类型    tag_road_crack_type                     5 值  [编辑][删除] │
│         │   [横向裂缝] [纵向裂缝] ...                                         │
├──────────────────────────────────────────────────────────────────────────────┤
│ ▾ 自车状态          ...                                                     │
└──────────────────────────────────────────────────────────────────────────────┘
```

- 一级分类是页面卡片；目录不是卡片，只是缩进行，整页不出现卡片套卡片。
- 一级分类折叠符号为 `▾ / ▸`；目录折叠符号为 `－ / ＋`。
- 标签行左侧有 3px 竖向分隔线，下方值 chip 自动换行。
- 标签行本身没有点击行为，不打开任何详情弹窗。

## 4. 组件树

```text
src/views/label/catalog/index.vue
├── 工具栏（搜索 / 草稿·启用分段 / 刷新 / 新增一级分类）
├── 一级分类卡片（页面内联模板）
│   ├── 分类折叠头 + 一级分类操作
│   └── CatalogCategoryNode（递归目录）
│       ├── 目录折叠头 + 目录操作
│       ├── CatalogCategoryNode（子目录，递归）
│       └── CatalogTagRow（末级目录标签）
│           ├── 标签名 / tagCode / N 值 / 编辑删除
│           └── 值 chip 区
├── CategoryDialog（新增/编辑目录，props/emits 不变）
└── TagDialog（新增/编辑标签，props/emits 不变）

src/views/label/catalog/composables/useCatalogData.ts
├── 递归目录取数、分页、标签全量取数
├── valueConfig 归一化
├── 搜索索引与命中集合
└── 局部重载（按 categoryCode）
```

`CategoryTree.vue` 仍保留给 `VersionTreeDialog` 使用；`TagTable.vue` 文件保留但目录管理页不再引用。`CategoryDetail.vue` 同样不再被本页引用。

## 5. 数据模型

页面视图模型（不写入 `catalog.d.ts`，避免污染接口类型）：

```ts
interface CatalogTagRow {
  key: string                 // categoryCode + tagCode + index，用于搜索/渲染 key
  categoryCode: string
  tagCode: string
  tagName: string
  valueType: string           // ENUM / NUMBER / STRING 等运行时值
  valueUnit?: string
  status?: number
  values: string[]            // ENUM 归一化后的值
  range?: { min?: number; max?: number }
  rangeLabel?: string         // 例：范围 0 ~ 5 平方米
  valueCount: number
  countText: string           // 5 值 / 1 值 / 未配置 / —
  emptyValueText: string      // 未配置 / —
  searchText: string          // 名称 + tagCode + 值 + 范围
  source: CatalogTag          // 原始标签，供 TagDialog 编辑回填
}

interface CatalogNode {
  category: CatalogCategory
  categoryCode: string
  children: CatalogNode[]
  tags: CatalogTagRow[]       // 仅末级目录有值
}
```

### 5.1 valueConfig 归一化

三种历史形态都要兼容：

1. ENUM 数组：`["a", "b"]`；
2. NUMBER 对象：`{ min, max }`；
3. 写入侧 `JSON.stringify` 后的字符串：`"[\"a\"]"` 或 `"{\"min\":0,\"max\":5}"`。

解析失败、空字符串、空对象统一视为“未配置”。NUMBER 只要 `min` 或 `max` 任一存在即记 1 个值；ENUM 按数组长度计数；STRING 等未知类型计数显示 `—`。

## 6. 数据获取

### 6.1 目录树

- `scope === 'ACTIVE'` 优先入口：`GET /mining/tag-tree/published`，只发一次，取回嵌套 `CatalogCategory[]`（节点自带 `children` / `tags`），由 `buildPublishedNode` 转成 `CatalogNode`；不再逐级请求 `/nodes`，也不再逐目录请求 `/tags/page`。
- `scope === 'CURRENT_CHANGE'` 与 ACTIVE 的回退入口：`POST /mining/tag-tree/nodes`，使用 `getCategoryTreeWithVersion`（保留 `getCategoryChildren` 给旧树组件）。
- 回退条件：published 的 `tree` 为空数组，或请求抛错；此时 `loadActiveCatalog` 仅 `console.warn` 原因并回退 `/nodes`，不弹错误提示。
- 回退 / 草稿路径从 `parentCategoryCode = ''` 开始递归；`pageSize = 200`（接口允许的最大值），读取响应 `total`，当已取数量小于 `total` 时继续 `pageNo + 1`，直到取完或返回空页。
- 回退 / 草稿路径中节点的 `hasChildren !== false` 时先拉子目录；子目录为空或 `hasChildren === false` 时按末级目录拉标签。
- published 节点缺 `hasChildren` 时按 `children.length` 推断；缺 `status` 时保持 `undefined`，不默认成下线。
- 回退 / 草稿路径的根响应 `editable` 作为整页只读开关：只有 `editable === false` 时隐藏全部写操作按钮。published 响应没有 `editable`，ACTIVE 默认按可写处理。
- 两种来源统一复用 `toCatalogTagRow` / `normalizeValueConfig` 归一化标签，统一复用 `countNodeTags` / `countNodeValues` 计数。

### 6.2 标签

- 入口：`POST /mining/tag-tree/tags/page`，使用 `getTagPage`。
- 对每个末级目录独立请求，`pageSize = 200`，按 `total` 循环翻页直到取全，不再只取第一页。
- 标签查询 `status` 固定传 `0`，按“全部状态”处理。旧页面把目录 `status` 传给标签查询是错误复用；前端代码没有更细的状态枚举，因此沿用 `getTagPage` 的默认值 `0`，并在代码注释中说明。

### 6.3 局部重载

- 目录新增/删除：只重载父节点对应分支；目录编辑：只重载被编辑节点对应分支。先从祖父层重新拿该节点元信息（`hasChildren` 可能因新增子目录而变化），再重建该节点子树，替换原数组项，不重建整页。
- 新增/删除一级分类时父节点是根（`parentCategoryCode = ''`），重建根列表；这是根分支本身的局部重载。
- 目录下线/启用：写接口成功后直接更新当前节点的 `status`，不重新取数。
- 标签新增/编辑/删除：只重载该标签所在末级目录的 `tags`。
- 整页只在 scope 切换、刷新、页签重新激活时重新取数；这些场景保留折叠集合与滚动位置。

## 7. 操作归属

| 行 | 操作 | 显式 payload |
|---|---|---|
| 一级分类 | ＋新增目录、编辑、下线/启用、删除 | `parentCode = categoryCode`；编辑/状态/删除传当前分类对象 |
| 目录（非末级） | ＋新增子目录、编辑、下线/启用、删除；**不出现新增标签** | `parentCode = categoryCode`；状态/删除传当前目录对象 |
| 目录（末级） | ＋新增标签、＋新增子目录、编辑、下线/启用、删除 | 新增标签 `categoryCode = categoryCode`；新增子目录 `parentCode = categoryCode` |
| 标签 | 编辑、删除 | `categoryCode = 标签所在末级目录`；编辑传原始标签对象 |

- 所有操作按钮常显，不依赖 hover；字号 12px、次要色、可 Tab、可 Enter/Space 触发。
- 一级分类的“新增目录”只创建直接子目录，`parentCategoryCode` 传该分类的 `categoryCode`。
- 标签编辑/删除不依赖任何全局“当前选中目录”，避免弹窗打开后切换目录导致写错分支。

## 8. 计数与空态

| 位置 | 文案 |
|---|---|
| 一级分类 | `N 个标签 · N 个值`，含所有子级 |
| 目录（末级） | `N 标签`（直属标签数） |
| 目录（非末级） | `N 个子目录`（直接子目录数） |
| 标签 | `N 值`：ENUM 为值个数；NUMBER 有 min/max 记 1；无配置显示“未配置”；STRING 等显示“—” |

空态统一 13px 次要色：

- 分类下无目录：`该分类下暂无目录`；
- 末级目录下无标签：`该目录下暂无标签`；
- 搜索无结果：`没有找到匹配的标签或目录`；
- 整页无数据：`暂无目录，点击「新增一级分类」开始创建`（只读时显示 `暂无可查看的目录`）。

## 9. 搜索与折叠

- 搜索为纯前端过滤，匹配目录名、标签名、`tagCode`、ENUM 值文本、NUMBER 范围文本，大小写不敏感。
- 目录名命中时整棵子树视为命中；标签命中时只保留命中标签，并保留其祖先目录。
- 搜索态自动展开所有命中祖先；搜索态不写入折叠集合，清空搜索后恢复原折叠状态。
- 折叠状态用 `Set<categoryCode>` 保存，默认空集合 = 全部展开。scope 切换、刷新、局部重载、页签切回都不清空该集合。

## 10. 只读与异常

- `TagTreeResponse.editable === false` 时隐藏工具栏新增按钮、分类/目录/标签的全部写操作；搜索、分段切换、刷新仍可用。
- 整页取数失败时保留已有数据并提示；首次失败显示“目录数据加载失败，请点击刷新重试”。
- 局部重载失败时保留旧分支并提示“已保存，但列表刷新失败”，不把页面打回空态。

## 11. 文件清单

| 文件 | 职责 |
|---|---|
| `src/views/label/catalog/index.vue` | 页面编排、工具栏、分类卡片、弹窗、事件、搜索/折叠状态 |
| `src/views/label/catalog/components/CatalogCategoryNode.vue` | 递归目录行、目录操作、子目录/末级标签切换 |
| `src/views/label/catalog/components/CatalogTagRow.vue` | 标签行、值 chip、编辑/删除 |
| `src/views/label/catalog/composables/useCatalogData.ts` | 递归取数、分页、标签全量、valueConfig 归一化、搜索索引、局部重载 |
| `src/views/label/catalog/components/CategoryDialog.vue` | 目录新增/编辑弹窗（沿用） |
| `src/views/label/catalog/components/TagDialog.vue` | 标签新增/编辑弹窗（沿用，内部兼容 JSON 字符串 valueConfig） |
| `src/api/label/catalog.ts` | 目录/标签接口；目录节点查询增加可选页码参数 |
| `src/types/label/catalog.d.ts` | 接口类型，未改后端契约 |

## 12. 设计决策

| 决策 | 选择 | 理由 |
|---|---|---|
| 页面布局 | 单栏扁平树 | 目录、标签和值一次可见，避免左右两栏反复切换 |
| 一级分类载体 | 卡片 | 与视觉基准一致；目录只作为缩进行，避免卡片套卡片 |
| 折叠实现 | 原生 `button` + `aria-expanded` | 可 Tab、可 Enter/Space，不引入 `el-tree` |
| 数据获取 | 递归 `/nodes` + 每个末级目录全量 `/tags/page` | 不新增后端聚合接口，前端一次组装完整模型 |
| 标签状态 | `status: 0` | 目录状态不能复用为标签状态；前端无更细枚举 |
| 写操作上下文 | 被点击行的显式 payload | 消除全局选中节点的竞态 |
| 局部刷新 | 按 `categoryCode` 替换分支 | 保留滚动位置与折叠状态 |
| 标签详情 | 不提供 | 任务明确取消标签详情弹窗，点击标签行无动作 |
| “原名” | 不展示 | 类型和接口没有该字段，不伪造 |

## 13. 待确认

1. 一级分类本身没有子目录、但有直属标签时，按硬规则一级分类头不提供“新增标签”，当前只在卡片内展示这些标签。是否需要为一级分类补“新增标签”入口，需产品确认。
2. 标签查询 `status = 0` 的准确枚举语义未在前端代码中定义，当前按“全部状态”处理。
3. 按钮权限码尚未接入；当前仅使用 `editable` 做整页只读兜底。
