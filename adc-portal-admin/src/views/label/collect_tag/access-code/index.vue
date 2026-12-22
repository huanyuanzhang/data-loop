<template>
  <div class="ds-detail">
    <DataTablePage>
      <template #filter>
        <div class="ds-header-main">
          <div class="ds-title-row">
            <div class="ds-title-text">
              <h2>人员访问码</h2>
              <p class="ds-page-sub">人员访问码独立于计划，可访问多个计划；在此统一生成、查看和停用</p>
            </div>
            <div class="ds-actions">
              <button class="ds-btn primary" type="button" @click="openCreate">
                <span class="ds-btn-plus">+</span>生成访问码
              </button>
            </div>
          </div>
        </div>
        <div class="ds-header-filter">
          <div class="ds-filter-grid">
            <div class="ds-filter-item">
              <label>打标人员</label>
              <input v-model="queryParams.tagger" class="ds-input" placeholder="支持模糊匹配" @keyup.enter="handleQuery" />
            </div>
            <div class="ds-filter-item">
              <label>状态</label>
              <select v-model="queryParams.codeStatus" class="ds-select">
                <option v-for="o in CODE_STATUS_OPTIONS" :key="String(o.value)" :value="o.value">{{ o.label }}</option>
              </select>
            </div>
          </div>
          <div class="ds-filter-btns">
            <button class="ds-btn" type="button" @click="resetQuery">重置</button>
            <button class="ds-btn primary" type="button" @click="handleQuery">查询</button>
          </div>
        </div>
      </template>
      <template #default="{ tableHeight }"><el-table border :height="tableHeight" v-loading="loading" :data="list" empty-text="没有符合条件的人员访问码，请调整筛选条件或生成访问码">
        <el-table-column label="打标人员" min-width="160" prop="tagger" show-overflow-tooltip />
        <el-table-column label="访问码" min-width="220">
          <template #default="{ row }">
            <span class="code-cell">
              <span class="ds-mono code-text">{{ revealed.has(row.id) ? row.accessCode : '••••••••••' }}</span>
              <button class="ds-link-btn" type="button" @click="toggleReveal(row.id)">
                {{ revealed.has(row.id) ? '隐藏' : '显示' }}
              </button>
              <button class="ds-link-btn" type="button" @click="copyCode(row)">复制</button>
            </span>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="180">
          <template #default="{ row }">
            <span class="ds-tag" :class="CODE_STATUS_TAG_CLASS[row.codeStatus]">
              {{ CODE_STATUS_TEXT[row.codeStatus] }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="过期时间" width="360">
          <template #default="{ row }">{{ formatDateTime(row.expireTime) }}</template>
        </el-table-column>
        <el-table-column label="最后使用" width="340">
          <template #default="{ row }">
            <span v-if="row.lastUsedTime">{{ formatDateTime(row.lastUsedTime) }}</span>
            <span v-else class="ds-muted">未使用</span>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="220" fixed="right">
          <template #default="{ row }">
            <div class="ds-table-action">
              <el-tooltip content="编辑" placement="top">
                <button class="ds-icon-btn" type="button" @click="openEdit(row)">
                  <Icon icon="ep:edit" />
                </button>
              </el-tooltip>
              <el-tooltip v-if="row.codeStatus === 1" content="停用" placement="top">
                <button class="ds-icon-btn" type="button" @click="disableCode(row)">
                  <Icon icon="ep:circle-close" />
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

    <AccessCodeCreateDialog
      v-model="createVisible"
      :submitting="submitting"
      :edit="editData"
      @submit="onSubmit"
    />
  </div>
</template>

<script setup lang="ts">
import DataTablePage from '@/components/DataTablePage/index.vue'
import { computed, onMounted, reactive, ref } from 'vue'
import { useMessage } from '@/hooks/web/useMessage'
import '../collect-tag.scss'
import type { AccessCode } from '@/types/label/collect-tag'
import { useAccessCode } from '../composables/useAccessCode'
import { CODE_STATUS_TEXT, CODE_STATUS_TAG_CLASS, CODE_STATUS_OPTIONS } from '../constants'
import { copyText, formatDateTime } from '../formatters'
import AccessCodeCreateDialog from '../components/AccessCodeCreateDialog.vue'

defineOptions({ name: 'CollectTagAccessCodeList' })

const message = useMessage()

const { loading, list, total, queryParams, fetchList, handleQuery, resetQuery, saveCode, disableCode } =
  useAccessCode()

const createVisible = ref(false)
const submitting = ref(false)
const editData = ref<{ id: number; tagger: string; expireTime: string } | null>(null)
const revealed = reactive(new Set<number>())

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

const openCreate = () => {
  editData.value = null
  createVisible.value = true
}

const openEdit = (row: AccessCode) => {
  editData.value = { id: row.id, tagger: row.tagger, expireTime: formatDateTime(row.expireTime) }
  createVisible.value = true
}

const toggleReveal = (id: number) => {
  revealed.has(id) ? revealed.delete(id) : revealed.add(id)
}

const copyCode = async (row: AccessCode) => {
  const ok = await copyText(row.accessCode)
  ok ? message.success('访问码已复制') : message.warning('复制失败，请手动复制')
}

const onSubmit = async (payload: { id?: number; tagger: string; expireTime: string }) => {
  submitting.value = true
  try {
    const ok = await saveCode(payload)
    if (ok) createVisible.value = false
  } finally {
    submitting.value = false
  }
}
</script>

<style scoped>
.ds-btn-plus {
  font-size: var(--app-font-size-card);
  line-height: 1;
  margin-right: var(--app-space-2);
}
.code-cell {
  display: inline-flex;
  align-items: center;
  gap: var(--app-space-8);
}
.code-text {
  letter-spacing: 1px;
}
</style>