<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import type { UploadFile, UploadFiles, UploadProps, UploadRawFile } from 'element-plus'
import AppDialog from '@/components/AppDialog/index.vue'
import { useMessage } from '@/hooks/web/useMessage'
import {
  importClipEvalConfig,
  previewClipEvalConfigImport,
  type ClipEvalConfigImportPreviewRow,
  type ClipEvalConfigImportResult
} from '@/api/logsim/scenario'

defineOptions({ name: 'ClipEvalConfigImportDialog' })

const message = useMessage()
const emit = defineEmits<{ imported: [] }>()
const visible = ref(false)
const submitting = ref(false)
const fileList = ref<UploadFile[]>([])
const file = ref<File>()
const preview = ref<ClipEvalConfigImportPreviewRow[]>()
const selections = reactive<Record<number, string[]>>({})
const result = ref<ClipEvalConfigImportResult>()
const error = ref('')
const manualCopy = ref('')

const matchedRows = computed(() =>
  (preview.value || []).filter((item) => item.candidates.length > 0)
)

const hasUnresolvedMatch = computed(() =>
  matchedRows.value.some(
    (item) => item.candidates.length > 1 && !selections[item.row]?.length
  )
)

const readyRows = computed(() =>
  matchedRows.value.flatMap((item) => {
    const keys = item.candidates.length === 1
      ? [item.candidates[0].key]
      : selections[item.row] || []
    return keys.map((key) => ({ row: item.row, key }))
  })
)

const failureReasons = computed(() => {
  const reasons = new Map<number, string>()
  if (result.value) {
    result.value.rows
      .filter((item) => item.status === 'FAILED')
      .forEach((item) => reasons.set(item.row, item.message || '导入失败'))
    return reasons
  }
  ;(preview.value || []).forEach((item) => {
    if (!item.candidates.length) reasons.set(item.row, item.message || '未找到匹配的数据')
    else if (item.candidates.length > 1 && !selections[item.row]?.length) {
      reasons.set(item.row, '匹配到多个候选，请选择要更新的数据')
    }
  })
  return reasons
})

const failedRows = computed(() =>
  result.value?.rows.filter((item) => item.status === 'FAILED') || []
)

const resetFileState = () => {
  file.value = undefined
  fileList.value = []
  preview.value = undefined
  result.value = undefined
  error.value = ''
  manualCopy.value = ''
  Object.keys(selections).forEach((key) => delete selections[Number(key)])
}

const open = () => {
  resetFileState()
  visible.value = true
}

const handleFileChange = (uploadFile: UploadFile, uploadFiles: UploadFiles) => {
  const raw = uploadFile.raw as UploadRawFile | undefined
  resetFileState()
  if (!raw) return
  file.value = raw
  fileList.value = uploadFiles.slice(-1)
}

const handleFileRemove: UploadProps['onRemove'] = () => {
  resetFileState()
}

const submit = async () => {
  if (
    !file.value
    || submitting.value
    || (preview.value && (!matchedRows.value.length || hasUnresolvedMatch.value))
  ) return
  submitting.value = true
  error.value = ''
  manualCopy.value = ''
  try {
    if (!preview.value) {
      preview.value = await previewClipEvalConfigImport(file.value)
    } else {
      result.value = await importClipEvalConfig(file.value, readyRows.value)
      if (result.value.updatedBags > 0) emit('imported')
    }
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '处理表格失败'
  } finally {
    submitting.value = false
  }
}

