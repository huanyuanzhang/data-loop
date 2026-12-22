<template>
  <section aria-label="失败缺口记录">
    <DataTablePage
      title="失败缺口记录"
      description="Tagger FAILED 缺口行按 id 倒序展示，附最新尝试态与归属任务态；重新发起会清零连续失败计数并并入一个跨 Tagger 的 MANUAL RETRY 任务立即发起，删除仅作用于滞留行（无主或挂终态任务且无在途尝试）"
    >
      <template #filter>
        <el-form :model="query" inline label-width="100px" @submit.prevent="search">
          <el-form-item label="Tagger 编码">
            <el-input
              v-model="query.taggerCode"
              clearable
              placeholder="精确匹配"
              @keyup.enter="search"
            />
          </el-form-item>
          <el-form-item label="Clip 编号">
            <el-input
              v-model="query.clipNo"
              clearable
              placeholder="精确匹配"
              @keyup.enter="search"
            />
          </el-form-item>
          <el-form-item label="目标版本">
            <el-input
              v-model="query.targetVersion"
              clearable
              placeholder="精确匹配"
              @keyup.enter="search"
            />
          </el-form-item>
          <el-form-item label="尝试状态">
            <el-select v-model="query.attemptStatus" clearable placeholder="全部状态">
              <el-option v-for="item in attemptStatuses" :key="item" :label="item" :value="item" />
            </el-select>
          </el-form-item>
          <el-form-item label="错误码">
            <el-input
              v-model="query.errorCode"
              clearable
              placeholder="精确匹配，如 TIMEOUT"
              @keyup.enter="search"
            />
          </el-form-item>
          <el-form-item class="portal-filter-actions">
            <el-button type="primary" native-type="submit">查询</el-button>
            <el-button @click="reset">重置</el-button>
          </el-form-item>
        </el-form>
      </template>
      <template #toolbar>
        <div class="table-actions">
          <el-button
            type="primary"
            :loading="retrying"
            :disabled="!selectedRows.length"
            @click="batchRetry"
          >
            批量重新发起{{ selectedRows.length ? `（${selectedRows.length}）` : '' }}
          </el-button>
          <el-button
            type="danger"
            plain
            :loading="deleting"
            :disabled="!deletableSelectedRows.length"
            @click="batchDelete"
          >
            批量删除{{ deletableSelectedRows.length ? `（${deletableSelectedRows.length}）` : '' }}
          </el-button>
          <el-button :loading="loading" @click="refresh">刷新</el-button>
        </div>
      </template>
      <template #default="{ tableHeight }">
        <el-table
          ref="tableRef"
          v-loading="loading"
          :height="tableHeight"
          :data="rows"
          row-key="id"
          border
          @selection-change="handleSelectionChange"
        >
          <el-table-column type="selection" width="48" fixed="left" reserve-selection />
          <el-table-column label="ID" width="80" fixed="left">
            <template #default="{ row }">{{ row.id }}</template>
          </el-table-column>
          <el-table-column label="Clip 编号" min-width="150" show-overflow-tooltip>
            <template #default="{ row }">{{ row.clipNo || '-' }}</template>
          </el-table-column>
          <el-table-column label="Tagger 编码" min-width="150" show-overflow-tooltip>
            <template #default="{ row }">{{ row.taggerCode || '-' }}</template>
          </el-table-column>
          <el-table-column label="目标版本" width="110" show-overflow-tooltip>
            <template #default="{ row }">{{ row.targetVersion || '-' }}</template>
          </el-table-column>
          <el-table-column label="来源类型" width="110" show-overflow-tooltip>
            <template #default="{ row }">{{ row.sourceType || '-' }}</template>
          </el-table-column>
          <el-table-column label="失败次数" width="90">
            <template #default="{ row }">{{ row.failCount ?? 0 }}</template>
          </el-table-column>
          <el-table-column label="最新尝试" width="105">
            <template #default="{ row }">
              <el-tag
                v-if="row.attemptStatus"
                class="portal-status-chip"
                :type="attemptTagType(row.attemptStatus)"
                effect="light"
              >{{ row.attemptStatus }}</el-tag>
              <span v-else>-</span>
            </template>
          </el-table-column>
          <el-table-column label="错误码" min-width="120" show-overflow-tooltip>
            <template #default="{ row }">{{ row.attemptErrorCode || '-' }}</template>
          </el-table-column>
          <el-table-column label="归属任务" min-width="180">
            <template #default="{ row }">
              <span v-if="row.taskId" class="gap-task-cell">
                <span>#{{ row.taskId }}</span>
                <el-tag
                  class="portal-status-chip"
                  :type="taskTagType(row.taskStatus)"
                  effect="light"
                >{{ row.taskStatus || '-' }}</el-tag>
              </span>
            </template>
          </el-table-column>
          <el-table-column label="创建时间" min-width="165">
            <template #default="{ row }">{{ formatTime(row.createdAt) }}</template>
          </el-table-column>
          <el-table-column label="更新时间" min-width="165">
            <template #default="{ row }">{{ formatTime(row.updatedAt) }}</template>
          </el-table-column>
          <el-table-column label="操作" width="140" fixed="right">
            <template #default="{ row }">
              <el-button
                link
                type="primary"
                :disabled="retrying || deleting || row.attemptStatus === 'DISPATCHED'"
                title="存在在途尝试（DISPATCHED）时不能重新发起"
                @click="retryRow(row)"
              >重新发起</el-button>
              <el-button
                link
                type="danger"
                :disabled="retrying || deleting || !isStranded(row)"
                title="仅滞留行可删除：无主或挂终态任务且无在途尝试"
                @click="deleteRow(row)"
              >删除</el-button>
            </template>
          </el-table-column>
          <template #empty><el-empty description="暂无失败缺口记录" /></template>
        </el-table>
      </template>
      <template #pagination>
        <Pagination
          v-model:page="query.pageNum"
          v-model:limit="query.pageSize"
          :total="total"
          @pagination="load"
        />
      </template>
    </DataTablePage>
  </section>
