<template>
  <section aria-label="待处理事件">
    <el-tabs v-model="activeTab">
      <el-tab-pane label="失败回调记录" name="failed-callback">
        <FailedCallbackRecordListView />
      </el-tab-pane>

      <el-tab-pane label="失败缺口记录" name="failed-gap" lazy>
        <FailedGapRecordListView />
      </el-tab-pane>

      <el-tab-pane label="隔离事件" name="quarantined" lazy>
        <DataTablePage title="待处理事件">
          <template #description>
            隔离事件（QUARANTINED）需人工研判后授权重放；共 {{ rows.length }} 条<br />
            <span class="pending-event-quarantine-hint">
              回调暂无法关联 run_ref、或 ClipCreated 超出落库等待窗口仍不可见的事件会被隔离留痕（QUARANTINED），由运维研判后授权重放：重置为 WAITING 并给予新的等待窗口，由重处理调度器再次驱动（链路幂等，不会造成重复入账）。
            </span>
          </template>
          <template #toolbar>
            <div class="table-actions">
              <el-select v-model="limit" class="!w-110px" @change="load">
                <el-option v-for="item in limits" :key="item" :label="`${item} 条/页`" :value="item" />
              </el-select>
              <el-button :loading="loading" @click="load">刷新</el-button>
            </div>
          </template>
          <template #default="{ tableHeight }"><el-table :height="tableHeight" v-loading="loading" :data="rows" row-key="id" border>
            <el-table-column type="expand">
              <template #default="{ row }">
                <div class="expand-body">
                  <dl class="description-grid">
                    <div class="description-item"
                    ><dt>messageId</dt><dd>{{ row.messageId || '-' }}</dd></div
                    >
                    <div class="description-item"
                    ><dt>consumerGroup</dt><dd>{{ row.consumerGroup || '-' }}</dd></div
                    >
                    <div class="description-item"
                    ><dt>tag</dt><dd>{{ row.tag || '-' }}</dd></div
                    >
                    <div class="description-item"
                    ><dt>创建 / 更新</dt
                    ><dd>{{ formatTime(row.createdAt) }} / {{ formatTime(row.updatedAt) }}</dd></div
                    >
                  </dl>
                  <pre class="payload-pre">{{ prettyPayload(row.payload) }}</pre>
                </div>
              </template>
            </el-table-column>
            <el-table-column label="ID" width="50" fixed="left">
              <template #default="{ row }">{{ row.id }}</template>
            </el-table-column>
            <el-table-column label="事件类型" min-width="85">
              <template #default="{ row }">
                <el-tag
                  class="portal-status-chip"
                  :type="row.eventType === 'PIPELINE_CALLBACK' ? 'primary' : 'warning'"
                  effect="light"
                >{{ row.eventType || '-' }}</el-tag
                >
              </template>
            </el-table-column>
            <el-table-column label="Topic" min-width="120"
            ><template #default="{ row }">{{ row.topic || '-' }}</template
            ></el-table-column>
            <el-table-column label="Pipeline" min-width="135"
            ><template #default="{ row }">{{ row.pipelineId || '-' }}</template
            ></el-table-column>
            <el-table-column label="pipelineRunId" min-width="135"
            ><template #default="{ row }">{{ row.pipelineRunId || '-' }}</template
            ></el-table-column>
            <el-table-column label="Clip 编号" min-width="135"
            ><template #default="{ row }">{{ row.clipNo || '-' }}</template
            ></el-table-column>
            <el-table-column label="重试次数" width="80"
            ><template #default="{ row }">{{ row.retryCount ?? 0 }}</template
            ></el-table-column>
            <el-table-column label="隔离原因" min-width="260"
            ><template #default="{ row }"
            ><span class="cell-wrap">{{ row.lastError || '-' }}</span></template
            ></el-table-column
            >
            <el-table-column label="首次收到" min-width="130"
            ><template #default="{ row }">{{ formatTime(row.firstReceivedAt) }}</template
            ></el-table-column>
            <el-table-column label="下次重试" min-width="130"
            ><template #default="{ row }">{{ formatTime(row.nextRetryAt) }}</template
            ></el-table-column>
            <el-table-column label="操作" width="100" fixed="right">
              <template #default="{ row }">
                <el-button link type="primary" @click="openReplay(row)">授权重放</el-button>
              </template>
            </el-table-column>
            <template #empty><el-empty description="当前无隔离事件" /></template>
          </el-table></template>
        </DataTablePage>
      </el-tab-pane>
    </el-tabs>

    <AppDialog v-model="replayVisible" title="授权重放隔离事件" width="680px" :loading="(replaying)">
      <el-alert
        type="warning"
        show-icon
        :closable="false"
        class="dialog-alert"
        title="重放将该事件重置为 WAITING 并刷新等待窗口起点（first_received_at），由重处理调度器再次驱动；链路幂等，不会造成重复入账。"
      />
      <dl v-if="replayRow" class="description-grid replay-grid">
        <div class="description-item"
        ><dt>事件 ID</dt><dd><strong>#{{ replayRow.id }}</strong></dd></div
        >
        <div class="description-item"
        ><dt>事件类型</dt><dd>{{ replayRow.eventType || '-' }}</dd></div
        >
        <div class="description-item"
        ><dt>当前状态</dt
        ><dd
        ><el-tag class="portal-status-chip" type="danger" effect="light">{{ replayRow.status || '-' }}</el-tag></dd
        ></div
        >
        <div class="description-item"
        ><dt>topic / tag</dt
        ><dd>{{ replayRow.topic || '-' }} / {{ replayRow.tag || '-' }}</dd></div
        >
        <div class="description-item"
        ><dt>pipelineId / runId</dt
        ><dd>{{ replayRow.pipelineId || '-' }} / {{ replayRow.pipelineRunId || '-' }}</dd></div
        >
        <div class="description-item"
        ><dt>clipNo</dt><dd>{{ replayRow.clipNo || '-' }}</dd></div
        >
        <div class="description-item"
        ><dt>重试次数</dt><dd>{{ replayRow.retryCount ?? 0 }}</dd></div
        >
        <div class="description-item"
        ><dt>隔离原因</dt
        ><dd class="cell-wrap">{{ replayRow.lastError || '-' }}</dd></div
        >
      </dl>
      <template #footer>
        <el-button :disabled="(replaying)" @click="replayVisible = false">取消</el-button>
        <el-button :disabled="(replaying)" type="primary" :loading="replaying" @click="confirmReplay">确认重放</el-button>
      </template>
    </AppDialog>
  </section>