const escapeCell = (value: string) =>
  /["\t\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value

const copyFailures = async () => {
  const rows = (preview.value || []).flatMap((item) =>
    failureReasons.value.has(item.row)
      ? [[
          String(item.row),
          item.pingcode || '',
          item.identifier || '',
          item.config || '',
          failureReasons.value.get(item.row) || ''
        ]]
      : []
  )
  const text = [
    ['原表行号', 'PingCode编号', 'Clip编号', '评价配置', '失败原因'],
    ...rows
  ].map((row) => row.map(escapeCell).join('\t')).join('\n')
  try {
    await navigator.clipboard.writeText(text)
    message.success(`已复制 ${rows.length} 行，可粘贴到表格`)
  } catch {
    manualCopy.value = text
  }
}

const candidateLabel = (
  row: ClipEvalConfigImportPreviewRow,
  candidate: ClipEvalConfigImportPreviewRow['candidates'][number]
) => {
  const name = candidate.identifierName || candidate.key
  const sameName = row.candidates.some(
    (item) => item.key !== candidate.key && (item.identifierName || item.key) === name
  )
  return [name, candidate.pingcode, sameName && (candidate.bosUrl || candidate.key)]
    .filter(Boolean)
    .join(' · ')
}

const close = () => {
  if (!submitting.value) visible.value = false
}

const selectInputContent = (event: FocusEvent) => {
  if (event.target instanceof HTMLTextAreaElement) event.target.select()
}

defineExpose({ open })
</script>

<template>
  <AppDialog
    v-model="visible"
    title="导入评价配置"
    width="920px"
    destroy-on-close
    :loading="submitting"
  >
    <template v-if="result">
      <el-alert
        show-icon
        :closable="false"
        :type="failedRows.length ? (result.updatedBags > 0 ? 'warning' : 'error') : 'success'"
        :title="`写入 ${result.updatedBags} 条记录，失败 ${result.failedRows} 行`"
      />
      <el-input
        v-if="manualCopy"
        v-model="manualCopy"
        class="manual-copy"
        type="textarea"
        :rows="4"
        readonly
        @focus="selectInputContent"
      />
      <el-table border :data="result.rows" max-height="360px">
        <el-table-column prop="row" label="原表行号" width="88" />
        <el-table-column prop="pingcode" label="PingCode" width="140" show-overflow-tooltip />
        <el-table-column label="结果" width="88">
          <template #default="{ row }">{{ row.status === 'UPDATED' ? '已写入' : '失败' }}</template>
        </el-table-column>
        <el-table-column prop="message" label="说明" min-width="220" show-overflow-tooltip />
        <el-table-column label="Clip 编号" min-width="180" show-overflow-tooltip>
          <template #default="{ row }">{{ row.bagNames?.join('、') || row.scene || '-' }}</template>
        </el-table-column>
      </el-table>
    </template>

    <div v-else class="import-content">
      <el-alert
        type="info"
        show-icon
        :closable="false"
        title="上传 CSV 或 Excel 表格，表头须包含「评价配置」，以及「pingcode编号」「数据编号」或「Clip编号」中的一项。预览后确认写入。"
      />
      <el-upload
        :auto-upload="false"
        :disabled="submitting"
        :limit="1"
        accept=".csv,.xlsx,.xls"
        :file-list="fileList"
        :on-change="handleFileChange"
        :on-remove="handleFileRemove"
      >
        <el-button :disabled="submitting">
          <Icon icon="ep:upload" class="mr-4px" />选择文件
        </el-button>
      </el-upload>
      <el-alert v-if="error" type="error" show-icon :closable="false" :title="error" />
      <div v-if="failureReasons.size" class="failure-summary">
        <strong>{{ failureReasons.size }} 行待处理</strong>
        <el-button :disabled="submitting" @click="copyFailures">复制失败行</el-button>
      </div>
      <el-input
        v-if="manualCopy"
        v-model="manualCopy"
        type="textarea"
        :rows="4"
        readonly
        @focus="selectInputContent"
      />
      <el-table
        v-if="preview"
        border
        :data="preview"
        max-height="360px"
        empty-text="表格中没有可导入的记录"
      >
        <el-table-column prop="row" label="行号" width="70" />
        <el-table-column prop="pingcode" label="PingCode" width="140" show-overflow-tooltip />
        <el-table-column prop="identifier" label="Clip 编号" width="190" show-overflow-tooltip />
        <el-table-column label="匹配结果" min-width="340">
          <template #default="{ row }">
            <span v-if="!row.candidates.length" class="failure-text">
              {{ failureReasons.get(row.row) }}
            </span>
            <el-tooltip
              v-else-if="row.candidates.length === 1"
              :content="row.candidates[0].bosUrl || row.candidates[0].key"
              placement="top"
            >
              <span class="single-candidate">
                {{ row.candidates[0].identifierName || row.candidates[0].key }}
              </span>
            </el-tooltip>
            <el-select
              v-else
              v-model="selections[row.row]"
              multiple
              filterable
              clearable
              :disabled="submitting"
              :placeholder="failureReasons.get(row.row) || '选择一个或多个 Clip'"
            >
              <el-option
                v-for="candidate in row.candidates"
                :key="candidate.key"
                :label="candidateLabel(row, candidate)"
                :value="candidate.key"
              />
            </el-select>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <template #footer>
      <template v-if="result">
        <el-button v-if="failedRows.length" @click="copyFailures">复制失败行</el-button>
        <el-button type="primary" @click="close">关闭</el-button>
      </template>
      <template v-else>
        <el-button :disabled="submitting" @click="close">关闭</el-button>
        <el-button
          type="primary"
          :loading="submitting"
          :disabled="!file || Boolean(preview && (!matchedRows.length || hasUnresolvedMatch))"
          @click="submit"
        >{{ preview ? '确认导入' : '预览匹配' }}</el-button>
      </template>
    </template>
  </AppDialog>
</template>

<style scoped lang="scss">
.import-content {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-16);
}

.failure-summary {
  display: flex;
  align-items: center;
  gap: var(--app-space-12);

  strong {
    color: var(--app-color-error);
  }
}

.failure-text {
  color: var(--app-color-error);
}

.manual-copy {
  margin: var(--app-space-16) 0;
}

.single-candidate {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
