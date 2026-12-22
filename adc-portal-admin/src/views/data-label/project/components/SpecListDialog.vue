<template>
  <AppDialog
    :model-value="visible"
    @update:model-value="(val) => emit('update:visible', val)"
    :title="dialogTitle"
    width="1000px"
    destroy-on-close
    @close="handleClose"
  >
    <!-- 顶部上传新规范表单（垂直布局） -->
    <el-form
      ref="uploadFormRef"
      :model="uploadForm"
      :rules="uploadFormRules"
      label-width="100px"
      label-position="right"
    >
      <el-form-item :label="t('dataLabelProject.specDialog.specFile')">
        <el-upload
          :auto-upload="false"
          :show-file-list="false"
          :on-change="handleFileChange"
          accept=".pdf,.doc,.docx,.md,.txt"
        >
          <el-input
            v-model="uploadForm.fileName"
            :placeholder="t('dataLabelProject.specDialog.specFilePlaceholder')"
            readonly
            clearable
            @clear="handleFileClear"
          >
            <template #append>
              <el-button :loading="fileUploading">
                <Icon icon="ep:upload-filled" />
              </el-button>
            </template>
            <template #prefix>
              <Icon icon="ep:document" />
            </template>
          </el-input>
        </el-upload>
      </el-form-item>

      <el-row :gutter="16">
        <el-col :span="14">
          <el-form-item :label="t('dataLabelProject.specDialog.name')" prop="name">
            <el-input
              v-model="uploadForm.name"
              :placeholder="t('dataLabelProject.specDialog.namePlaceholder')"
              clearable
              maxlength="128"
              show-word-limit
            />
          </el-form-item>
        </el-col>
        <el-col :span="10">
          <el-form-item :label="t('dataLabelProject.specDialog.version')" prop="version">
            <el-input
              v-model="uploadForm.version"
              :placeholder="t('dataLabelProject.specDialog.versionPlaceholder')"
              clearable
              maxlength="32"
            />
          </el-form-item>
        </el-col>
      </el-row>

      <el-form-item :label="t('dataLabelProject.specDialog.description')" prop="description">
        <el-input
          v-model="uploadForm.description"
          type="textarea"
          :rows="2"
          :autosize="{ minRows: 2, maxRows: 4 }"
          maxlength="512"
          show-word-limit
        />
      </el-form-item>

      <el-form-item>
        <el-button type="primary" :loading="uploadLoading" @click="handleUploadSubmit">
          <Icon icon="ep:upload" class="mr-5px" />
          {{ t('dataLabelProject.specDialog.btnUpload') }}
        </el-button>
        <el-button :disabled="uploadLoading" @click="resetUploadForm">重置</el-button>
      </el-form-item>
    </el-form>

    <el-divider content-position="left">
      <span style="font-weight: 500; color: var(--app-color-text)">已上传规范</span>
    </el-divider>

    <el-table v-loading="tableLoading" :data="specList" border>
      <el-table-column
        :label="t('dataLabelProject.specDialog.tableColumn.name')"
        align="center"
        prop="name"
        min-width="140"
        show-overflow-tooltip
      />
      <el-table-column
        :label="t('dataLabelProject.specDialog.tableColumn.version')"
        align="center"
        prop="version"
        width="100"
      />
      <el-table-column
        :label="t('dataLabelProject.specDialog.tableColumn.specUrl')"
        align="center"
        prop="specUrl"
        min-width="320"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          <el-link
            v-if="row.specUrl"
            :href="row.specUrl"
            target="_blank"
            type="primary"
            :underline="false"
          >
            <Icon icon="ep:link" class="mr-4px" />
            {{ row.specUrl }}
          </el-link>
          <span v-else>-</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelProject.specDialog.tableColumn.description')"
        align="center"
        prop="description"
        min-width="140"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          <span>{{ row.description || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelProject.specDialog.tableColumn.createBy')"
        align="center"
        prop="createBy"
        width="90"
      />
      <el-table-column
        :label="t('dataLabelProject.specDialog.tableColumn.createTime')"
        align="center"
        prop="createTime"
        width="160"
        :formatter="dateFormatter"
      />
      <el-table-column
        :label="t('dataLabelProject.specDialog.tableColumn.action')"
        align="center"
        width="80"
        fixed="right"
      >
        <template #default="{ row }">
          <el-button link type="danger" @click="handleDelete(row)">
            {{ t('dataLabelProject.specDialog.btnDelete') }}
          </el-button>
        </template>
      </el-table-column>
    </el-table>

    <template #footer>
      <el-button @click="handleClose">
        {{ t('dataLabelProject.specDialog.btnClose') }}
      </el-button>
    </template>
  </AppDialog>
</template>

<script lang="ts" setup>
import AppDialog from '@/components/AppDialog/index.vue'
import { ref, reactive, watch, computed } from 'vue'
import type { FormInstance, FormRules, UploadFile } from 'element-plus'
import * as ProjectApi from '@/api/data-label/project'
import type { SpecRespVO } from '@/api/data-label/project'
import { dateFormatter } from '@/utils/formatTime'
import { uploadToBos } from '@/utils/bosUpload'

defineOptions({ name: 'DataLabelProjectSpecListDialog' })

const props = defineProps<{
  visible: boolean
  /** 项目主键ID（仅用于内部记录） */
  projectId?: number
  /** 项目编码（用于规范上传/删除接口与 BOS 路径） */
  projectCode?: string
  projectName?: string
}>()

const emit = defineEmits<{
  'update:visible': [val: boolean]
  updated: []
}>()

const { t } = useI18n()
const message = useMessage()

const dialogTitle = computed(
  () => `${t('dataLabelProject.specDialog.title')} - ${t('dataLabelProject.specDialog.subtitle')}：${props.projectName || ''}`
)

/** 规范列表（取自父页面传入的 specs 字段） */
const specList = ref<SpecRespVO[]>([])
const tableLoading = ref(false)

/** 上传表单 */
const uploadFormRef = ref<FormInstance>()
const uploadLoading = ref(false)
const fileUploading = ref(false)
const selectedFile = ref<File | null>(null)
const uploadForm = reactive({
  name: '',
  version: '',
  specUrl: '',
  fileName: '',
  description: ''
})
const uploadFormRules = computed<FormRules>(() => ({
  name: [
    { required: true, message: t('dataLabelProject.specDialog.nameRequired'), trigger: 'blur' }
  ],
  version: [
    { required: true, message: t('dataLabelProject.specDialog.versionRequired'), trigger: 'blur' }
  ]
  // 说明：文件是否上传由 handleUploadSubmit 中
  //   if (!uploadForm.specUrl) { message.warning('请先上传规范文件') }
  // 统一判断。不在 rules 里加 fileName 必填，因为 el-form-item > el-upload > el-input
  // 嵌套结构在表单重置时会让校验状态错乱（报红字），且 specUrl 才是真正的来源。
}))

/** 文件选择回调：触发 BOS 上传 */
const handleFileChange = async (uploadFile: UploadFile) => {
  if (!uploadFile.raw) return
  // 校验：项目编码必填才能上传规范
  if (!props.projectCode) {
    message.warning('项目编码缺失，无法上传规范')
    return
  }
  selectedFile.value = uploadFile.raw
  uploadForm.fileName = uploadFile.name
  fileUploading.value = true
  try {
    // 上传路径：system-file/label_spec/{项目编码}/
    const specPrefix = `system-file/label_spec/${props.projectCode}/`
    const result = await uploadToBos(uploadFile.raw, specPrefix)
    // 存储 bos:// 格式到数据库（BOS 内部引用规范）
    uploadForm.specUrl = result.bosPath
    // 自动填充规范名称（去掉扩展名），仅在原名称为空时填入
    if (!uploadForm.name) {
      const nameWithoutExt = uploadFile.name.replace(/\.[^/.]+$/, '')
      uploadForm.name = nameWithoutExt
    }
    message.success('文件上传成功')
  } catch (e: any) {
    uploadForm.fileName = ''
    uploadForm.specUrl = ''
    selectedFile.value = null
    message.error('文件上传失败：' + (e.message || '未知错误'))
  } finally {
    fileUploading.value = false
  }
}

const handleFileClear = () => {
  uploadForm.fileName = ''
  uploadForm.specUrl = ''
  selectedFile.value = null
}

const resetUploadForm = () => {
  uploadForm.name = ''
  uploadForm.version = ''
  uploadForm.specUrl = ''
  uploadForm.fileName = ''
  uploadForm.description = ''
  selectedFile.value = null
  // 清除表单校验状态
  uploadFormRef.value?.clearValidate()
}

const handleUploadSubmit = async () => {
  if (!props.projectCode) {
    message.warning('项目编码缺失')
    return
  }
  if (!uploadFormRef.value) return
  try {
    await uploadFormRef.value.validate()
  } catch {
    message.warning('请完善表单信息')
    return
  }
  if (!uploadForm.specUrl) {
    message.warning('请先上传规范文件')
    return
  }
  uploadLoading.value = true
  try {
    await ProjectApi.uploadProjectSpec({
      projectCode: props.projectCode,
      name: uploadForm.name,
      version: uploadForm.version,
      specUrl: uploadForm.specUrl,
      description: uploadForm.description
    })
    message.success(t('dataLabelProject.specDialog.uploadSuccess'))
    resetUploadForm()
    emit('updated')
  } catch (e: any) {
    message.error('上传失败：' + (e?.message || '未知错误'))
  } finally {
    uploadLoading.value = false
  }
}

/** 删除 */
const handleDelete = async (row: SpecRespVO) => {
  try {
    await message.confirm(
      t('dataLabelProject.specDialog.deleteConfirmContent'),
      t('dataLabelProject.specDialog.deleteConfirmTitle')
    )
  } catch {
    return
  }
  if (!props.projectCode) return
  try {
    await ProjectApi.deleteProjectSpec({ projectCode: props.projectCode, specId: row.id })
    message.success(t('dataLabelProject.specDialog.deleteSuccess'))
    emit('updated')
  } catch (e: any) {
    message.error('删除失败：' + (e?.message || '未知错误'))
  }
}

const handleClose = () => {
  resetUploadForm()
  emit('update:visible', false)
}

/** 监听 projectCode 变化：仅在打开时重置表单 */
watch(
  () => [props.visible, props.projectCode],
  ([visible, projectCode]) => {
    if (visible && projectCode) {
      resetUploadForm()
    }
  }
)

// 暴露方法给父组件：刷新规范列表
defineExpose({
  setSpecs(specs: SpecRespVO[]) {
    specList.value = [...(specs || [])]
  }
})
</script>
