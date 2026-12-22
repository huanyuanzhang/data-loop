# Tagger 标签管理 · 实现说明

## 文件地图

| 文件 | 职责 |
| --- | --- |
| `src/api/data/tagger/index.ts` | Tagger / taggerTag 类型与请求函数；`tagCnt`、反查参数、批量绑定、`deleteByTag`、建档 `tags[]` |
| `src/views/data/tagger/composables/useTagCatalog.ts` | 拉取 `GET /tag-tree/published` 并建标签索引（名称 / 目录路径 / 值类型 / 枚举域 / 单位），模块级 Promise 去重；草稿展开为接口 `items` |
| `src/views/data/tagger/composables/useTagFilterTree.ts` | 把发布树转成筛选用的「目录 → 标签 → 标签值」单棵树，负责节点值编解码（`cat:` / `tag:` / `val:`）、搜索匹配、目录下 tagCode 收集 |
| `src/views/data/tagger/components/TaggerTagEditor.vue` | 动态标签字段编辑器：每行独立目录级联、ENUM 值平铺复选框组（全选 / 反选 / 清空）、备注，支持添加/移除行，带新增/跳过预览；新建弹窗与详情「绑定标签」共用 |
| `src/views/data/tagger/components/TaggerListView.vue` | 列表：反查筛选、标签个数列（悬浮明细懒加载 `taggerTag/list`）、新建弹窗（含激活开关与初始标签清单） |
| `src/views/data/tagger/components/TaggerDetailView.vue` | 详情：标签值粒度表、客户端分页、绑定/解绑 |
| `src/views/data/tagger/tagger.scss` | 标签名 + 目录双行单元格、标签值 badge、详情分页留白 |

## 关键实现口径

- **发布树索引**：`useTagCatalog.ts` 只请求一次，列表、详情、编辑弹窗共用。`valueConfig` 按 `valueType` 归一：ENUM 支持数组或 JSON 字符串，NUMBER 取 `{min,max}`；发布树里查不到的 `tagCode` 回退显示原始编码。
- **标签表分页**：接口 `taggerTag/list` 返回数组，详情按 10 条/页在前端切片；产品确认接受该口径（不走服务端分页）。`tagPage.pageSize` 可切 10/20/50，删除后页码自动回夹。
- **标签个数列**：直接显示接口 `tagCnt`（有效标签关联行数，值粒度），按产品要求保留列名「标签个数」。详情基本信息额外用明细行计算「N 个标签 / M 行」，避免两个口径混淆。
- **反查筛选（单棵筛选树）**：列表筛选是 `el-tree-select` 的一棵树，层级为「目录 → 标签 → 标签值」，目录、标签、标签值都能直接选，不必选到最细一级。节点值编码：目录 `cat:<categoryCode>`、标签 `tag:<tagCode>`、标签值 `val:<tagCode>|<tagValue>`；`tagNode` 是唯一查询参数，同时用于 URL 回填（路由只编码一次，`|` 之后的整段都是标签值）。
  - 选标签 → 单次 `tagger/page`（`tagCode`）；选标签值 → 单次 `tagger/page`（`tagCode + tagValue`），分页走后端。
  - 选目录 → 接口没有目录参数（`tagger/page` 只认 `tagCode` / `tagValue`），因此取该目录（含子目录）下全部 `tagCode` 逐个反查（`pageSize=1000`），按 `taggerCode` 去重、按 `id` 升序合并后在前端分页；总数取合并后的条数。
  - 目录下没有任何标签时直接返回空结果；URL 回填时先等发布树就绪再取 `tagCode`，否则会误判为空目录。
  - 树默认展开全部目录（标签值仍折叠，展开才渲染），`filterable` 支持按目录名、标签名、`tagCode`、标签值模糊匹配（匹配节点及其父链可见）。修改筛选不触发请求，点「查询」生效；「重置」清空全部条件。
