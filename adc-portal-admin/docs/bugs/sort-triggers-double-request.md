---
status: completed
owner: bailihua
source_paths:
  - src/views/data/slice/index.vue
  - src/layout/components/AppView.vue
  - src/hooks/web/useUrlQuery.ts
related_feature:
  - docs/features/data-slice/README.md
last_updated: 2026-06-25
---

# 排序/筛选点击一次触发两次请求

## 问题现象

在切片数据页面点击表头排序，每次点击会向后端发送 **两次** 完全相同的 API 请求。

## 复现步骤

1. 打开切片数据页面 `http://localhost:5173/data/slice?pageSize=10`
2. 点击任意排序列头（如"文件名"）
3. 观察 Network 面板，`/data/slice/page` 接口被调用了两次

## 根因

两个问题叠加导致：

### 1. `getList()` 内部调用了 `syncToUrl()`

`getList()` 是数据获取函数，但内部调用了 `syncToUrl()` 将查询参数同步到 URL。`syncToUrl()` 调用 `router.replace({ query })` 修改了路由 query。

### 2. `AppView.vue` 使用 `:key="route.fullPath"`

`AppView.vue` 第 49 行：

```html
<component :is="Component" :key="route.fullPath" />
```

`fullPath` 包含 query 参数。当 `syncToUrl()` 修改 query 后，`fullPath` 变化，Vue 销毁旧组件并创建新组件。新组件的 `onMounted` 再次调用 `getList()`，形成第二次请求。

### 完整链路

```
点击排序 → handleSortChange → scheduleGetList → nextTick → getList()
  → syncToUrl() → router.replace({ query })
  → route.fullPath 变化 → 组件销毁重建
  → onMounted → scheduleGetList → getList() （第二次请求）
```

## 修复

### 1. `AppView.vue` — 修改 router-view 的 key

```diff
- <component :is="Component" :key="route.fullPath" />
+ <component :is="Component" :key="route.path" />
```

query 参数变化不应导致组件重建，Vue Router 已通过响应式 `route.query` 处理 query 变化。

### 2. `index.vue` — 将 `syncToUrl()` 移出 `getList()`

`getList()` 只负责获取数据，不再修改 URL。`syncToUrl()` 放到各 handler 中，在 `scheduleGetList()` 之前调用：

- `handleQuery` — 查询按钮
- `resetQuery` — 重置按钮
- `handleSortChange` — 表头排序
- `handlePagination` — 分页切换

## 验证

修复后，点击排序一次只发一次请求，且连续切换不同排序列均正常。

## 通用启示

CRUD 页面使用 URL 同步查询参数时：

1. `syncToUrl()` 应在事件 handler 中调用，**不要**放在 fetch 函数内部
2. `<router-view>` 的 `:key` 应使用 `route.path` 而非 `route.fullPath`，除非有明确理由需要 query 变化时重建组件