</template>

<script setup lang="ts">
import DataTablePage from '@/components/DataTablePage/index.vue'
import type { ElTable } from 'element-plus'
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, onMounted, reactive, ref } from 'vue'
import {
  deleteTaggerFailedGap,
  getTaggerFailedGapPage,
  retryTaggerFailedGap,
  type TaggerFailedGapRowVO
} from '@/api/data/tagger'

const BATCH_MAX = 100
// 挂这些终态任务且无在途尝试的行才算滞留，可被删除
const TERMINAL_TASK_STATUSES = ['COMPLETED', 'COMPLETED_WITH_ERRORS', 'CLOSED']
const attemptStatuses = [
  'FAILED',
  'DISPATCHED',
  'RUNNING',
  'PENDING',
  'SUCCESS',
  'TIMEOUT',
  'CANCELLED',
  'SKIPPED'
]

const rows = ref<TaggerFailedGapRowVO[]>([])
const total = ref(0)
const loading = ref(false)
const retrying = ref(false)
const deleting = ref(false)
const selectedRows = ref<TaggerFailedGapRowVO[]>([])
const tableRef = ref<InstanceType<typeof ElTable>>()
// 清空选中同时清掉 reserve-selection 跨页保留的行
const clearSelection = () => {
  tableRef.value?.clearSelection()
  selectedRows.value = []
}
// 同一页面已有列表写入 URL 分页键，这里保持本地状态，避免互相覆盖
const query = reactive({
  taggerCode: '',
  clipNo: '',
  targetVersion: '',
  attemptStatus: '',
  errorCode: '',
  pageNum: 1,
  pageSize: 20
})

const formatTime = (value?: string | number) =>
  value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '-'

const isStranded = (row: TaggerFailedGapRowVO) =>
  !row.taskId ||
  (TERMINAL_TASK_STATUSES.includes(row.taskStatus || '') && row.attemptStatus !== 'DISPATCHED')

const deletableSelectedRows = computed(() => selectedRows.value.filter(isStranded))

const attemptTagType = (value?: string) =>
  value === 'SUCCESS'
    ? 'success'
    : ['FAILED', 'TIMEOUT'].includes(value || '')
      ? 'danger'
      : ['RUNNING', 'DISPATCHED'].includes(value || '')
        ? 'primary'
        : 'info'

const taskTagType = (value?: string) =>
  value === 'RUNNING'
    ? 'primary'
    : ['PAUSED', 'COMPLETED_WITH_ERRORS'].includes(value || '')
      ? 'warning'
      : value === 'COMPLETED'
        ? 'success'
        : 'info'

