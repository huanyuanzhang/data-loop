<template>
  <DataTablePage title="应用管理">
    <template #filter>
      <el-form ref="queryFormRef" class="" :model="queryParams" :inline="true" label-width="90px">
        <el-form-item label="应用名称" prop="appName">
          <el-input
            v-model="queryParams.appName" class="!w-220px" clearable placeholder="请输入应用名称"
            @keyup.enter="handleQuery" />
        </el-form-item>
        <el-form-item label="业务标识" prop="appCode">
          <el-input
            v-model="queryParams.appCode" class="!w-220px" clearable placeholder="请输入业务标识"
            @keyup.enter="handleQuery" />
        </el-form-item>
        <el-form-item label="状态" prop="enabledStatus">
          <el-select v-model="queryParams.enabledStatus" class="!w-160px" clearable placeholder="请选择状态">
            <el-option label="启用" :value="1" />
            <el-option label="禁用" :value="2" />
          </el-select>
        </el-form-item>
        <el-form-item class="portal-filter-actions">
          <el-button type="primary" @click="handleQuery">
            <Icon icon="ep:search" class="mr-5px" />搜索
          </el-button>
          <el-button @click="resetQuery">
            <Icon icon="ep:refresh" class="mr-5px" />重置
          </el-button>
        </el-form-item>
      </el-form>
    </template>
    <template #toolbar>
      <div class="table-actions">
        <el-button type="primary" @click="openForm('create')">
          <Icon icon="ep:plus" class="mr-5px" />创建应用
        </el-button>
      </div>
    </template>
    <template #default="{ tableHeight }"><el-table border :height="tableHeight" v-loading="loading" :data="list">
      <el-table-column label="业务标识" prop="appCode" min-width="170" show-overflow-tooltip />
      <el-table-column label="应用名称" prop="appName" min-width="190" show-overflow-tooltip />
      <el-table-column label="appKey" prop="appKey" min-width="220" show-overflow-tooltip />
      <el-table-column label="密钥（脱敏）" min-width="150">
        <template #default="{ row }"><code>****{{ (row.appSecret || '').slice(-4) }}</code></template>
      </el-table-column>
      <el-table-column label="状态" prop="enabledStatus" width="100">
        <template #default="{ row }"><el-tag class="portal-status-chip" effect="light" :type="row.enabledStatus === 1 ? 'success' : 'danger'">{{
          row.enabledStatus === 1 ? '启用' : '禁用'
        }}</el-tag></template>
      </el-table-column>
      <el-table-column label="创建时间" prop="createTime" width="180">
        <template #default="{ row }">{{ formatOpenDateTime(row.createTime) }}</template>
      </el-table-column>
      <el-table-column label="操作" fixed="right" width="240">
        <template #default="{ row }">
          <el-button link type="primary" @click="openForm('update', row)">编辑</el-button>
          <el-button link type="danger" @click="handleResetSecret(row)">重置密钥</el-button>
          <el-button
            link
            :type="row.enabledStatus === 1 ? 'danger' : 'success'"
            @click="handleStatus(row)"
          >{{
            row.enabledStatus === 1 ? '禁用' : '启用'
          }}</el-button>
        </template>
      </el-table-column>
    </el-table></template>
    <template #pagination><Pagination
      v-model:page="queryParams.pageNo" v-model:limit="queryParams.pageSize" :total="total"
      @pagination="getList" /></template>
  </DataTablePage>

  <AppForm ref="formRef" @success="getList" @secret="showSecret" />
  <Dialog v-model="secretVisible" title="应用密钥" width="560px">
    <el-alert class="mb-15px" type="warning" :closable="false" show-icon title="完整密钥仅展示这一次，请立即保存。" />
    <el-descriptions :column="1" border>
      <el-descriptions-item label="appKey"><code>{{ secretData?.appKey }}</code></el-descriptions-item>
      <el-descriptions-item label="appSecret"><code>{{ secretData?.appSecret }}</code></el-descriptions-item>
    </el-descriptions>
    <template #footer><el-button @click="copySecret">复制密钥</el-button><el-button
      type="primary"
      @click="secretVisible = false">我已保存</el-button></template>
  </Dialog>
</template>

<script lang="ts" setup>
import { useUrlTableState } from '@/hooks/web/useUrlTableState'

import DataTablePage from '@/components/DataTablePage/index.vue'
import { ref, reactive } from 'vue'
import { ElMessage } from 'element-plus'
import * as AppApi from '@/api/open/application'
import AppForm from './AppForm.vue'
import { formatOpenDateTime } from '../shared'

defineOptions({ name: 'OpenPlatformAdminApps' })

const message = useMessage()
const loading = ref(false)
const total = ref(0)
const list = ref<AppApi.AppRespVO[]>([])
const queryFormRef = ref()
const formRef = ref()
const secretVisible = ref(false)
const secretData = ref<AppApi.AppSecretRespVO>()
const queryParams = reactive<AppApi.AppPageReqVO>({
  pageNo: 1,
  pageSize: 10,
  appName: '',
  appCode: '',
  enabledStatus: undefined
})

const { syncToUrl: syncTableToUrl, reset: resetTableState } = useUrlTableState(queryParams, { onRestore: () => { void getList() } })

const getList = async () => {
  syncTableToUrl()
  loading.value = true
  try {
    const data = await AppApi.getAppPage(queryParams)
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

const openForm = (type: 'create' | 'update', row?: AppApi.AppRespVO) =>
  formRef.value?.open(type, row)

const handleResetSecret = async (row: AppApi.AppRespVO) => {
  if (!row.id) return
  try {
    await message.confirm(`确定重置应用「${row.appName}」的密钥？原密钥会立即失效，授权关系保留。`)
    secretData.value = await AppApi.resetAppSecret(row.id)
    secretVisible.value = true
    await getList()
  } catch { }
}

const handleStatus = async (row: AppApi.AppRespVO) => {
  if (!row.id) return
  const nextStatus = row.enabledStatus === 1 ? 2 : 1
  try {
    await AppApi.updateAppStatus({ id: row.id, enabledStatus: nextStatus })
    message.success(nextStatus === 1 ? '应用已启用，授权关系保留' : '应用已禁用，授权关系保留')
    await getList()
  } catch { }
}

const showSecret = (data: AppApi.AppSecretRespVO) => {
  secretData.value = data
  secretVisible.value = true
}

const copySecret = async () => {
  if (!secretData.value) return
  const { appKey, appSecret } = secretData.value
  await navigator.clipboard.writeText(`appKey: ${appKey}\nappSecret: ${appSecret}`)
  ElMessage.success('密钥已复制')
}

onMounted(getList)
</script>
