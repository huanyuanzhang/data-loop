# 标签管理 · 目录管理：扁平分组改造方案

> 状态：调研与方案设计，不含实现代码。
> 调研对象：`src/views/label/catalog/index.vue` 及其 `components/`、`src/api/label/catalog.ts`、`src/types/label/catalog.d.ts`、动态路由解析逻辑。
> 行号均基于当前工作区（`f490bdb9d`，2026-11-11）。本次未修改业务代码、未运行构建，也未获取真实接口响应与参考图源文件；目标形态按需求文字描述还原。

## 0. 结论摘要

1. **现状不是“全量树”**：目录管理用 `POST /mining/tag-tree/nodes` 按父节点逐级懒加载，只有选中叶子目录后才用 `POST /mining/tag-tree/tags/page` 拉该目录当页标签；`GET /mining/tag-tree/published` 虽然已在 API 层存在，但没有被目录管理页调用。
2. **`published` 不能直接承担管理页数据源**：它的语义是“当前上线可用的完整标签树”（`src/api/label/catalog.ts:41`），而目录管理需要 `CURRENT_CHANGE` 草稿与下线状态（`src/views/label/catalog/components/CategoryTree.vue:14-21`、`src/views/label/catalog/index.vue:89`）。建议管理页继续走 `/nodes` 递归 + 每个目录全量标签，`published` 仅作为只读预览/校验来源。
3. **目标布局可以完全扁平化**：分组 → 标签行 → 值 chip 三层，一次组装；`CategoryTree` 从目录管理页移除，但不能删除，因为版本管理弹窗仍依赖它（`src/views/label/version/components/VersionTreeDialog.vue:37`、`:46`）。
4. **组件复用判断**：`CategoryDialog`、`TagDialog` 原样复用；`CategoryDetail` 的字段展示复用、移入抽屉；`TagTable` 不适合扁平行布局，重写为 `TagRow`/`ValueChip`；`CategoryTree` 保留给版本弹窗。
5. **最大落地风险**：`published` 是否返回 `status`/`sortOrder`/原名等字段未验证；页面当前没有任何按钮权限点；全量展开的数据量、标签状态过滤语义、`valueConfig` 字符串/对象不一致，都需要在开工前确认。

---

## 1. 现状追踪

### 1.1 路由与入口

**仓库内没有生效的静态路由。** `src/router/modules/remaining.ts:453-508` 中标签模块的 dev 路由全部被注释，其中目录管理为 `:467-480`：

- `path: '/label/catalog'`
- `component: () => import('@/views/label/catalog/index.vue')`
- `meta.title: '目录管理'`

实际入口来自后端菜单动态路由：

- `src/utils/routerHelper.ts:8` 用 `import.meta.glob('../views/**/*.{vue,tsx}')` 收集所有页面；
- `src/utils/routerHelper.ts:166-173` 按后端菜单的 `component` 或 `path` 做**精确匹配**，去掉 `../views/` 与 `.vue` 后与 `label/catalog/index` 对齐；
- 后端菜单必须配置类似 `label/catalog/index` 的组件路径，页面才可达。前端仓库里看不到该菜单的 path、权限点或排序配置。

因此结论是：**路由路径与菜单权限不在前端代码中确定，不能假设 `/label/catalog` 一定可访问**；改造只影响页面组件本身，不改路由文件。

页面入口 `src/views/label/catalog/index.vue` 是业务编排层，不是纯壳：

- 两栏布局：左 340px 目录树，右详情 + 标签表（`index.vue:302-309`）；≤960px 变单列（`index.vue:323-333`）。
- 页面级状态：选中目录、当前标签、标签分页、scope、两类弹窗（`index.vue:84-99`）。
- 所有增删改查请求都在此层发起（`index.vue:198-285`），子组件只发事件。

### 1.2 组件调用链

```text
后端菜单动态路由
└─ src/views/label/catalog/index.vue                    (CatalogPage，业务编排)
   ├─ CategoryTree.vue                                  (左栏：目录树 + scope + 搜索 + 新增一级)
   ├─ CategoryDetail.vue                                (右栏：选中目录详情 + 目录操作)
   ├─ TagTable.vue                                      (右栏：叶子目录标签表 + 分页)
   ├─ CategoryDialog.vue                                (新增/编辑目录)
   └─ TagDialog.vue                                     (新增/编辑标签)
```

`CategoryTree` 还有第二个消费方：`src/views/label/version/components/VersionTreeDialog.vue:37` 以 `readonly` + `version-code` 使用，`:46` 直接 import。这决定了本次不能删除该组件。

### 1.3 逐组件清单

#### 1.3.1 `index.vue`

| 区域 | 行号 | 职责 |
|---|---|---|
| 左栏 `CategoryTree` | `index.vue:5-11` | 传 `scope`，接收 `select`、`add-top-level`、`scope-change` |
| 右栏 `CategoryDetail` | `index.vue:14-21` | 始终渲染；无选中时显示空态；接收目录操作事件 |
| 右栏 `TagTable` | `index.vue:23-36` | 仅 `selectedCategory && isLeafNode` 时渲染；传标签、分页、`can-manage=true` |
| `CategoryDialog` | `index.vue:40-48` | 受控 visible/mode/parent/category |
| `TagDialog` | `index.vue:50-58` | 受控 visible/mode/category/tag |

关键状态与派生：

| 名称 | 行号 | 说明 |
|---|---|---|
| `selectedCategory` | `84-85` | 当前选中目录，是右栏和弹窗的全局上下文 |
| `currentTags` / `tagPage` | `86-88` | 当前目录标签与分页，默认 10 条/页 |
| `currentScope` | `89` | 默认 `ACTIVE`，可切 `CURRENT_CHANGE` |
| `isLeafNode` | `102-105` | `!selectedCategory.hasChildren` |
| `canAddChild` | `107-110` | `currentTags.length === 0`；非叶子未加载标签时恒为 true |
| `refreshTree` | `113-117` | 清空选中并让树整体重建 |
| `refreshNode` | `120-122` | 仅转调 `treeRef.refreshNode(parentCode)` |
| `handleSelect` | `124-141` | 设置选中、重置分页；仅叶子加载标签 |
| `handleScopeChange` | `144-149` | 切 scope 并清空右栏 |
| `loadTags` | `152-171` | 调 `/tags/page`，`categoryCode` 取选中节点，`status` 取**目录状态** |
| 标签分页 | `173-182` | 翻页/改每页条数后重新加载 |
| 目录弹窗 | `184-213` | 新增一级/子目录、编辑；提交后按父编码刷新 |
| 目录状态 | `215-231` | 1↔2 切换，确认后刷新父节点 |
| 删除目录 | `233-248` | 确认、删除、清空选中、刷新父节点 |
| 标签弹窗/删除 | `250-285` | 新增/编辑/删除标签；删除后重载当前页 |
| 生命周期 | `287-293` | `onMounted` 空实现；`onActivated` 每次回到页面都 `refreshTree()`，清空选中 |

#### 1.3.2 `CategoryTree.vue`

文件：`src/views/label/catalog/components/CategoryTree.vue`。

**Props**（`:77-83`）：

| Prop | 类型 | 作用 |
|---|---|---|
| `scope` | `TagTreeScope?` | `ACTIVE` / `CURRENT_CHANGE` / `VERSION` |
| `readonly` | `boolean?` | 隐藏 header 操作、节点点击不 emit select；版本弹窗使用 |
| `versionCode` | `string?` | 传入后强制 `VERSION` scope，用于历史版本树 |

**Emits**（`:85-89`）：

| 事件 | 参数 | 父组件处理 |
|---|---|---|
| `select` | `CatalogCategory` | `index.vue:8` → `handleSelect` |
| `add-top-level` | 无 | `index.vue:9` → `openAddDialog('', null)` |
| `scope-change` | `TagTreeScope` | `index.vue:10` → `handleScopeChange` |

**实际父组件传参**（`index.vue:5-11`）：`:scope="currentScope"`；`readonly`、`versionCode` 均未传（即 `undefined`）。

**职责与实现要点**：

- 左侧卡片：标题、版本徽标、草稿/启用开关、新增一级目录（`:3-26`）。
- 搜索框（`:28-34`），但过滤只作用于**已加载节点**（`:169-177`），不会带着 keyword 重新请求；`getCategoryChildren` 的 `keyword` 永远是空串（`src/api/label/catalog.ts:34`）。
- `el-tree` 懒加载（`:37-59`）：`lazy`、`:load="loadNode"`、`node-key="categoryCode"`、`:expand-on-click-node="false"`、`:highlight-current="true"`、`:indent="20"`。
- `isLeaf` 直接取 `!data.hasChildren`（`:99-103`），所以叶子节点没有展开箭头。
- 根节点加载走 `getCategoryTreeWithVersion`（`:147`），顺便拿版本号与一级目录数（`:148-150`）；子节点走 `getCategoryChildren`（`:160`）。
- 根节点加载后**自动选中第一个一级目录**（`:152-158`），并 emit `select`；这会把右栏初始内容绑定到第一棵树节点。
- scope 切换时 `treeKey++` 整树重建并清空选中（`:121-126`）；`refresh` / `refreshNode` 也都是 `treeKey++` + 清空选中（`:182-196`）。`refreshNode` 的 `_parentCategoryCode` 参数未被使用，注释明确写“懒加载模式下 updateKeyChildren 不生效，改为强制整树重渲染”（`:189-196`）。
- 下线判断是 `status !== 1`（`:199-201`）；节点图标与左侧状态点（`:203-220`）。
- `defineExpose` 暴露 `refresh`、`refreshNode`、`filterNode`、`treeRef`（`:222-227`）。

