<template>
  <div class="ds-detail">
    <DataTablePage
      title="打标记录"
      description="打标人员在外网打的每一段时段记录都落在这里；只有「已筛选」的记录才会参与 CLIP 匹配"
    >
      <template #filter>
        <el-form :model="queryParams" :inline="true" label-width="100px" @submit.prevent>
          <el-form-item label="车编号">
            <el-input v-model="queryParams.vehicleNo" placeholder="支持模糊匹配" clearable @keyup.enter="onQuery" />
          </el-form-item>
          <el-form-item label="业务日期起">
            <el-date-picker v-model="queryParams.bizDateFrom" type="date" value-format="YYYY-MM-DD" placeholder="开始日期" clearable @change="onQuery" />
          </el-form-item>
          <el-form-item label="业务日期止">
            <el-date-picker v-model="queryParams.bizDateTo" type="date" value-format="YYYY-MM-DD" placeholder="结束日期" clearable @change="onQuery" />
          </el-form-item>
          <el-form-item label="记录状态">
            <el-select v-model="statusSelect" placeholder="全部">
              <el-option v-for="o in RECORD_STATUS_OPTIONS" :key="String(o.value)" :label="o.label" :value="o.value" />
            </el-select>
          </el-form-item>
          <el-form-item label="打标人员">
            <el-input v-model="queryParams.tagger" placeholder="输入打标人员" clearable @keyup.enter="onQuery" />
          </el-form-item>
          <el-form-item label="打标作业ID">
            <el-input v-model="queryParams.taskId" placeholder="精确匹配" clearable @keyup.enter="onQuery" />
          </el-form-item>
          <el-form-item label="标签目录">
            <el-select v-model="queryParams.categoryCode" placeholder="全部">
              <el-option label="全部" value="" />
              <el-option v-for="c in categoryOptions" :key="c.value" :label="c.label" :value="c.value" />
            </el-select>
          </el-form-item>
          <el-form-item label="标签">
            <el-select v-model="queryParams.tagCode" placeholder="全部">
              <el-option label="全部" value="" />
              <el-option v-for="t in tagOptions" :key="t.value" :label="t.label" :value="t.value" />
            </el-select>
          </el-form-item>
          <el-form-item label="标签值">
            <el-input v-model="queryParams.tagValue" placeholder="支持模糊匹配" clearable @keyup.enter="onQuery" />
          </el-form-item>
          <el-form-item label="录入方式">
            <el-select v-model="queryParams.inputMode" placeholder="全部">
              <el-option v-for="o in INPUT_MODE_OPTIONS" :key="String(o.value)" :label="o.label" :value="o.value" />
            </el-select>
          </el-form-item>
          <el-form-item label="记录ID">
            <el-input v-model="queryParams.id" placeholder="精确匹配" clearable @keyup.enter="onQuery" />
          </el-form-item>
          <el-form-item class="portal-filter-actions">
            <el-button type="primary" :disabled="!!dateError" @click="onQuery">查询</el-button>
            <el-button @click="onReset">重置</el-button>
          </el-form-item>
        </el-form>
        <p v-if="dateError" class="ds-query-error">{{ dateError }}</p>
      </template>
      <template #toolbar><div class="ds-batch-bar" v-if="selected.length">
        <span>已选 <b>{{ selected.length }}</b> 条</span>
        <span class="grow"></span>
        <button class="ds-btn small" type="button" @click="batchAct(selected, 'confirm')">批量确认</button>
        <button class="ds-btn small" type="button" @click="batchAct(selected, 'withdraw')">批量撤回</button>
        <button class="ds-btn small" type="button" @click="batchAct(selected, 'invalidate')">批量作废</button>
        <button class="ds-btn small" type="button" @click="clearSelection">清空选择</button>
      </div></template>
      <template #default="{ tableHeight }"><el-table border
        :height="tableHeight"
        ref="tableRef"
        v-loading="loading"
        :data="list"
        row-key="id"
        empty-text="没有符合条件的打标记录；放宽业务日期或清空筛选条件再试一次"
        @selection-change="onSelectionChange"
      >
        <el-table-column type="selection" width="40" />
        <el-table-column label="记录ID" width="88">
          <template #default="{ row }"><span class="ds-chip">{{ row.id }}</span></template>
        </el-table-column>
        <el-table-column label="作业单元ID" width="100">
          <template #default="{ row }"><span class="ds-mono">{{ row.taskId }}</span></template>
        </el-table-column>
        <el-table-column label="车编号" width="120">
          <template #default="{ row }"><span class="ds-chip">{{ row.vehicleNo }}</span></template>
        </el-table-column>
        <el-table-column label="业务日期" prop="bizDate" width="187">
          <template #default="{ row }"><span class="ds-mono">{{ formatDate(row.bizDate) }}</span></template>
        </el-table-column>
        <el-table-column label="标签" prop="tagName" min-width="130" show-overflow-tooltip />
        <el-table-column label="标签值" prop="tagValue" min-width="150" show-overflow-tooltip />
        <el-table-column label="开始时间" width="168">
          <template #default="{ row }"><span class="ds-mono">{{ formatDateTime(row.startTime) }}</span></template>
        </el-table-column>
        <el-table-column label="结束时间" width="168">
          <template #default="{ row }"><span class="ds-mono">{{ formatDateTime(row.endTime) }}</span></template>
        </el-table-column>
        <el-table-column label="时长" width="173" sortable prop="durationMs">
          <template #default="{ row }"><span class="ds-mono">{{ formatDur(row.durationMs) }}</span></template>
        </el-table-column>
        <el-table-column label="录入方式" width="180">
          <template #default="{ row }">
            <span class="ds-tag" :class="INPUT_MODE_TAG_CLASS[row.inputMode]">{{ INPUT_MODE_TEXT[row.inputMode] }}</span>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="158">
          <template #default="{ row }">
            <span class="ds-tag" :class="RECORD_STATUS_TAG_CLASS[row.recordStatus]">{{ RECORD_STATUS_TEXT[row.recordStatus] }}</span>
          </template>
        </el-table-column>
        <el-table-column label="打标人员" prop="tagger" width="162" />
        <el-table-column label="操作" width="110" fixed="right">
          <template #default="{ row }">
            <div class="ds-table-action">
              <el-tooltip v-for="a in rowActions(row)" :key="a.key" :content="a.label" placement="top">
                <button class="ds-icon-btn" type="button" :disabled="!a.enabled" @click="a.enabled && actOne(row, a.key)">
                  <Icon :icon="RECORD_ACTION_ICON[a.key]" />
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
  </div>
