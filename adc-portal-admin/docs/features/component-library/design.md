# 组件库 — 设计原理

## 解决的问题

后台管理系统中大量重复 CRUD 页面、表单、表格、弹窗等模式。通过提炼可复用组件，减少重复代码、保持交互一致性。

## 组件注册策略

1. 使用 `unplugin-vue-components` 自动按需导入 `src/components/**/index.ts` 中导出的组件
2. 组件目录包含 `index.ts`（导出 + 注册）和 `src/`（.vue/.ts 实现）
3. 部分复杂组件提供 Props 类型声明

## el-select 的本地接管

`build/vite/index.ts` 在 `Components.resolvers` 中把 `ElSelect` 解析到 `src/components/Select/index.vue`，
排在 `ElementPlusResolver` 之前。因此模板里所有 `<el-select>` 实际渲染的是本地增强版：

- 入参、事件、插槽、实例方法与原组件一致，业务页无需改动；
- 单选行为不变，多选时自动追加每项复选框与顶部「全选 / 反选 / 清空」工具条；
- `src/components/Form/src/componentMap.ts` 的 schema `Select` 同步指向该组件，保证 schema 表单与模板一致；
- 回滚方式：删除 `AppSelectResolver` 这一项即可恢复原生 el-select。

## CRUD 核心组件

- **Search** — 搜索表单区域，支持折叠/展开、清空、搜索事件
- **Table** — 基于 Element Plus el-table 封装，支持分页、排序、多选、列配置
- **Form** — 动态表单渲染器，支持校验、布局、联动
- **Dialog** — 弹窗表单组合，统一编辑/创建弹窗交互
- **ContentWrap** — 内容区块容器，保持页面间距一致性
- **Pagination** — 分页组件，与 Table 联动