#### 1.3.3 `CategoryDetail.vue`

文件：`src/views/label/catalog/components/CategoryDetail.vue`。

**Props**（`:99-104`）：`category: CatalogCategory | null`、`canAddChild?: boolean`（默认 false）。

**Emits**（`:106-111`）：`add-child`、`edit`、`toggle-status`、`delete`，均无参数。

**实际父组件传参**（`index.vue:14-21`）：`:category="selectedCategory"`、`:can-add-child="canAddChild"`。

**职责**：

- 目录详情卡片；无选中时显示“选择一个目录查看详情”空态（`:83-88`）。
- 标题行 + 状态 chip（`:5-18`）。
- 四个图标按钮（`:19-38`）：新增子目录（`:20-22`，受 `canAddChild` 禁用）、编辑（`:23-25`）、下线/启用（`:26-34`）、删除（`:35-37`）。
- 字段网格（`:41-80`）：目录名称、目录编码、层级、排序号、路径、状态、是否有子目录、描述。全部直接读 `category`，**没有详情接口**；字段缺失会直接显示 `undefined`（例如 `:51-57`）。
- `hasChildrenText` 只把 `hasChildren` 映射成“有/无”（`:113-116`）。

#### 1.3.4 `TagTable.vue`

文件：`src/views/label/catalog/components/TagTable.vue`。

**Props**（`:112-125`）：`tags: CatalogTag[]`、`loading?`、`canManage?`、`currentPage?`、`pageSize?`、`total?`。

**Emits**（`:127-133`）：`add`、`edit(tag)`、`delete(tag)`、`page-change(page)`、`size-change(size)`。

**实际父组件传参**（`index.vue:23-36`）：`:tags="currentTags"`、`:loading="tagLoading"`、`:can-manage="true"`、`:current-page="tagPage.current"`、`:page-size="tagPage.size"`、`:total="tagPage.total"`。

**职责**：

- 卡片头：标题、当前页条数、新增标签按钮（`:5-17`）；`canManage=false` 时显示“仅叶子目录可管理标签”（`:14-16`），但父组件目前恒传 true。
- `el-table` 五列（`:19-90`）：
  - 标签名称（`:26-30`）；
  - 值类型 badge（`:31-37`），颜色映射 `ENUM: warning`、`NUMBER: primary`（`:137-144`）；
  - 标签值（`:38-72`）：ENUM 只显示前 3 个，超过 3 个用 tooltip 展示全部（`:41-59`）；NUMBER 显示 `min~max` 与单位（`:61-68`）；其他显示“未配置”（`:69`）；
  - 状态点（`:73-77`）：`status === 1` 绿色，否则红色；
  - 操作列（`:78-89`）：编辑/删除图标按钮。
- 分页（`:92-101`）：`total > 0` 时显示，页大小 `[10,20,50,100]`。
- **没有 tagCode、原名、值数量列**；ENUM 的 tooltip 才展示全部值。

#### 1.3.5 `TagDialog.vue`

文件：`src/views/label/catalog/components/TagDialog.vue`。

**Props**（`:80-90`）：`visible`、`mode: 'create' | 'edit'`、`categoryCode`、`categoryName`、`tag?: CatalogTag | null`。

**Emits**（`:92-95`）：`submit(TagSaveReq)`、`close`。

**实际父组件传参**（`index.vue:50-58`）：`:category-code="selectedCategory?.categoryCode ?? ''"`、`:category-name="selectedCategory?.categoryName ?? ''"`、`:tag="editingTag"`。**所属目录完全依赖全局选中节点**。

**职责**：

- 所属目录只读（`:15-17`）、标签名称（`:18-20`）、新增时标签编码（`:21-23`）、值类型（`:24-29`）、NUMBER 的数值范围/单位（`:30-41`）、ENUM 的动态枚举值列表（`:42-54`）、编辑时状态开关（`:55-62`）。
- 打开时按 `mode` 回填或重置（`:125-153`）；编辑时故意把 `form.tagCode = ''`（`:132`），提交时再取 `props.tag.tagCode`（`:192-196`），即标签编码不可编辑。
- 提交时把 ENUM 数组或 NUMBER `{min,max}` 组装为 `valueConfig`（`:173-181`），`saveMode` 按 mode 设置（`:190`）。

#### 1.3.6 `CategoryDialog.vue`

文件：`src/views/label/catalog/components/CategoryDialog.vue`。

**Props**（`:53-63`）：`visible`、`mode`、`parentCode?`、`parentName?`、`category?: CatalogCategory | null`。

**Emits**（`:65-68`）：`submit(CategorySaveReq, done)`、`close`。

**实际父组件传参**（`index.vue:40-48`）：`:parent-code="categoryDialogParentCode"`、`:parent-name="categoryDialogParentName"`、`:category="editingCategory"`。

**职责**：

- 新增时显示上级目录只读名（`:15-17`），编辑时隐藏；新增时才显示目录编码（`:21-23`）；排序号（`:24-26`）与描述（`:27-36`）。
- 打开时按 mode 回填（`:91-103`）。
- 提交 payload（`:117-125`）：`parentCategoryCode` 新增取 `props.parentCode`、编辑取原 `category.parentCategoryCode`；`categoryCode` 新增取表单、编辑取原值；`saveMode` 按 mode。
- `done` 回调由父组件在请求结束后调用（`index.vue:198-213`），用于恢复弹窗提交态。

### 1.4 父组件传参总表

| 子组件 | 传入 props（`index.vue` 行号） | 监听事件（`index.vue` 行号） |
|---|---|---|
| `CategoryTree` | `scope=currentScope`（`:7`） | `select`（`:8`）、`add-top-level`（`:9`）、`scope-change`（`:10`） |
| `CategoryDetail` | `category=selectedCategory`、`can-add-child=canAddChild`（`:15-16`） | `add-child`（`:17`）、`edit`（`:18`）、`toggle-status`（`:19`）、`delete`（`:20`） |
| `TagTable` | `tags=currentTags`、`loading=tagLoading`、`can-manage=true`、`current-page`、`page-size`、`total`（`:24-30`） | `add`（`:31`）、`edit`（`:32`）、`delete`（`:33`）、`page-change`（`:34`）、`size-change`（`:35`） |
| `CategoryDialog` | `visible`、`mode`、`parent-code`、`parent-name`、`category`（`:41-45`） | `submit`（`:46`）、`close`（`:47`） |
| `TagDialog` | `visible`、`mode`、`category-code`、`category-name`、`tag`（`:51-55`） | `submit`（`:56`）、`close`（`:57`） |

---

## 2. 现有数据流与接口

### 2.1 树形分级展示是怎么做到的

**结论：`/mining/tag-tree/nodes` 逐级懒加载 + `/mining/tag-tree/tags/page` 叶子分页；`/mining/tag-tree/published` 全量树没有参与目录管理。**

#### 首屏

1. `CategoryTree` 的 `el-tree` 以 `lazy` 模式挂载，触发根节点 `loadNode`（`CategoryTree.vue:37-50`、`:141-158`）。
2. 根节点调用 `getCategoryTreeWithVersion('', currentScope, undefined)`（`CategoryTree.vue:147`），对应 `POST /mining/tag-tree/nodes`（`src/api/label/catalog.ts:53-78`）。
3. 请求参数固定为 `pageNo: 1`、`pageSize: 200`、`scope`、`parentCategoryCode: ''`、`keyword: ''`、`tagTreeVersionCode: ''`（`api/label/catalog.ts:60-67`）。
4. 响应写入 `tagTreeVersionCode`、`rootCount`，`categories` 交给 `el-tree`（`CategoryTree.vue:148-150`）。
5. 非只读模式下自动选中第一个一级目录并 emit `select`（`CategoryTree.vue:152-158`）。
6. `index.handleSelect` 收到节点后，只有 `!node.hasChildren` 才调用 `loadTags()`（`index.vue:124-141`）。

#### 展开某一级