</template>

<script setup lang="ts">
import DataTablePage from '@/components/DataTablePage/index.vue'
import { computed, onMounted, ref } from 'vue'
import type { CollectRecord, RecordAction } from '@/types/label/collect-tag'
import '../collect-tag.scss'
import { useRecordList } from '../composables/useRecordList'
import {
  RECORD_STATUS_TEXT,
  RECORD_STATUS_TAG_CLASS,
  RECORD_STATUS_OPTIONS,
  INPUT_MODE_TEXT,
  INPUT_MODE_TAG_CLASS,
  INPUT_MODE_OPTIONS
} from '../constants'
import { formatDate, formatDateTime, formatDur } from '../formatters'

defineOptions({ name: 'CollectTagRecordList' })

const {
  loading,
  list,
  total,
  selected,
  queryParams,
  categoryOptions,
  tagOptions,
  dateError,
  loadFilterOptions,
  fetchList,
  handleQuery,
  resetQuery,
  batchAct,
  actOne
} = useRecordList()

const tableRef = ref()
const statusSelect = ref<number | ''>('')

onMounted(() => {
  loadFilterOptions()
  fetchList()
})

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

const onQuery = () => {
  queryParams.value.recordStatusList = statusSelect.value ? [statusSelect.value] : []
  handleQuery()
  tableRef.value?.clearSelection()
}

const onReset = () => {
  statusSelect.value = ''
  resetQuery()
  tableRef.value?.clearSelection()
}

const onSelectionChange = (rows: CollectRecord[]) => {
  selected.value = rows.map((r) => r.id)
}

const clearSelection = () => {
  tableRef.value?.clearSelection()
  selected.value = []
}

const RECORD_ACTION_ICON: Record<RecordAction, string> = {
  confirm: 'ep:check',
  withdraw: 'ep:refresh-left',
  invalidate: 'ep:circle-close'
}

const rowActions = (row: CollectRecord): { key: RecordAction; label: string; enabled: boolean; title: string }[] => [
  {
    key: 'confirm',
    label: '确认',
    enabled: row.recordStatus === 1,
    title:
      row.recordStatus === 2
        ? '已确认的记录不能重复确认，如需回退请用「撤回」'
        : '记录已作废，不能确认'
  },
  {
    key: 'withdraw',
    label: '撤回',
    enabled: row.recordStatus === 2,
    title: row.recordStatus === 1 ? '还没确认，无需撤回' : '记录已作废，不能撤回'
  },
  {
    key: 'invalidate',
    label: '作废',
    enabled: row.recordStatus !== 3,
    title: '记录已作废'
  }
]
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
</style>