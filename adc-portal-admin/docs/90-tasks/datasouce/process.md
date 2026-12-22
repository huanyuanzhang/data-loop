# Task Process: datasouce

## Summary

- status: `completed`
- current_step: `verification`
- updated_at: `2026-06-17`

## Timeline

| Time | Stage | Note |
|---|---|---|
| 2026-06-17 | created | 任务初始化，完成 API 接口调研和规划 |
| 2026-06-17 | api_layer | 创建 `src/api/data/slice/index.ts`，定义 SliceDataRespVO (29 fields) + SlicePageParam + getSlicePage |
| 2026-06-17 | page_component | 创建 `src/views/data/slice/index.vue`，Filter(10字段) + Table(13列) + Pagination + Download |
| 2026-06-17 | i18n | 添加 dataSlice 命名空间到 zh-CN.ts 和 en.ts |
| 2026-06-17 | docs | 创建 feature 文档 + 更新 INDEX.md + 更新 task index |

## Decisions

- 页面为只读列表，不做 CRUD，仅提供查询 + 下载
- 路由不写 `remaining.ts`，由后端菜单树通过 `import.meta.glob` 自动匹配组件
- Filter 区域包含 10 个筛选字段（pageNo/pageSize 除外），Table 展示关键列（约 12 列）
- 文件类型、数据类型、质检状态使用 `<el-select>` 下拉选择

## Blockers

- none

## Verification

- `pnpm build:dev` 编译通过 ✅

## Next Steps

- 运行 `pnpm build:dev` 验证编译
- 部署后通过后端菜单配置访问页面验证

## Column Refactor Round (2026-06-18)

根据最新 UI 需求调整表格列配置：

| # | 变更项 | 操作 | 说明 |
|---|--------|------|------|
| 1 | 单选列 | 重构 | type=selection → el-radio 单选，`@row-click` 联动 |
| 2 | 数据编号 | 调整 | 移除 line-clamp，改为 show-overflow-tooltip |
| 3 | 文件名称 | 新增 | fileName + downloadUrl 可点击下载 |
| 4 | BOS object key | 移除 | filePath 列取消不再展示 |
| 5 | 采集日期 | 保留 | show-overflow-tooltip 替代 line-clamp |
| 6 | 文件格式 | 改名 | "BOS 数据格式" → "文件格式" |
| 7 | 切片时段 | 移除 | startTime-endTime 列取消 |
| 8 | 关联 PingCode | 调整 | 仅显示 pingCodeTitle（名称） |
| 9 | PingCode 编号 | 新增 | 独立列显示 pingCodeId |
| 10 | 状态/优先级 | 调整 | 移除 qcStatus 优先级，仅保留 status 标签 |
| 11 | BOS/可视化/下载 | 缩减 | 仅保留"可视化"按钮 |
| 12 | 操作列 | 扩展 | "详情" + "加入抽屉" 两个按钮 |
| — | 列宽拖动 | 新增 | `border` 属性启用全部列 resize 手柄 |
| — | 不换行 | 全部 | `show-overflow-tooltip` 替代 `line-clamp-2` 自定义样式 |

## Alignment Round (2026-06-17)

与设计稿 `docs/03-design/630门户交互式网页初稿.html` 对齐：

- **Filter**: label 文案对齐设计稿，fileType 选项改为 BOS 数据格式（mcap/bag/db3）
- **Table**: 列顺序对齐设计稿，新增"关联 PingCode"列和"操作"列（加入抽屉按钮）
- **Table header**: 新增"加入已勾选"和"查看抽屉箱"按钮占位
- **列名**: "状态/质检" → "状态/优先级"，"BOS/下载" → "BOS/可视化/下载"
- **移除**: "创建时间"列（设计稿中无此列）
- **i18n**: 新增 addToDrawer, addCheckedToDrawer, viewDrawer, associatedPingCode, visualization, statusPriority, bosDataFormatMap 等 key
- 部分设计稿字段（路线、软件版本、标签、送标状态、PingCode 状态/优先级）当前 API 不支持，标记为后续迭代