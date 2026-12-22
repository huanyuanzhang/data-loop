# 组件库 — 实现细节

## DiyEditor 可视化编辑器

基于拖拽的移动端页面编辑器，内置 18+ 移动端组件：
- 导航类：NavigationBar, TitleBar, TabBar, SearchBar, MenuGrid
- 展示类：Carousel, ImageBar, VideoPlayer, NoticeBar, UserCard
- 功能类：Divider, FloatingActionButton, MagicCube, HotZone
- 商业类：UserCoupon, UserOrder, UserWallet, MenuList, Popover

## FormCreate 动态表单构建器

基于 `@form-create/designer` + `@form-create/element-ui`，提供拖拽式表单设计能力：
- 预览/设计双模式
- 自定义组件注册
- 表单 JSON Schema 输出

## CRUD 组件使用模式

典型使用方式（在系统管理页面中）：
```typescript
// 在 setup 中使用
const { tableObject, searchParams } = useCrudSchemas(schema)
// 模板中直接使用组件
// <Search /> <Table /> <Dialog /> <Form />
```

## DictTag 字典标签
从 dictStore 获取字典数据，根据值渲染对应状态的标签。
```
DictTag(dictType: 'system_user_sex', value: '1') → 显示"男"标签
```
## 多选 Select 增强

`src/components/Select/index.vue` 包装 `ElSelect`，对外契约与原组件一致：

- 属性/事件：`v-bind="$attrs"` 全量透传，`modelValue` 与 `onUpdate:modelValue` 直接落到内部实例；组件自身只声明 `multiple` 与 `selectAll`。
- 插槽：`default` 原样透传；页面自带 `#header` 时不再注入工具条；`prefix / empty / loading / tag / footer` 逐一转发。
- 实例：`defineExpose` 透出 Proxy，页面 `ref` 取到的仍是内部 el-select 实例（`toggleMenu`、`popperRef`、`scrollbarRef` 继续可用）。
- 选项来源：读取内部实例的 `optionsArray`（排除 allow-create 生成的项）；批量操作保留不在当前列表中的已选值，与 Trigger 页面原有逻辑一致。
- 复选框：非 scoped 样式挂在 popper 的 `app-select-checkbox` 上；选中态复用 Element Plus 的 `.is-selected`，勾选标记复用其 `::after`，只改颜色与水平位置。
- 逃生口：多选但不需要工具条时传 `:select-all="false"`，复选框仍在。

已用浏览器验证：多选 2/8 → 全选 8/8 → 反选 0/8 → 清空 0/8；单选下拉不出现复选框与工具条；控制台无告警。
未覆盖：远程搜索（`remote-method`）、`allow-create` 新建项、`el-tree-select`。
