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
          :label="t('dataLabelRequirement.tableColumn.name')"
          prop="name"
        >
          <el-input
            v-model="queryParams.name"
            :placeholder="t('dataLabelRequirement.searchPlaceholder.name')"
            clearable
            class="!w-240px"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item
          :label="t('dataLabelRequirement.tableColumn.status')"
          prop="status"
        >
          <el-select
            v-model="queryParams.status"
            :placeholder="t('dataLabelRequirement.statusAll')"
            clearable
            class="!w-160px"
          >
            <el-option :label="t('dataLabelRequirement.statusCreated')" value="CREATED" />
            <el-option :label="t('dataLabelRequirement.statusRunning')" value="RUNNING" />
            <el-option :label="t('dataLabelRequirement.statusCompleted')" value="COMPLETED" />
            <el-option :label="t('dataLabelRequirement.statusClosed')" value="CLOSED" />
          </el-select>
        </el-form-item>
        <el-form-item
          :label="t('dataLabelRequirement.tableColumn.requesterUserId')"
          prop="requesterUserId"
        >
          <el-input
            v-model="queryParams.requesterUserId"
            :placeholder="t('dataLabelRequirement.searchPlaceholder.requester')"
            clearable
            class="!w-200px"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item class="portal-filter-actions">
          <el-button type="primary" @click="handleQuery">
            <Icon icon="ep:search" class="mr-5px" />
            {{ t('dataLabelRequirement.btnSearch') }}
          </el-button>
          <el-button @click="resetQuery">
            <Icon icon="ep:refresh" class="mr-5px" />
            {{ t('dataLabelRequirement.btnReset') }}
          </el-button>
        </el-form-item>
      </el-form>
    </template>
    <template #toolbar>
      <div class="table-actions">
        <el-button type="primary" plain @click="openCreateDialog">
          <Icon icon="ep:plus" class="mr-5px" />
          {{ t('dataLabelRequirement.btnCreate') }}
        </el-button>
      </div>
    </template>
    <template #default="{ tableHeight }">
      <el-table :height="tableHeight" v-loading="loading" :data="list" border>
        <el-table-column
          :label="t('dataLabelRequirement.tableColumn.name')"
          align="center"
          prop="name"
          min-width="180"
          show-overflow-tooltip
        />
        <el-table-column
          :label="t('dataLabelRequirement.tableColumn.requesterUserId')"
          align="center"
          prop="requesterUserId"
          min-width="120"
        />
        <el-table-column
          :label="t('dataLabelRequirement.tableColumn.description')"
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
          :label="t('dataLabelRequirement.tableColumn.status')"
          align="center"
          prop="status"
          width="100"
        >
          <template #default="{ row }">
            <el-tag class="portal-status-chip" :type="statusTagType(row.status)">
              {{ statusLabel(row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelRequirement.tableColumn.startTime')"
          align="center"
          prop="startTime"
          width="120"
        >
          <template #default="{ row }">
            <span>{{ row.startTime || '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelRequirement.tableColumn.deliveryTime')"
          align="center"
          prop="deliveryTime"
          width="120"
        >
          <template #default="{ row }">
            <span>{{ row.deliveryTime || '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelRequirement.tableColumn.projects')"
          align="center"
          min-width="280"
        >
          <template #default="{ row }">
            <template v-if="row.projects && row.projects.length">
              <div v-for="p in row.projects" :key="p.id" class="mb-4px">
                <el-tag class="portal-status-chip" size="small" type="primary">
                  {{ getProjectName(p.projectCode) }}
                </el-tag>
                <span class="ml-8px text-sm" style="color: var(--app-color-text-secondary)">
                  {{ getSpecName(p.projectCode, p.specId) }}
                </span>
              </div>
            </template>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelRequirement.tableColumn.createBy')"
          align="center"
          prop="createBy"
          width="100"
        >
          <template #default="{ row }">
            {{ getUserNickname(row.createBy) || '-' }}
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelRequirement.tableColumn.createTime')"
          align="center"
          prop="createTime"
          width="170"
          :formatter="dateFormatter"
        />
        <el-table-column
          :label="t('dataLabelRequirement.tableColumn.updateBy')"
          align="center"
          prop="updateBy"
          width="100"
        >
          <template #default="{ row }">
            {{ getUserNickname(row.updateBy) || '-' }}
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelRequirement.tableColumn.updateTime')"
          align="center"
          prop="updateTime"
          width="170"
          :formatter="dateFormatter"
        />
        <el-table-column
          :label="t('dataLabelRequirement.tableColumn.action')"
          align="center"
          width="340"
          fixed="right"
        >
          <template #default="{ row }">
            <el-button link type="primary" @click="handleViewClips(row)">
              {{ t('dataLabelRequirement.btnViewClips') }}
            </el-button>
            <el-button link type="primary" @click="handleMining(row)">
              {{ t('dataLabelRequirement.btnMining') }}
            </el-button>
            <el-button link type="primary" @click="openEditDialog(row)">
              {{ t('dataLabelRequirement.btnEdit') }}
            </el-button>
            <el-button
              v-if="row.status === 'CREATED'"
              link
              type="success"
              @click="handlePublish(row)"
            >
              {{ t('dataLabelRequirement.btnPublish') }}
            </el-button>
            <el-button
              v-if="row.status === 'CREATED' || row.status === 'RUNNING'"
              link
              type="warning"
              @click="handleComplete(row)"
            >
              {{ t('dataLabelRequirement.btnComplete') }}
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

  <!-- 新建/编辑需求弹窗 -->
  <AppDialog
    v-model="dialogVisible"
    :title="
      isEdit
        ? t('dataLabelRequirement.dialog.editTitle')
        : t('dataLabelRequirement.dialog.createTitle')
    "
    width="680px"
    destroy-on-close
    :loading="(deleteLoading) || (submitLoading)">
    <el-form ref="formRef" :model="form" :rules="formRules" label-width="110px">
      <el-form-item :label="t('dataLabelRequirement.dialog.name')" prop="name">
        <el-input
          v-model="form.name"
          :placeholder="t('dataLabelRequirement.dialog.name')"
          show-word-limit
          maxlength="128"
        />
      </el-form-item>
      <el-form-item
        :label="t('dataLabelRequirement.dialog.requesterUserId')"
        prop="requesterUserId"
      >
        <el-select
          v-model="form.requesterUserId"
          :placeholder="t('dataLabelRequirement.dialog.selectRequester')"
          filterable
          clearable
          style="width: 100%"
        >
          <el-option
            v-for="user in userList"
            :key="user.id"
            :label="user.nickname"
            :value="user.nickname"
          />
        </el-select>
      </el-form-item>
      <el-form-item :label="t('dataLabelRequirement.dialog.description')" prop="description">
        <el-input
          v-model="form.description"
          type="textarea"
          :rows="3"
          :placeholder="t('dataLabelRequirement.dialog.description')"
          maxlength="512"
          show-word-limit
        />
      </el-form-item>
      <el-form-item :label="t('dataLabelRequirement.dialog.attachment')">
        <el-upload
          :auto-upload="false"
          :show-file-list="false"
          :on-change="handleAttachmentChange"
          accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip,.rar,.7z,.md,.txt,.png,.jpg,.jpeg"
        >
          <el-input
            v-model="form.attachmentFileName"
            :placeholder="t('dataLabelRequirement.dialog.attachmentPlaceholder')"
            readonly
            clearable
            @clear="handleAttachmentClear"
          >
            <template #append>
              <el-button :loading="attachmentUploading">
                <Icon icon="ep:upload-filled" />
              </el-button>
            </template>
            <template #prefix>
              <Icon icon="ep:document" />
            </template>
          </el-input>
        </el-upload>
      </el-form-item>
      <el-form-item :label="t('dataLabelRequirement.dialog.startTime')" prop="startTime">
        <el-date-picker
          v-model="form.startTime"
          type="date"
          :placeholder="t('dataLabelRequirement.dialog.startTime')"
          value-format="YYYY-MM-DD"
          style="width: 100%"
        />
      </el-form-item>
      <el-form-item :label="t('dataLabelRequirement.dialog.deliveryTime')" prop="deliveryTime">
        <el-date-picker
          v-model="form.deliveryTime"
          type="date"
          :placeholder="t('dataLabelRequirement.dialog.deliveryTime')"
          value-format="YYYY-MM-DD"
          style="width: 100%"
        />
      </el-form-item>
      <!-- 关联项目与规范 -->
      <el-form-item :label="t('dataLabelRequirement.dialog.projects')" required>
        <div style="width: 100%">
          <div
            v-for="(item, index) in form.projects"
            :key="index"
            style="display: flex; gap: var(--app-space-8); align-items: center; margin-bottom: var(--app-space-8)"
          >
            <el-select
              v-model="item.projectCode"
              :placeholder="t('dataLabelRequirement.dialog.selectProject')"
              filterable
              style="flex: 1"
              @change="handleProjectChange(index)"
            >
              <el-option v-for="p in projectList" :key="p.code" :label="p.name" :value="p.code" />
            </el-select>
            <el-select
              v-model="item.specId"
              :placeholder="t('dataLabelRequirement.dialog.selectSpec')"
              filterable
              style="flex: 1"
              :loading="specLoadingMap[item.projectCode || '']"
            >
              <el-option
                v-for="s in specListMap[item.projectCode || ''] || []"
                :key="s.id"
                :label="`${s.name} (${s.version})`"
                :value="s.id"
              />
            </el-select>
            <el-button
              link
              type="danger"
              @click="removeProjectRow(index)"
              :disabled="form.projects.length <= 1"
            >
              <Icon icon="ep:delete" />
            </el-button>
          </div>
          <el-button type="primary" link @click="addProjectRow">
            <Icon icon="ep:plus" class="mr-4px" />
            {{ t('dataLabelRequirement.dialog.addProject') }}
          </el-button>
        </div>
      </el-form-item>
    </el-form>
    <template #footer>
      <div style="display: flex; justify-content: space-between; align-items: center; width: 100%">
        <el-popconfirm
          v-if="isEdit"
          :title="t('dataLabelRequirement.dialog.deleteConfirmTitle')"
          :confirm-button-text="t('dataLabelRequirement.btnDelete')"
          :cancel-button-text="t('dataLabelRequirement.dialog.btnCancel')"
          @confirm="handleDelete"
        >
          <template #reference>
            <el-button :disabled="(deleteLoading) || (submitLoading)" type="danger" plain :loading="deleteLoading">
              <Icon icon="ep:delete" class="mr-5px" />
              {{ t('dataLabelRequirement.btnDelete') }}
            </el-button>
          </template>
        </el-popconfirm>
        <span v-else></span>
        <div>
          <el-button :disabled="(deleteLoading) || (submitLoading)" @click="dialogVisible = false">
            {{ t('dataLabelRequirement.dialog.btnCancel') }}
          </el-button>
          <el-button :disabled="(deleteLoading) || (submitLoading)" type="primary" :loading="submitLoading" @click="handleSubmit">
            {{
              isEdit
                ? t('dataLabelRequirement.dialog.btnSave')
                : t('dataLabelRequirement.dialog.btnSubmit')
            }}
          </el-button>
        </div>
      </div>
    </template>
  </AppDialog>
</template>

<script lang="ts" setup>
import AppDialog from '@/components/AppDialog/index.vue'
import DataTablePage from '@/components/DataTablePage/index.vue'
import { useUrlTableState } from '@/hooks/web/useUrlTableState'
import { reactive, ref, onMounted, computed } from 'vue'
import { useRouter } from 'vue-router'
import type { FormInstance, FormRules, UploadFile } from 'element-plus'
import * as RequirementApi from '@/api/data-label/requirement'
import type { RequirementRespVO } from '@/api/data-label/requirement'
import * as ProjectApi from '@/api/data-label/project'
import type { ProjectRespVO, SpecRespVO } from '@/api/data-label/project'
import * as UserApi from '@/api/system/user'
import type { UserVO } from '@/api/system/user'
import { dateFormatter } from '@/utils/formatTime'
import { uploadToBos } from '@/utils/bosUpload'
import { useUserStore } from '@/store/modules/user'
import { useUserNickname } from '@/hooks/web/useUserNickname'

defineOptions({ name: 'DataLabelRequirementList' })

const { t } = useI18n()
const message = useMessage()
const userStore = useUserStore()
const router = useRouter()
const { getUserNickname, loadUserNicknameMap } = useUserNickname()

const loading = ref(true)
const total = ref(0)
const list = ref<RequirementRespVO[]>([])
const queryParams = reactive<RequirementApi.RequirementPageReqVO>({
  pageNo: 1,
  pageSize: 10,
  name: '',
  status: '',
  requesterUserId: ''
})
const queryFormRef = ref<FormInstance>()

/** 项目列表（下拉用） */
const projectList = ref<ProjectRespVO[]>([])
/** 项目编码 → 规范列表 缓存 */
const specListMap = reactive<Record<string, SpecRespVO[]>>({})
/** 项目编码 → 规范加载状态 */
const specLoadingMap = reactive<Record<string, boolean>>({})
/** 用户列表（需求人下拉用） */
const userList = ref<UserVO[]>([])

/** 加载用户精简列表（需求人下拉） */
const loadUserList = async () => {
  if (userList.value.length > 0) return
  try {
    userList.value = (await UserApi.getSimpleUserList()) || []
  } catch {
    /* ignore */
  }
}

/** 加载项目列表 */
const loadProjectList = async () => {
  try {
    const res = await ProjectApi.getProjectPage({ pageNo: 1, pageSize: 100, status: '' })
    projectList.value = res.data?.list || []
  } catch {
    /* ignore */
  }
}

/** 加载某项目的规范列表 */
const loadSpecs = async (projectCode: string) => {
  if (specListMap[projectCode]) return
  specLoadingMap[projectCode] = true
  try {
    const project = projectList.value.find((p) => p.code === projectCode)
    if (project?.specs) {
      specListMap[projectCode] = project.specs
    } else {
      specListMap[projectCode] = []
    }
  } finally {
    specLoadingMap[projectCode] = false
  }
}

/** 项目下拉变更 → 加载规范 */
const handleProjectChange = (index: number) => {
  const item = form.projects[index]
  item.specId = null
  if (item.projectCode) {
    loadSpecs(item.projectCode)
  }
}

/** 项目编码 → 名称 */
const getProjectName = (projectCode: string): string => {
  return projectList.value.find((p) => p.code === projectCode)?.name || `#${projectCode}`
}

/** 获取规范名称(版本) */
const getSpecName = (projectCode: string, specId: number): string => {
  const specs = specListMap[projectCode] || []
  const spec = specs.find((s) => s.id === specId)
  if (spec) {
    return `${spec.name} (${spec.version})`
  }
  return `#${specId}`
}

/** 状态 → Tag 类型 */
const statusTagType = (status: string): 'success' | 'warning' | 'info' | 'danger' | 'primary' => {
  const map: Record<string, 'success' | 'warning' | 'info' | 'danger' | 'primary'> = {
    CREATED: 'primary',
    RUNNING: 'success',
    COMPLETED: 'info',
    CLOSED: 'danger'
  }
  return map[status] || 'info'
}

/** 状态 → 显示文本 */
const statusLabel = (status: string): string => {
  const map: Record<string, string> = {
    CREATED: t('dataLabelRequirement.statusCreated'),
    RUNNING: t('dataLabelRequirement.statusRunning'),
    COMPLETED: t('dataLabelRequirement.statusCompleted'),
    CLOSED: t('dataLabelRequirement.statusClosed')
  }
  return map[status] || status
}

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
    const res = await RequirementApi.getRequirementPage(queryParams)
    list.value = res.data?.list || []
    total.value = res.data?.total || 0
    // 加载关联项目的规范信息
    await loadRelatedSpecs()
  } finally {
    loading.value = false
  }
}

/** 加载列表中关联项目的规范信息 */
const loadRelatedSpecs = async () => {
  const projectCodes = new Set<string>()
  list.value.forEach((req) => {
    req.projects?.forEach((p) => {
      if (p.projectCode) projectCodes.add(p.projectCode)
    })
  })
  if (projectCodes.size === 0) return
  // 如果项目列表未加载，先加载
  if (projectList.value.length === 0) {
    await loadProjectList()
  }
  // 批量加载规范
  await Promise.all(Array.from(projectCodes).map((code) => loadSpecs(code)))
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

/** 发布需求 */
const handlePublish = async (row: RequirementRespVO) => {
  await RequirementApi.publishRequirement({ requirementId: row.id })
  message.success(t('dataLabelRequirement.publishSuccess'))
  getList()
}

/** 完结需求 */
const handleComplete = async (row: RequirementRespVO) => {
  await RequirementApi.completeRequirement({ requirementId: row.id })
  message.success(t('dataLabelRequirement.completeSuccess'))
  getList()
}

/** 查看需求下的 Clip 列表 */
const handleViewClips = (row: RequirementRespVO) => {
  router.push({
    path: '/data-labeling/taskManage/clip',
    query: { requirementId: row.id, requirementName: row.name }
  })
}

/** 数据挖掘：跳转数据搜索页，携带需求上下文供目标页展示来源提示 */
const handleMining = (row: RequirementRespVO) => {
  router.push({ path: '/data-mining/search', query: { requirementId: row.id, requirementName: row.name } })
}

/** 新建/编辑弹窗 */
const dialogVisible = ref(false)
const submitLoading = ref(false)
const deleteLoading = ref(false)
const isEdit = ref(false)
const editId = ref<number | null>(null)
const formRef = ref<FormInstance>()

interface ProjectRow {
  projectCode: string | null
  specId: number | null
}

const form = reactive({
  name: '',
  requesterUserId: '',
  description: '',
  attachmentUrl: '',
  attachmentFileName: '',
  startTime: '',
  deliveryTime: '',
  projects: [{ projectCode: null, specId: null }] as ProjectRow[]
})

const formRules = computed<FormRules>(() => ({
  name: [
    { required: true, message: t('dataLabelRequirement.dialog.nameRequired'), trigger: 'blur' }
  ],
  requesterUserId: [
    {
      required: true,
      message: t('dataLabelRequirement.dialog.requesterRequired'),
      trigger: 'change'
    }
  ]
}))

const resetForm = () => {
  form.name = ''
  form.requesterUserId = ''
  form.description = ''
  form.attachmentUrl = ''
  form.attachmentFileName = ''
  form.startTime = ''
  form.deliveryTime = ''
  form.projects = [{ projectCode: null, specId: null }]
}

/** 需求附件上传（BOS STS 直传，存 bos:// 地址随表单提交） */
const attachmentUploading = ref(false)

const handleAttachmentChange = async (uploadFile: UploadFile) => {
  if (!uploadFile.raw) return
  form.attachmentFileName = uploadFile.name
  attachmentUploading.value = true
  try {
    // 上传路径：system-file/requirement/
    const result = await uploadToBos(uploadFile.raw, 'system-file/requirement/')
    // 存储 bos:// 格式（BOS 内部引用规范）
    form.attachmentUrl = result.bosPath
    message.success(t('dataLabelRequirement.dialog.attachmentUploadSuccess'))
  } catch (e: any) {
    form.attachmentFileName = ''
    form.attachmentUrl = ''
    message.error(t('dataLabelRequirement.dialog.attachmentUploadFailed') + (e.message || ''))
  } finally {
    attachmentUploading.value = false
  }
}

/** 清空附件 */
const handleAttachmentClear = () => {
  form.attachmentFileName = ''
  form.attachmentUrl = ''
}

/** 从 BOS 地址提取附件文件名（去掉时间戳前缀） */
const getFileNameFromBosPath = (bosPath: string): string => {
  const key = bosPath.replace(/^bos:\/\/[^/]+\//, '')
  const fileName = key.split('/').pop() || ''
  return fileName.replace(/^\d{8}_\d{6}_/, '')
}

const addProjectRow = () => {
  form.projects.push({ projectCode: null, specId: null })
}

const removeProjectRow = (index: number) => {
  form.projects.splice(index, 1)
}

const openCreateDialog = () => {
  resetForm()
  // 默认填充当前登录人
  form.requesterUserId = userStore.user.nickname || String(userStore.user.id)
  isEdit.value = false
  editId.value = null
  loadProjectList()
  loadUserList()
  dialogVisible.value = true
}

const openEditDialog = (row: RequirementRespVO) => {
  form.name = row.name
  form.requesterUserId = row.requesterUserId
  form.description = row.description || ''
  form.attachmentUrl = row.attachmentUrl || ''
  form.attachmentFileName = form.attachmentUrl ? getFileNameFromBosPath(form.attachmentUrl) : ''
  form.startTime = row.startTime || ''
  form.deliveryTime = row.deliveryTime || ''
  form.projects = row.projects?.length
    ? row.projects.map((p) => ({ projectCode: p.projectCode, specId: p.specId }))
    : [{ projectCode: null, specId: null }]
  // 加载项目列表和已选项目的规范列表
  loadProjectList()
  loadUserList()
  form.projects.forEach((item) => {
    if (item.projectCode) loadSpecs(item.projectCode)
  })
  isEdit.value = true
  editId.value = row.id
  dialogVisible.value = true
}

/** 校验关联项目 */
const validateProjects = (): boolean => {
  for (const item of form.projects) {
    if (!item.projectCode) {
      message.warning(t('dataLabelRequirement.dialog.selectProject'))
      return false
    }
    if (!item.specId) {
      message.warning(t('dataLabelRequirement.dialog.selectSpec'))
      return false
    }
  }
  return true
}

const handleSubmit = async () => {
  if (!formRef.value) return
  try {
    await formRef.value.validate()
  } catch {
    return
  }
  if (!validateProjects()) return
  submitLoading.value = true
  try {
    const projects = form.projects.map((p) => ({ projectCode: p.projectCode!, specId: p.specId! }))
    if (isEdit.value && editId.value !== null) {
      await RequirementApi.updateRequirement({
        requirementId: editId.value,
        name: form.name,
        requesterUserId: form.requesterUserId,
        description: form.description,
        attachmentUrl: form.attachmentUrl,
        startTime: form.startTime || undefined,
        deliveryTime: form.deliveryTime || undefined,
        projects
      })
      message.success(t('dataLabelRequirement.dialog.updateSuccess'))
    } else {
      await RequirementApi.createRequirement({
        name: form.name,
        requesterUserId: form.requesterUserId,
        description: form.description,
        attachmentUrl: form.attachmentUrl,
        startTime: form.startTime || undefined,
        deliveryTime: form.deliveryTime || undefined,
        projects
      })
      message.success(t('dataLabelRequirement.dialog.createSuccess'))
    }
    dialogVisible.value = false
    getList()
  } finally {
    submitLoading.value = false
  }
}

const handleDelete = async () => {
  if (editId.value === null) return
  deleteLoading.value = true
  try {
    await RequirementApi.deleteRequirement({ requirementId: editId.value })
    message.success(t('dataLabelRequirement.dialog.deleteSuccess'))
    dialogVisible.value = false
    getList()
  } finally {
    deleteLoading.value = false
  }
}

onMounted(() => {
  getList()
  loadUserNicknameMap()
})
</script>
