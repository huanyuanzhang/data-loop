<template>
  <DataTablePage title="API 管理">
    <template #filter>
      <el-form
        ref="queryFormRef"
        class=""
        :model="queryParams"
        :inline="true"
        label-width="90px"
      >
        <el-form-item label="名称" prop="name"
        ><el-input
          v-model="queryParams.name"
          class="!w-200px"
          clearable
          placeholder="请输入 API 名称"
          @keyup.enter="handleQuery"
        /></el-form-item>
        <el-form-item label="路径" prop="path"
        ><el-input
          v-model="queryParams.path"
          class="!w-200px"
          clearable
          placeholder="请输入请求路径"
          @keyup.enter="handleQuery"
        /></el-form-item>
        <el-form-item label="方法" prop="method"
        ><el-select v-model="queryParams.method" class="!w-140px" clearable placeholder="请选择"
        ><el-option
          v-for="method in methodOptions"
          :key="method"
          :label="method"
          :value="method" /></el-select
        ></el-form-item>
        <el-form-item label="状态" prop="publishedStatus"
        ><el-select
          v-model="queryParams.publishedStatus"
          class="!w-140px"
          clearable
          placeholder="请选择"
        ><el-option label="草稿" :value="1" /><el-option label="已发布" :value="2" /><el-option
          label="已下架"
          :value="3" /></el-select
        ></el-form-item>
        <el-form-item class="portal-filter-actions">
          <el-button type="primary" @click="handleQuery"><Icon icon="ep:search" class="mr-5px" />搜索</el-button>
          <el-button @click="resetQuery"><Icon icon="ep:refresh" class="mr-5px" />重置</el-button>
        </el-form-item>
      </el-form>
    </template>
    <template #toolbar>
      <div class="table-actions">
        <el-button type="primary" @click="openForm('create')"
        ><Icon icon="ep:plus" class="mr-5px" />创建 API</el-button
        >
      </div>
    </template>
    <template #default="{ tableHeight }"><el-table border :height="tableHeight" v-loading="loading" :data="list">
      <el-table-column label="业务标识" prop="apiCode" min-width="160" show-overflow-tooltip />
      <el-table-column label="名称" prop="name" min-width="180" show-overflow-tooltip />
      <el-table-column label="路径" prop="path" min-width="210" show-overflow-tooltip />
      <el-table-column label="方法" prop="method" width="90" />
      <el-table-column label="调用类型" prop="invokeType" width="120"
      ><template #default="{ row }">{{
        row.invokeType === 'FEIGN' ? 'FEIGN 服务发现' : 'HTTP 直连'
      }}</template></el-table-column
      >
      <el-table-column label="状态" prop="publishedStatus" width="100"
      ><template #default="{ row }"
      ><el-tag class="portal-status-chip" effect="light" :type="statusType(row.publishedStatus)">{{
        statusText(row.publishedStatus)
      }}</el-tag></template
      ></el-table-column
      >
      <el-table-column label="租户校验" prop="tenantCheck" width="100"
      ><template #default="{ row }">{{
        row.tenantCheck === 1 ? '需要' : '无需'
      }}</template></el-table-column
      >
      <el-table-column label="参数定义" width="100"
      ><template #default="{ row }"
      ><el-tag class="portal-status-chip" :type="hasSchemas(row) ? 'success' : 'danger'">{{
        hasSchemas(row) ? '已登记' : '未登记'
      }}</el-tag></template
      ></el-table-column
      >
      <el-table-column label="超时(ms)" prop="timeoutMs" width="100" />
      <el-table-column label="操作" fixed="right" width="160"
      ><template #default="{ row }">
        <el-button link type="primary" @click="openForm('update', row)">编辑</el-button>
        <el-button
          v-if="row.publishedStatus === 2"
          link
          type="danger"
          @click="handlePublish(row, true)"
        >下架</el-button
        >
        <el-button v-else link type="primary" @click="handlePublish(row, false)">发布</el-button>
      </template></el-table-column
      >
    </el-table></template>
    <template #pagination><Pagination
      v-model:page="queryParams.pageNo"
      v-model:limit="queryParams.pageSize"
      :total="total"
      @pagination="getList"
    /></template>
  </DataTablePage>
  <ApiForm ref="formRef" @success="getList" />
</template>

<script lang="ts" setup>
import { useUrlTableState } from '@/hooks/web/useUrlTableState'

import DataTablePage from '@/components/DataTablePage/index.vue'
import { reactive, ref } from 'vue'
import * as ApiApi from '@/api/open/api'
import ApiForm from './ApiForm.vue'
import { isSchemaRegistered } from '../shared'

defineOptions({ name: 'OpenPlatformAdminApis' })

const message = useMessage()
const methodOptions = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH']
const loading = ref(false)
const total = ref(0)
const list = ref<ApiApi.ApiRespVO[]>([])
const queryFormRef = ref()
const formRef = ref()
const queryParams = reactive<ApiApi.ApiPageReqVO>({
  pageNo: 1,
  pageSize: 10,
  name: '',
  path: '',
  method: '',
  invokeType: undefined,
  publishedStatus: undefined
})

const { syncToUrl: syncTableToUrl, reset: resetTableState } = useUrlTableState(queryParams, { onRestore: () => { void getList() } })

const getList = async () => {
  syncTableToUrl()
  loading.value = true
  try {
    const data = await ApiApi.getApiPage(queryParams)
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

const openForm = (type: 'create' | 'update', row?: ApiApi.ApiRespVO) =>
  formRef.value?.open(type, row)
const hasSchemas = (row: ApiApi.ApiRespVO) =>
  isSchemaRegistered(row.requestSchema) && isSchemaRegistered(row.responseSchema)
const statusText = (status?: number) => (status === 2 ? '已发布' : status === 3 ? '已下架' : '草稿')
const statusType = (status?: number) =>
  status === 2 ? 'success' : status === 3 ? 'danger' : 'warning'

const handlePublish = async (row: ApiApi.ApiRespVO, unpublish: boolean) => {
  if (!row.id) return
  if (!unpublish && !hasSchemas(row)) {
    message.error('发布前必须填写合法的入参与出参 JSON Schema')
    return
  }
  try {
    if (unpublish) await message.confirm('下架后相关应用将无法调用该 API，确定继续吗？')
    if (unpublish) await ApiApi.unpublishApi(row.id)
    else await ApiApi.publishApi(row.id)
    message.success(unpublish ? 'API 已下架，相关鉴权缓存已失效' : 'API 已发布，相关鉴权缓存已失效')
    await getList()
  } catch {}
}

onMounted(getList)
</script>