</template>

<script setup lang="ts">
import AppDialog from '@/components/AppDialog/index.vue'
import DataTablePage from '@/components/DataTablePage/index.vue'
import { onMounted, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import {
  getQuarantinedPendingEvents,
  replayPendingEvent,
  type TaggerPendingEventVO
} from '@/api/data/tagger'
import FailedCallbackRecordListView from './FailedCallbackRecordListView.vue'
import FailedGapRecordListView from './FailedGapRecordListView.vue'

const activeTab = ref('failed-callback')

const limits = [50, 100, 200]
const rows = ref<TaggerPendingEventVO[]>([])
const loading = ref(false)
const limit = ref(100)

const formatTime = (value?: string | number) =>
  value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '-'

const prettyPayload = (payload?: string) => {
  if (!payload) return '-'
  try {
    return JSON.stringify(JSON.parse(payload), null, 2)
  } catch {
    return payload
  }
}

// 默认展示失败回调记录：隔离事件首次点开时再拉取
let quarantineLoaded = false
const load = async () => {
  quarantineLoaded = true
  loading.value = true
  try {
    rows.value = (await getQuarantinedPendingEvents(limit.value)) || []
  } finally {
    loading.value = false
  }
}

const replayVisible = ref(false)
const replaying = ref(false)
const replayRow = ref<TaggerPendingEventVO>()
const openReplay = (row: TaggerPendingEventVO) => {
  replayRow.value = row
  replayVisible.value = true
}
const confirmReplay = async () => {
  if (!replayRow.value) return
  replaying.value = true
  try {
    await replayPendingEvent(replayRow.value.id)
    ElMessage.success('已授权重放：事件重置 WAITING 并刷新等待窗口（链路幂等）')
    replayVisible.value = false
    await load()
  } finally {
    replaying.value = false
  }
}

onMounted(() => {
  if (activeTab.value === 'quarantined') void load()
})
watch(activeTab, (tab) => {
  if (tab === 'quarantined' && !quarantineLoaded) void load()
})
</script>

<style scoped lang="scss">
.pending-event-quarantine-hint {
  color: var(--app-color-warning);
}
</style>
