# Task Plan: datasouce

## Metadata

- task_name: `datasouce`
- status: `completed`
- owner: `bailihua`
- related_feature: `docs/features/data-slice/README.md`
- source_paths:
  - `src/api/data/slice/index.ts`
  - `src/views/data/slice/index.vue`
  - `src/locales/zh-CN.ts`
  - `src/locales/en.ts`
- created_at: `2026-06-17`
- updated_at: `2026-06-17`
  - completed_at: `2026-06-17`

## Goal

新增"数据资产-切片数据"页面：两级路由（数据资产 → 切片数据），Table + Filter 查询页面，数据来源于 `/admin-api/data/slice/page` 接口。

## Scope

- 新建 `src/api/data/slice/index.ts` — 封装 `getSlicePage` 分页查询接口
- 新建 `src/views/data/slice/index.vue` — 切片数据列表页（Filter + Table + Pagination）
- 国际化：新增 `dataSlice` 命名空间翻译 key
- 文档：创建 feature 文档及任务文档

## Out of Scope

- 不涉及切片数据的 CRUD（当前接口仅提供分页查询）
- 不修改路由文件 `src/router/modules/remaining.ts`（路由由后端菜单树动态生成）
- 不涉及后端接口修改

## API Contract

- **接口**: `GET /admin-api/data/slice/page`
- **来源**: Apifox 项目 8404841，接口 ID 474643623
- **请求参数** (query):
  - `sliceDataNo` (string, 可选) — 切片编号
  - `rawDataId` (int64, 可选) — 原始数据主键 ID
  - `fileName` (string, 可选) — 文件名
  - `fileType` (string, 可选) — 文件类型（zip, directory）
  - `dataType` (string, 可选) — 数据类型（bag, ebag, log, can）
  - `vehicleId` (string, 可选) — 车辆 ID
  - `collectDateStart` (string, 可选) — 采集日期起始（YYYYMMDD）
  - `collectDateEnd` (string, 可选) — 采集日期结束（YYYYMMDD）
  - `qcStatus` (string, 可选) — 质检状态（pending, pass, fail, warning）
  - `pingCodeId` (string, 可选) — PingCode 编号
  - `pingCodeTitle` (string, 可选) — PingCode 标题
  - `pageNo` (int32, 必填) — 页码，从 1 开始
  - `pageSize` (int32, 必填) — 每页条数，最大 200
- **响应**: `CommonResult<PageResult<SliceDataRespVO>>`，SliceDataRespVO 包含 29 个字段

## Skills

- `project-feature-implementation`

## Rules

- `documentation-rules`
- `quality-gates-rules`

## Subtasks

1. 创建 API 层 `src/api/data/slice/index.ts`
2. 创建页面组件 `src/views/data/slice/index.vue`
3. 添加国际化 key
4. 创建 feature 文档并更新 INDEX.md
5. 构建验证：`npm run build`

## Completion Criteria

- [x] 页面可正常加载，Filter 筛选条件可用
- [x] 表格正确展示 29 个响应字段中的关键列
- [x] 分页功能正常
- [x] 下载按钮可使用 `downloadUrl` 下载文件
- [x] `npm run build` 编译通过
- [x] 文档完成回写

## Write-back

- 更新 `docs/features/data-slice/README.md` 的 `related_tasks`
- 更新 `docs/features/data-slice/design.md` / `impl.md`
- 更新 `docs/INDEX.md`
- 更新 `docs/90-tasks/index.md`