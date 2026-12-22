# 目录管理扁平树 实施记录

日期：2026-11-11
页面：标签管理 / 目录管理
视觉基准：`docs/features/label-catalog/preview-flat-tree.html`

## 改动文件

| 文件 | 说明 |
|---|---|
| `src/views/label/catalog/index.vue` | 页面重写：工具栏、一级分类卡片、递归目录、搜索/折叠、弹窗与写操作事件 |
| `src/views/label/catalog/components/CatalogCategoryNode.vue` | 新增：递归目录行、目录折叠与操作、末级标签渲染 |
| `src/views/label/catalog/components/CatalogTagRow.vue` | 新增：标签行、tagCode、值数量、值 chip、编辑/删除 |
| `src/views/label/catalog/composables/useCatalogData.ts` | 新增：递归取目录、目录/标签分页翻全、valueConfig 归一化、搜索索引、局部重载 |
| `src/views/label/catalog/components/TagDialog.vue` | 编辑回填改用统一 valueConfig 归一化，兼容 JSON 字符串；props/emits 不变 |
| `src/views/label/catalog/components/CategoryTree.vue` | 修复既有 `LoadFunction` 类型并移除无效的 `@change`；仍供 `VersionTreeDialog` 使用 |
| `src/api/label/catalog.ts` | 目录节点查询增加可选 `pageNo/pageSize`，路径和后端契约不变 |
| `docs/features/label-management/catalog/design.md` | 设计文档改为新版“一级分类 → 目录（可多层）→ 标签行 + 值 chip” |
| `docs/features/label-management/catalog/impl.md` | 新增实现说明与关键代码位置 |

### 为通过 `pnpm check:ui` 顺带修正的既有静态问题

以下文件与目录管理功能无关，但原仓库 `check:ui` 基线已有报错；按公共语义变量做最小替换：

- `src/components/PreheatErrorIcon/index.vue`：原生 `el-dialog` 改为 `AppDialog`，颜色/字号改语义变量。
- `src/components/TagFilter/TagFilterDialog.vue`：未定义/旧变量改 `--app-*`。
- `src/components/TagFilter/VirtualTagValueSelect.vue`：Element 变量改 `--app-*`。
- `src/views/data-label/clip/index.vue`：`text-12px` 与旧颜色工具类改语义变量。
- `src/views/data/mining/search/components/DataSearchPage.vue`：字号与未定义 token 改语义变量。
- `src/views/data/slice/index.vue`：字号与旧 Element 变量改语义变量。

## 未引用但保留

- `src/views/label/catalog/components/CategoryTree.vue`：`VersionTreeDialog` 仍在使用。
- `src/views/label/catalog/components/TagTable.vue`：文件保留，目录管理页不再引用。
- `src/views/label/catalog/components/CategoryDetail.vue`：文件保留，目录管理页不再引用。

## 接口与状态

- `scope='ACTIVE'`：优先 `GET /mining/tag-tree/published`，只发一次。入口 `loadActiveCatalog`（`useCatalogData.ts:424`）→ `fetchPublishedCatalog`（`:396`）→ `buildPublishedNode`（`:375`）把嵌套 `CatalogCategory[]` 转成 `CatalogNode`；标签复用 `toCatalogTagRow` / `normalizeValueConfig`，计数复用 `countNodeTags` / `countNodeValues`。
- `scope='CURRENT_CHANGE'`：保持 `POST /mining/tag-tree/nodes` 递归 + `POST /mining/tag-tree/tags/page` 全量；发布树不含草稿。
- ACTIVE 回退条件：published `tree` 为空数组，或请求抛错；`loadActiveCatalog` 只 `console.warn` 原因并回退 `/nodes`，不弹错误提示；`loading` 由 `load` 的 `finally` 正常结束。
- published 节点缺 `hasChildren` 时按 `children.length` 推断；缺 `status` 时保持 `undefined`，不默认成下线。published 响应没有 `editable`，ACTIVE 仍按可写处理。
- 两种来源的节点数/标签数可能不完全一致：published 是上线快照（草稿/下线可能被过滤），且可能在非末级目录直接挂 `tags`，而 `/nodes` 路径只给末级目录拉标签；页面计数统一由 `countNodeTags` / `countNodeValues` 计算。
- 写接口沿用 `saveCategory / deleteCategory / updateCategoryStatus / saveTag / deleteTag`。
- `TagTreeResponse.editable === false` 时隐藏全部写操作（回退 / 草稿路径）。
- 无标签详情弹窗；标签行无点击行为；不展示“原名”。

## 最终视觉对齐（稿子第 7 节）

字体/颜色/间距按 `preview-flat-tree.html` 第 7 节原文 CSS 精确复刻，仅一级分类头底色保留系统语义实色：

- 目录行：13px/400/`#0b5cad`，`padding: 4px 0`，行高 1.65（实测 21.45px）；`#0b5cad` 集中在 `--catalog-accent`。
- 标签行：`border-left: 3px solid #eaeef2`、`padding: 7px 0 7px 12px`、`margin: 5px 0`。
- 标签行头部：flex / wrap / baseline / gap 8px / `padding: 0 0 5px`，透明无边框。
- 标签名：14px/700/`#1f2328`，实测行高 23.1px。
- tagCode：`ui-monospace, Menlo, monospace`、11.5px/`#8b949e`，实测行高 18.975px，对比度 3.08。
- N 值：11.5px/`#656d76`/`margin-left: auto`。
- 值 chip：gap 5px、12.5px、`padding: 2.5px 9px`、12px 圆角、`1px solid #d0d7de`、浅灰底 `--catalog-chip-bg`（浅色 `--app-color-fill-secondary` ≈`#f2f3f5`），实测行高 20.625px。
- 明暗色板：浅色原值集中在 `--catalog-text / --catalog-text-secondary / --catalog-text-tertiary / --catalog-accent / --catalog-line / --catalog-chip-border / --catalog-chip-bg`；`html.dark .catalog-page` 下统一覆盖为 `--app-color-*` 系统 token，卡片、分类头、标签行背景随主题变深。
- 一级分类头：`padding: 11px 14px`、700/15px；计数 12px/400/`#656d76`/`margin-left: 9px`；底色 `--app-color-fill-tertiary` 映射为系统实色 `--el-fill-color`（浅色 `#f2f3f5`，alpha 1）。

验证：`node ./.assert-visual.cjs` 输出 `VISUAL PASS`；`pnpm check:ui` 输出 `0 violations`。

## 验证记录

- `node scripts/check-ui.mjs`：通过，`0 violations`。
- `pnpm build:test`：通过。
- `pnpm ts:check`：`label/catalog` 相关文件无报错；全仓库仍存在与本次改动无关的历史类型错误（149 条，分布在其它模块），未在本任务中批量改写。
