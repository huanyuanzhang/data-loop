---
status: completed
owner: bailihua
source_paths:
  - src/api/data/slice/index.ts
  - src/views/data/slice/index.vue
  - src/views/data/slice/components/DetailDialog.vue
  - src/hooks/web/useUrlQuery.ts
  - src/locales/zh-CN.ts
  - src/locales/en.ts
related_tasks:
  - docs/90-tasks/datasouce/plan.md
  - docs/90-tasks/fix-slice-pingcode-id-label/plan.md
  - docs/90-tasks/support-slice-multi-download/plan.md
  - docs/90-tasks/support-slice-server-sorting/plan.md
  - docs/90-tasks/tighten-data-slice-action-buttons/plan.md
  - docs/90-tasks/pass-slice-download-url-to-visualization/plan.md
  - docs/90-tasks/pass-slice-pingcode-link-and-file-name-to-visualization/plan.md
last_updated: 2026-07-08
---

# 切片数据 (Data Slice)

数据资产模块下的切片数据查询页面，提供多条件筛选 + 分页列表 + 文件下载。

## Feature Overview

- 两级路由：数据资产 → 切片数据
- 路由由后端菜单树动态生成，无需手动注册
- 页面为只读列表，不提供 CRUD 操作

## Architecture

```
src/api/data/slice/index.ts          ← API 层：getSlicePage 分页查询
src/views/data/slice/index.vue       ← 页面层：Filter + Table + Pagination
src/views/data/slice/components/DetailDialog.vue  ← 详情弹窗
src/hooks/web/useUrlQuery.ts         ← 通用 hook：筛选参数 ⇄ URL query 双向同步
src/locales/zh-CN.ts                 ← 国际化（dataSlice 命名空间）
src/locales/en.ts                    ← 国际化（dataSlice 命名空间）
```

## Design Decisions

见 [design.md](./design.md)

## Implementation

见 [impl.md](./impl.md)

## API Contract

- **接口**: `GET /admin-api/data/slice/page`
- **来源**: Apifox 项目 8404841，接口 ID 474643623
- **请求**: SlicePageParam（12 个可选筛选字段 + pageNo/pageSize）
- **响应**: `CommonResult<PageResult<SliceDataRespVO>>`（33 个字段，含 `vizDataList` 可视化数据列表）
