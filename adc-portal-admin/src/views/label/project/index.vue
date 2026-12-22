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
        <el-form-item label="项目名称" prop="projectName">
          <el-input
            v-model="queryParams.projectName"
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
          <Icon icon="ep:plus" class="mr-5px" /> 新建项目
        </el-button>
      </div>
    </template>
    <template #default="{ tableHeight }">
      <el-table :height="tableHeight" v-loading="loading" :data="list" stripe border>
        <el-table-column label="ID" align="center" prop="id" width="80" />
        <el-table-column label="项目名称" align="center" prop="projectName" min-width="140" />
        <el-table-column label="项目编码" align="center" prop="projectCode" min-width="120" />
        <el-table-column
          label="描述"
          align="center"
          prop="description"
          min-width="180"
          show-overflow-tooltip
        />
        <el-table-column
          label="配置"
          align="center"
          prop="config"
          min-width="160"
          show-overflow-tooltip
        >
          <template #default="{ row }">
            <span>{{ row.config || '-' }}</span>
          </template>
        </el-table-column>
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
    :title="isEdit ? '编辑项目' : '新建项目'"
    width="560px"
    destroy-on-close
    :loading="(submitLoading)">
    <el-form ref="formRef" :model="form" label-width="100px">
      <el-form-item label="项目名称" required>
        <el-input v-model="form.projectName" placeholder="如：语义分割标注" />
      </el-form-item>
      <el-form-item label="项目编码" required>
        <el-input v-model="form.projectCode" placeholder="如：semantic_seg" :disabled="isEdit" />
      </el-form-item>
      <el-form-item label="项目描述">
        <el-input v-model="form.description" type="textarea" :rows="2" placeholder="请输入描述" />
      </el-form-item>
      <el-form-item label="项目配置">
        <el-input
          v-model="form.config"
          type="textarea"
          :rows="4"
          placeholder="JSON格式，如：{&quot;labelTypes&quot;: [&quot;road&quot;, &quot;sky&quot;]}"
        />
        <div style="color: var(--app-color-text-tertiary); font-size: var(--app-font-size-sm); margin-top: var(--app-space-4)"
        >JSON 格式，存储该项目特有的配置参数</div
        >
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="(submitLoading)" @click="dialogVisible = false">取消</el-button>
      <el-button :disabled="(submitLoading)" type="primary" @click="handleSubmit" :loading="submitLoading">{{
        isEdit ? '保存' : '创建'
      }}</el-button>
    </template>
  </AppDialog>
</template>

<script lang="ts" setup>
import AppDialog from '@/components/AppDialog/index.vue'
import DataTablePage from '@/components/DataTablePage/index.vue'
import { useUrlTableState } from '@/hooks/web/useUrlTableState'
import { reactive, ref, onMounted } from 'vue'
import type { FormInstance } from 'element-plus'
import * as ProjectApi from '@/api/label/project'
import { dateFormatter } from '@/utils/formatTime'

defineOptions({ name: 'LabelProjectList' })

const message = useMessage()

const loading = ref(true)
const total = ref(0)
const list = ref([])
const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  projectName: '',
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
    const data = await ProjectApi.getProjectPage(queryParams)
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
    await ProjectApi.deleteProject(id)
    message.success('删除成功')
    getList()
  } catch {}
}

/** 状态切换 */
const handleStatusChange = async (row: any) => {
  const newStatus = row.status === 'ENABLED' ? 'DISABLED' : 'ENABLED'
  await ProjectApi.updateProjectStatus(row.id, newStatus)
  message.success(newStatus === 'ENABLED' ? '已启用' : '已禁用')
  getList()
}

/** 新建/编辑弹窗 */
const dialogVisible = ref(false)
const submitLoading = ref(false)
const isEdit = ref(false)
const editId = ref(0)
const formRef = ref<FormInstance>()
const form = reactive({
  projectName: '',
  projectCode: '',
  description: '',
  config: ''
})

const resetForm = () => {
  form.projectName = ''
  form.projectCode = ''
  form.description = ''
  form.config = ''
}

const openCreateDialog = () => {
  resetForm()
  isEdit.value = false
  dialogVisible.value = true
}

const openEditDialog = (row: any) => {
  form.projectName = row.projectName
  form.projectCode = row.projectCode
  form.description = row.description || ''
  form.config = row.config || ''
  editId.value = row.id
  isEdit.value = true
  dialogVisible.value = true
}

const handleSubmit = async () => {
  if (!form.projectName) {
    message.warning('请输入项目名称')
    return
  }
  if (!form.projectCode) {
    message.warning('请输入项目编码')
    return
  }
  if (form.config) {
    try {
      JSON.parse(form.config)
    } catch {
      message.warning('项目配置必须为合法 JSON')
      return
    }
  }
  submitLoading.value = true
  try {
    if (isEdit.value) {
      await ProjectApi.updateProject(editId.value, form)
      message.success('保存成功')
    } else {
      await ProjectApi.createProject(form)
      message.success('创建成功')
    }
    dialogVisible.value = false
    getList()
  } finally {
    submitLoading.value = false
  }
}

onMounted(() => {
  getList()
})
</script>