- 点击展开箭头，`loadNode` 以 `node.data.categoryCode` 为 `parentCategoryCode` 调 `getCategoryChildren`（`CategoryTree.vue:160`；`api/label/catalog.ts:22-39`）。
- 仍是 `POST /mining/tag-tree/nodes`，仍是 `pageSize: 200`，只是父编码变化。
- `isLeaf` 由 `hasChildren` 决定（`CategoryTree.vue:99-103`），叶子不会继续请求。
- `el-tree` 自身缓存已加载子节点；但 `treeKey++`（scope 切换、刷新、`refreshNode`）会整树销毁重建，缓存与展开状态一起丢失（`CategoryTree.vue:121-126`、`:182-196`）。

#### 选中叶子后的标签

- 只有叶子目录会调 `getTagPage`（`index.vue:135-140`），对应 `POST /mining/tag-tree/tags/page`（`api/label/catalog.ts:116-132`）。
- 参数：`pageNo`、`pageSize`（默认 10）、`scope`、`categoryCode=选中目录`、`keyword: ''`、`valueType: ''`、`status=选中目录.status`、`tagTreeVersionCode: ''`（`index.vue:156-162`；`api/label/catalog.ts:117-126`）。
- 返回 `{ total, list }`，写入 `currentTags` / `tagPage.total`（`index.vue:163-164`）。
- 翻页、改每页条数后重新请求（`index.vue:173-182`）；标签新增/编辑/删除后也重载当前页（`index.vue:262-285`）。

#### scope 切换

- `CategoryTree` header 的开关只有两个值：`CURRENT_CHANGE`（草稿）与 `ACTIVE`（`:14-21`）。
- 开关 `v-model` 是 computed，set 时 emit `scope-change`（`:112-118`）；父组件更新 `currentScope` 并清空右栏（`index.vue:144-149`）。
- `CategoryTree` 监听 `currentScope`，`treeKey++` 并清空选中（`:121-126`），重新走根节点请求。
- `VERSION` 只由 `versionCode` 触发（`:106-109`），目录管理页不传该 prop，因此不会进入版本模式；版本弹窗通过 `VersionTreeDialog` 传入（`VersionTreeDialog.vue:37`）。

### 2.2 接口清单与请求时机

| 接口 | API 函数与行号 | 触发时机 | 关键参数 | 返回 |
|---|---|---|---|---|
| `POST /mining/tag-tree/nodes`（根） | `getCategoryTreeWithVersion`（`api/label/catalog.ts:53-78`） | 首次挂载、scope 切换、整树刷新、版本切换 | `pageNo=1`、`pageSize=200`、`scope`、`parentCategoryCode=''`、`keyword=''`、`tagTreeVersionCode=''` | `TagTreeResponse`（含版本、`editable`、`total`、`categories`） |
| `POST /mining/tag-tree/nodes`（子级） | `getCategoryChildren`（`api/label/catalog.ts:22-39`） | 首次展开某个父节点 | 同上，`parentCategoryCode=父 categoryCode` | `CatalogCategory[]`（只取 `categories`） |
| `POST /mining/tag-tree/tags/page` | `getTagPage`（`api/label/catalog.ts:116-132`） | 选中叶子、翻页、改页大小、标签增删改后 | `pageNo`、`pageSize`、`scope`、`categoryCode`、`keyword=''`、`valueType=''`、`status=目录 status`、`tagTreeVersionCode=''` | `{ total, list: CatalogTag[] }` |
| `GET /mining/tag-tree/published` | `getPublishedTagTree`（`api/label/catalog.ts:42-45`） | **目录管理页不调用**；采集标签、数据挖掘使用 | 无 | `PublishedTagTreeResponse` |
| `POST /mining/tag-category/save` | `saveCategory`（`api/label/catalog.ts:86-92`） | 目录新增/编辑提交 | `CategorySaveReq`（含 `saveMode`） | `categoryCode: string` |
| `POST /mining/tag-category/delete` | `deleteCategory`（`api/label/catalog.ts:95-101`） | 删除目录确认后 | query `categoryCode` | `boolean` |
| `POST /mining/tag-category/change-status` | `updateCategoryStatus`（`api/label/catalog.ts:104-110`） | 下线/启用确认后 | body `{ categoryCode, status }`（1=启用，2=下线） | `boolean` |
| `POST /mining/tag-definition/save` | `saveTag`（`api/label/catalog.ts:135-144`） | 标签新增/编辑提交 | `TagSaveReq`，`valueConfig` 被 `JSON.stringify` | `tagCode: string` |
| `POST /mining/tag-definition/delete` | `deleteTag`（`api/label/catalog.ts:146-151`） | 删除标签确认后 | query `tagCode` | `boolean` |

> 注意：`getTagPage` 的 `status` 默认值是 `0`（`api/label/catalog.ts:124`），但目录页总是显式传目录状态（`index.vue:161`）。这会带来第 6 节讨论的状态过滤问题。

### 2.3 返回结构（按 `d.ts` 摘字段）

#### `PublishedTagTreeResponse`（`src/types/label/catalog.d.ts:18-23`）

| 字段 | 类型 | 说明 |
|---|---|---|
| `versionCode` | `string` | 发布树版本 |
| `totalCategories` | `number` | 目录总数 |
| `totalTags` | `number` | 标签总数 |
| `tree` | `CatalogCategory[]` | 完整嵌套树；目录节点通过 `children` 与 `tags` 携带下级与直属标签 |

#### `CatalogCategory`（`catalog.d.ts:4-16`）

| 字段 | 类型 | 说明 |
|---|---|---|
| `parentCategoryCode` | `string` | 父目录，根为 `''` |
| `categoryCode` | `string` | 目录业务主键 |
| `categoryName` | `string` | 目录名 |
| `level` | `number` | 层级 |
| `sortOrder` | `number` | 排序 |
| `status` | `number` | 状态（1=启用，2=下线） |
| `description` | `string` | 描述 |
| `categoryPath` | `string` | 路径 |
| `hasChildren?` | `boolean` | 懒加载判断叶子 |
| `children?` | `CatalogCategory[]` | 子目录 |
| `tags?` | `CatalogTag[]` | 直属标签 |

**没有 `id` 字段**。这本身不是阻塞项：目录保存/删除/改状态全部以 `categoryCode` 为键（`api/label/catalog.ts:86-110`）。

#### `CatalogTag`（`catalog.d.ts:62-74`）

| 字段 | 类型 | 说明 |
|---|---|---|
| `id?` | `number` | 可选；当前页面未用于操作 |
| `tagCode?` | `string` | 标签编码，编辑/删除都以它为键 |
| `tagName?` | `string` | 标签名 |
| `categoryCode?` | `string` | 所属目录 |
| `valueType?` | `ValueType` | 当前类型只声明 `ENUM \| NUMBER`（`:42`） |
| `valueUnit?` | `string` | NUMBER 单位 |
| `status?` | `number` | 状态 |
| `description?` | `string` | 描述 |
| `tagPath?` | `string` | 标签路径 |
| `valueConfig?` | `TagValueConfig` | ENUM 数组或 NUMBER `{min,max}`（`:45`） |
| 索引签名 | `[property: string]: any` | 允许后端额外字段，但类型层没有 `sortOrder`、原名等显式字段 |

#### `TagTreeResponse`（`catalog.d.ts:26-32`）

`tagTreeVersionCode`、`tagTreeVersionStatus`、`editable`、`total`、`categories`。其中 `editable` 是现成的可编辑信号，但 `CategoryTree` 根加载只用了版本号和 `categories.length`（`CategoryTree.vue:147-150`），**没有消费 `editable`**。

#### `TagPageResult`（`catalog.d.ts:89-92`）

`{ total: number; list: CatalogTag[] }`；请求参数 `TagPageParams`（`:77-86`）没有排序字段，只有 `pageNo/pageSize/scope/categoryCode/keyword/valueType/status/tagTreeVersionCode`。

### 2.4 `published` 的实际使用位置

`getPublishedTagTree` 在目录管理页没有调用。实际消费方：

- `src/api/label/collect-tag.ts:55`：`getCollectTagTree` 直接转发；
- `src/api/data/mining/tag.ts:13-23`：数据挖掘的 `getMiningPublishedTagTree`；
- `src/views/data/tagger/composables/useTagCatalog.ts:101-112`：模块级 Promise 缓存，一次拉取后建标签索引；
- `useTagCatalog.ts:63-96`：把嵌套 `tree` 展平成 `entries`（标签名、目录路径、值类型、枚举域、数值范围）；
- `src/views/data/tagger/composables/useTagFilterTree.ts:64-106`：把发布树转成“目录 → 标签 → 标签值”的筛选树。

这条链路说明：**发布树已经是完整嵌套结构，前端已有展平经验**；它适合只读检索，不适合需要草稿/下线管理的目录管理写操作。

### 2.5 现状数据流的关键问题（改造动因）

