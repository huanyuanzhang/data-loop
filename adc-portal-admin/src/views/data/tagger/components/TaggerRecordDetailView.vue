<template>
  <section v-loading="loading" aria-label="Clip 详情">
    <ContentWrap :title="clipNo || 'Clip 详情'">
      <template #title-prefix>
        <el-button
          class="detail-back-button"
          title="返回列表"
          aria-label="返回列表"
          @click="emit('back')"
        ><Icon icon="ep:arrow-left" /></el-button>
      </template>
      <template #title-suffix>
        <el-tag class="portal-status-chip" v-if="detail?.clip?.sourceType" effect="light">{{ detail.clip.sourceType }}</el-tag>
      </template>
      <template #header>
        <div class="detail-actions"
        ><el-button type="primary" :loading="replaying" @click="replay"
        >补发 ClipCreated 判定</el-button
        ></div
        >
      </template>
      <div v-if="detail?.clip" class="meta-bar">
        <span
        >Clip No<b>{{ detail.clip.clipNo }}</b></span
        ><span
        >来源<b>{{ detail.clip.sourceType || '-' }}</b></span
        >
        <span
        >创建时间<b>{{ formatTime(detail.clip.createTime) }}</b></span
        ><span
        >执行历史<b>{{ detail.historyTotal }} 条</b></span
        >
      </div>

      <template v-if="detail?.clip">
        <article class="surface detail-section">
          <div class="section-header"
          ><h3>Tagger 最新状态</h3
          ><span class="empty-hint">每行代表 1 个 Clip 与 Tagger 的最新状态</span></div
          >
          <el-table :data="detail.clip.statuses" :row-class-name="latestRowClass" border>
            <el-table-column prop="taggerName" label="Tagger" min-width="150" fixed="left">
              <template #default="{ row }">{{ row.taggerName || '-' }}</template>
            </el-table-column>
            <el-table-column prop="targetVersion" label="目标版本" min-width="105"
            ><template #default="{ row }">{{ row.targetVersion || '-' }}</template></el-table-column
            >
            <el-table-column prop="achievedVersion" label="达成版本" min-width="105"
            ><template #default="{ row }"
            ><el-tag class="portal-status-chip" v-if="row.achievedVersion" type="success" effect="light">{{
              row.achievedVersion
            }}</el-tag
            ><span v-else>-</span></template
            ></el-table-column
            >
            <el-table-column label="达成时间" min-width="165"
            ><template #default="{ row }">{{
              formatTime(row.achievedAt)
            }}</template></el-table-column
            >
            <el-table-column label="覆盖状态" min-width="115"
            ><template #default="{ row }"
            ><el-tag class="portal-status-chip" :type="coverageType(row.coverageState)">{{
              row.coverageState || '-'
            }}</el-tag></template
            ></el-table-column
            >
            <el-table-column prop="attemptVersion" label="尝试版本" min-width="105"
            ><template #default="{ row }">{{
              row.attemptVersion || '-'
            }}</template></el-table-column
            >
            <el-table-column label="尝试状态" min-width="115"
            ><template #default="{ row }"
            ><el-tag class="portal-status-chip" :type="execType(row.attemptStatus)">{{
              row.attemptStatus || '-'
            }}</el-tag></template
            ></el-table-column
            >
            <el-table-column label="进度" min-width="110"
            ><template #default="{ row }">{{ row.progressState || '-' }}</template></el-table-column
            >
            <el-table-column prop="attemptErrorCode" label="错误码" min-width="150"
            ><template #default="{ row }">{{
              row.attemptErrorCode || '-'
            }}</template></el-table-column
            >
            <el-table-column prop="attemptRunId" label="Run" min-width="145"
            ><template #default="{ row }">{{ row.attemptRunId || '-' }}</template></el-table-column
            >
            <el-table-column prop="failCount" label="失败次数" width="95"
            ><template #default="{ row }">{{ row.failCount ?? '-' }}</template></el-table-column
            >
            <el-table-column label="更新时间" min-width="165"
            ><template #default="{ row }">{{
              formatTime(row.updatedAt)
            }}</template></el-table-column
            >
          </el-table>
        </article>

        <article class="surface detail-section">
          <div class="section-header"
          ><h3>执行历史</h3><span class="empty-hint">按时间倒序，最多展示 50 条</span></div
          >
          <el-table :data="detail.history" :row-class-name="historyRowClass" border>
            <el-table-column label="记录时间" min-width="165" fixed="left"
            ><template #default="{ row }">{{
              formatTime(row.createdAt)
            }}</template></el-table-column
            >
            <el-table-column prop="taggerName" label="Tagger" min-width="150">
              <template #default="{ row }">{{ row.taggerName || '-' }}</template>
            </el-table-column>
            <el-table-column prop="taggerVersion" label="声明版本" min-width="105" />
            <el-table-column label="实际版本" min-width="110"
            ><template #default="{ row }"
            ><el-tag
              class="portal-status-chip"
              v-if="row.actualCodeVersion"
              :type="row.actualCodeVersion === row.taggerVersion ? 'success' : 'danger'"
            >{{ row.actualCodeVersion }}</el-tag
            ><span v-else>-</span></template
            ></el-table-column
            >
            <el-table-column prop="pipelineId" label="Pipeline" min-width="110" />
            <el-table-column prop="pipelineRunId" label="Run" min-width="145" />
            <el-table-column label="触发" min-width="170"
            ><template #default="{ row }"
            >{{ row.triggerType || '-' }} / {{ row.triggerMode || '-' }}</template
            ></el-table-column
            >
            <el-table-column prop="batchId" label="Batch" min-width="100"
            ><template #default="{ row }">{{ row.batchId ?? '-' }}</template></el-table-column
            >
            <el-table-column prop="sourceTaskId" label="来源任务" min-width="110"
            ><template #default="{ row }">{{ row.sourceTaskId ?? '-' }}</template></el-table-column
            >
            <el-table-column label="执行状态" min-width="110"
            ><template #default="{ row }"
            ><el-tag class="portal-status-chip" :type="execType(row.execStatus)">{{
              row.execStatus || '-'
            }}</el-tag></template
            ></el-table-column
            >
            <el-table-column prop="errorCode" label="错误码" min-width="145"
            ><template #default="{ row }">{{ row.errorCode || '-' }}</template></el-table-column
            >
            <el-table-column
              prop="errorMessage"
              label="错误信息"
              min-width="240"
              show-overflow-tooltip
            />
            <el-table-column label="下发时间" min-width="165"
            ><template #default="{ row }">{{
              formatTime(row.dispatchedAt)
            }}</template></el-table-column
            >
            <el-table-column label="开始时间" min-width="165"
            ><template #default="{ row }">{{
              formatTime(row.startedAt)
            }}</template></el-table-column
            >
            <el-table-column label="结束时间" min-width="165"
            ><template #default="{ row }">{{
              formatTime(row.finishedAt)
            }}</template></el-table-column
            >
            <el-table-column label="耗时" min-width="90"
            ><template #default="{ row }">{{
              row.durationMs == null ? '-' : `${(row.durationMs / 1000).toFixed(1)} s`
            }}</template></el-table-column
            >
          </el-table>
        </article>
      </template>
      <el-empty v-else-if="!loading" description="未找到该 Clip，可补发 ClipCreated 判定后重试" />
    </ContentWrap>
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { getClipTagDetail, replayClipCreated, type ClipTagDetailVO } from '@/api/data/tagger'
const props = defineProps<{ clipNo: string }>()
const emit = defineEmits<{ back: [] }>()
const detail = ref<ClipTagDetailVO>()
const loading = ref(false)
const replaying = ref(false)
const formatTime = (value?: string | number) =>
  value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '-'
