<template>
  <section aria-label="Tagger 记录">
    <DataTablePage
      title="Tagger 记录"
      description="按 Clip 与 Tagger 查询最新达成状态和最近一次执行结果"
    >
      <template #filter>
        <el-form :model="query" inline @submit.prevent="search">
          <el-form-item label="Clip No">
            <el-input
              v-model="query.clipNo"
              name="clipNo"
              autocomplete="off"
              clearable
              placeholder="精确查询"
              class="!w-210px"
              @keyup.enter="search"
            />
          </el-form-item>
          <el-form-item label="Tagger">
            <el-select
              v-model="query.taggerId"
              clearable
              filterable
              placeholder="全部 Tagger"
              class="!w-220px"
            >
              <el-option
                v-for="item in taggers"
                :key="item.id"
                :value="item.id"
                :label="`${item.taggerName || item.taggerCode}（${item.taggerCode}）`"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="尝试状态">
            <el-select
              v-model="query.attemptStatus"
              clearable
              placeholder="全部状态"
              class="!w-160px"
            >
              <el-option v-for="item in attemptStatuses" :key="item" :label="item" :value="item" />
            </el-select>
          </el-form-item>
          <el-form-item class="portal-filter-actions"
          ><el-button type="primary" native-type="submit">查询</el-button
          ><el-button @click="reset">重置</el-button></el-form-item
          >
        </el-form>
      </template>
      <template #default="{ tableHeight }"><el-table border :height="tableHeight" v-loading="loading" :data="rows" :row-key="recordRowKey">
        <el-table-column label="Clip No" min-width="140" fixed="left">
          <template #default="{ row }"
          ><a
            class="link-button"
            :href="detailHref(row.clipNo)"
            @click.prevent="emit('open-detail', row.clipNo)"
          >{{ row.clipNo }}</a
          ></template
          >
        </el-table-column>
        <el-table-column label="Tagger" min-width="150"
        ><template #default="{ row }">{{
          row.taggerName || row.taggerCode || `#${row.taggerId}`
        }}</template></el-table-column
        >
        <el-table-column prop="sourceType" label="来源" min-width="120"
        ><template #default="{ row }"
        ><el-tag class="portal-status-chip" v-if="row.sourceType" effect="light">{{ row.sourceType }}</el-tag
        ><span v-else>-</span></template
        ></el-table-column
        >
        <el-table-column prop="achievedVersion" label="已达成版本" min-width="120"
        ><template #default="{ row }">{{ row.achievedVersion || '-' }}</template></el-table-column
        >
        <el-table-column label="达成时间" min-width="165"
        ><template #default="{ row }">{{ formatTime(row.achievedAt) }}</template></el-table-column
        >
        <el-table-column prop="attemptVersion" label="尝试版本" min-width="110"
        ><template #default="{ row }">{{ row.attemptVersion || '-' }}</template></el-table-column
        >
        <el-table-column label="尝试状态" min-width="120"
        ><template #default="{ row }"
        ><el-tag class="portal-status-chip" :type="statusType(row.attemptStatus)">{{
          row.attemptStatus || '-'
        }}</el-tag></template
        ></el-table-column
        >
        <el-table-column prop="attemptErrorCode" label="错误码" min-width="150"
        ><template #default="{ row }"
        ><el-tag class="portal-status-chip" v-if="row.attemptErrorCode" type="danger">{{ row.attemptErrorCode }}</el-tag
        ><span v-else>-</span></template
        ></el-table-column
        >
        <el-table-column prop="attemptRunId" label="Run" min-width="150"
        ><template #default="{ row }">{{ row.attemptRunId || '-' }}</template></el-table-column
        >
        <el-table-column prop="failCount" label="失败次数" width="100"
        ><template #default="{ row }">{{ row.failCount ?? '-' }}</template></el-table-column
        >
        <el-table-column label="更新时间" min-width="165"
        ><template #default="{ row }">{{ formatTime(row.updatedAt) }}</template></el-table-column
        >
        <el-table-column label="操作" width="90" fixed="right"
        ><template #default="{ row }"
        ><el-button link type="primary" @click="emit('open-detail', row.clipNo)"
        >详情</el-button
        ></template
        ></el-table-column
        >
        <template #empty><el-empty description="没有匹配的 Tagger 记录" /></template>
      </el-table></template>
      <template #pagination><Pagination
        :total="total"
        v-model:page="query.pageNum"
        v-model:limit="query.pageSize"
        @pagination="load"
      /></template>
    </DataTablePage>
  </section>
</template>

<script setup lang="ts">
import DataTablePage from '@/components/DataTablePage/index.vue'
import { onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  getClipTagStatusPage,
  getTaggerPage,
  type ClipTagStatusVO,
  type TaggerVO
} from '@/api/data/tagger'
const emit = defineEmits<{ 'open-detail': [clipNo: string] }>()
const route = useRoute()
const router = useRouter()
const detailHref = (clipNo: string) =>
  router.resolve({ path: route.path, query: { view: 'detail', clipNo } }).href
const rows = ref<ClipTagStatusVO[]>([])
const taggers = ref<TaggerVO[]>([])
const total = ref(0)
const loading = ref(false)
const attemptStatuses = [
  'SUCCESS',
  'DISPATCHED',
  'RUNNING',
  'PENDING',
  'FAILED',
  'TIMEOUT',
  'CANCELLED',
  'SKIPPED'
]
const query = reactive({
  clipNo: '',
  taggerId: undefined as number | undefined,
  attemptStatus: '',
  pageNum: 1,
  pageSize: 20
})
/** 每行是一个 (clip, tagger) 最新态，clipNo 本身并不唯一。 */
const recordRowKey = (row: ClipTagStatusVO) => `${row.clipNo}-${row.taggerId}`
const statusType = (value?: string) =>
  value === 'SUCCESS'
    ? 'success'
    : ['FAILED', 'TIMEOUT'].includes(value || '')
      ? 'danger'
      : ['RUNNING', 'DISPATCHED'].includes(value || '')
        ? 'primary'
        : 'info'
const formatTime = (value?: string | number) =>
  value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '-'
const load = async () => {
  loading.value = true
  try {
    const data = await getClipTagStatusPage({ ...query })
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
  Object.assign(query, { clipNo: '', taggerId: undefined, attemptStatus: '', pageNum: 1 })
  load()
}
onMounted(async () => {
  const data = await getTaggerPage({ pageNum: 1, pageSize: 100 })
  taggers.value = data.rows
  await load()
})
</script>