1. **没有“整页数据”概念**：标签只存在当前选中叶子的一页里，切目录、翻页、刷新都会丢上下文；无法直接渲染全页分组。
2. **刷新是整树重建**：`refreshNode` 忽略父编码，`treeKey++` 清空展开/选中（`CategoryTree.vue:191-196`）；每次目录增删改、状态切换后右栏都会回到空态（`index.vue:207`、`:225`、`:242`）。
3. **标签状态过滤可能挡住下线标签**：请求把目录 `status` 当标签 `status` 传（`index.vue:161`），而表格又有启用/下线状态点（`TagTable.vue:73-77`）。启用目录下是否会返回下线标签，取决于后端对 `status=1` 的解释，前端代码无法确认。
4. **标签分页固定 10 条**：默认 `size: 10`（`index.vue:88`），全量平铺必须逐页拉完或改大页大小。
5. **搜索只搜已加载节点**：不请求后端 keyword（`CategoryTree.vue:169-177`；`api/label/catalog.ts:34`）。
6. **每级 200 条硬上限**：`pageSize: 200` 且未读取 `TagTreeResponse.total`（`api/label/catalog.ts:31`、`:62`；`CategoryTree.vue:147-150`），超过 200 个子节点会被截断。
7. **`valueConfig` 类型不一致**：保存时 `JSON.stringify`（`api/label/catalog.ts:140-141`），`TagTable` 只判数组/对象（`TagTable.vue:41`、`:61`），而其他模块明确兼容 JSON 字符串（`useTagCatalog.ts:39-53`；`src/components/TagFilter/tag-filter.ts:286-300`）。全量渲染必须先归一化。
8. **没有值数量与 tagCode 展示**：现有表没有 `tagCode`、原名、值数量列（`TagTable.vue:26-72`），目标行需要新增信息。
9. **没有权限点**：目录管理相关文件里没有 `v-hasPermi`；当前只能靠菜单是否可见控制入口。

---

## 3. 目标形态描述

> 未收到参考图源文件，以下按需求文字“完全展开的分组列表、一级分组、标签一行、值 chip 平铺”还原；具体像素以项目语义变量和实现时视觉走查为准。

### 3.1 页面结构

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ 目录管理                                      [搜索目录/标签/值] [草稿|启用] [新增一级目录] │
│ 共 69 个目录 · 155 个标签 · 765 个值（示例，按真实数据刷新）                    │
├──────────────────────────────────────────────────────────────────────────────┤
│ ▾ 自车状态 / 车辆角色        4 标签        [＋子目录] [＋标签] [详情] [⋯]        │
│                                                                              │
│   车辆角色        tag_ego_role        原名：Ego Role        [ENUM]    4 个值  │
│     [编队头车] [编队后车] [单车模式] [其他]                                    │
│                                                                              │
│   车辆用途        tag_ego_usage       原名：—               [ENUM]    1 个值  │
│     [乘用车]                                                                  │
│                                                                              │
│ ▾ 交通参与者 / 目标物类型     5 标签        [＋子目录] [＋标签] [详情] [⋯]        │
│   目标物类型      tag_participant_type 原名：—              [ENUM]    5 个值  │
│     [动物] [两轮骑行] [三轮骑行] [行人] [静态物体]                              │
│                                                                              │
│ ▸ 环境条件 / 自然条件         0 标签        [＋子目录] [＋标签] [详情] [⋯]        │
│     （该目录暂无标签）                                                         │
└──────────────────────────────────────────────────────────────────────────────┘
```

### 3.2 分组头规格

- 可折叠小标题；默认全部展开，点击标题行/箭头只做折叠，不打开详情。
- 左侧：展开箭头 + 文件夹图标 + 目录名；目录名后可带路径（父级面包屑），用于扁平化后仍能辨认层级。
- 计数：`N 标签`（直属标签数）；可附 `M 子目录`。
- 状态：启用/下线 chip；下线目录整组降透明度或加状态点，但内容仍可见。
- 右侧操作：`＋子目录`、`＋标签`、`详情`、`⋯`（编辑/下线/删除）。按钮在桌面 hover/focus 时显示，键盘和触屏常显；不要只靠 hover 才能操作。
- 分组之间用分隔线/间距区分，不给每个分组再套一张卡片，避免卡片套卡片。

### 3.3 标签行规格

一行内从左到右：

1. **标签名**：主文本，14px/22px，600 或 500。
2. **`tag_code`**：等宽字体、13px、secondary；可复制。
3. **原名**：`原名：xxx`，13px、secondary；无数据时显示 `—`，不得用 `tagName` 冒充。
4. **值类型徽标**：沿用现有色义，`ENUM` 用 warning、`NUMBER` 用 primary（`TagTable.vue:137-144`）；未知类型用 info/中性。
5. **右侧值数量**：右对齐，`N 个值`；NUMBER 显示 `1 个范围`（或 `—`，取决于“值数量”口径确认）；该数字是行内最右的稳定锚点。
6. **行内操作**：不再单独提供 `详情` 图标；hover/focus 时在数量右侧只出现 `编辑`、`删除` 图标，键盘 focus 时同样可见（不能只靠 hover）。点击标签行任意位置（标签名、`tag_code`、类型徽标、值 chip 区）打开 `TagDetailDialog` 标签详情弹窗；行内编辑/删除图标需 `event.stopPropagation()`，行本身加 `tabindex=0`、`role=button`，Enter 打开。
7. **值 chip 区**：标签行下方整行铺开，自动换行；每个 chip 一个值；NUMBER 用 `min ~ max 单位` 的范围 chip；ENUM 全部值 chip；无值显示“未配置”占位。
8. **长值**：chip 内单行省略，`title` 提供全文；不要把 124 个值塞进 tooltip 才算“可见”。

### 3.4 与现状的差异

| 维度 | 现状 | 目标 |
|---|---|---|
| 层级 | 左树逐级展开，右栏只看一个节点 | 单页纵向平铺，分组全部同级 |
| 分组展开 | `el-tree` 内部状态，刷新即丢 | 受控 `collapsedGroupKeys`，默认全展开，刷新保留 |
| 标签数据 | 只加载选中叶子的一页（10 条） | 每个分组加载全部标签，页面持有全量模型 |
| 值展示 | 表格里前 3 个 + tooltip | 标签行下所有值 chip 直接可见 |
| 标签元信息 | 名称、值类型、状态 | 名称 + `tag_code` + 原名 + 值类型 + 值数量 |
| 操作上下文 | 依赖 `selectedCategory` | 依赖被点击的分组/标签行显式 payload |
| 详情 | 右栏固定 `CategoryDetail` | 分组头“详情”抽屉；标签行点击打开 `TagDetailDialog` 弹窗 |
| 搜索 | 只过滤已加载树节点 | 全量组装后按目录/标签/编码/值过滤 |

---

## 4. 改造方案

### 4.1 总体思路

1. **数据先全量、再渲染**：页面进入时按 scope 组装一个 `FlatCatalogModel`（分组 → 标签 → 值），而不是渲染时逐级请求。
2. **分组单元 = 目录节点**：每个目录一个分组，按 DFS 顺序平铺；这样“新增子目录/编辑/下线/删除”在任意层级都有入口，不会因为只展示叶子而丢掉中间目录的操作。
3. **状态反转**：不再维护“展开节点集合”，改为维护“折叠分组集合”；默认空集合 = 全部展开。
4. **组件只负责展示与发事件**：请求、组装、刷新策略留在页面/composable；`CategoryGroupList` 不直接调 API。
5. **写操作后局部刷新**：目录/标签变更只重载受影响分组，不再 `treeKey++` 整树重建。

### 4.2 建议组件拆分

| 组件（建议路径） | 职责 | 关键 props | 关键 emits |
|---|---|---|---|
| `components/CategoryGroupList.vue` | 分组列表容器；遍历 groups，渲染 header + 标签行 + 空态/骨架 | `groups`、`collapsedKeys`、`loading`、`keyword`、`canManage` | `toggle-group`、`add-top-level`、`add-child`、`add-tag`、`edit-category`、`toggle-status`、`delete-category`、`view-category`、`view-tag`、`edit-tag`、`delete-tag`、`refresh` |
| `components/CategoryGroupHeader.vue` | 分组头：箭头、目录名/路径、标签数/子目录数、状态、右侧操作 | `group`、`collapsed`、`canAddChild`、`canAddTag`、`canManage` | `toggle`、`add-child`、`add-tag`、`view`、`edit`、`toggle-status`、`delete` |
| `components/TagRow.vue` | 单个标签行：名称、`tag_code`、原名、值类型、值数量、行内编辑/删除、chip 插槽；点击整行打开 `TagDetailDialog` | `tag`、`canManage` | `open-detail`、`edit`、`delete` |
| `components/ValueChip.vue` | 单个值 chip：ENUM 值 / NUMBER 范围 / 未知占位 | `value` | 无（可选 `click`） |
| `components/CategoryDetailDrawer.vue`（可选） | 包一层 `AppDialog`/抽屉，复用 `CategoryDetail` 字段区 | `visible`、`category`、`canAddChild` | `close`、`add-child`、`edit`、`toggle-status`、`delete` |
| `components/TagDetailDialog.vue`（可选） | 标签只读详情弹窗 + 编辑/删除入口 | `visible`、`tag`、`category` | `close`、`edit`、`delete` |

**不新建**：`CategoryTree` 不为新布局改造；两个 Dialog 不重写。

**标签详情弹窗**：点击标签行打开 `TagDetailDialog`（无需单独详情图标），展示标签名称、`tag_code`（等宽）、原名（无则 `—`）、值类型徽标、所属目录（目录名 + 路径）、状态、值数量、值单位（仅 NUMBER）、描述、完整值列表；底部左侧「删除」（危险色），右侧「编辑」「关闭」。

#### 4.2.1 `CategoryGroupList.vue`

- 输入是已经组装好的 `CategoryGroup[]`，不关心接口。
- 负责分组间距、分隔线、骨架屏、空态、搜索无结果态。
- 把每个分组的操作事件原样上抛，避免在列表层做业务判断。
- 可选：用 `IntersectionObserver` 对进入视口的分组才渲染 chip 区；分组头与计数始终渲染。

#### 4.2.2 `CategoryGroupHeader.vue`

- 分组头是唯一的目录操作入口，避免按钮散落在页面右上角。
- 主操作 `＋子目录`、`＋标签` 直接显示；`编辑/下线/删除/详情` 收进 `⋯` 下拉，减少 5 个图标的视觉噪音。
- `canAddChild`、`canAddTag` 由页面按分组数据计算后传入，不在 header 里重新推导。
- 点击标题行 emit `toggle`；点击操作按钮 `@click.stop`，避免误折叠。

#### 4.2.3 `TagRow.vue`

- 行本身是一个 grid：`标签名 | tag_code | 原名 | 类型徽标 | 值数量 | 操作`；窄屏自动换行，值数量保持右对齐。
- 行点击 emit `view`；操作按钮 `@click.stop`；不要用整行点击直接触发编辑。
- chip 区作为 `TagRow` 的默认插槽或子区域，由父级 `v-for ValueChip` 渲染，保证 `TagRow` 不依赖具体值类型。
- 长 `tag_code` 单行省略 + `title`；`原名` 无值时显示 `—`。

#### 4.2.4 `ValueChip.vue`

- `kind: 'enum' | 'range' | 'empty' | 'unknown'`。
- ENUM：文本值；NUMBER：`min ~ max`（缺省用 `-∞/+∞`，与 `TagTable.vue:61-68` 保持一致）+ 单位；未知类型：`未配置`。
- 只使用 `--app-*` 语义变量，不写死颜色/字号（遵循 `portal-ui` / `gi-theme` 约定）。
- 可加 `max-width` 与省略，但必须有 `title` 全文。

### 4.3 扁平数据模型

建议新增视图模型（可放在 `src/views/label/catalog/types.ts` 或现有 `catalog.d.ts` 的扩展区；本次不创建）：

```ts
export type CatalogValueKind = 'enum' | 'range' | 'empty' | 'unknown'