- **标签个数悬浮明细**：列表「标签个数」列只在 `tagCnt > 0` 时渲染可悬浮的触发元素；悬浮按该行 `taggerCode` 懒加载接口② `taggerTag/list`，前端按 `tagCode` 分组合并 `tagValue`，并以卡片分组展示目录路径、标签名和值标签（名称/目录取自 `useTagCatalog` 的发布树索引）；分组表头可点击折叠，长标签值在卡片内省略、`title` 显示完整值；发布树里查不到的 `tagCode` 回退显示编码且不显示目录。结果按 `taggerCode` 缓存在组件内，`load()`（查询/重置/翻页/操作后刷新）时清空；加载失败提示可重新悬浮重试，明细为空提示「暂无标签关联」。
- **绑定/解绑**：绑定按 `{taggerCode, items[]}` 一次提交，后端返回 `{added, skipped}` 并原样提示；行内解绑用关联行 `id`，整标签解绑用 `taggerCode + tagCode`，返回删除行数。
- **新建弹窗**：按原型分节（基础信息 / 流水线与版本 / 适用来源 / 初始标签清单），标签在输入框上方；宿主流水线、初始版本、变更说明、登记后立即激活同一行；适用来源用日期时间范围（`datetimerange`），默认起 `00:00:00`、止 `23:59:59`，时间可再调整；详情页新增/编辑适用规则使用同一口径。「登记后立即激活」不随初始版本置灰，可直接切换；未填初始版本时该开关不生效（提交 `version: null`）。
- **标签值选择**：ENUM 标签值用平铺复选框组呈现（按产品要求从多选下拉改为直接可见），组上方提供「全选（已选/可选）/ 反选 / 清空」工具条，全选在部分选中时显示半选态，与全局增强 Select 的多选工具条同一口径；新建弹窗与详情「绑定标签」共用该编辑器。非 ENUM 标签提示 tag_value 存空串。
- **校验**：前端按发布树限制可选标签和 ENUM 值；服务端 `31013` / `31014` 仍为最终校验，请求层统一提示。

## 验证记录

- `node scripts/check-ui.mjs`：通过（本次改动的 tagger 文件无命中；仓库其余存量违规不在本次范围）。
- `node ./node_modules/vue-tsc/bin/vue-tsc.js --noEmit`：tagger 相关文件无类型错误（`scopeDefaultTime` 统一标注为 `[Date, Date]`，与 `DataSearchPage` 口径一致；仓库存量错误保持基线）。
- `eslint src/views/data/tagger src/api/data/tagger/index.ts`：通过。
- `vite build --mode env.local`：构建通过。
- 标签值复选框组：用临时调试页 + Playwright 在 dev server（`.env.test`）上加载真实 `tag-tree/published` 数据，验证「全选 / 部分选中半选态 / 反选 / 清空」与枚举值平铺渲染正常；新建弹窗与详情「绑定标签」共用 `TaggerTagEditor`。
- 标签个数悬浮明细：临时调试页 + Playwright 挂载真实 `TaggerListView`，用路由拦截模拟 `tagger/page` 与 `taggerTag/list`（`tag-tree/published` 仍走测试环境真实数据），验证悬浮触发一次请求、按标签名分组显示标签值与「N 行」、`tagCnt = 0` 不出现悬浮、二次悬浮命中缓存不重复请求、发布树缺失 `tagCode` 回退显示编码。
- 筛选树（`el-tree-select`）：dev server（`.env.test`）真实登录态回归 `/tag/manager/tagger`：一级目录 `cat:cate_road`（11 个标签）→ 7 条，二级目录 `cat:cate_road_basic_attr`（6 个标签）→ 6 条，两者差集与实际逐 `tagCode` 反查的并集一致；标签 `tag:tag_road_geometry` → 2 条；标签值 `val:tag_road_geometry|上坡` → 1 条；刷新后 URL 回填目录名并自动查询；搜索「车道」命中子目录与标签值且父链可见。
- `/data/tagger` 真实页面（列表反查、新建弹窗、详情绑定弹窗）需登录后按菜单入口回归，本机未执行。