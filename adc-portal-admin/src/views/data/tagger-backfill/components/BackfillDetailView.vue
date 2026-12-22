<template>
  <section v-loading="loading" aria-label="补扫作业详情">
    <ContentWrap :title="`补扫作业 ${taskId}`">
      <template #title-prefix>
        <el-button
          class="detail-back-button"
          title="返回列表"
          aria-label="返回列表"
          @click="emit('back')"
        ><Icon icon="ep:arrow-left" /></el-button>
      </template>
      <template #title-suffix>
        <el-tag class="portal-status-chip" v-if="detail" :type="statusTag(detail.status)" effect="light">{{
          detail.status
        }}</el-tag>
      </template>
      <template #header>
        <div v-if="detail" class="detail-actions">
          <el-button
            v-if="detail.status === 'RUNNING'"
            type="warning"
            :loading="actionLoading"
            @click="pause"
          >暂停（仅停新发起）</el-button
          >
          <template v-else-if="detail.status === 'PAUSED'">
            <el-button type="success" :loading="actionLoading" @click="resume">恢复</el-button>
            <el-button type="danger" @click="openClose">结束（CLOSED）</el-button>
          </template>
          <el-tag class="portal-status-chip" v-else-if="isTerminal" type="info" effect="light">终态不可逆，无可用操作</el-tag>
          <el-tag class="portal-status-chip" v-else type="info" effect="light"
          >CREATED/READY：由调度器预估规模并启动后转 RUNNING</el-tag
          >
          <el-button :loading="loading" @click="load">刷新</el-button>
          <span class="auto-refresh"
          ><el-switch v-model="autoRefresh" />自动刷新（5s）</span
          >
        </div>
      </template>

      <template v-if="detail">
        <el-alert
          v-if="detail.endReason"
          :type="detail.endReason === 'VERSION_SUPERSEDED' ? 'error' : 'warning'"
          show-icon
          :closable="false"
          class="detail-alert"
          :title="endReasonText"
        />
        <el-alert
          v-else-if="detail.status === 'COMPLETED_WITH_ERRORS'"
          type="warning"
          show-icon
          :closable="false"
          class="detail-alert"
          title="任务以存在失败项收敛：失败项可由全局重试（RETRY，按 tagger×当前 ACTIVE 自动建任务）恢复，或经 Gap 对账导入复核后重新补入。"
        />

        <article class="surface detail-section">
          <div class="section-header"><h3>任务概况</h3></div>
          <div class="section-body">
            <dl class="description-grid">
              <div class="description-item"><dt>任务 ID</dt><dd>{{ detail.id }}</dd></div>
              <div class="description-item"
              ><dt>状态</dt
              ><dd
              ><el-tag class="portal-status-chip" :type="statusTag(detail.status)" effect="light">{{
                detail.status
              }}</el-tag></dd
              ></div
              >
              <div class="description-item"
              ><dt>类型 / 触发</dt
              ><dd
              ><el-tag class="portal-status-chip" :type="taskTypeTag(detail.taskType)" effect="light">{{
                detail.taskType
              }}</el-tag
              ><el-tag class="portal-status-chip" effect="light" style="margin-left: var(--app-space-6)">{{
                detail.triggerMode || '-'
              }}</el-tag></dd
              ></div
              >
              <div class="description-item"
              ><dt>目标 Tagger</dt
              ><dd>{{ detail.taggerName || detail.taggerId }}</dd></div
              >
              <div class="description-item"
              ><dt>声明版本</dt
              ><dd
              >{{ detail.targetVersion || '-'
              }}<span v-if="detail.targetVersion" class="empty-hint"
              >（创建时点冻结，落库不可改）</span
              ></dd
              ></div
              >
              <div class="description-item"
              ><dt>单页发起数</dt><dd>{{ detail.batchSize ?? '-' }}</dd></div
              >
              <div class="description-item"
              ><dt>回调超时</dt
              ><dd>{{
                detail.dispatchTimeoutSec != null ? `${detail.dispatchTimeoutSec}s` : '-'
              }}</dd></div
              >
              <div class="description-item"
              ><dt>限速 rateLimit</dt><dd>{{ detail.rateLimit ?? '-' }}</dd></div
              >
              <div class="description-item"
              ><dt>创建人 / 时间</dt
              ><dd>{{ detail.createdBy || '-' }} · {{ formatTime(detail.createdAt) }}</dd></div
              >
              <div class="description-item"
              ><dt>暂停人 / 时间</dt
              ><dd>{{
                detail.pausedBy ? `${detail.pausedBy} · ${formatTime(detail.pausedAt)}` : '-'
              }}</dd></div
              >
              <div class="description-item"
              ><dt>收尾时间</dt><dd>{{ formatTime(detail.finishedAt) }}</dd></div
              >
              <div class="description-item"
              ><dt>结束原因</dt><dd>{{ detail.endReason || '-' }}</dd></div
              >
            </dl>
          </div>
        </article>

        <article class="surface detail-section">
          <div class="section-header">
            <h3>进度统计</h3>
            <span class="empty-hint">{{ progressMeta }}</span>
          </div>
          <div class="section-body">
            <template v-if="progress">
              <div class="stat-grid">
                <div
                ><span>分段（完成/总）</span
                ><strong
                >{{ progress.completedSegments ?? 0 }} / {{ progress.totalSegments ?? 0 }}</strong
                ></div
                >
                <div>
                  <span>剩余缺口</span>
                  <strong>{{ progress.remainingGapCount ?? '-' }}</strong>
                  <span>任务名下当前剩余缺口数（含在途 + 未发起 + 失败保留）</span>
                </div>
                <div><span>在途 run</span><strong>{{ progress.inflightRunCount ?? '-' }}</strong></div>
                <div
                ><span>发起 / 结算批次</span
                ><strong
                >{{ progress.dispatchedBatchCount ?? '-' }} /
                  {{ progress.settledBatchCount ?? '-' }}</strong
                ></div
                >
                <div
                ><span>累计尝试</span><strong>{{ progress.cumulativeAttemptCount ?? '-' }}</strong></div
                >
                <div
                ><span>累计成功</span><strong>{{ progress.cumulativeSuccessCount ?? '-' }}</strong></div
                >
                <div
                ><span>累计失败</span><strong>{{ progress.cumulativeFailedCount ?? '-' }}</strong></div
                >
              </div>
              <div class="progress-line">
                <span>总进度</span>
                <el-progress :percentage="avgProgress" :stroke-width="12" :show-text="false" />
                <strong>{{ avgProgress }}%</strong>
              </div>
            </template>
            <p v-else class="empty-hint">进度接口不可用</p>
          </div>
        </article>

        <article class="surface detail-section">
          <div class="section-header">
            <h3>分段进度</h3>
            <span class="empty-hint">游标只表扫描位置，不作进度；段间串行续跑</span>
          </div>
          <el-table :data="detail.segments || []" row-key="segmentNo" border>
            <el-table-column label="段号" width="90">
              <template #default="{ row }">#{{ row.segmentNo }}</template>
            </el-table-column>
            <el-table-column label="seq 区间（含）" min-width="170">
              <template #default="{ row }"
              ><span class="code-chip">{{ row.seqFrom }} – {{ row.seqTo }}</span></template
              >
            </el-table-column>
            <el-table-column label="游标 cursor" min-width="110">
              <template #default="{ row }">{{ row.cursor ?? '-' }}</template>
            </el-table-column>
            <el-table-column label="状态" width="110">
              <template #default="{ row }">
                <el-tag class="portal-status-chip" :type="segmentTag(row.status)" effect="light">{{ row.status || '-' }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="扫描进度" min-width="230">
              <template #default="{ row }">
                <div v-if="segmentPct(row.segmentNo) != null" class="segment-progress">
                  <el-progress
                    :percentage="segmentPct(row.segmentNo)!"
                    :stroke-width="8"
                    :show-text="false"
                    :color="segmentPct(row.segmentNo)! >= 100 ? '#67c23a' : '#1677ff'"
                  />
                  <em>{{ segmentPct(row.segmentNo) }}%</em>
                </div>
                <span v-else class="empty-hint">-</span>
              </template>
            </el-table-column>
            <template #empty><el-empty description="无分段" /></template>
          </el-table>
        </article>
      </template>
      <el-empty v-else-if="!loading" description="未找到该作业，请返回列表确认任务 ID" />
    </ContentWrap>

    <AppDialog v-model="closeVisible" title="结束作业（PAUSED → CLOSED，不可逆）" width="560px" :loading="(actionLoading)">
      <el-alert
        type="error"
        show-icon
        :closable="false"
        class="dialog-alert"
        title="结束为不可逆终态：结束前释放名下非在途未达成项（回到无主池），任务不再执行。"
      />
      <el-form label-width="160px">
        <el-form-item label="定向移交到任务 ID">
          <el-input
            v-model="receiveTaskIdInput"
            clearable
            placeholder="留空 = 不移交，释放回无主池"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button :disabled="(actionLoading)" @click="closeVisible = false">取消</el-button>
        <el-button :disabled="(actionLoading)" type="danger" :loading="actionLoading" @click="confirmClose">确认结束</el-button>
      </template>
    </AppDialog>
  </section>
</template>

<script setup lang="ts">
import AppDialog from '@/components/AppDialog/index.vue'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import {
  closeBackfillTask,
  getBackfillTaskDetail,
  getBackfillTaskProgress,
  pauseBackfillTask,
  resumeBackfillTask,
  type TaggerBackfillProgressVO,
  type TaggerBackfillTaskVO
} from '@/api/data/tagger'

const props = defineProps<{ taskId: number }>()
const emit = defineEmits<{ back: [] }>()

const END_REASON_TEXT: Record<string, string> = {
  VERSION_SUPERSEDED:
    '任务版本落后于当前 ACTIVE，已被批量终结：剩余未发起项批量置尝试失败，任务不可恢复 RUNNING。',
  MANUAL_CLOSED: '人工结束：结束前已释放名下非在途未达成项。'
}

const detail = ref<TaggerBackfillTaskVO>()
const progress = ref<TaggerBackfillProgressVO>()
const loading = ref(false)
const actionLoading = ref(false)
const autoRefresh = ref(false)
let autoTimer: number | undefined

const formatTime = (value?: string | number) =>
  value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '-'

const statusTag = (value?: string) =>
  value === 'RUNNING'
    ? 'primary'
    : value === 'PAUSED' || value === 'COMPLETED_WITH_ERRORS'
      ? 'warning'
      : value === 'COMPLETED'
        ? 'success'
        : 'info'
const taskTypeTag = (value: string) =>
  value === 'RETRY' ? 'danger' : value === 'BACKFILL' ? 'warning' : 'primary'
const segmentTag = (value?: string) =>
  value === 'RUNNING' ? 'primary' : value === 'DONE' ? 'success' : value === 'FAILED' ? 'danger' : 'info'

const isTerminal = computed(() =>
  ['COMPLETED', 'COMPLETED_WITH_ERRORS', 'CLOSED'].includes(detail.value?.status || '')
)
const endReasonText = computed(() => {
  const reason = detail.value?.endReason
  return reason ? END_REASON_TEXT[reason] || reason : ''
})

const segmentPctMap = computed(() => {
  const map = new Map<number, number>()
  ;(progress.value?.segments || []).forEach((seg) => {
    if (seg.segmentNo != null) map.set(seg.segmentNo, seg.progressPercent ?? 0)
  })
  return map
})
const segmentPct = (segmentNo?: number) =>
  segmentNo != null ? segmentPctMap.value.get(segmentNo) : undefined
const avgProgress = computed(() => {
  const segs = progress.value?.segments || []
  if (!segs.length) return 0
  const sum = segs.reduce((acc, seg) => acc + (seg.progressPercent || 0), 0)
  return Math.round(sum / segs.length)
})
const progressMeta = computed(() => {
  if (!progress.value) return '进度接口不可用'
  const created = progress.value.createdAt ? formatTime(progress.value.createdAt) : '-'
  const finished = progress.value.finishedAt ? ` · finished ${formatTime(progress.value.finishedAt)}` : ''
  return `累计口径取自 history 事实载体 · created ${created}${finished}`
})

const load = async () => {
  if (!props.taskId) return
  loading.value = true
  try {
    const [taskData, progressData] = await Promise.all([
      getBackfillTaskDetail(props.taskId),
      getBackfillTaskProgress(props.taskId).catch(() => undefined)
    ])
    detail.value = taskData
    progress.value = progressData
  } catch {
    // 作业不存在或已被删除：清空展示空态
    detail.value = undefined
    progress.value = undefined
  } finally {
    loading.value = false
  }
}

const pause = async () => {
  actionLoading.value = true
  try {
    await pauseBackfillTask(props.taskId)
    ElMessage.success('已暂停：仅停止本系统新发起，归属与游标保留')
    await load()
  } finally {
    actionLoading.value = false
  }
}
const resume = async () => {
  actionLoading.value = true
  try {
    await resumeBackfillTask(props.taskId)
    ElMessage.success('已恢复 RUNNING')
    await load()
    if (detail.value?.endReason === 'VERSION_SUPERSEDED')
      ElMessage.warning(
        '版本已落后当前 ACTIVE：剩余未发起项已批量置尝试失败，任务终结（VERSION_SUPERSEDED，不可恢复）'
      )
  } finally {
    actionLoading.value = false
  }
}

const closeVisible = ref(false)
const receiveTaskIdInput = ref('')
const openClose = () => {
  receiveTaskIdInput.value = ''
  closeVisible.value = true
}
const confirmClose = async () => {
  const receiveTaskId = Number.parseInt(receiveTaskIdInput.value, 10)
  actionLoading.value = true
  try {
    await closeBackfillTask(
      props.taskId,
      Number.isFinite(receiveTaskId) && receiveTaskId > 0 ? receiveTaskId : undefined
    )
    ElMessage.success('作业已结束（CLOSED，不可逆）')
    closeVisible.value = false
    await load()
  } finally {
    actionLoading.value = false
  }
}

watch(autoRefresh, (enabled) => {
  if (autoTimer) {
    window.clearInterval(autoTimer)
    autoTimer = undefined
  }
  if (enabled) autoTimer = window.setInterval(() => load(), 5000)
})
watch(() => props.taskId, load)

onMounted(() => {
  load()
})
onBeforeUnmount(() => {
  if (autoTimer) window.clearInterval(autoTimer)
})
</script>
