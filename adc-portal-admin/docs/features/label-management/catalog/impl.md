# 目录管理 实现说明

> 对应页面：`src/views/label/catalog/index.vue`
> 设计文档：`docs/features/label-management/catalog/design.md`
> 视觉基准：`docs/features/label-catalog/preview-flat-tree.html`

## 1. 实现概览

新版目录管理是单栏扁平树，不再使用 `CategoryTree` / `CategoryDetail` / `TagTable` 组合：

- 一级分类渲染为卡片，卡片头提供「＋新增目录 / 编辑 / 下线·启用 / 删除」。
- 目录由 `CatalogCategoryNode.vue` 递归渲染，层级用左缩进表达。
- 末级目录渲染 `CatalogTagRow.vue`：标签名 + `tagCode` + `N 值` + 编辑/删除 + 值 chip。
- 标签行没有点击事件，页面不再有标签详情弹窗。
- 不展示“原名”，类型和接口也没有该字段。

## 2. 目录树数据来源

数据层集中在 `src/views/label/catalog/composables/useCatalogData.ts`，整页取数按 scope 分三条来源：

- **ACTIVE（启用）**：`GET /mining/tag-tree/published/progress` 一次取全量树 + 标签 + 值级打标进度；失败或空树回退 `published`，再回退 `/nodes` 递归。
- **CURRENT_CHANGE（草稿）**：`GET /mining/tag-tree/current-change` 一次取草稿全量树（无打标进度）；失败或空树回退 `/nodes` 递归。
- **回退路径**：`/nodes` 递归 + 末级目录 `/tags/page` 全量翻页。

`editable` 取响应值（`published?.editable ?? true`），后端返回 `false` 时页面隐藏全部写操作按钮。

| 能力 | 位置 |
|---|---|
| ACTIVE 分支入口：一次取 published 全量树 | `useCatalogData.ts:424` `loadActiveCatalog` |
| published 请求与空树判断 | `useCatalogData.ts:396` `fetchPublishedCatalog` |
| published 嵌套节点转 `CatalogNode` | `useCatalogData.ts:375` `buildPublishedNode` |
| 草稿 / 回退路径：`/nodes` 递归 + 末级 `/tags/page` | `useCatalogData.ts:408` `loadFromNodeApi` |
| 目录节点分页循环（`total` > 当前数量时继续翻页） | `useCatalogData.ts:288` `fetchNodePage` |
| 标签分页循环（每个末级目录 `pageSize=200`，`status=0`） | `useCatalogData.ts:321` `fetchAllTags` |
| 递归构建目录 / 末级目录拉标签 | `useCatalogData.ts:343` `buildCatalogNode` |
| 整页取数（scope 切换、刷新） | `useCatalogData.ts:452` `load` |
| 按 `categoryCode` 局部重载目录分支 | `useCatalogData.ts:476` `reloadCategoryBranch` |
| 按 `categoryCode` 局部重载标签 | `useCatalogData.ts:516` `reloadTagNode` |
| valueConfig 三种形态归一化 | `useCatalogData.ts:116` `normalizeValueConfig` |
| 标签行归一化 | `useCatalogData.ts:143` `toCatalogTagRow` |
| 标签数 / 值数统计 | `useCatalogData.ts:194` / `:197` `countNodeTags` / `countNodeValues` |
| 前端搜索命中集合 | `useCatalogData.ts:213` `buildCatalogSearchState` |

要点：

- `scope === 'ACTIVE'` 优先 `GET /mining/tag-tree/published` 一次取回完整树 + 标签；空树或请求失败时 `loadActiveCatalog` 只 `console.warn` 原因并回退 `loadFromNodeApi('ACTIVE')`，不弹错误提示。
- `scope === 'CURRENT_CHANGE'` 保持 `/nodes` 递归 + 末级 `/tags/page`；发布树没有草稿。该路径同时是 ACTIVE 的回退路径。
- 目录树从 `parentCategoryCode = ''` 开始，`hasChildren !== false` 时继续拉子目录；子目录为空或 `hasChildren === false` 时按末级目录拉标签。
- `published` 节点缺 `hasChildren` 时按 `children.length` 推断；缺 `status` 时保持 `undefined`，不默认成下线。`published` 响应没有 `editable`，ACTIVE 仍按可写目录管理视图处理。
- 为避免新增子目录后父节点 `hasChildren` 仍是旧值，局部重载会先从祖父层重新取父节点元信息，再重建父节点子树。
- 局部重载直接替换 `roots` / `children` / `tags` 中对应项，不清空另一分支，也不修改折叠集合。
- 计数仍由 `countNodeTags` / `countNodeValues` 统一计算，两种来源不各写一套。

## 3. 页面编排与取数

| 能力 | 位置 |
|---|---|
| 页面状态、工具栏、分类卡片 | `src/views/label/catalog/index.vue:1` |
| 搜索命中集合 / 可见一级分类 | `index.vue:232`、`index.vue:236` |
| 新增一级分类 | `index.vue:307` `openCreateTopLevel` |
| 新增子目录（显式父节点） | `index.vue:315` `openCreateDirectory` |
| 新增标签（显式目录） | `index.vue:331` `openAddTag` |
| 编辑标签（显式目录 + 标签对象） | `index.vue:339` `openEditTag` |
| 目录保存后局部重载父分支 | `index.vue:348` `handleCategorySubmit` |
| 目录下线/启用 | `index.vue:375` `handleToggleStatus` |
| 删除目录后局部重载父分支 | `index.vue:392` `handleDeleteCategory` |
| 标签保存后局部重载该目录 | `index.vue:410` `handleTagSubmit` |
| 删除标签后局部重载该目录 | `index.vue:422` `handleDeleteTag` |
| 递归节点事件转发 | `index.vue:441` `forwardNodeEvents` |

