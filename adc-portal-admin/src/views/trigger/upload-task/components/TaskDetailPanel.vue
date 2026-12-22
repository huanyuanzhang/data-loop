<template>
  <div class="task-detail-panel">
    <div v-if="row" class="detail-layout">
      <!-- 左侧：任务信息 + 上传策略 + STS 元数据 -->
      <div class="detail-left">
        <div class="section-title">任务信息</div>
        <div class="kv-row">
          <div class="kv-label">Task ID</div>
          <div class="kv-value mono">{{ row.taskId || '-' }}</div>
        </div>
        <div class="kv-row">
          <div class="kv-label">Event ID</div>
          <div class="kv-value mono">{{ row.eventId || '-' }}</div>
        </div>
        <div class="kv-row">
          <div class="kv-label">VIN码</div>
          <div class="kv-value">{{ row.vehicleId || '-' }}</div>
        </div>
        <div class="kv-row">
          <div class="kv-label">优先级</div>
          <div class="kv-value">
            <el-tag class="portal-status-chip" :type="getPriorityTagType(row.uploadPriority)" size="small">
              {{
                getDictLabel(DICT_TYPE.TRIGGER_PRIORITY, row.uploadPriority) ||
                  row.uploadPriority ||
                  '-'
              }}
            </el-tag>
          </div>
        </div>
        <div class="kv-row">
          <div class="kv-label">任务状态</div>
          <div class="kv-value status-value">
            <el-tag class="portal-status-chip" :type="getStatusTagType(row.taskStatus)" size="small">
              {{
                getDictLabel(DICT_TYPE.TRIGGER_UPLOAD_TASK_STATUS, row.taskStatus) ||
                  row.taskStatus ||
                  '-'
              }}
            </el-tag>
            <el-button
              v-if="row.taskStatus === 'completed'"
              link
              type="primary"
              @click="handleViewTriggerData"
            >
              查看
            </el-button>
          </div>
        </div>
        <div class="kv-row">
          <div class="kv-label">文件总数</div>
          <div class="kv-value">{{ row.totalFiles ?? 0 }}</div>
        </div>
        <div class="kv-row">
          <div class="kv-label">已完成</div>
          <div class="kv-value">{{ row.completedFiles ?? 0 }}</div>
        </div>
        <div class="kv-row">
          <div class="kv-label">失败</div>
          <div class="kv-value">
            <span :class="{ 'failed-text': row.failedFiles > 0 }">{{ row.failedFiles ?? 0 }}</span>
          </div>
        </div>
        <div class="kv-row">
          <div class="kv-label">创建人</div>
          <div class="kv-value">{{ row.creator || '-' }}</div>
        </div>
        <div class="kv-row">
          <div class="kv-label">创建时间</div>
          <div class="kv-value">{{ formatDate(row.createTime) || '-' }}</div>
        </div>
        <div class="kv-row">
          <div class="kv-label">更新人</div>
          <div class="kv-value">{{ row.updater || '-' }}</div>
        </div>
        <div class="kv-row">
          <div class="kv-label">更新时间</div>
          <div class="kv-value">{{ formatDate(row.updateTime) || '-' }}</div>
        </div>
        <div class="kv-row">
          <div class="kv-label">完成时间</div>
          <div class="kv-value">{{ formatDate(row.completedAt) || '-' }}</div>
        </div>

        <div class="section-title section-title--gap">上传策略</div>
        <JsonCodeBlock
          v-if="row.uploadStrategyJson && Object.keys(row.uploadStrategyJson).length > 0"
          :model-value="row.uploadStrategyJson"
          readonly
          title="上传策略"
        />
        <span v-else class="empty-text">暂无</span>

        <div class="section-title section-title--gap">STS 元数据</div>
        <JsonCodeBlock
          v-if="row.stsMetaJson && Object.keys(row.stsMetaJson).length > 0"
          :model-value="row.stsMetaJson"
          readonly
          title="STS 元数据"
        />
        <span v-else class="empty-text">暂无</span>
      </div>

      <!-- 右侧：上传文件列表 -->
      <div class="detail-right">
        <div class="section-title">上传文件</div>
        <!-- 文件筛选 -->
        <el-form :inline="true" class="file-filter-form" :model="fileQueryParams">
          <el-form-item label="文件名" prop="fileName">
            <el-input
              v-model="fileQueryParams.fileName"
              placeholder="模糊匹配"
              clearable
              @keyup.enter="handleFileQuery"
              class="!w-180px"
            />
          </el-form-item>
          <el-form-item label="文件类型" prop="dataType">
            <el-select
              v-model="fileQueryParams.dataType"
              placeholder="全部类型"
              clearable
              class="!w-130px"
            >
              <el-option
                v-for="opt in getStrDictOptions(DICT_TYPE.TRIGGER_FILE_TYPE)"
                :key="opt.value"
                :label="opt.label"
                :value="opt.value"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="上传状态" prop="uploadStatus">
            <el-select
              v-model="fileQueryParams.uploadStatus"
              placeholder="全部状态"
              clearable
              multiple
              collapse-tags
              :max-collapse-tags="1"
              class="!w-180px"
            >
              <el-option
                v-for="opt in getStrDictOptions(DICT_TYPE.TRIGGER_UPLOAD_FILE_STATUS)"
                :key="opt.value"
                :label="opt.label"
                :value="opt.value"
              />
            </el-select>
          </el-form-item>
          <el-form-item>
            <el-button type="primary" size="small" @click="handleFileQuery">查询</el-button>
            <el-button size="small" @click="resetFileQuery">重置</el-button>
          </el-form-item>
        </el-form>
        <el-table v-loading="fileLoading" :data="fileList" border size="small" class="file-table">
          <el-table-column label="文件名" prop="fileName" min-width="180" show-overflow-tooltip>
            <template #default="scope">
              <span class="mono">{{ scope.row.fileName || '-' }}</span>
            </template>
          </el-table-column>
          <el-table-column label="大小" align="center" width="90">
            <template #default="scope">
              {{ formatFileSize(scope.row.fileSize) }}
            </template>
          </el-table-column>
          <el-table-column label="类型" align="center" prop="fileType" width="90">
            <template #default="scope">
              <el-tag class="portal-status-chip" size="small" :type="getFileTypeTagType(scope.row.fileType)">
                {{
                  getDictLabel(DICT_TYPE.TRIGGER_FILE_TYPE, scope.row.fileType) ||
                    scope.row.fileType ||
                    '-'
                }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="上传状态" align="center" width="100">
            <template #default="scope">
              <el-tag class="portal-status-chip" :type="getFileStatusTagType(scope.row.uploadStatus)" size="small">
                {{
                  getDictLabel(DICT_TYPE.TRIGGER_UPLOAD_FILE_STATUS, scope.row.uploadStatus) ||
                    scope.row.uploadStatus ||
                    '-'
                }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column
            label="OSS Bucket"
            prop="ossBucket"
            min-width="120"
            show-overflow-tooltip
          >
            <template #default="scope">
              <span class="mono">{{ scope.row.ossBucket || '-' }}</span>
            </template>
          </el-table-column>
          <el-table-column label="OSS Key" prop="ossKey" min-width="200" show-overflow-tooltip>
            <template #default="scope">
              <span class="mono">{{ scope.row.ossKey || '-' }}</span>
            </template>
          </el-table-column>
          <el-table-column label="ETag" prop="etag" min-width="100" show-overflow-tooltip>
            <template #default="scope">
              <span class="mono">{{ scope.row.etag || '-' }}</span>
            </template>
          </el-table-column>
          <el-table-column
            label="错误信息"
            prop="errorMessage"
            min-width="140"
            show-overflow-tooltip
          >
            <template #default="scope">
              <span :class="{ 'failed-text': scope.row.errorMessage }">{{
                scope.row.errorMessage || '-'
              }}</span>
            </template>
          </el-table-column>
          <el-table-column
            label="完成时间"
            align="center"
            prop="completedTime"
            min-width="150"
            show-overflow-tooltip
          >
            <template #default="scope">
              {{ formatDate(scope.row.completedTime) || '-' }}
            </template>
          </el-table-column>
        </el-table>
        <Pagination
          :total="fileTotal"
          v-model:page="fileQueryParams.pageNo"
          v-model:limit="fileQueryParams.pageSize"
          @pagination="getFileList"
          :small="true"
        />
      </div>
    </div>
    <div v-else class="empty-state">
      <el-empty description="请选择上方列表中的任务查看详情" />
    </div>
  </div>
</template>

<script lang="ts" setup>
import type { UploadTaskRespVO } from '@/api/trigger/uploadTask'
import * as UploadFileApi from '@/api/trigger/uploadFile'
import type { UploadFileRespVO, UploadFilePageParam } from '@/api/trigger/uploadFile'
import { DICT_TYPE, getDictLabel, getDictOptions, getStrDictOptions } from '@/utils/dict'
import type { DictDataType } from '@/utils/dict'
import { formatDate } from '@/utils/formatTime'
import { formatFileSize } from '@/utils/file'
import { useRouter } from 'vue-router'

defineOptions({ name: 'TriggerTaskDetailPanel' })

const props = defineProps<{
  row: UploadTaskRespVO | null
}>()
const router = useRouter()

/** 跳转到 Trigger 数据页查看当前任务的入湖数据 */
const handleViewTriggerData = () => {
  if (!props.row) return
  router.push({
    path: '/data/trigger',
    query: {
      taskId: props.row.taskId,
      eventId: props.row.eventId
    }
  })
}

type TagType = 'warning' | 'primary' | 'success' | 'info' | 'danger' | undefined

const getStatusTagType = (status: string): TagType => {
  const options = getDictOptions(DICT_TYPE.TRIGGER_UPLOAD_TASK_STATUS)
  const option = options.find((opt: DictDataType) => String(opt.value) === String(status))
  return (option?.colorType as TagType) || 'info'
}

const getPriorityTagType = (priority: string): TagType => {
  const options = getDictOptions(DICT_TYPE.TRIGGER_PRIORITY)
  const option = options.find((opt: DictDataType) => String(opt.value) === String(priority))
  return (option?.colorType as TagType) || 'info'
}

const getFileTypeTagType = (status: string): TagType => {
  const options = getDictOptions(DICT_TYPE.TRIGGER_FILE_TYPE)
  const option = options.find((opt: DictDataType) => String(opt.value) === String(status))
  return (option?.colorType as TagType) || 'info'
}

const getFileStatusTagType = (status: string): TagType => {
  const options = getDictOptions(DICT_TYPE.TRIGGER_UPLOAD_FILE_STATUS)
  const option = options.find((opt: DictDataType) => String(opt.value) === String(status))
  return (option?.colorType as TagType) || 'info'
}

// ===== 上传文件列表 =====
const fileLoading = ref(false)
const fileTotal = ref(0)
const fileList = ref<UploadFileRespVO[]>([])
const fileQueryParams = reactive<UploadFilePageParam>({
  pageNo: 1,
  pageSize: 10,
  taskId: '',
  fileName: '',
  dataType: '',
  uploadStatus: []
})

/** 加载文件列表 */
const getFileList = async () => {
  if (!props.row?.taskId) {
    fileList.value = []
    fileTotal.value = 0
    return
  }
  fileLoading.value = true
  try {
    fileQueryParams.taskId = props.row.taskId
    const data = await UploadFileApi.getUploadFilePage(fileQueryParams)
    fileList.value = data.list
    fileTotal.value = data.total
  } finally {
    fileLoading.value = false
  }
}

/** 文件搜索 */
const handleFileQuery = () => {
  fileQueryParams.pageNo = 1
  getFileList()
}

/** 文件重置 */
const resetFileQuery = () => {
  fileQueryParams.fileName = ''
  fileQueryParams.dataType = ''
  fileQueryParams.uploadStatus = []
  fileQueryParams.pageNo = 1
  getFileList()
}

// 监听任务变化,重新加载文件列表
watch(
  () => props.row?.taskId,
  (val) => {
    if (val) {
      // 重置筛选条件
      fileQueryParams.fileName = ''
      fileQueryParams.dataType = ''
      fileQueryParams.uploadStatus = []
      fileQueryParams.pageNo = 1
      getFileList()
    } else {
      fileList.value = []
      fileTotal.value = 0
    }
  },
  { immediate: true }
)

defineExpose({ getFileList })
</script>

<style scoped>
.task-detail-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.detail-layout {
  display: flex;
  gap: var(--app-space-16);
  height: 100%;
}

.detail-left {
  flex: 0 0 22%;
  width: 22%;
  overflow-y: auto;
  padding-right: var(--app-space-8);
}

.detail-right {
  flex: 1 1 auto;
  min-width: 0;
  overflow-y: auto;
  border-left: 1px solid var(--app-color-border-secondary, var(--app-color-border-secondary));
  padding-left: var(--app-space-16);
}

.section-title {
  font-weight: 700;
  font-size: var(--app-font-size);
  margin-bottom: var(--app-space-12);
  padding-bottom: var(--app-space-8);
  border-bottom: 1px solid var(--app-color-border, var(--app-color-border));
}

.section-title--gap {
  margin-top: var(--app-space-20);
}

.kv-row {
  display: grid;
  grid-template-columns: 90px 1fr;
  gap: var(--app-space-8);
  padding: var(--app-space-8) 0;
  border-bottom: 1px solid var(--app-color-border-secondary, var(--app-color-border-secondary));
}

.kv-row:last-child {
  border-bottom: 0;
}

.kv-label {
  color: var(--app-color-text-tertiary, var(--app-color-text-tertiary));
  font-size: var(--app-font-size-sm);
  font-weight: 600;
}

.kv-value {
  word-break: break-all;
  font-size: var(--app-font-size-description);
}

.status-value {
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
}

.mono {
  font-family: var(--app-font-mono);
  font-size: var(--app-font-size-sm);
}

.json-block {
  margin: 0 0 var(--app-space-12);
  padding: var(--app-space-8);
  background: var(--app-color-fill-tertiary, var(--app-color-bg-container));
  border-radius: var(--app-radius);
  font-family: var(--app-font-mono);
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-secondary, var(--app-color-text-secondary));
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 200px;
  overflow-y: auto;
}

.file-filter-form {
  margin-bottom: var(--app-space-8);
  margin-top: calc(-1 * var(--app-space-4));
}

.file-filter-form :deep(.el-form-item) {
  margin-bottom: var(--app-space-8);
}

.file-table {
  margin-bottom: var(--app-space-8);
}

.failed-text {
  color: var(--app-color-error, var(--app-color-error));
  font-weight: 600;
}

.empty-state {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
}

.empty-text {
  color: var(--app-color-text-tertiary, var(--app-color-text-tertiary));
  font-size: var(--app-font-size-sm);
  padding: var(--app-space-12) 0;
}

@media (max-width: 1160px) {
  .detail-layout {
    flex-direction: column;
  }
  .detail-left {
    flex: 1 1 auto;
    width: 100%;
  }
}
</style>
