### Task 5: 主页面 (index.vue)

**Files:**
- Create: `src/views/label/version/index.vue`

**Dependencies:**
- Consumes: 全部 API from `@/api/label/version`
- Consumes: `VersionCreateDialog`, `VersionDetailDialog` 组件

**Interfaces:**
- Produces: 版本管理完整页面, 路由 path `/label/version`

- [ ] **Step 5: 创建 `src/views/label/version/index.vue`**

Template:
- 搜索区域：关键词输入、状态筛选、查询/重置按钮、新增版本按钮
- 表格 el-table (stripe, border): 版本号、版本名称、状态、目录/标签数、创建者、创建时间、操作
- 操作按钮根据状态显示：审核 (status===1)、详情/差异、编辑 (status===0)、提交审核 (status===0)、发布 (status===1)、废弃 (status===2)、删除 (status===0|3|4)
- el-pagination 分页
- 引用 VersionCreateDialog + VersionDetailDialog

Script:
- Search params: keyword, status (默认'')
- Pagination: page, pageSize (默认20)
- async loadTableData() 调用 getVersionPage
- handleCreate / handleEdit / handleDelete / handleSubmitReview / handleApprove / handleReject / handlePublish / handleDeprecate / handleViewDiff
- onMounted -> loadTableData()