export interface CatalogValueChip {
  key: string                 // `${tagCode}:${index}` 或 range key
  kind: CatalogValueKind
  label: string               // 展示文本
  raw?: string | number       // 原始值，便于复制/调试
  unit?: string
}

export interface CatalogTagRow {
  tagCode: string
  tagName: string
  originalName?: string       // 待后端确认；缺失时 UI 显示 —
  valueType: string           // 不限定 ENUM/NUMBER，兼容 STRING/BOOL/JSON
  valueUnit?: string
  status?: number
  values: CatalogValueChip[]
  valueCount: number          // ENUM 值数；NUMBER 为 1 个范围；未知为 0
  source: CatalogTag          // 保留原始对象，便于 TagDialog 回填
}

export interface CategoryGroup {
  categoryCode: string
  categoryName: string
  pathLabel: string           // 父级路径，如“自车状态 / 车辆角色”
  level: number
  sortOrder: number
  status: number
  hasChildren: boolean
  childCount: number
  tags: CatalogTagRow[]
  tagCount: number            // 直属标签数
  valueCount: number          // 直属标签值总数
}

export interface FlatCatalogModel {
  versionCode: string
  groups: CategoryGroup[]
  totalCategories: number
  totalTags: number
  totalValues: number
}
```

组装规则：

1. 从根 `categories` 开始 DFS；每个目录生成一个 group，`pathLabel` 由父链名称拼成。
2. 目录顺序：优先 `sortOrder` 升序，其次保持接口返回顺序；子目录按 DFS 插在父目录之后。这样父目录 group 与子目录 group 相邻，扁平后仍可读。
3. 标签顺序：优先标签 `sortOrder`（若后端返回），否则保持 `/tags/page` 的返回顺序；不要在前端按名称重排，避免与后台排序不一致。
4. `tagCount` 只统计**直属标签**，不递归；`childCount` 单独展示。若产品要“含子目录的标签总数”，另加 `descendantTagCount`，不要混用。
5. `valueCount` 由 `valueConfig` 归一化后计算：ENUM 数组长度；NUMBER 有 `min`/`max` 任一为 1；无配置为 0；未知类型为 0。
6. `tagCode` 缺失的标签仍渲染，但禁用编辑/删除，显示 `—`；不要静默丢弃（现有 `deleteTag` 是静默 return，`index.vue:274-275`）。

### 4.4 分组规则与层级处理（需产品确认）

目标文字是“一级分组”，但现状目录最多 3 级（`CatalogCategory.level`，`catalog.d.ts:8`；原型量级为 11 个一级 / 26 个二级 / 32 个三级）。有两种可落地解释：

| 方案 | 分组单元 | 优点 | 缺点 |
|---|---|---|---|
| **A（推荐）** | **每个目录节点一个分组**，视觉上全部同级平铺，分组头显示父路径 | 任意层级都能加子目录/编辑/删除；不会丢失中间目录；与“车辆角色 4 标签”这种叶子目录计数一致 | 分组数较多（原型 69 个），父目录即使 0 标签也会出现；需要路径标签帮助辨认 |
| B | 仅叶子目录一个分组，父目录只作为路径文字 | 页面更短，只有有标签的组 | 中间目录的“加子目录/编辑/删除”失去入口，只能再加页面级“选择父目录”弹窗；与现有功能矩阵冲突 |

**建议采用 A**：因为本页是“管理”页，不是只读浏览页，必须保留任意目录的操作入口。实现时：
- 父目录 group 若无直属标签，显示“暂无直属标签”，并在 header 计数里标 `3 子目录`；
- 子目录 group 紧跟父目录 group，`pathLabel` 显示 `父 / 子`；
- 如果产品坚持 B，则必须在页面工具栏增加“新增子目录（选择父目录）”，并在矩阵中明确中间目录的编辑/删除入口迁移。

### 4.5 `CategoryTree` 是否保留或废弃

**保留组件，移出目录管理页。**

- 保留原因：`VersionTreeDialog.vue:37` 以 `readonly` + `version-code` 使用，`:46` 直接 import；它的只读模式、版本 scope、懒加载逻辑仍然有效。
- 目录管理页不再 import `CategoryTree`，不再使用 `treeRef.refresh/refreshNode`；新页面用 `CategoryGroupList`。
- 可给 `CategoryTree` 增加文档注释“目录管理已不使用；供版本树/只读树使用”，但本次不改代码。
- 不删除的原因还包括：版本弹窗的 `VERSION` scope 依赖 `currentScope` 的 versionCode 分支（`CategoryTree.vue:106-109`），新扁平组件不应重复实现版本树。

### 4.6 `CategoryDetail` / `TagTable` 的复用或重写判断

| 组件 | 判断 | 理由与做法 |
|---|---|---|
| `CategoryDetail` | **复用字段展示，改造容器** | 字段网格（`CategoryDetail.vue:41-80`）没有接口依赖，可直接放进抽屉；四个操作按钮已有 emits（`:106-111`），与新分组头操作可复用同一套 payload。建议新增 `embedded`/`drawer` 变体去掉外层卡片装饰，不改字段语义。 |
| `TagTable` | **重写，不复用** | 它是 `el-table` + 分页 + 固定列（`:19-101`），无法表达“标签行 + 下方 chip + 行内 hover”；也缺少 `tagCode`、原名、值数量。新布局用 `TagRow` + `ValueChip`。`TagTable` 当前没有其他消费方，可在迁移完成后删除；迁移期间保留文件用于回滚。 |
| `TagDialog` | **原样复用** | Props 已包含 `categoryCode`/`categoryName`/`tag`（`:80-90`），只需把 `categoryCode` 从“全局选中目录”改为“被点击标签所在分组”的 code；表单/校验/`saveMode` 不需要改。 |
| `CategoryDialog` | **原样复用** | Props 已包含 `parentCode`/`parentName`/`category`（`:53-63`），新增子目录传分组 code/name，编辑传分组对象；payload 逻辑（`:117-125`）已满足。 |
| `CategoryTree` | **保留但不用于本页** | 见 4.5。 |

### 4.7 状态模型：从“展开节点集合”到“折叠分组集合”

| 现状 | 新模型 |
|---|---|
| `selectedCategory`（`index.vue:85`）驱动右栏/弹窗 | 删除全局选中；改用 `activeGroupCode`（仅用于滚动/高亮，可选）和显式 `editingCategory` / `editingTag` / `tagDialogCategory` |
| `currentTags` + `tagPage`（`index.vue:86-88`） | 删除；每个 `CategoryGroup.tags` 持有全量标签；不再有页面级标签分页 |
| `treeRef`（`index.vue:84`） | 删除；无树实例 |
| `el-tree` 内部展开状态 + `treeKey++` 重置（`CategoryTree.vue:121-126`、`:182-196`） | `collapsedGroupKeys: Set<string>`；默认空 = 全部展开；`toggleGroup(code)` 增删；刷新/重新进入页面保留 |
| `isLeafNode`（`index.vue:102-105`） | 每组 `hasChildren` / `childCount`；`canAddTag = !group.hasChildren`，`canAddChild = group.tags.length === 0`（沿用现有约束，待确认） |
| `canAddChild`（`index.vue:107-110`） | 按分组计算，不再依赖“当前已加载标签是否为空” |
| `onActivated` 清空选中（`index.vue:291-293`） | 激活时刷新数据但保留折叠集合与滚动位置；若数据未变更可跳过刷新 |

伪代码（仅表达状态流，不是实现）：

```text
state:
  groups: CategoryGroup[]
  collapsedGroupKeys: Set<string>   // 默认空，全部展开
  scope: 'ACTIVE' | 'CURRENT_CHANGE'
  keyword: string
  loading / error

