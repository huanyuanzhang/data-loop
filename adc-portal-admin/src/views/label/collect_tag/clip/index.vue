<template>
  <div class="ds-detail">
    <DataTablePage>
      <template #filter>
        <div class="ds-header-main">
          <div class="ds-title-row">
            <div class="ds-title-text">
              <h2>CLIP 台账与匹配</h2>
              <p class="ds-page-sub">查询 CLIP 匹配结果与失败原因，支持按 CLIP ID 单条或勾选重新匹配</p>
            </div>
          </div>
        </div>
        <div class="ds-filter-section">
          <div class="ds-filter-grid">
            <div class="ds-filter-item">
              <label>车编号</label>
              <input v-model="queryParams.vehicleNo" class="ds-input" placeholder="支持模糊匹配" />
            </div>
            <div class="ds-filter-item">
              <label>业务日期起</label>
              <el-date-picker v-model="queryParams.bizDateFrom" type="date" value-format="YYYY-MM-DD" placeholder="开始日期" />
            </div>
            <div class="ds-filter-item">
              <label>业务日期止</label>
              <el-date-picker v-model="queryParams.bizDateTo" type="date" value-format="YYYY-MM-DD" placeholder="结束日期" />
            </div>
            <div class="ds-filter-item">
              <label>匹配状态</label>
              <select v-model="statusSelect" class="ds-select">
                <option v-for="o in MATCH_STATUS_OPTIONS" :key="String(o.value)" :value="o.value">{{ o.label }}</option>
              </select>
            </div>
            <div class="ds-filter-item">
              <label>CLIP 编号</label>
              <input v-model="queryParams.clipId" class="ds-input" placeholder="支持模糊匹配" @keyup.enter="onQuery" />
            </div>
            <div class="ds-filter-btns">
              <button class="ds-btn" type="button" @click="onReset">重置</button>
              <button class="ds-btn primary" type="button" :disabled="!!filterError" @click="onQuery">查询</button>
            </div>
          </div>
        </div>
        <p v-if="filterError" class="ds-query-error">{{ filterError }}</p>
      </template>
      <template #toolbar><div class="ds-batch-bar" v-if="selected.length">
        <span>已选 <b>{{ selected.length }}</b> 个 CLIP</span>
        <span class="grow"></span>
        <button class="ds-btn small" type="button" @click="openRematch(selected.slice())">批量重算</button>
        <button class="ds-btn small" type="button" @click="clearSelection">清空选择</button>
      </div></template>
      <template #default="{ tableHeight }"><el-table border
        :height="tableHeight"
        ref="tableRef"
        v-loading="loading"
        :data="list"
        row-key="id"
        empty-text="没有符合条件的 CLIP；换个车编号或放宽业务日期再试"
        @selection-change="onSelectionChange"
      >
        <el-table-column type="selection" width="40" />
        <el-table-column label="CLIP 编号" min-width="420">
          <template #default="{ row }">
            <span class="clip-cell">
              <span class="ds-mono clip-mono-text" :title="row.clipId">{{ truncate(row.clipId, 46) }}</span>
              <button class="ds-link-btn" type="button" @click="copyClipId(row)">复制</button>
            </span>
          </template>
        </el-table-column>
        <el-table-column label="车编号" width="180">
          <template #default="{ row }"><span class="ds-chip">{{ row.vehicleNo }}</span></template>
        </el-table-column>
        <el-table-column label="业务日期" width="120">
          <template #default="{ row }"><span class="ds-mono">{{ formatDate(row.bizDate) }}</span></template>
        </el-table-column>
        <el-table-column label="开始时间" width="180">
          <template #default="{ row }"><span class="ds-mono">{{ formatDateTime(row.startTime) }}</span></template>
        </el-table-column>
        <el-table-column label="结束时间" width="180">
          <template #default="{ row }"><span class="ds-mono">{{ formatDateTime(row.endTime) }}</span></template>
        </el-table-column>
        <el-table-column label="时长" width="120">
          <template #default="{ row }"><span class="ds-mono">{{ formatDur(row.durationMs) }}</span></template>
        </el-table-column>
        <el-table-column label="匹配状态" width="120">
          <template #default="{ row }">
            <span class="ds-tag" :class="MATCH_STATUS_TAG_CLASS[row.matchStatus]">{{ MATCH_STATUS_TEXT[row.matchStatus] }}</span>
          </template>
        </el-table-column>
        <el-table-column label="结果行数" width="120">
          <template #default="{ row }">{{ row.matchTagCount }} 条</template>
        </el-table-column>
        <el-table-column label="失败原因" min-width="240">
          <template #default="{ row }">
            <span v-if="row.matchError" class="ds-err-text clip-err" :title="row.matchError">{{ truncate(row.matchError, 60) }}</span>
            <span v-else class="ds-muted">—</span>
          </template>
        </el-table-column>
        <el-table-column label="接收时间" width="180">
          <template #default="{ row }"><span class="ds-mono">{{ formatDateTime(row.receiveTime) }}</span></template>
        </el-table-column>
        <el-table-column label="操作" width="150" fixed="right">
          <template #default="{ row }">
            <div class="ds-table-action">
              <el-tooltip content="详情" placement="top">
                <button class="ds-icon-btn" type="button" @click="openDetail(row)">
                  <Icon icon="ep:view" />
                </button>
              </el-tooltip>
              <el-tooltip content="重算" placement="top">
                <button class="ds-icon-btn" type="button" @click="openRematch([row.id])">
                  <Icon icon="ep:refresh" />
                </button>
              </el-tooltip>
            </div>
          </template>
        </el-table-column>
      </el-table></template>
      <template #pagination><div v-if="total > 0" class="ds-pagination">
        <span class="ds-pg-total">共 {{ total }} 条</span>
        <select class="ds-pg-size" :value="queryParams.pageSize" @change="onPageSizeChange">
          <option :value="10">10 条/页</option>
          <option :value="20">20 条/页</option>
          <option :value="50">50 条/页</option>
        </select>
        <button type="button" class="ds-pg-btn" :disabled="!canPrev" @click="goPage(queryParams.pageNo - 1)">‹</button>
        <button
          v-for="p in pageNumbers"
          :key="p"
          type="button"
          class="ds-pg-btn"
          :class="{ active: p === queryParams.pageNo }"
          @click="goPage(p)"
        >{{ p }}</button>
        <button type="button" class="ds-pg-btn" :disabled="!canNext" @click="goPage(queryParams.pageNo + 1)">›</button>
      </div></template>
    </DataTablePage>

    <ClipDetailDrawer
      v-model="detailVisible"
      :clip-id="detailClipId"
      @rematch="onDrawerRematch"
    />

    <ClipRematchDialog v-model="rematchVisible" :count="rematchIds.length" @submit="onRematchSubmit" />
  </div>
