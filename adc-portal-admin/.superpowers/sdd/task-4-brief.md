### Task 4: 创建/编辑版本对话框 (VersionCreateDialog.vue)

**Files:**
- Create: `src/views/label/version/components/VersionCreateDialog.vue`

**Dependencies:**
- Consumes: `VersionStatus`, `VersionVO` from `@/types/label/version`
- Consumes: `createVersion`, `updateVersion` from `@/api/label/version`

**Interfaces:**
- Produces: 组件 `LabelVersionCreateDialog`，暴露 `open(record?: VersionVO)` 方法（create 模式传入 null/undefined，edit 模式传入已存在的 VersionVO）

- [ ] **Step 1: 创建 `src/views/label/version/components/VersionCreateDialog.vue`**

Template 结构：
```
el-dialog v-model=visible :title (create ? '创建版本' : '编辑版本') width="640px"
  el-form ref=formRef :model=form :rules=rules label-width="100px"
    el-form-item label="版本号" prop="versionCode"
      el-input v-model=form.versionCode :disabled=isEdit (编辑模式禁止修改版本号)
    el-form-item label="版本名称" prop="versionName"
      el-input v-model=form.versionName
    el-form-item label="版本说明" prop="description"
      el-input v-model=form.description type="textarea" :rows="4"
  footer
    el-button @click="visible = false" 取消
    el-button type="primary" @click="handleSubmit" :loading=submitLoading 确定
```

Script 逻辑：
- `defineOptions({ name: 'LabelVersionCreateDialog' })`
- `const form = ref({ versionCode: '', versionName: '', description: '' })`
- `const isEdit = computed(() => !!editId.value)`
- `const open = (record?: VersionVO) => { ... }`:
  - 无 record → create 模式：重置表单，editId = null
  - 有 record → edit 模式：editId = record.id，form = { versionCode, versionName, description }
- `const handleSubmit = async () => { ... }`:
  - 校验 → isEdit ? updateVersion(editId, form) : createVersion(form) → 成功通知 parent 刷新
- `defineExpose({ open })`

Rules:
- versionCode: required, 3-30 字符, pattern /^[A-Za-z0-9_-]+$/ (字母数字下划线连字符)
- versionName: required, 2-50 字符
- description: required, max 500 字符
