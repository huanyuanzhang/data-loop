# 系统管理 — 实现细节

## CRUD 页面通用模式

所有系统管理页面遵循统一的 CRUD 模式：

```vue
<template>
  <ContentWrap>
    <Search @search="handleSearch" @reset="handleReset" />
    <XButton type="primary" @click="openCreate">新增</XButton>
    <Table :data="tableData" @selection-change="handleSelection" />
    <Pagination v-model="page" />
  </ContentWrap>
  <Dialog v-model="dialogVisible" @confirm="submit">
    <Form :schema="formSchema" />
  </Dialog>
</template>
```

## 关键实现

### 用户管理
- 头像裁剪上传（Cropper 组件）
- 角色多选弹窗（UserAssignRoleForm）
- 导入/导出支持
- 社交账号绑定展示（UserSocial）
- 当前页面已移除左侧 `DeptTreeSelect` 部门树，仅保留顶部搜索表单和用户列表
- 用户列表中的“部门”字段仍作为展示列保留，但不再支持通过左侧组织树联动筛选

### 角色管理
- 菜单树分配（ElTree + 勾选联动）
- 数据权限范围配置（RoleDataPermissionForm）
- 部门选择树

### 菜单管理
- 树形表格展示
- 图标选择器（Icon 组件）
- 路由配置与组件路径映射

### 字典管理
- 字典类型 + 字典数据二级管理
- 字典数据排序拖拽（Draggable）
- DictTag 组件实时展示字典值
