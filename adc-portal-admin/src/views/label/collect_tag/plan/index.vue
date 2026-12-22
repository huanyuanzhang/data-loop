<template>
  <div class="ds-detail">
    <DataTablePage>
      <template #filter>
        <div class="ds-header-main">
          <div class="ds-title-row">
            <div class="ds-title-text">
              <h2>打标计划</h2>
              <p class="ds-page-sub">圈选标签后直接生成共享链接，无需另建集合或发布</p>
            </div>
            <div class="ds-actions">
              <button class="ds-btn primary" type="button" @click="openCreate">
                <span class="ds-btn-plus">+</span>圈选标签并生成链接
              </button>
            </div>
          </div>
        </div>

        <div class="ds-header-filter">
          <div class="ds-filter-grid">
            <div class="ds-filter-item">
              <label>计划名称</label>
              <input v-model="queryParams.planName" class="ds-input" placeholder="支持模糊匹配" @keyup.enter="handleQuery" />
            </div>
            <div class="ds-filter-item">
              <label>状态</label>
              <select v-model="queryParams.planStatus" class="ds-select">
                <option v-for="o in PLAN_STATUS_OPTIONS" :key="String(o.value)" :value="o.value">{{ o.label }}</option>
              </select>
            </div>
            <div class="ds-filter-item">
              <label>计划号</label>
              <input v-model="queryParams.planNo" class="ds-input" placeholder="精确匹配" @keyup.enter="handleQuery" />
            </div>
          </div>
          <div class="ds-filter-btns">
            <button class="ds-btn" type="button" @click="resetQuery">重置</button>
            <button class="ds-btn primary" type="button" @click="handleQuery">查询</button>
          </div>
        </div>
      </template>
      <template #default="{ tableHeight }"><el-table border
        :height="tableHeight"
        v-loading="loading"
        :data="list"
        empty-text="没有符合条件的打标计划，请调整筛选条件或创建计划"
      >
        <el-table-column label="计划号" width="420">
          <template #default="{ row }"><span class="ds-mono">{{ row.planNo }}</span></template>
        </el-table-column>
        <el-table-column label="计划名称" prop="planName" min-width="140" show-overflow-tooltip />
        <el-table-column label="本计划标签" width="240">
          <template #default="{ row }">{{ row.itemCount }} 个标签值</template>
        </el-table-column>
        <el-table-column label="车辆数" width="180">
          <template #default="{ row }">{{ row.vehicleScope.length }} 辆</template>
        </el-table-column>
        <el-table-column label="日期范围" min-width="220">
          <template #default="{ row }">{{ formatDate(row.dateFrom) }} ~ {{ formatDate(row.dateTo) }}</template>
        </el-table-column>
        <el-table-column label="状态" width="180">
          <template #default="{ row }">
            <span class="ds-tag" :class="PLAN_STATUS_TAG_CLASS[row.planStatus]">
              {{ PLAN_STATUS_TEXT[row.planStatus] }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="150" fixed="right">
          <template #default="{ row }">
            <div class="ds-table-action">
              <el-tooltip content="编辑" placement="top">
                <button class="ds-icon-btn" type="button" @click="openEdit(row)">
                  <Icon icon="ep:edit" />
                </button>
              </el-tooltip>
              <el-tooltip content="详情" placement="top">
                <button class="ds-icon-btn" type="button" @click="goDetail(row)">
                  <Icon icon="ep:view" />
                </button>
              </el-tooltip>
              <el-tooltip content="复制链接" placement="top">
                <button class="ds-icon-btn" type="button" @click="copyLink(row)">
                  <Icon icon="ep:link" />
                </button>
              </el-tooltip>
              <el-tooltip content="打开链接" placement="top">
                <button
                  class="ds-icon-btn"
                  type="button"
                  :disabled="row.planStatus === 5"
                  @click="openLink(row)"
                >
                  <Icon icon="ep:top-right" />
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

    <CollectPlanCreateDialog v-model="createVisible" :edit-id="editId" @created="onCreated" />
  </div>
</template>

<script setup lang="ts">
import DataTablePage from '@/components/DataTablePage/index.vue'
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import '../collect-tag.scss'
import type { CollectPlan } from '@/types/label/collect-tag'
import { usePlanList } from '../composables/usePlanList'
import { PLAN_STATUS_TEXT, PLAN_STATUS_TAG_CLASS, PLAN_STATUS_OPTIONS } from '../constants'
import { buildShareLink, formatDate } from '../formatters'
import CollectPlanCreateDialog from '../components/CollectPlanCreateDialog.vue'

defineOptions({ name: 'CollectTagPlanList' })

const router = useRouter()

const { loading, list, total, queryParams, fetchList, handleQuery, resetQuery, copyLink } =
  usePlanList()

const createVisible = ref(false)
const editId = ref<number>()

onMounted(() => fetchList())

const openCreate = () => {
  editId.value = undefined
  createVisible.value = true
}

const openEdit = (row: CollectPlan) => {
  editId.value = row.id
  createVisible.value = true
}

const onCreated = () => {
  editId.value = undefined
  fetchList()
}

const totalPages = computed(() => Math.max(1, Math.ceil(total.value / queryParams.value.pageSize)))

const canPrev = computed(() => queryParams.value.pageNo > 1)

const canNext = computed(() => queryParams.value.pageNo < totalPages.value)

// 页码序列（对齐设计稿：当前页前后各 2 页）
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

const goDetail = (row: CollectPlan) => router.push({ name: 'CollectTagPlanDetail', query: { id: row.id } })

const openLink = (row: CollectPlan) => {
  if (row.planStatus === 5) return
  window.open(buildShareLink(row.planNo), '_blank')
}
</script>

<style scoped>
.ds-btn-plus {
  font-size: var(--app-font-size-card);
  line-height: 1;
  margin-right: var(--app-space-2);
}
</style>