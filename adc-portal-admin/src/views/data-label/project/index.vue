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
        <el-form-item
          :label="t('dataLabelProject.tableColumn.code')"
          prop="code"
        >
          <el-input
            v-model="queryParams.code"
            :placeholder="t('dataLabelProject.searchPlaceholder.code')"
            clearable
            class="!w-240px"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item
          :label="t('dataLabelProject.tableColumn.name')"
          prop="name"
        >
          <el-input
            v-model="queryParams.name"
            :placeholder="t('dataLabelProject.searchPlaceholder.name')"
            clearable
            class="!w-240px"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item
          :label="t('dataLabelProject.tableColumn.status')"
          prop="status"
        >
          <el-select
            v-model="queryParams.status"
            :placeholder="t('dataLabelProject.statusAll')"
            clearable
            class="!w-160px"
          >
            <el-option :label="t('dataLabelProject.statusEnabled')" value="ENABLED" />
            <el-option :label="t('dataLabelProject.statusDisabled')" value="DISABLED" />
          </el-select>
        </el-form-item>
        <el-form-item class="portal-filter-actions">
          <el-button type="primary" @click="handleQuery">
            <Icon icon="ep:search" class="mr-5px" />
            {{ t('dataLabelProject.btnSearch') }}
          </el-button>
          <el-button @click="resetQuery">
            <Icon icon="ep:refresh" class="mr-5px" />
            {{ t('dataLabelProject.btnReset') }}
          </el-button>
        </el-form-item>
      </el-form>
    </template>
    <template #toolbar>
      <div class="table-actions">
        <el-button type="primary" plain @click="openCreateDialog">
          <Icon icon="ep:plus" class="mr-5px" />
          {{ t('dataLabelProject.btnCreate') }}
        </el-button>
      </div>
    </template>
    <template #default="{ tableHeight }">
      <el-table :height="tableHeight" v-loading="loading" :data="list" border>
        <el-table-column
          :label="t('dataLabelProject.tableColumn.code')"
          align="center"
          prop="code"
          min-width="140"
        />
        <el-table-column
          :label="t('dataLabelProject.tableColumn.name')"
          align="center"
          prop="name"
          min-width="160"
        />
        <el-table-column
          :label="t('dataLabelProject.tableColumn.currentSpec')"
          align="center"
          min-width="220"
        >
          <template #default="{ row }">
            <div v-if="getCurrentSpec(row)" class="current-spec-cell">
              <el-link
                :href="getCurrentSpec(row)!.specUrl"
                target="_blank"
                type="primary"
                :underline="false"
                :title="t('dataLabelProject.tableColumn.clickToDownload')"
              >
                <Icon icon="ep:download" class="mr-4px" />
                {{ getCurrentSpec(row)!.name }}
              </el-link>
              <div class="spec-version-tag">{{ getCurrentSpec(row)!.version }}</div>
            </div>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelProject.tableColumn.description')"
          align="center"
          prop="description"
          min-width="180"
          show-overflow-tooltip
        >
          <template #default="{ row }">
            <span>{{ row.description || '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelProject.tableColumn.status')"
          align="center"
          prop="status"
          width="100"
        >
          <template #default="{ row }">
            <el-switch
              :model-value="row.status === 'ENABLED'"
              @change="handleStatusChange(row)"
              :active-text="t('dataLabelProject.statusEnabled')"
              :inactive-text="t('dataLabelProject.statusDisabled')"
              inline-prompt
            />
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelProject.tableColumn.createBy')"
          align="center"
          prop="createBy"
          width="100"
        >
          <template #default="{ row }">
            {{ getUserNickname(row.createBy) || '-' }}
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelProject.tableColumn.createTime')"
          align="center"
          prop="createTime"
          width="170"
          :formatter="dateFormatter"
        />
        <el-table-column
          :label="t('dataLabelProject.tableColumn.updateBy')"
          align="center"
          prop="updateBy"
          width="100"
        >
          <template #default="{ row }">
            {{ getUserNickname(row.updateBy) || '-' }}
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelProject.tableColumn.updateTime')"
          align="center"
          prop="updateTime"
          width="170"
          :formatter="dateFormatter"
        />
        <el-table-column
          :label="t('dataLabelProject.tableColumn.action')"
          align="center"
          width="180"
          fixed="right"
        >
          <template #default="{ row }">
            <el-button link type="primary" @click="openEditDialog(row)">
              {{ t('dataLabelProject.btnEdit') }}
            </el-button>
            <el-button link type="success" @click="openSpecDialog(row)">
              {{ t('dataLabelProject.btnManageSpec') }}
            </el-button>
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

  <!-- 新建/编辑项目弹窗 -->
  <AppDialog
    v-model="dialogVisible"
    :title="
      isEdit ? t('dataLabelProject.dialog.editTitle') : t('dataLabelProject.dialog.createTitle')
    "
    width="560px"
    destroy-on-close
    :loading="(submitLoading)">
    <el-form ref="formRef" :model="form" :rules="formRules" label-width="100px">
      <el-form-item :label="t('dataLabelProject.dialog.code')" prop="code">
        <el-input
          v-model="form.code"
          :placeholder="t('dataLabelProject.dialog.code')"
          :disabled="isEdit"
          show-word-limit
          maxlength="64"
        />
        <div style="color: var(--app-color-text-tertiary); font-size: var(--app-font-size-sm); margin-top: var(--app-space-4)">
          {{ t('dataLabelProject.dialog.codeRuleTip') }}
        </div>
      </el-form-item>
      <el-form-item :label="t('dataLabelProject.dialog.name')" prop="name">
        <el-input
          v-model="form.name"
          :placeholder="t('dataLabelProject.dialog.name')"
          show-word-limit
          maxlength="128"
        />
      </el-form-item>
      <el-form-item :label="t('dataLabelProject.dialog.description')" prop="description">
        <el-input
          v-model="form.description"
          type="textarea"
          :rows="3"
          :placeholder="t('dataLabelProject.dialog.description')"
          maxlength="512"
          show-word-limit
        />
      </el-form-item>
      <!-- 新建时显示初始规范字段 -->
      <template v-if="!isEdit">
        <el-divider content-position="left">{{
          t('dataLabelProject.dialog.specSection')
        }}</el-divider>
        <el-form-item :label="t('dataLabelProject.dialog.specFile')">
          <el-upload
            :auto-upload="false"
            :show-file-list="false"
            :on-change="handleCreateFileChange"
            accept=".pdf,.doc,.docx,.md,.txt"
          >
            <el-input
              v-model="form.specFileName"
              :placeholder="t('dataLabelProject.dialog.specFilePlaceholder')"
              readonly
              clearable
              @clear="handleCreateFileClear"
            >
              <template #append>
                <el-button :loading="createFileUploading">
                  <Icon icon="ep:upload-filled" />
                </el-button>
              </template>
              <template #prefix>
                <Icon icon="ep:document" />
              </template>
            </el-input>
          </el-upload>
        </el-form-item>
        <el-form-item :label="t('dataLabelProject.dialog.specName')" prop="specName">
          <el-input
            v-model="form.specName"
            :placeholder="t('dataLabelProject.dialog.specName')"
            show-word-limit
            maxlength="128"
          />
        </el-form-item>
        <el-form-item :label="t('dataLabelProject.dialog.specVersion')" prop="specVersion">
          <el-input
            v-model="form.specVersion"
            :placeholder="t('dataLabelProject.dialog.specVersion')"
            show-word-limit
            maxlength="32"
          />
        </el-form-item>
        <el-form-item :label="t('dataLabelProject.dialog.specDescription')" prop="specDescription">
          <el-input
            v-model="form.specDescription"
            type="textarea"
            :rows="2"
            :placeholder="t('dataLabelProject.dialog.specDescription')"
            maxlength="512"
            show-word-limit
          />
        </el-form-item>
      </template>
    </el-form>
    <template #footer>
      <el-button :disabled="(submitLoading)" @click="dialogVisible = false">
        {{ t('dataLabelProject.dialog.btnCancel') }}
      </el-button>
      <el-button :disabled="(submitLoading)" type="primary" :loading="submitLoading" @click="handleSubmit">
        {{ isEdit ? t('dataLabelProject.dialog.btnSave') : t('dataLabelProject.dialog.btnSubmit') }}
      </el-button>
    </template>
  </AppDialog>

  <!-- 规范管理子弹窗 -->
  <SpecListDialog
    ref="specDialogRef"
    v-model:visible="specDialogVisible"
    :project-id="currentSpecProject?.id"
    :project-code="currentSpecProject?.code"
    :project-name="currentSpecProject?.name"
    @updated="handleSpecUpdated"
  />
</template>

<script lang="ts" setup>
import AppDialog from '@/components/AppDialog/index.vue'
import DataTablePage from '@/components/DataTablePage/index.vue'
import { useUrlTableState } from '@/hooks/web/useUrlTableState'
import { reactive, ref, onMounted, computed, nextTick } from 'vue'
import type { FormInstance, FormRules, UploadFile } from 'element-plus'
import * as ProjectApi from '@/api/data-label/project'
import type { ProjectRespVO } from '@/api/data-label/project'
import { dateFormatter } from '@/utils/formatTime'
import SpecListDialog from './components/SpecListDialog.vue'
import { uploadToBos } from '@/utils/bosUpload'
import { useUserNickname } from '@/hooks/web/useUserNickname'

defineOptions({ name: 'DataLabelProjectList' })

const { t } = useI18n()
const message = useMessage()
const { getUserNickname, loadUserNicknameMap } = useUserNickname()

const loading = ref(true)
const total = ref(0)
const list = ref<ProjectRespVO[]>([])
const queryParams = reactive<ProjectApi.ProjectPageReqVO>({
  pageNo: 1,
  pageSize: 10,
  code: '',
  name: '',
  status: ''
})
const queryFormRef = ref<FormInstance>()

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
    const res = await ProjectApi.getProjectPage(queryParams)
    list.value = res.data?.list || []
    total.value = res.data?.total || 0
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

/** 获取项目的「当前规范」：优先按 specVersion 匹配，匹配不到则取 specs 中 id 最大的 */
const getCurrentSpec = (row: ProjectRespVO) => {
  if (!row.specs || row.specs.length === 0) return null
  if (row.specVersion) {
    const matched = row.specs.find((s) => s.version === row.specVersion)
    if (matched) return matched
  }
  return row.specs.slice().sort((a, b) => b.id - a.id)[0]
}

/** 状态切换（幂等） */
const handleStatusChange = async (row: ProjectRespVO) => {
  const newStatus = row.status === 'ENABLED' ? 'DISABLED' : 'ENABLED'
  await ProjectApi.updateProjectStatus({ projectId: row.id, status: newStatus })
  message.success(
    newStatus === 'ENABLED'
      ? t('dataLabelProject.specDialog.statusChangedEnabled')
      : t('dataLabelProject.specDialog.statusChangedDisabled')
  )
  getList()
}

/** 新建/编辑弹窗 */
const dialogVisible = ref(false)
const submitLoading = ref(false)
const isEdit = ref(false)
const editId = ref<number | null>(null)
const formRef = ref<FormInstance>()
const form = reactive({
  code: '',
  name: '',
  description: '',
  // 初始规范字段（仅新建时使用）
  specName: '',
  specVersion: '',
  specUrl: '',
  specFileName: '',
  specDescription: ''
})

const formRules = computed<FormRules>(() => ({
  code: [
    { required: true, message: t('dataLabelProject.dialog.codeRequired'), trigger: 'blur' },
    {
      pattern: /^[A-Za-z0-9][A-Za-z0-9_-]*$/,
      message: t('dataLabelProject.dialog.codePattern'),
      trigger: 'blur'
    }
  ],
  name: [{ required: true, message: t('dataLabelProject.dialog.nameRequired'), trigger: 'blur' }]
}))

const resetForm = () => {
  form.code = ''
  form.name = ''
  form.description = ''
  form.specName = ''
  form.specVersion = ''
  form.specUrl = ''
  form.specFileName = ''
  form.specDescription = ''
}

/** 新建弹窗：文件上传 */
const createFileUploading = ref(false)

const handleCreateFileChange = async (uploadFile: UploadFile) => {
  if (!uploadFile.raw) return
  // 校验：项目编码必填才能上传规范
  if (!form.code) {
    message.warning(t('dataLabelProject.dialog.codeRequiredForSpec'))
    return
  }
  form.specFileName = uploadFile.name
  createFileUploading.value = true
  try {
    // 上传路径：system-file/label_spec/{项目编码}/
    const specPrefix = `system-file/label_spec/${form.code}/`
    const result = await uploadToBos(uploadFile.raw, specPrefix)
    // 存储 bos:// 格式到数据库（BOS 内部引用规范）
    form.specUrl = result.bosPath
    // 自动填充规范名称（去掉扩展名），仅在原名称为空时填入
    if (!form.specName) {
      const nameWithoutExt = uploadFile.name.replace(/\.[^/.]+$/, '')
      form.specName = nameWithoutExt
    }
    message.success('文件上传成功')
  } catch (e: any) {
    form.specFileName = ''
    form.specUrl = ''
    message.error('文件上传失败：' + (e.message || '未知错误'))
  } finally {
    createFileUploading.value = false
  }
}

const handleCreateFileClear = () => {
  form.specFileName = ''
  form.specUrl = ''
}

const openCreateDialog = () => {
  resetForm()
  isEdit.value = false
  editId.value = null
  dialogVisible.value = true
}

const openEditDialog = (row: ProjectRespVO) => {
  form.code = row.code
  form.name = row.name
  form.description = row.description || ''
  isEdit.value = true
  editId.value = row.id
  dialogVisible.value = true
}

const handleSubmit = async () => {
  if (!formRef.value) return
  try {
    await formRef.value.validate()
  } catch {
    return
  }
  // 初始规范为可选项：未上传规范文件时不传 spec 字段（后端不创建初始规范，后续可在「规范管理」中补充）
  const hasSpec = !!form.specUrl
  submitLoading.value = true
  try {
    if (isEdit.value && editId.value !== null) {
      await ProjectApi.updateProject({
        projectId: editId.value,
        name: form.name,
        description: form.description
      })
      message.success(t('dataLabelProject.specDialog.updateSuccess'))
    } else {
      await ProjectApi.createProject({
        code: form.code,
        name: form.name,
        description: form.description,
        specName: hasSpec ? form.specName : undefined,
        specVersion: hasSpec ? form.specVersion : undefined,
        specUrl: hasSpec ? form.specUrl : undefined,
        specDescription: hasSpec ? form.specDescription : undefined
      })
      message.success(t('dataLabelProject.specDialog.createSuccess'))
    }
    dialogVisible.value = false
    getList()
  } finally {
    submitLoading.value = false
  }
}

/** 规范管理弹窗 */
const specDialogRef = ref<any>(null)
const specDialogVisible = ref(false)
const currentSpecProject = ref<ProjectRespVO | null>(null)
const openSpecDialog = (row: ProjectRespVO) => {
  currentSpecProject.value = row
  specDialogVisible.value = true
  // 同步传入当前规范列表
  nextTick(() => {
    specDialogRef.value?.setSpecs(row.specs || [])
  })
}
/** 规范变更后：重新拉取项目列表（specVersion 会随之更新），并把最新 specs 同步到弹窗 */
const handleSpecUpdated = async () => {
  await getList()
  if (currentSpecProject.value) {
    const updated = list.value.find((p) => p.id === currentSpecProject.value!.id)
    if (updated) {
      currentSpecProject.value = updated
      specDialogRef.value?.setSpecs(updated.specs || [])
    }
  }
}

onMounted(() => {
  getList()
  loadUserNicknameMap()
})
</script>

<style scoped>
.current-spec-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--app-space-2);
  line-height: 1.3;
}
.spec-version-tag {
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);
  background: var(--app-color-fill-alter);
  padding: var(--app-border-width) var(--app-space-6);
  border-radius: var(--app-radius);
}
</style>
