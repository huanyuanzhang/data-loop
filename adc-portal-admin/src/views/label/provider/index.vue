<template>
  <!-- 搜索工作栏 -->
  <DataTablePage>
    <template #filter>
      <el-form
        :model="queryParams"
        ref="queryFormRef"
        :inline="true"
        label-width="100px"
      >
        <el-form-item label="供应商名称" prop="providerName">
          <el-input
            v-model="queryParams.providerName"
            placeholder="请输入"
            clearable
            class="!w-240px"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item label="状态" prop="status">
          <el-select v-model="queryParams.status" placeholder="全部" clearable class="!w-240px">
            <el-option label="启用" value="ENABLED" />
            <el-option label="禁用" value="DISABLED" />
          </el-select>
        </el-form-item>
        <el-form-item class="portal-filter-actions">
          <el-button type="primary" @click="handleQuery"><Icon icon="ep:search" class="mr-5px" /> 搜索</el-button>
          <el-button @click="resetQuery"><Icon icon="ep:refresh" class="mr-5px" /> 重置</el-button>
        </el-form-item>
      </el-form>
    </template>
    <template #toolbar>
      <div class="table-actions">
        <el-button type="primary" plain @click="openCreateDialog">
          <Icon icon="ep:plus" class="mr-5px" /> 新建供应商
        </el-button>
      </div>
    </template>
    <template #default="{ tableHeight }">
      <el-table :height="tableHeight" v-loading="loading" :data="list" stripe border>
        <el-table-column label="ID" align="center" prop="id" width="80" />
        <el-table-column label="供应商名称" align="center" prop="providerName" min-width="140" />
        <el-table-column label="供应商编码" align="center" prop="providerCode" min-width="120" />
        <el-table-column label="联系人" align="center" prop="contactPerson" width="100" />
        <el-table-column label="联系电话" align="center" prop="contactPhone" width="130" />
        <el-table-column
          label="描述"
          align="center"
          prop="description"
          min-width="180"
          show-overflow-tooltip
        />
        <el-table-column label="状态" align="center" prop="status" width="100">
          <template #default="{ row }">
            <el-switch
              :model-value="row.status === 'ENABLED'"
              @change="handleStatusChange(row)"
              active-text="启用"
              inactive-text="禁用"
              inline-prompt
            />
          </template>
        </el-table-column>
        <el-table-column label="创建人" align="center" prop="creator" width="90" />
        <el-table-column label="修改人" align="center" prop="updater" width="90" />
        <el-table-column
          label="创建时间"
          align="center"
          prop="createTime"
          width="170"
          :formatter="dateFormatter"
        />
        <el-table-column
          label="修改时间"
          align="center"
          prop="updateTime"
          width="170"
          :formatter="dateFormatter"
        />
        <el-table-column label="操作" align="center" width="150" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openEditDialog(row)">编辑</el-button>
            <el-button link type="danger" @click="handleDelete(row.id)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
    </template>
    <template #pagination>
      <Pagination
        :total="total"
        v-model:page="queryParams.pageNo"
        v-model:limit="queryParams.pageSize"
        @pagination="getList"
      />
    </template>
  </DataTablePage>

  <!-- 新建/编辑弹窗 -->
  <AppDialog
    v-model="dialogVisible"
    :title="isEdit ? '编辑供应商' : '新建供应商'"
    width="520px"
    destroy-on-close
  >
    <el-form ref="formRef" :model="form" label-width="100px">
      <el-form-item label="供应商名称" required>
        <el-input v-model="form.providerName" placeholder="如：百度、腾讯" />
      </el-form-item>
      <el-form-item label="供应商编码" required>
        <el-input v-model="form.providerCode" placeholder="如：baidu" :disabled="isEdit" />
      </el-form-item>
      <el-form-item label="联系人">
        <el-input v-model="form.contactPerson" placeholder="请输入联系人" />
      </el-form-item>
      <el-form-item label="联系电话">
        <el-input v-model="form.contactPhone" placeholder="请输入联系电话" />
      </el-form-item>
      <el-form-item label="描述">
        <el-input v-model="form.description" type="textarea" :rows="2" placeholder="请输入描述" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="dialogVisible = false">取消</el-button>
      <el-button type="primary" @click="handleSubmit">确定</el-button>
    </template>
  </AppDialog>
</template>

<script lang="ts" setup>
import AppDialog from '@/components/AppDialog/index.vue'
import DataTablePage from '@/components/DataTablePage/index.vue'
import { useUrlTableState } from '@/hooks/web/useUrlTableState'
import { reactive, ref, onMounted } from 'vue'
import type { FormInstance } from 'element-plus'
import * as ProviderApi from '@/api/label/provider'
import { dateFormatter } from '@/utils/formatTime'

defineOptions({ name: 'LabelProviderList' })

const message = useMessage()

const loading = ref(true)
const total = ref(0)
const list = ref([])
const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  providerName: '',
  status: ''
})
const queryFormRef = ref()

/** 查询列表 */
const { syncToUrl: syncTableToUrl, reset: resetTableState } = useUrlTableState(queryParams, {
  onRestore: () => {
    void getList()
  }
})

const getList = async () => {
  syncTableToUrl()
  loading.value = true
  try {
    const data = await ProviderApi.getProviderPage(queryParams)
    list.value = data.records || []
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

/** 删除 */
const handleDelete = async (id: number) => {
  try {
    await message.delConfirm()
    await ProviderApi.deleteProvider(id)
    message.success('删除成功')
    getList()
  } catch {}
}

/** 状态切换 */
const handleStatusChange = async (row: any) => {
  const newStatus = row.status === 'ENABLED' ? 'DISABLED' : 'ENABLED'
  await ProviderApi.updateProviderStatus(row.id, newStatus)
  message.success('状态已更新')
  getList()
}

/** 新建/编辑弹窗 */
const dialogVisible = ref(false)
const isEdit = ref(false)
const editId = ref<number | null>(null)
const formRef = ref<FormInstance>()
const form = reactive({
  providerName: '',
  providerCode: '',
  contactPerson: '',
  contactPhone: '',
  description: ''
})

const resetForm = () => {
  form.providerName = ''
  form.providerCode = ''
  form.contactPerson = ''
  form.contactPhone = ''
  form.description = ''
}

const openCreateDialog = () => {
  resetForm()
  isEdit.value = false
  editId.value = null
  dialogVisible.value = true
}

const openEditDialog = (row: any) => {
  form.providerName = row.providerName
  form.providerCode = row.providerCode
  form.contactPerson = row.contactPerson || ''
  form.contactPhone = row.contactPhone || ''
  form.description = row.description || ''
  editId.value = row.id
  isEdit.value = true
  dialogVisible.value = true
}

const handleSubmit = async () => {
  if (!form.providerName) {
    message.warning('请输入供应商名称')
    return
  }
  if (!form.providerCode) {
    message.warning('请输入供应商编码')
    return
  }
  try {
    if (isEdit.value && editId.value) {
      await ProviderApi.updateProvider(editId.value, { ...form })
      message.success('更新成功')
    } else {
      await ProviderApi.createProvider({ ...form })
      message.success('创建成功')
    }
    dialogVisible.value = false
    getList()
  } catch (e: any) {
    message.error(e?.message || '操作失败')
  }
}

onMounted(() => {
  getList()
})
</script>