const load = async () => {
  loading.value = true
  try {
    const data = await getTaggerFailedGapPage({
      taggerCode: query.taggerCode.trim() || undefined,
      clipNo: query.clipNo.trim() || undefined,
      targetVersion: query.targetVersion.trim() || undefined,
      attemptStatus: query.attemptStatus || undefined,
      errorCode: query.errorCode.trim() || undefined,
      pageNum: query.pageNum,
      pageSize: query.pageSize
    })
    rows.value = data.rows
    total.value = data.total
  } finally {
    loading.value = false
  }
}

const search = () => {
  clearSelection()
  query.pageNum = 1
  load()
}

const reset = () => {
  clearSelection()
  Object.assign(query, {
    taggerCode: '',
    clipNo: '',
    targetVersion: '',
    attemptStatus: '',
    errorCode: '',
    pageNum: 1
  })
  load()
}

const refresh = () => {
  clearSelection()
  load()
}

const reloadAfterMutation = async () => {
  await load()
  if (!rows.value.length && query.pageNum > 1) {
    query.pageNum -= 1
    await load()
  }
}

const handleSelectionChange = (selection: TaggerFailedGapRowVO[]) => {
  selectedRows.value = selection
}

const confirmAction = (
  message: string,
  title: string,
  confirmButtonText: string,
  type: 'warning' | 'error'
) =>
  ElMessageBox.confirm(message, title, {
    type,
    confirmButtonText,
    cancelButtonText: '取消'
  })
    .then(() => true)
    .catch(() => false)

const doRetry = async (targets: TaggerFailedGapRowVO[]) => {
  if (!targets.length) return
  if (targets.length > BATCH_MAX) {
    ElMessage.warning(`单次最多重新发起 ${BATCH_MAX} 条，当前已选 ${targets.length} 条`)
    return
  }
  if (targets.some((row) => row.attemptStatus === 'DISPATCHED')) {
    ElMessage.warning('已选行存在在途尝试（DISPATCHED），请等待执行结束后再重新发起')
    return
  }
  const ok = await confirmAction(
    `将清零这 ${targets.length} 条缺口的连续失败计数，并合并进一个跨 Tagger 的 MANUAL RETRY 任务立即发起。`,
    '重新发起失败缺口',
    '确认发起',
    'warning'
  )
  if (!ok) return
  retrying.value = true
  try {
    const taskId = await retryTaggerFailedGap(targets.map((row) => row.id))
    ElMessage.success(
      taskId ? `已创建 RETRY 任务 #${taskId}，缺口已并入任务队列` : '已创建 RETRY 任务'
    )
    clearSelection()
    await reloadAfterMutation()
  } finally {
    retrying.value = false
  }
}

const doDelete = async (targets: TaggerFailedGapRowVO[]) => {
  if (!targets.length) return
  const stranded = targets.filter(isStranded)
  if (!stranded.length) {
    ElMessage.warning('仅滞留行可删除：无主或挂终态任务且无在途尝试')
    return
  }
  if (stranded.length > BATCH_MAX) {
    ElMessage.warning(`单次最多删除 ${BATCH_MAX} 条，当前已选 ${stranded.length} 条`)
    return
  }
  const skipped = targets.length - stranded.length
  const ok = await confirmAction(
    `将删除 ${stranded.length} 条滞留缺口行${skipped ? `（跳过 ${skipped} 条非滞留行）` : ''}。删除不改变状态行，连续失败计数按原语义延续。`,
    '删除失败缺口',
    '删除',
    'error'
  )
  if (!ok) return
  deleting.value = true
  try {
    const affected = await deleteTaggerFailedGap(stranded.map((row) => row.id))
    ElMessage.success(`已删除 ${affected ?? stranded.length} 条失败缺口`)
    clearSelection()
    await reloadAfterMutation()
  } finally {
    deleting.value = false
  }
}

const retryRow = (row: TaggerFailedGapRowVO) => doRetry([row])
const deleteRow = (row: TaggerFailedGapRowVO) => doDelete([row])
const batchRetry = () => doRetry(selectedRows.value)
const batchDelete = () => doDelete(selectedRows.value)

onMounted(load)
</script>

<style scoped lang="scss">
.gap-task-cell {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--app-space-6);
}
</style>