derived:
  visibleGroups = filter(groups, keyword)
  isCollapsed(code) = collapsedGroupKeys.has(code)

actions:
  toggleGroup(code): add/remove collapsedGroupKeys
  loadAll(scope): fetch tree + all tags -> groups
  reloadGroup(code): fetch tags for one category -> replace group
  create/edit/delete category -> reloadGroup(parent) or loadAll
  create/edit/delete tag -> reloadGroup(groupCode)
```

### 4.8 交互入口建议

- **页面工具栏**：搜索、scope 切换、`新增一级目录`、刷新、总数摘要。`新增一级目录` 是页面级入口，不依赖任何分组。
- **分组头右侧**：`＋子目录`、`＋标签`、`详情`、`⋯`（编辑/下线/删除）。这些操作都只依赖当前 `group`，不依赖全局选中。
- **标签行 hover/focus**：`编辑`、`删除`；点击整行打开 `TagDetailDialog` 详情弹窗。右键菜单可作为桌面端加速入口，但不是唯一入口。
- **Dialog 复用**：`CategoryDialog`、`TagDialog` 保持在页面级挂载；打开时把 `group.categoryCode` / `group.categoryName` / `tag` 作为显式 payload 传入，关闭即清空。
- **详情**：目录详情抽屉复用 `CategoryDetail` 字段区；标签详情弹窗 `TagDetailDialog` 展示 `tagName/tagCode/原名/值类型/值列表/状态/描述`，编辑/删除按钮复用同一套事件。

---

## 5. 功能保留矩阵

> “依赖当前选中节点”一列指改造后是否还需要全局 `selectedCategory`。目标是把所有操作改为依赖显式 `group` / `tag` payload。

| 功能 | 新布局入口位置 | 触发/复用 | 是否依赖当前选中节点 | 备注与约束 |
|---|---|---|---|---|
| 新增一级目录 | 页面工具栏右侧 `新增一级目录` | `CategoryDialog` create，`parentCode=''`、`parentName=''` | 否 | 与现有 `@add-top-level`（`CategoryTree.vue:22-24`；`index.vue:9`）等价 |
| 添加子目录 | 分组头 `＋子目录` | `CategoryDialog` create，`parentCode=group.categoryCode`、`parentName=group.categoryName` | 否 | 沿用“有标签不能加子目录”约束（`docs/features/label-management/catalog/design.md:197`；现实现 `index.vue:107-110`）；若目录同时有子目录和标签，需先确认数据不变量 |
| 编辑目录 | 分组头 `⋯` → 编辑 | `CategoryDialog` edit，`category=group.category` | 否 | 回填名称/排序/描述（`CategoryDialog.vue:91-103`）；编码不可改 |
| 下线目录 | 分组头 `⋯` → 下线/启用 | `updateCategoryStatus(group.categoryCode, next)` | 否 | 1=启用、2=下线（`api/label/catalog.ts:104-110`）；确认框复用 `message.confirm` |
| 删除目录 | 分组头 `⋯` → 删除 | `deleteCategory(group.categoryCode)` | 否 | 二次确认（`index.vue:233-248`）；后端若有子节点/标签应拒绝，前端不要只靠禁用 |
| 点击目录查看详情 | 分组头 `详情` 图标 → 抽屉 | `CategoryDetail` 字段区复用；`visible + category` | 否 | 分组头点击只负责折叠，避免与详情冲突 |
| 点击标签查看详情 | 标签行点击 → `TagDetailDialog` 弹窗（无需单独详情图标） | `TagDetailDialog` 只读详情 + 编辑/删除入口 | 否 | 行内编辑/删除按钮 `@click.stop`，避免点击操作时同时打开详情；行 `role=button`，Enter 可打开 |
| 目录下新增标签 | 分组头 `＋标签` | `TagDialog` create，`categoryCode=group.categoryCode`、`categoryName=group.categoryName` | 否 | 仅叶子目录可加（`TagTable.vue:11-16` 的既有约束）；父目录无直属标签时可显示禁用/提示 |
| 标签修改 | 标签行 hover/focus `编辑` | `TagDialog` edit，`tag=row.source`、`categoryCode=group.categoryCode` | 否 | **关键**：不能再用 `selectedCategory` 的 code，否则从 B 组编辑会写到 A 组（现状 `index.vue:53` 的风险） |
| 标签删除 | 标签行 hover/focus `删除` | `deleteTag(tag.tagCode)` | 否 | 现实现 `tagCode` 为空会静默 return（`index.vue:274-275`）；新行应禁用并提示 |
| 搜索目录/标签/值 | 页面工具栏搜索框 | 前端过滤 `visibleGroups`；可选后端 keyword | 否 | 现状只过滤已加载节点（`CategoryTree.vue:169-177`）；新模型可搜目录名、标签名、`tagCode`、原名、值文本 |
| scope 切换（草稿/启用） | 页面工具栏开关 | `loadAll(scope)`，保留折叠集合 | 否 | 现状切 scope 清空右栏（`index.vue:144-149`）；新页面应保留滚动/折叠但重置数据 |
| 刷新 | 工具栏刷新按钮 | `loadAll(scope)` | 否 | 可只刷新当前 scope；不要清空折叠集合 |

**矩阵结论**：所有功能都不需要“当前选中节点”这一全局状态；只需要 `group` 和 `tag` 两个显式对象。这样可以从根本上避免“弹窗打开时切换分组导致写错目录”的竞态。

---

## 6. 落地风险与前置确认

### 6.1 风险清单

| # | 风险 | 证据 | 影响 | 建议缓解 |
|---|---|---|---|---|
| R1 | `published` 语义是“上线可用”，可能不含草稿/下线节点 | `api/label/catalog.ts:41`；scope 定义 `catalog.d.ts:2`；页面草稿开关 `CategoryTree.vue:14-21` | 若用它做管理页数据源，草稿/下线目录和标签会消失，无法编辑/启用 | 管理页用 `/nodes` 递归；`published` 只做只读校验/预览 |
| R2 | `published` 是否返回 `status`、`sortOrder`、原名未验证 | `CatalogCategory` 有 `status/sortOrder` 声明（`catalog.d.ts:9-10`），但无 `id`，也无原名；`PublishedTagTreeResponse` 只声明四个字段（`:18-23`） | 缺 `status` 会把所有节点显示成“已下线”（`CategoryTree.vue:199-201`；`CategoryDetail.vue:10-17`；`TagTable.vue:73-77`）；缺 `sortOrder` 排序不稳定 | 抓真实响应；归一化时对“发布树”默认 `status=1` 仅在确认后使用；排序必须后端或显式字段 |
| R3 | `/tags/page` 没有排序参数，`CatalogTag` 未声明 `sortOrder` | `TagPageParams`（`catalog.d.ts:77-86`）；`getTagPage` 请求体（`api/label/catalog.ts:117-126`） | 标签行顺序不稳定，无法按目录排序号展示 | 确认后端默认排序；若返回 `sortOrder` 则前端按它排；否则保留接口顺序并记录 |
| R4 | 页面没有按钮权限点 | 目录管理文件无 `v-hasPermi`；权限来自后端菜单 `permission` 汇总（`src/store/modules/permission.ts:121-137`；`src/directives/permission/hasPermi.ts:26-30`） | 所有登录用户都能看到增删改按钮，只能靠菜单隐藏 | 与后端确认权限码；用 `v-hasPermi` 包住分组头/行内操作；`TagTreeResponse.editable`（`catalog.d.ts:29`）可作为全局只读兜底，但不能替代按钮权限 |
| R5 | 目标“一级分组”与现状 3 级目录的映射未定 | `level`（`catalog.d.ts:8`）；原型量级 11/26/32 级目录（`docs/features/tag/origin-input/页面-Tagger管理-集成原型.html:199`） | 只展示叶子会丢失中间目录操作；展示所有目录则分组数变多 | 采用 4.4 方案 A；若产品坚持 B，必须补“选择父目录”入口 |
| R6 | “原名”字段不存在 | `CatalogTag` 只有 `tagName/tagCode`（`catalog.d.ts:62-74`）；全仓库无 `originalName/originName` 字段 | 无法按参考图同时展示“标签名”和“原名” | 确认原名定义/后端字段；未确认前显示 `—`，不要用 `tagName` 冒充 |
| R7 | `valueConfig` 可能是 JSON 字符串 | 保存时 `JSON.stringify`（`api/label/catalog.ts:140-141`）；`TagTable` 只判数组/对象（`TagTable.vue:41`、`:61`）；其他模块兼容字符串（`useTagCatalog.ts:39-53`；`tag-filter.ts:286-300`） | 全量 chip 渲染为空/“未配置” | 统一 `normalizeValueConfig`：数组、对象、JSON 字符串三种输入都归一 |
| R8 | 标签状态过滤语义不明 | 目录页把目录 `status` 传给标签查询（`index.vue:161`）；`getTagPage` 默认 `status=0`（`api/label/catalog.ts:124`） | 启用目录下可能只返回启用标签，下线标签永远不显示；或反过来 | 确认 `status` 枚举：0=全部/1=启用/2=下线；管理页建议显式传 `0` 或按 scope 查询，不要复用目录状态 |
| R9 | 每级 200 条上限、标签每页 10 条 | `pageSize: 200`（`api/label/catalog.ts:31`、`:62`）；`tagPage.size=10`（`index.vue:88`） | 超过 200 个子目录被截断；全量标签只拿到第一页 | 递归分页直到 `total`；标签按 `pageSize=200` 循环拉全；确认后端最大页大小 |
| R10 | 刷新整树、清空选中 | `CategoryTree.vue:191-196`；`index.vue:207`、`:225`、`:242` | 每次增删改后页面跳空，用户失去上下文 | 新模型局部刷新分组；保留折叠集合和滚动位置 |
| R11 | 未知值类型 | 类型只声明 `ENUM \| NUMBER`（`catalog.d.ts:42`）；弹窗只提供两项（`TagDialog.vue:24-29`）；原型有 STRING（`页面-Tagger管理-集成原型.html` 的 `DATA.defs`） | 未知类型无 badge、无 chip，显示“未配置” | 值类型 badge 用 fallback；chip 区显示“该类型暂不支持值平铺”；后端确认枚举 |
| R12 | 目录/标签删除的级联约束 | 删除目录前端无子节点/标签预检（`CategoryDetail.vue:35-37`；`index.vue:233-248`）；设计文档写“有子节点时禁止删除”（`design.md:199`） | 用户点了删除才被后端拒绝，体验差；或误删有标签目录 | 确认后端级联规则；前端在 `⋯` 菜单中根据 `childCount/tagCount` 禁用并 tooltip 说明 |
| R13 | 路由/菜单未在前端固化 | `remaining.ts:467-480` 全部注释；动态解析 `routerHelper.ts:166-173` | 本地无法直接访问 `/label/catalog`；改造后可能因菜单 component 不匹配而不可达 | 与后端菜单确认 `component=label/catalog/index`；不要改路由文件 |
| R14 | 原有设计文档已过期 | `docs/features/label-management/catalog/design.md:27-28` 写“不接真实后端/Mock”，`:143-144` 写 Mock API，`:217` 写 Mock 层；与当前 `api/label/catalog.ts` 真实接口不符 | 后续实现若照旧文档会走错 | 以本提案和当前代码为准；实现后同步更新旧 design/README |

### 6.2 前置确认清单

| ID | 待确认问题 | 为什么必须确认 | 建议默认 |
|---|---|---|---|
| D1 | 分组单元是“每个目录”还是“仅叶子目录”？中间目录的操作入口放哪？ | 决定组件结构、分组数和功能矩阵 | 每个目录一个分组（4.4 方案 A） |
| D2 | 管理页数据源用 `/nodes` 递归还是 `/published`？是否允许新增后端聚合接口？ | `published` 可能不含草稿/下线，直接影响管理能力 | `/nodes` 递归 + 每目录全量标签；后续可换聚合接口 |
| D3 | `published` 实际响应是否含目录/标签 `id`、`status`、`sortOrder`、原名？给一份真实 sample | 决定是否能把 published 作为展示/排序来源，避免“全下线”误判 | 以真实 sample 为准；管理页不依赖 published 的 status |
| D4 | 标签排序规则是什么？`/tags/page` 是否返回 `sortOrder`？ | 决定行顺序与是否需要后端加排序参数 | 后端默认顺序；有 `sortOrder` 则前端按它排 |
| D5 | 按钮权限码是什么？`tagTreeVersionStatus` / `editable` 如何使用？ | 当前页面零权限点，不能靠菜单可见性代替按钮权限 | 与菜单权限一起配置；未配置前用 `editable` 兜底只读 |
| D6 | “原名”指什么字段？是否由后端新增？ | 目标行有“原名”，当前模型没有 | 未确认前显示 `—`，不伪造 |
| D7 | 值类型枚举是否只有 ENUM/NUMBER？STRING/BOOL/JSON 如何展示？ | 原型已出现 STRING；当前类型/弹窗只支持两种 | 先兼容未知类型 fallback；后端确认完整枚举 |
| D8 | `/tags/page` 的 `status` 语义（0=全部？1=启用？2=下线？） | 现在把目录状态当标签状态传，可能漏数据 | 管理页传 `0` 或按 scope 明确查询 |
| D9 | 实际数据量：目录数、标签数、值数、单标签最大值数？是否接受全展开？ | 决定是否需要虚拟滚动/懒渲染阈值 | 先量真实数据；原型量级 69 目录/155 标签/765 值可先不虚拟化 |
| D10 | 菜单 path/component 与本地 dev 路由是否要恢复？ | 当前静态路由被注释，页面可达性依赖后端菜单 | 不改路由；联调时由后端菜单配置 |

### 6.3 数据量与虚拟滚动结论

参考量级（`docs/features/tag/origin-input/页面-Tagger管理-集成原型.html:199`，v1.0.24 原型，不是当前后端实时数据）：

- 11 个一级 / 26 个二级 / 32 个三级目录，共 69 个目录；
- 155 个标签；
- 按该文件 `DATA.defs` 统计，ENUM 值共 765 个；单标签最大 124 个值；值类型分布约为 103 个 NUMBER、51 个 ENUM、1 个 STRING。

对全量平铺的影响：

- 69 个分组头 + 155 行标签 + 765 个 chip，约 1000 个内容块，普通 DOM 渲染可接受；**第一阶段不必上虚拟滚动**。
- 单标签 124 个值会让一行非常高；不要用 tooltip 替代展示，但应允许 chip 区自然换行，并对超长值做省略 + `title`。
- 建议先采用**分组级懒渲染**：分组头/标签行/计数始终渲染，chip 区在分组进入视口附近时再渲染（`IntersectionObserver`）或使用 `content-visibility: auto`；这样保留“全部展开”的信息结构，又避免一次性铺 765 个 chip。
- 若真实数据超过约 300 个标签或 3000 个值，再评估**按分组虚拟滚动**（可变高度，按 group 虚拟化，不按 tag 行），不要轻易改成“分页加载分组”，否则破坏全页平铺。
- 搜索是纯前端过滤时，必须基于全量模型；如果数据量继续增长，改用 `/nodes` 的 `keyword` 与 `/tags/page` 的 `keyword` 做服务端筛选。

### 6.4 权限结论

- 当前目录管理页没有任何 `v-hasPermi`；`CategoryDetail` 的四个按钮、`TagTable` 的编辑/删除都只受 `canManage`/`canAddChild` 这类业务布尔控制（`TagTable.vue:11-16`；`CategoryDetail.vue:19-38`）。
- 权限来源是后端菜单的 `permission` 字段，登录后汇总到 `userStore.permissions`（`src/store/modules/permission.ts:121-137`；`src/store/modules/user.ts:18`、`:100`），指令判断在 `src/directives/permission/hasPermi.ts:26-30`。
- `TagTreeResponse.editable` 已经由 `/nodes` 返回（`catalog.d.ts:29`），但页面没有用；可以在权限码未配置前作为“整页只读”开关，但不能细粒度控制“新增/编辑/删除”。
- 建议的权限粒度与**提案码**（必须与后端菜单实际配置对齐，不能直接当契约）：
  - 目录：`label:catalog:category:create`、`label:catalog:category:update`、`label:catalog:category:status`、`label:catalog:category:delete`；
  - 标签：`label:catalog:tag:create`、`label:catalog:tag:update`、`label:catalog:tag:delete`；
  - 查看详情可默认所有有页面权限的人可见。
- 前端实现时用 `v-hasPermi` 包住入口，数组里放 D5 确认后的权限码；没有权限的按钮不渲染，而不是禁用后仍可见。权限码未确认前，不要在前端硬编码猜测值。

---

## 7. 分步实施计划（只写计划，不写代码）

> 总原则：先确认契约与数据量，再动组件；接口层和数据组装先可独立验证，最后迁移交互。每步都可单独回滚。

| 阶段 | 工作内容 | 产出 | 退出条件 |
|---|---|---|---|
| **P0 契约确认（0.5d）** | 确认 D1-D10；抓取 `/nodes`、`/tags/page`、`/published` 真实响应；统计目录/标签/值数量与最大单标签值数；确认权限码、状态枚举、原名 | 确认记录 + 真实 sample + 数据量表 | D1/D2/D3/D5/D6/D8 有明确结论；未确认项记录为假设 |
| **P1 接口层（1d）** | 保留现有 `getCategoryChildren` / `getTagPage`；新增“按 scope 取全量目录树”和“按目录取全量标签”的组合函数；标签按 `pageSize=200` 循环到 `total`；统一 `normalizeValueConfig`（数组/对象/JSON 字符串）；并发限制（建议 4-6）与单组失败隔离 | `src/api/label/catalog.ts` 新增组合函数（或 `composables/useCatalogData.ts`）；类型扩展 | 任意 scope 能拿到完整 `CategoryGroup[]`；单组失败不阻塞其他组；不改变现有接口行为 |
| **P2 数据组装（1d）** | DFS 展平目录；每组计算 `pathLabel/tagCount/valueCount/childCount`；标签排序；构建搜索索引；折叠集合的纯函数（toggle/isCollapsed/filter） | `buildCatalogGroups`、`normalizeTagRow`、`filterGroups` 等纯函数 | 用真实 sample 能稳定生成 69 组/155 行；排序与计数符合预期；纯函数可单测（如项目要求） |
| **P3 组件（1.5d）** | 新建 `CategoryGroupList`、`CategoryGroupHeader`、`TagRow`、`ValueChip`；实现骨架/空态/错误态/长值/未知类型；`CategoryDetail` 抽屉化；标签详情弹窗 `TagDetailDialog` | 4 个新组件 + 2 个可选弹窗/抽屉 | 静态页面可用 mock/真实数据渲染；键盘可操作；1024/1280/1512/1920 宽度不溢出 |
| **P4 交互迁移（1d）** | `index.vue` 移除 `CategoryTree`/`TagTable`/`selectedCategory` 依赖；接工具栏、分组头、行内操作；两个 Dialog 改为显式 payload；写操作后局部刷新；scope 切换/搜索/折叠持久化；权限指令 | 新 `index.vue` 编排 + 事件链 | 功能矩阵全部可走通；编辑 B 组标签不会写到 A 组；刷新不再跳空 |
| **P5 回归与收口（0.5-1d）** | 按 7.1 回归；对比旧页面功能；保留 `CategoryTree`/`TagTable` 文件直到验收；更新旧 design/README（本次不做） | 回归记录 + 截图/接口记录 | 所有回归点通过；无阻断性风险；再决定是否删除 `TagTable` |

### 7.1 回归点

**数据与 scope**

- [ ] `ACTIVE`：只显示当前启用树/标签，分组计数与接口一致。
- [ ] `CURRENT_CHANGE`：草稿/变更节点可见，切换后不残留上一个 scope 的标签。
- [ ] 根目录、二级、三级目录都能作为分组出现；路径标签正确。
- [ ] 超过 200 个子目录/标签时不再截断（分页循环生效）。

**目录操作**

- [ ] 新增一级目录：出现在正确位置，空分组有“暂无直属标签”。
- [ ] 添加子目录：父编码正确；有标签的目录按约束禁用/提示。
- [ ] 编辑目录：回填名称/排序/描述；编码不可改；保存后只刷新该组。
- [ ] 下线/启用：状态 chip 即时更新；标签查询行为符合确认后的语义。
- [ ] 删除目录：二次确认；有子节点/标签时按后端规则拒绝；成功后组消失、焦点合理。
- [ ] 目录详情抽屉：字段与旧 `CategoryDetail` 一致，无 `undefined` 展示。

**标签操作**

- [ ] 新增标签：`categoryCode` 来自当前分组，不是全局选中；值类型联动正确。
- [ ] 编辑标签：`tagName/valueType/valueConfig/valueUnit/status` 正确回填；`tagCode` 不被清空；保存后行/计数/值 chip 更新。
- [ ] 删除标签：确认后行消失、分组计数减少；`tagCode` 为空时禁用而不是静默失败。
- [ ] 标签详情弹窗 `TagDetailDialog`：名称、编码、原名、类型、值列表、状态、描述完整。
- [ ] ENUM 全量值 chip；NUMBER 范围 chip + 单位；未知类型 fallback；`valueConfig` 为 JSON 字符串时也能渲染。
- [ ] 单标签 124 个值、超长值、空值不破版。

**搜索/折叠/生命周期**

- [ ] 搜索目录名、标签名、`tagCode`、原名、值文本；无结果空态；清空恢复。
- [ ] 默认全部展开；折叠/展开只影响目标组；刷新/切 scope/`onActivated` 后折叠集合保留。
- [ ] 页面滚动位置在局部刷新后不跳顶（至少不因整树重建跳空）。
- [ ] 键盘 Tab/Enter 可操作分组头和行内按钮；hover 不是唯一入口。

**共享影响**

- [ ] `VersionTreeDialog` 仍能用 `CategoryTree` 查看历史版本树（`VersionTreeDialog.vue:37`）。
- [ ] `published` 消费方（`collect-tag`、tagger、TagFilter）不受 API/类型改动影响。
- [ ] 暗色主题、弹窗内滚动、提交中禁止关闭（`AppDialog` 既有行为）不回归。
- [ ] 1024 / 1280 / 1512 / 1920 宽度；≤960 单列；无横向滚动。
- [ ] 路由从后端菜单进入、页签切走再返回、刷新页面均正常。

### 7.2 本次不做 / 回滚策略

- 本次只输出方案，不创建组件、不改 `index.vue`、不改 API/类型/路由。
- 实施时先保留 `CategoryTree.vue`、`TagTable.vue` 和旧 `index.vue` 逻辑，直到新页面验收；`CategoryTree` 永久保留给版本弹窗。
- 若 P0 发现 `published` 字段不足或权限码无法配置，先不做“全量 published 化”，退回“`/nodes` 递归 + 全量 tags”的保守方案；该方案不依赖后端新接口。
- 若全量平铺性能不达标，优先加分组级懒渲染/`content-visibility`，不要先改成分页分组；分页会破坏“整页纵向平铺”的目标。

---

## 附录：关键文件索引

| 文件 | 作用 |
|---|---|
| `src/views/label/catalog/index.vue` | 页面编排、状态、API 调用、弹窗 |
| `src/views/label/catalog/components/CategoryTree.vue` | 左树、懒加载、scope、搜索；版本弹窗复用 |
| `src/views/label/catalog/components/CategoryDetail.vue` | 目录详情字段 + 目录操作按钮 |
| `src/views/label/catalog/components/TagTable.vue` | 叶子标签表格 + 分页 + 值 tooltip |
| `src/views/label/catalog/components/TagDialog.vue` | 标签新增/编辑表单 |
| `src/views/label/catalog/components/CategoryDialog.vue` | 目录新增/编辑表单 |
| `src/api/label/catalog.ts` | 目录树、标签分页、目录/标签写接口 |
| `src/types/label/catalog.d.ts` | 目录/标签/发布树/请求响应类型 |
| `src/utils/routerHelper.ts` | 后端菜单到视图组件的动态解析 |
| `src/views/label/version/components/VersionTreeDialog.vue` | `CategoryTree` 的第二消费方 |
| `docs/features/tag/origin-input/页面-Tagger管理-集成原型.html` | 数据量级参考（11/26/32 目录、155 标签、765 值） |
| `docs/features/label-management/catalog/design.md` | 旧设计文档；Mock/两栏描述已过期，需在实现后更新 |
