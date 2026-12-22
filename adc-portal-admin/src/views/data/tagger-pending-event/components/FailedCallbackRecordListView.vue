<template>
  <section aria-label="失败回调记录">
    <DataTablePage
      title="失败回调记录"
      description="Tagger 回调到达记录中执行失败（exec_status=FAILED）的明细；Tagger 编码、Clip 编号精确匹配，错误信息按前缀过滤，最新到达在前"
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
            <el-input v-model="query.clipNo" clearable placeholder="精确匹配" @keyup.enter="search" />
          </el-form-item>
          <el-form-item label="错误信息">
            <el-input
              v-model="query.errorMessage"
              clearable
              placeholder="前缀匹配，如 standardization output is missing"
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
          <el-button :loading="loading" @click="load">刷新</el-button>
        </div>
      </template>
      <template #default="{ tableHeight }"
      ><el-table :height="tableHeight" v-loading="loading" :data="rows" row-key="id" border>
        <el-table-column prop="id" label="ID" width="80" />
        <el-table-column label="Clip 编号" min-width="150" show-overflow-tooltip>
          <template #default="{ row }">{{ row.clipNo || '-' }}</template>
        </el-table-column>
        <el-table-column label="Tagger 编码" min-width="150" show-overflow-tooltip>
          <template #default="{ row }">{{ row.taggerCode || '-' }}</template>
        </el-table-column>
        <el-table-column label="执行状态" width="95">
          <template #default="{ row }">
            <el-tag
              class="portal-status-chip"
              :type="
                row.execStatus === 'FAILED'
                  ? 'danger'
                  : row.execStatus === 'SUCCESS'
                    ? 'success'
                    : 'info'
              "
              effect="light"
            >{{ row.execStatus || '-' }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="平台状态" width="110" show-overflow-tooltip>
          <template #default="{ row }">{{ row.resultStatus || '-' }}</template>
        </el-table-column>
        <el-table-column label="错误码" min-width="160" show-overflow-tooltip>
          <template #default="{ row }">{{ row.errorCode || '-' }}</template>
        </el-table-column>
        <el-table-column label="错误信息" min-width="320" show-overflow-tooltip>
          <template #default="{ row }">{{ row.errorMessage || '-' }}</template>
        </el-table-column>
        <el-table-column label="实际版本" width="110">
          <template #default="{ row }">{{ row.actualVersion || '-' }}</template>
        </el-table-column>
        <el-table-column label="Pipeline" min-width="135" show-overflow-tooltip>
          <template #default="{ row }">{{ row.pipelineId || '-' }}</template>
        </el-table-column>
        <el-table-column label="pipelineRunId" min-width="135" show-overflow-tooltip>
          <template #default="{ row }">{{ row.pipelineRunId || '-' }}</template>
        </el-table-column>
        <el-table-column label="到达时间" min-width="165">
          <template #default="{ row }">{{ formatTime(row.createdAt) }}</template>
        </el-table-column>
        <template #empty><el-empty description="暂无失败回调记录" /></template>
      </el-table></template>
      <template #pagination>
        <Pagination
          :total="total"
          v-model:page="query.pageNum"
          v-model:limit="query.pageSize"
          @pagination="load"
        />
      </template>
    </DataTablePage>
  </section>
</template>

<script setup lang="ts">
import DataTablePage from '@/components/DataTablePage/index.vue'
import { useUrlTableState } from '@/hooks/web/useUrlTableState'
import { onMounted, reactive, ref } from 'vue'
import { getTaggerCallbackRecordPage, type TaggerCallbackRecordVO } from '@/api/data/tagger'

const rows = ref<TaggerCallbackRecordVO[]>([])
const total = ref(0)
const loading = ref(false)
const query = reactive({
  taggerCode: '',
  clipNo: '',
  errorMessage: '',
  pageNum: 1,
  pageSize: 20
})

const formatTime = (value?: string | number) =>
  value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '-'

const { syncToUrl: syncTableToUrl, reset: resetTableState } = useUrlTableState(query, {
  onRestore: () => {
    void load()
  }
})

const load = async () => {
  syncTableToUrl()
  loading.value = true
  try {
    const data = await getTaggerCallbackRecordPage({
      taggerCode: query.taggerCode.trim() || undefined,
      clipNo: query.clipNo.trim() || undefined,
      errorMessage: query.errorMessage.trim() || undefined,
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
  query.pageNum = 1
  load()
}
const reset = () => {
  resetTableState()
  Object.assign(query, { taggerCode: '', clipNo: '', errorMessage: '', pageNum: 1 })
  load()
}

onMounted(load)
</script>
