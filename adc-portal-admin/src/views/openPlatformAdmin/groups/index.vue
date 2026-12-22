<template>
  <DataTablePage title="服务组管理">
    <template #filter>
      <el-form ref="queryFormRef" class="" :model="queryParams" :inline="true" label-width="90px">
        <el-form-item label="服务组名称" prop="name"><el-input
          v-model="queryParams.name" class="!w-240px" clearable
          placeholder="请输入服务组名称" @keyup.enter="handleQuery" /></el-form-item>
        <el-form-item class="portal-filter-actions"><el-button type="primary" @click="handleQuery">
          <Icon icon="ep:search" class="mr-5px" />搜索
        </el-button><el-button @click="resetQuery">
          <Icon icon="ep:refresh" class="mr-5px" />重置
        </el-button></el-form-item>
      </el-form>
    </template>
    <template #toolbar>
      <div class="table-actions">
        <el-button type="primary" @click="openForm('create')">
          <Icon icon="ep:plus" class="mr-5px" />创建服务组
        </el-button>
      </div>
    </template>
    <template #default="{ tableHeight }"><el-table border :height="tableHeight" v-loading="loading" :data="list">
      <el-table-column label="ID" prop="id" width="90" />
      <el-table-column label="服务组名称" prop="name" min-width="220" show-overflow-tooltip />
      <el-table-column label="描述" prop="description" min-width="260" show-overflow-tooltip />
      <el-table-column label="状态" prop="enabledStatus" width="100"><template #default="{ row }"><el-tag
        class="portal-status-chip"
        effect="light" :type="row.enabledStatus === 1 ? 'success' : 'danger'">{{
          row.enabledStatus === 1 ? '启用' : '禁用'
        }}</el-tag></template></el-table-column>
      <el-table-column label="创建时间" prop="createTime" width="180"><template #default="{ row }">{{
        formatOpenDateTime(row.createTime)
      }}</template></el-table-column>
      <el-table-column label="操作" fixed="right" width="220"><template #default="{ row }"><el-button
        link type="primary"
        @click="openApis(row)">管理 API</el-button><el-button
          link type="primary"
          @click="openForm('update', row)">编辑</el-button><el-button
            link
            :type="row.enabledStatus === 1 ? 'danger' : 'success'"
            @click="handleStatus(row)">{{
              row.enabledStatus === 1 ? '禁用' : '启用'
            }}</el-button></template></el-table-column>
    </el-table></template>
    <template #pagination><Pagination
      v-model:page="queryParams.pageNo" v-model:limit="queryParams.pageSize" :total="total"
      @pagination="getList" /></template>
  </DataTablePage>
  <GroupForm ref="formRef" @success="getList" />
  <GroupApisDialog v-model="apisVisible" :group="selectedGroup" />
</template>

<script lang="ts" setup>
import { useUrlTableState } from '@/hooks/web/useUrlTableState'

import DataTablePage from '@/components/DataTablePage/index.vue'
import { reactive, ref } from 'vue'
import * as GroupApi from '@/api/open/serviceGroup'
import GroupForm from './GroupForm.vue'
import GroupApisDialog from './GroupApisDialog.vue'
import { formatOpenDateTime } from '../shared'

defineOptions({ name: 'OpenPlatformAdminGroups' })

const message = useMessage()
const loading = ref(false)
const total = ref(0)
const list = ref<GroupApi.ServiceGroupRespVO[]>([])
const queryFormRef = ref()
const formRef = ref()
const apisVisible = ref(false)
const selectedGroup = ref<GroupApi.ServiceGroupRespVO>()
const queryParams = reactive<GroupApi.ServiceGroupPageReqVO>({ pageNo: 1, pageSize: 10, name: '' })

const { syncToUrl: syncTableToUrl, reset: resetTableState } = useUrlTableState(queryParams, { onRestore: () => { void getList() } })

const getList = async () => {
  syncTableToUrl()
  loading.value = true
  try {
    const data = await GroupApi.getServiceGroupPage(queryParams)
    list.value = data.list || []
    total.value = data.total || 0
  } finally {
    loading.value = false
  }
}

const handleQuery = () => {
  queryParams.pageNo = 1
  getList()
}
const resetQuery = () => {
  queryFormRef.value?.resetFields()
  resetTableState()
  handleQuery()
}
const openForm = (type: 'create' | 'update', row?: GroupApi.ServiceGroupRespVO) =>
  formRef.value?.open(type, row)
const openApis = (row: GroupApi.ServiceGroupRespVO) => {
  selectedGroup.value = row
  apisVisible.value = true
}

const handleStatus = async (row: GroupApi.ServiceGroupRespVO) => {
  if (!row.id) return
  const nextStatus = row.enabledStatus === 1 ? 2 : 1
  try {
    await message.confirm(
      nextStatus === 2
        ? '禁用后组内 API 对已授权应用立即不可调用，确定继续吗？'
        : '启用后组内 API 将恢复可调用，确定继续吗？'
    )
    await GroupApi.updateServiceGroupStatus({ id: row.id, enabledStatus: nextStatus })
    message.success(nextStatus === 1 ? '服务组已启用' : '服务组已禁用，授权关系保留')
    await getList()
  } catch { }
}

onMounted(getList)
</script>
