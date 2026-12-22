---
name: portal-select
description: Implement or review Select dropdowns in the ADC portal main application. Multi-select automatically renders a checkbox per option plus a select-all / invert / clear toolbar; use this skill whenever a task touches dropdowns, filters, forms or batch selection.
---

# 下拉（el-select）实施

`src/components/Select/index.vue` 是 `ElSelect` 的本地增强版，由 `build/vite/index.ts` 的
`AppSelectResolver` 接管：模板里所有 `<el-select>` 自动解析到该组件，**页面不需要改写法，也不需要 import**。
`multiple` 时自动获得「每项前的复选框」和「下拉顶部的全选 / 反选 / 清空」；单选渲染与原生一致。

## 页面怎么写

- 保持原有 `<el-select>` 写法：`v-model`、`multiple`、`filterable`、`collapse-tags`、
  `allow-create`、`:popper-class`、`#empty` / `#tag` / `#prefix` 全部照常。
- 字典项仍用 `getStrDictOptions(DICT_TYPE.xxx)`；实体项照常 `v-for <el-option>`。
- 需要关掉工具条（但仍保留复选框）时传 `:select-all="false"`。
- `src/components/Form/src/componentMap.ts` 的 schema `Select` 指向同一组件，schema 表单同样生效。

## 不要做

- 不要在每个页面手写 `#header` 全选（该逻辑已内置；页面自带 `#header` 时组件会让位，不再注入工具条）。
- 不要为了多选改成 `el-tree-select`、平铺 `el-checkbox-group` 或 `el-transfer`；层级/搬运语义不属于下拉筛选。
- 不要在业务页覆盖 `.el-select-dropdown__item` 的左侧内边距、`::before` / `::after` 等复选框样式，
  需要调整就改组件内的 `.app-select-checkbox` / `.app-select-toolbar`。
- 不要去掉 `popper-class` 或改成自己拼 popper，否则复选框样式会失效。

## 行为约定

- 复选框是视觉标记（`pointer-events: none` + `aria-hidden` 语义），点击整行由 el-option 处理，不会双触发。
- 原生右侧对勾已隐藏，左侧复选框是唯一选中标记。
- 全选 / 反选只作用于当前选项里未禁用的项；`disabled` 项保持原状。
- 批量操作保留不在当前选项列表里的已选值（字典变更、筛选后数据变化时不丢已选）。
- 页面通过 `ref` 访问内部实例（`toggleMenu`、`popperRef`、`scrollbarRef`）仍然可用，由组件 Proxy 透出。

## 样式

- 颜色只用 `--app-*` 语义变量（`--app-color-primary`、`--app-color-border`、`--app-color-bg-container`、
  `--app-color-white`、`--app-color-fill-quaternary`）和语义间距/圆角 token；`pnpm check:ui` 会拦硬编码色值、
  字面量圆角与字号。
- 组件样式是非 scoped（下拉 teleport 到 body），有效作用域靠 `.app-select-checkbox` 与 `.app-select-toolbar` 前缀。

## 校验与验收

1. `pnpm check:ui`、`pnpm ts:check`（存量类型错误可忽略，但不能新增）。
2. 浏览器实测：多选下拉每项前有复选框；`全选（n/m）` 计数正确；全选后 n=m；反选后计数正确；
   清空为 0；点击整行能切换且下拉不关闭；单选下拉没有复选框和工具条；暗色主题下对比度正常。

## 已知边界

- 远程搜索（`remote` / `remote-method`）与 `allow-create`：新增项没有 option 实例，不参与全选计数。
- `el-tree-select` 不作为接管对象；树形选择继续用原生组件。
- 选项计数取自 Element Plus 内部的 `optionsArray`，当前版本锁 `2.13.7`，升级 Element Plus 时需回归本组件。