</template>

<script setup lang="ts">
import DataTablePage from '@/components/DataTablePage/index.vue'
import { computed, onMounted, ref } from 'vue'
import { useMessage } from '@/hooks/web/useMessage'
import '../collect-tag.scss'
import type { CollectClip } from '@/types/label/collect-tag'
import { useClipList } from '../composables/useClipList'
import { MATCH_STATUS_TEXT, MATCH_STATUS_TAG_CLASS, MATCH_STATUS_OPTIONS } from '../constants'
import { formatDate, formatDateTime, formatDur, truncate, copyText } from '../formatters'
import ClipDetailDrawer from '../components/ClipDetailDrawer.vue'
import ClipRematchDialog from '../components/ClipRematchDialog.vue'

defineOptions({ name: 'CollectTagClipList' })

const message = useMessage()

const {
  loading,
  list,
  total,
  selected,
  queryParams,
  filterError,
  fetchList,
  handleQuery,
  resetQuery,
  rematch
} = useClipList()

const tableRef = ref()
const statusSelect = ref<number | ''>('')

const detailVisible = ref(false)
const detailClipId = ref(0)
const rematchVisible = ref(false)
const rematchIds = ref<number[]>([])

onMounted(() => fetchList())

const totalPages = computed(() => Math.max(1, Math.ceil(total.value / queryParams.value.pageSize)))

const canPrev = computed(() => queryParams.value.pageNo > 1)

const canNext = computed(() => queryParams.value.pageNo < totalPages.value)

const pageNumbers = computed(() => {
  const cur = queryParams.value.pageNo
  const pages = totalPages.value
  const start = Math.max(1, cur - 2)
  const end = Math.min(pages, cur + 2)
  const nums: number[] = []
  for (let i = start; i <= end; i++) nums.push(i)
  return nums
})

const goPage = (p: number) => {
  if (p < 1 || p > totalPages.value || p === queryParams.value.pageNo) return
  queryParams.value.pageNo = p
  fetchList()
}

const onPageSizeChange = (event: Event) => {
  const size = Number((event.target as HTMLSelectElement).value)
  queryParams.value.pageSize = size
  queryParams.value.pageNo = 1
  fetchList()
}

const onFilterChange = () => {
  // 车编号或业务日期变化时，仅刷新校验文案（查询按钮由 filterError 控制禁用态）
}

const onQuery = () => {
  queryParams.value.matchStatus = statusSelect.value
  handleQuery()
  tableRef.value?.clearSelection()
}

const onReset = () => {
  statusSelect.value = ''
  resetQuery()
  tableRef.value?.clearSelection()
}

const onSelectionChange = (rows: CollectClip[]) => {
  selected.value = rows.map((r) => r.id)
}

const clearSelection = () => {
  tableRef.value?.clearSelection()
  selected.value = []
}

const copyClipId = async (row: CollectClip) => {
  const ok = await copyText(row.clipId)
  ok ? message.success('CLIP 编号已复制') : message.warning('复制失败，请手动复制')
}

const openDetail = (row: CollectClip) => {
  detailClipId.value = row.id
  detailVisible.value = true
}

const onDrawerRematch = (id: number) => {
  detailVisible.value = false
  openRematch([id])
}

const openRematch = (ids: number[]) => {
  if (!ids.length) {
    message.warning('请先勾选要重算的 CLIP')
    return
  }
  rematchIds.value = ids
  rematchVisible.value = true
}

const onRematchSubmit = async () => {
  const ok = await rematch(rematchIds.value)
  if (ok) rematchVisible.value = false
}
</script>

<style scoped>
.ds-batch-bar {
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
  padding: var(--app-space-8) var(--app-space-12);
  margin-bottom: var(--app-space-10);
  background: var(--app-color-warning-bg);
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-radius);
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-secondary);
}
.ds-batch-bar b {
  color: var(--app-color-text);
}
.ds-batch-bar .grow {
  flex: 1;
}
.clip-cell {
  display: inline-flex;
  align-items: center;
  gap: var(--app-space-8);
}
.clip-mono-text {
  display: inline-block;
  max-width: 280px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: bottom;
}
.clip-err {
  display: inline-block;
  max-width: 230px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: bottom;
}
.ds-err-text {
  color: var(--app-color-error);
}
</style>