const execType = (value?: string) =>
  value === 'SUCCESS'
    ? 'success'
    : ['FAILED', 'TIMEOUT'].includes(value || '')
      ? 'danger'
      : ['RUNNING', 'DISPATCHED'].includes(value || '')
        ? 'primary'
        : 'info'
const coverageType = (value?: string) =>
  value === 'COVERED'
    ? 'success'
    : value === 'MISSING'
      ? 'danger'
      : value === 'STALE'
        ? 'warning'
        : 'info'
const latestRowClass = ({ row }: { row: { coverageState?: string } }) =>
  row.coverageState === 'MISSING'
    ? 'status-row-danger'
    : row.coverageState === 'STALE'
      ? 'status-row-warning'
      : ''
const historyRowClass = ({ row }: { row: { execStatus?: string } }) =>
  row.execStatus && row.execStatus !== 'SUCCESS' ? 'status-row-danger' : ''
const load = async () => {
  if (!props.clipNo) return
  loading.value = true
  try {
    detail.value = await getClipTagDetail(props.clipNo)
  } finally {
    loading.value = false
  }
}
const replay = async () => {
  if (!props.clipNo) return
  replaying.value = true
  try {
    await replayClipCreated(props.clipNo)
    ElMessage.success('ClipCreated 判定已补发')
    await load()
  } finally {
    replaying.value = false
  }
}
watch(() => props.clipNo, load)
onMounted(load)
</script>
