# Tagger 标签管理

## 概述

Tagger 管理覆盖 Tagger 主档、版本历史、流水线绑定、适用来源，以及**标签值级**的标签关联。入口页面按路由 query 在列表和详情间切换，不新增独立菜单。

页面交互原型与接口契约的原始输入保留在 `docs/features/tag/origin-input/`。

## 页面与组件

| 视图 | 入口组件 | 实际渲染组件 |
| --- | --- | --- |
| Tagger 列表 | `src/views/data/tagger/index.vue` | `components/TaggerListView.vue` |
| Tagger 详情 | 同上（`?view=detail&id=`） | `components/TaggerDetailView.vue` |
| 标签清单编辑器 | 新建/绑定弹窗内 | `components/TaggerTagEditor.vue` |

列表使用 `DataTablePage`；详情使用 `ContentWrap` + 分区 `article.surface`；弹窗统一 `AppDialog`。

## 接口

服务 `adc-data-mining`，网关前缀 `/admin-api/mining`，统一 `CommonResult`。

| 接口 | 前端函数 | 用途 |
| --- | --- | --- |
| `GET /tagger/page` | `getTaggerPage` | 列表；新增 `tagCode` / `tagValue` 反查参数，`rows[].tagCnt` 为标签关联行数 |
| `GET /taggerTag/list?taggerCode=` | `getTaggerTagList` | 详情标签清单，返回数组（值粒度行） |
| `POST /taggerTag/save` | `saveTaggerTag` | 批量绑定 `{taggerCode, items[]}`，返回 `{added, skipped}` |
| `POST /taggerTag/delete?id=` | `deleteTaggerTag` | 解绑单个标签值 |
| `POST /taggerTag/deleteByTag?taggerCode=&tagCode=` | `deleteTaggerTagByTag` | 解绑整标签，返回删除行数 |
| `POST /tagger/create/full` | `createTagger` | 建档；`tags[]` 与绑定 item 结构一致 |

新增错误码：`31013` 标签编码不在发布树、`31014` ENUM 值不在枚举域。

## 关键交互

- 列表筛选是「目录 → 标签 → 标签值」一棵树（`el-tree-select`），目录、标签、标签值都能直接选；选目录时按该目录下全部标签反查合并，选标签/标签值走接口原有参数。条件只改本地状态，点「查询」才请求，重置清空全部条件。
- 列表「标签个数」悬浮显示标签值明细：按行 `taggerCode` 懒加载接口② `taggerTag/list`，按标签分组以卡片展示目录路径、标签名和值标签，分组表头可点击折叠；长标签值省略显示（悬浮看完整值）。结果在本次列表数据内缓存，列表刷新后重新取。
- 详情「标签关联」按值粒度展示：同一标签只在首行渲染标签名与完整目录路径，后续值行留空；ENUM 值不在发布树枚举域时显示「值不在值域」。
- 行内「解绑该值」按关联行 id 逻辑删除；「解绑整标签」按 `taggerCode + tagCode` 批量删除。
- 「绑定标签」「新建 Tagger → 初始标签清单」共用 `TaggerTagEditor`：动态增减标签字段，每行独立选择目录与标签、ENUM 值用平铺复选框组勾选（带「全选（已选/可选）/ 反选 / 清空」，部分选中显示半选）、填写备注，修改即生效，一次提交 `items[]`。

## 数据合并

标签名称、目录路径、值类型、枚举域和单位都来自 `GET /tag-tree/published`，由 `composables/useTagCatalog.ts` 建索引并缓存；`taggerTag` 行只提供 `tagCode` / `tagValue` / `tagValueType` / `remark`。遇到发布树里不存在的标签编码时降级显示原始 `tagCode`。