`scope`、`keyword`、`collapsed` 都由页面持有。scope 切换和刷新调用 `loadAll` 重新取数，但不重置 `collapsed` 或滚动位置；搜索态强制展开命中祖先，且不写入折叠集合，清空搜索后恢复原状态。

## 4. 操作归属

| 行 | 实现位置 | 操作 |
|---|---|---|
| 一级分类头 | `index.vue:68` 起 | ＋新增目录、编辑、下线/启用、删除 |
| 目录（非末级） | `CatalogCategoryNode.vue:25` 起 | ＋新增子目录、编辑、下线/启用、删除；无新增标签 |
| 目录（末级） | `CatalogCategoryNode.vue:25` 起 | ＋新增标签、＋新增子目录、编辑、下线/启用、删除 |
| 标签行 | `CatalogTagRow.vue:12`、`CatalogTagRow.vue:20` | 编辑、删除 |

- 目录是否末级由 `CatalogCategoryNode.vue:144` `isLeaf` 判断（实际子目录数为 0）。
- 所有按钮常显，使用原生 `button`，12px 次要色，带 `:focus-visible` 轮廓，可 Tab/Enter/Space。
- 折叠头使用原生 `button` + `aria-expanded`，不使用 `el-tree`。

## 5. 计数、值 chip 与空态

| 能力 | 位置 |
|---|---|
| 一级分类「N 个标签 · N 个值」 | `index.vue` `rootCountText`，计数函数在 `useCatalogData.ts` `countNodeTags` / `countNodeValues` |
| 目录「N 标签」/「N 个子目录」 | `CatalogCategoryNode.vue:148` `countText` |
| 标签「N 值」 | `useCatalogData.ts:143` `toCatalogTagRow` |
| 值 chip / 未配置 / 范围 | `CatalogTagRow.vue:27`、`CatalogTagRow.vue:59` |
| 分类下无目录 | `index.vue` 卡片 body 空态 |
| 目录下无标签 | `CatalogCategoryNode.vue` 末级空态 |
| 搜索无结果 / 整页无数据 | `index.vue` `.catalog-content` 空态 |

NUMBER 有 `min`/`max` 时显示 1 个范围 chip，计 1 值；ENUM 按数组长度；未知类型计数和值区显示 `—`。

## 6. 样式

- 全部颜色、字号、圆角、间距来自 `--app-*` 语义变量。
- 正文 14px/22px；目录说明 13px；计数和操作 12px；一级分类标题 15px/700；基础圆角 4px。
- 一级分类是独立白底卡片：`--app-color-bg-container` 背景、1px `--app-color-border-secondary` 边框、12px 圆角、`overflow: hidden`，卡片之间间距 12px，不再用 `border-top` 分隔线。
- 卡片头为 `--app-color-fill-tertiary` 浅灰实色底，padding 11px 14px，仅上边缘跟随卡片圆角；标题 15px/700，计数 12px 次要色，右侧操作同一行。
- 卡片体 padding 4px 14px 13px，目录树和标签行都包在卡片内；外层 `ContentWrap` 只作页面容器，内部卡片不叠加阴影。
- 标签行左侧 3px 竖向分隔线，tagCode 使用 `--app-color-text-tertiary` 灰字，标签行 `align-items: baseline`，右侧计数和操作 `align-self: center`；值 chip 自动换行、胶囊形。
- 顶栏、工具栏使用 `--app-color-fill-alter` / `--app-color-fill-tertiary`，不写死颜色。

## 7. 文件与接口改动

| 文件 | 改动 |
|---|---|
| `src/views/label/catalog/index.vue` | 重写为单栏扁平树页面编排 |
| `src/views/label/catalog/components/CatalogCategoryNode.vue` | 新增递归目录组件 |
| `src/views/label/catalog/components/CatalogTagRow.vue` | 新增标签行 + chip 组件 |
| `src/views/label/catalog/composables/useCatalogData.ts` | 新增取数/组装/搜索/局部重载 composable |
| `src/views/label/catalog/components/TagDialog.vue` | 内部兼容 JSON 字符串 valueConfig；props/emits 不变 |
| `src/views/label/catalog/components/CategoryTree.vue` | 修复既有 `LoadFunction` 类型；组件仍供版本树使用 |
| `src/api/label/catalog.ts` | 目录节点查询增加可选 `pageNo/pageSize`；接口路径与契约不变 |

未改动：路由文件、后端接口路径、依赖、`TagTable.vue`、`CategoryDetail.vue`（文件保留）。

## 8. 已知边界

- 一级分类本身无子目录但有直属标签时，按硬规则一级分类头不提供“新增标签”，当前只展示已有标签。
- 标签查询 `status = 0` 的准确枚举语义未在后端前端代码中定义，当前按“全部状态”处理。
- 页面尚未接入按钮级权限码，只使用 `editable` 做整页只读兜底。
