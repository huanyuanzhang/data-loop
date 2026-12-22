<template>
  <div class="version-page">
    <ContentWrap class="stats-panel">
      <div class="stats-row">
        <div v-for="s in STATS_CONFIG" :key="s.key" class="stat-card">
          <div class="stat-icon" :style="{ background: s.bg, color: s.color }">
            <Icon :icon="s.icon" />
          </div>
          <div class="stat-body">
            <span class="stat-label">{{ s.label }}</span>
            <span class="stat-value">{{ stats[s.key] }}</span>
          </div>
        </div>
      </div>
    </ContentWrap>

    <DataTablePage
      title="版本管理"
      description="标签树版本全生命周期管理：草稿 → 提交审核 → 审核通过 → 发布上线"
    >
      <template #filter>
        <el-form :model="queryParams" inline @submit.prevent="handleQuery">
          <el-form-item label="版本号">
            <el-input
              v-model="queryParams.versionCode"
              placeholder="搜索版本号"
              clearable
              class="!w-200px"
              @keyup.enter="handleQuery"
            />
          </el-form-item>
          <el-form-item label="版本名称">
            <el-input
              v-model="queryParams.versionName"
              placeholder="搜索版本名称"
              clearable
              class="!w-200px"
              @keyup.enter="handleQuery"
            />
          </el-form-item>
          <el-form-item label="状态">
            <el-select
              v-model="queryParams.status"
              placeholder="全部状态"
              clearable
              class="!w-160px"
            >
              <el-option
                v-for="s in STATUS_OPTIONS"
                :key="s.value"
                :label="s.label"
                :value="s.value"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="是否生效">
            <el-select v-model="queryParams.isActive" placeholder="全部" clearable class="!w-140px">
              <el-option label="生效中" :value="1" />
              <el-option label="未生效" :value="0" />
            </el-select>
          </el-form-item>
          <el-form-item class="portal-filter-actions">
            <el-button type="primary" @click="handleQuery">查询</el-button>
            <el-button @click="resetQuery">重置</el-button>
          </el-form-item>
        </el-form>
      </template>

      <template #default="{ tableHeight }">
        <el-table
          :height="tableHeight"
          v-loading="loading"
          border
          :data="list"
          row-key="versionCode"
        >
          <el-table-column label="版本号" min-width="170">
            <template #default="{ row }">
              <el-link type="primary" @click="handleViewTree(row)">{{ row.versionCode }}</el-link>
            </template>
          </el-table-column>
          <el-table-column
            label="版本名称"
            prop="versionName"
            min-width="180"
            show-overflow-tooltip
          />
          <el-table-column label="状态" width="110" align="center">
            <template #default="{ row }">
              <el-tag
                class="portal-status-chip"
                :type="statusChipType(row.status)"
                effect="light"
              >{{ STATUS_MAP[row.status ?? 0]?.text }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="生效" width="110" align="center">
            <template #default="{ row }">
              <el-tag
                v-if="row.isActive === 1"
                class="portal-status-chip"
                type="success"
                effect="light"
              >当前生效</el-tag>
              <span v-else>-</span>
            </template>
          </el-table-column>
          <el-table-column label="说明" prop="description" min-width="220" show-overflow-tooltip />
          <el-table-column label="创建人" prop="creator" width="130" show-overflow-tooltip />
          <el-table-column label="创建时间" width="180">
            <template #default="{ row }">{{ formatTime(row.createTime) }}</template>
          </el-table-column>
          <el-table-column label="操作" width="220" fixed="right">
            <template #default="{ row }">
              <el-button link type="primary" @click="handleViewDiff(row)">详情</el-button>
              <el-button
                v-if="row.status === 0"
                link
                type="primary"
                @click="handleSubmitReview(row)"
              >提交审核</el-button>
              <el-button v-if="row.status === 1" link type="success" @click="handleApprove(row)"
              >审核</el-button>
              <el-button
                v-if="row.status === 2"
                link
                type="warning"
                @click="handleRequestOffline(row)"
              >下线</el-button>
              <el-button v-if="row.status === 0" link type="danger" @click="handleDeprecate(row)"
              >废弃</el-button>
              <el-button
                v-if="[3, 4].includes(row.status ?? -1)"
                link
                type="primary"
                @click="handleRollback(row)"
              >回滚</el-button>
            </template>
          </el-table-column>
          <template #empty><el-empty description="暂无版本数据" /></template>
        </el-table>
      </template>

      <template #pagination>
        <Pagination
          :total="total"
          v-model:page="queryParams.pageNo"
          v-model:limit="queryParams.pageSize"
          @pagination="loadTableData"
        />
      </template>
    </DataTablePage>

    <VersionDetailDialog ref="detailDialogRef" @approve="handleDialogApprove" @reject="handleDialogReject" />
    <VersionTreeDialog ref="treeDialogRef" />
  </div>
</template>

<script lang="ts" setup>
import { useUrlTableState } from '@/hooks/web/useUrlTableState'
import DataTablePage from '@/components/DataTablePage/index.vue'
import { computed, ref, h, onMounted, onActivated } from 'vue'
import dayjs from 'dayjs'
import { ElMessageBox, ElInput } from 'element-plus'
import type { VersionVO, VersionPageParams } from '@/types/label/version'
import {
  getVersionPage,
  submitReview,
  reviewVersion,
  deprecateVersion,
  requestOffline,
  rollbackVersion,
} from '@/api/label/version'
import VersionDetailDialog from './components/VersionDetailDialog.vue'
import VersionTreeDialog from './components/VersionTreeDialog.vue'

defineOptions({ name: 'LabelVersion' })

const message = useMessage()

function formatTime(ts: number | string | null | undefined): string {
  if (ts === null || ts === undefined || ts === '') return '-'
  const n = typeof ts === 'number' ? ts : Number(ts)
  if (isNaN(n)) return String(ts)
  return dayjs(n).format('YYYY-MM-DD HH:mm:ss')
}

const STATUS_MAP: Record<number, { text: string; color: string; gradient: string; tagBg: string; tagColor: string }> = {
  0: { text: '草稿', color: 'var(--app-color-primary)', gradient: 'linear-gradient(180deg, var(--app-color-primary), var(--app-color-primary))', tagBg: 'var(--app-color-text-quaternary)', tagColor: 'var(--app-color-primary)' },
  1: { text: '待审核', color: 'var(--app-color-warning)', gradient: 'linear-gradient(180deg, var(--app-color-warning), var(--app-color-warning))', tagBg: 'var(--app-color-warning-bg)', tagColor: 'var(--app-color-warning)' },
  2: { text: '已发布', color: 'var(--app-color-success)', gradient: 'linear-gradient(180deg, var(--app-color-success), var(--app-color-success))', tagBg: 'var(--app-color-success-bg)', tagColor: 'var(--app-color-success)' },
  3: { text: '已驳回', color: 'var(--app-color-error)', gradient: 'linear-gradient(180deg, var(--app-color-error), var(--app-color-error))', tagBg: 'var(--app-color-white)', tagColor: 'var(--app-color-error)' },
  4: { text: '已废弃', color: 'var(--app-color-text-secondary)', gradient: 'linear-gradient(180deg, var(--app-color-bg-container), var(--app-color-bg-container))', tagBg: 'var(--app-color-text-quaternary)', tagColor: 'var(--app-color-text-secondary)' },
}

const STATUS_OPTIONS = [
  { label: '草稿', value: 0 },
  { label: '待审核', value: 1 },
  { label: '已发布', value: 2 },
  { label: '已驳回', value: 3 },
  { label: '已废弃', value: 4 },
]

const STATS_CONFIG = [
  { key: 'total', label: '版本总数', icon: 'ep:collection-tag', color: 'var(--app-color-primary)', bg: 'var(--app-color-primary-bg)' },
  { key: 'draft', label: '草稿', icon: 'ep:edit-pen', color: 'var(--app-color-primary)', bg: 'var(--app-color-fill-tertiary)' },
  { key: 'pending', label: '待审核', icon: 'ep:clock', color: 'var(--app-color-warning)', bg: 'var(--app-color-warning-bg)' },
  { key: 'published', label: '已发布', icon: 'ep:success-filled', color: 'var(--app-color-success)', bg: 'var(--app-color-success-bg)' },
]

const loading = ref(false)
const total = ref(0)
const list = ref<VersionVO[]>([])
const queryParams = reactive({
  pageNo: 1,
  pageSize: 20,
  versionCode: '',
  versionName: '',
  status: undefined as number | undefined,
  isActive: undefined as number | undefined,
})
const stats = computed(() => {
  const all = list.value
  return {
    total: total.value,
    draft: all.filter(v => v.status === 0).length,
    pending: all.filter(v => v.status === 1).length,
    published: all.filter(v => v.status === 2).length,
  }
})

const { syncToUrl: syncTableToUrl, reset: resetTableState } = useUrlTableState(queryParams, { numberKeys: ['status', 'isActive'], onRestore: () => { void loadTableData() } })

const loadTableData = async () => {
  syncTableToUrl()
  loading.value = true
  try {
    const params: VersionPageParams = {
      pageNo: queryParams.pageNo,
      pageSize: queryParams.pageSize,
    }
    if (queryParams.versionCode) params.versionCode = queryParams.versionCode
    if (queryParams.versionName) params.versionName = queryParams.versionName
    if (queryParams.status !== undefined) params.status = queryParams.status
    if (queryParams.isActive !== undefined) params.isActive = queryParams.isActive
    const res = await getVersionPage(params)
    list.value = res.records || []
    total.value = res.total || 0
  } finally {
    loading.value = false
  }
}

const handleQuery = () => {
  queryParams.pageNo = 1
  loadTableData()
}

const resetQuery = () => {
  resetTableState()
  queryParams.versionCode = ''
  queryParams.versionName = ''
  queryParams.status = undefined
  queryParams.isActive = undefined
  queryParams.pageNo = 1
  loadTableData()
}

const handleSubmitReview = async (row: VersionVO) => {
  if (!row.versionCode) return
  try {
    await message.confirm('确认提交该版本审核？')
    await submitReview(row.versionCode)
    message.success('已提交审核')
    loadTableData()
  } catch {}
}

const handleApprove = (row: VersionVO) => {
  detailDialogRef.value?.open(row, 'review')
}

const handleReject = (row: VersionVO) => {
  detailDialogRef.value?.open(row, 'review')
}

// 弹框内审核通过
const handleDialogApprove = async (row: VersionVO) => {
  if (!row.versionCode) return
  try {
    await reviewVersion({ versionCode: row.versionCode, approved: true, rejectReason: '' })
    message.success('审核通过')
    detailDialogRef.value?.close()
    loadTableData()
  } catch (e) {
    console.error('[VersionPage] handleDialogApprove error:', e)
  }
}

// 弹框内驳回
const handleDialogReject = async (row: VersionVO) => {
  if (!row.versionCode) return
  const reason = ref('')
  try {
    // 多行输入弹框（驳回原因非必填）
    await ElMessageBox({
      title: '驳回版本',
      message: () =>
        h('div', { style: 'width: 100%;' }, [
          h('p', { style: 'margin: 0 0 12px; font-size: 13px; color: var(--app-color-text-secondary); line-height: 1.5;' }, '请输入驳回原因（选填）：'),
          h(ElInput, {
            type: 'textarea',
            rows: 5,
            maxlength: 200,
            showWordLimit: true,
            resize: 'none',
            placeholder: '请输入驳回原因，最多 200 字',
            style: 'width: 100%;',
            modelValue: reason.value,
            'onUpdate:modelValue': (val: string) => { reason.value = val }
          })
        ]),
      confirmButtonText: '确定',
      cancelButtonText: '取消',
      showCancelButton: true,
      customClass: 'reject-reason-dialog'
    })
    await reviewVersion({ versionCode: row.versionCode, approved: false, rejectReason: reason.value })
    message.success('已驳回')
    detailDialogRef.value?.close()
    loadTableData()
  } catch (e) {
    // 用户取消，忽略
  }
}

const handleDeprecate = async (row: VersionVO) => {
  if (!row.versionCode) return
  try {
    await message.confirm('确认废弃该版本？')
    await deprecateVersion(row.versionCode)
    message.success('已废弃')
    loadTableData()
  } catch {}
}

// 回滚版本（已驳回/废弃状态 → 草稿状态）
const handleRollback = async (row: VersionVO) => {
  if (!row.versionCode) return
  try {
    await message.confirm('确认回滚该版本？回滚后版本将变为草稿状态。')
    await rollbackVersion(row.versionCode)
    message.success('已回滚')
    loadTableData()
  } catch (e) {
    if (e !== 'cancel') {
      console.error('[VersionPage] handleRollback error:', e)
    }
  }
}

const handleRequestOffline = async (row: VersionVO) => {
  if (!row.versionCode) return
  try {
    await message.confirm('确认下线该版本？')
    await requestOffline(row.versionCode)
    message.success('下线成功')
    loadTableData()
  } catch {}
}

const detailDialogRef = ref()
const treeDialogRef = ref()
const handleViewDiff = (row: VersionVO) => {
  detailDialogRef.value?.open(row, 'view')
}

// 查看版本的目录树
const handleViewTree = (row: VersionVO) => {
  treeDialogRef.value?.open(row)
}

const statusChipType = (
  status?: number
): 'primary' | 'success' | 'info' | 'warning' | 'danger' => {
  switch (status) {
    case 1:
      return 'warning'
    case 2:
      return 'success'
    case 3:
      return 'danger'
    case 4:
      return 'info'
    default:
      return 'primary'
  }
}

onMounted(() => {
  loadTableData()
})

onActivated(() => {
  loadTableData()
})
</script>

<style scoped lang="scss">
.version-page {
  display: flex;
  flex-direction: column;
}

.stats-panel {
  margin-bottom: var(--app-space-12);
}

.stats-row {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--app-space-12);
}

.stat-card {
  display: flex;
  align-items: center;
  gap: var(--app-space-12);
  padding: var(--app-space-12) var(--app-space-16);
  background: var(--app-color-fill-alter);
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);
}

.stat-icon {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  font-size: var(--app-font-size-xl);
  border-radius: var(--app-radius);
}

.stat-body {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-2);
  min-width: 0;
}

.stat-label {
  color: var(--app-color-text-secondary);
  font-size: var(--app-font-size-description);
  line-height: var(--app-line-height-description);
}

.stat-value {
  color: var(--app-color-text);
  font-size: var(--app-font-size-heading-3);
  line-height: 1.2;
  font-weight: var(--app-font-weight-strong);
  font-variant-numeric: tabular-nums;
}

@media (max-width: 1200px) {
  .stats-row {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 768px) {
  .stats-row {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>

<style lang="scss">
/* 驳回原因弹框样式（非 scoped，作用于 ElMessageBox body） */
.reject-reason-dialog {
  width: 520px;
  max-width: 90vw;

  .el-message-box__header {
    padding: var(--app-space-12) var(--app-space-12) 0;
  }

  .el-message-box__title {
    font-size: var(--app-font-size-lg);
    font-weight: 600;
    color: var(--app-color-text);
  }

  .el-message-box__content {
    padding: var(--app-space-12) var(--app-space-12) var(--app-space-20);

    .el-message-box__message {
      width: 100%;

      p {
        margin: 0 0 var(--app-space-12);
        font-size: var(--app-font-size-description);
        color: var(--app-color-text-secondary);
        line-height: var(--app-line-height);
      }
    }
  }

  .el-textarea {
    width: 100%;

    .el-textarea__inner {
      width: 100%;
      min-height: 120px !important;
      padding: var(--app-space-10) var(--app-space-12);
      font-size: var(--app-font-size-description);
      line-height: var(--app-line-height);
      border-radius: var(--app-radius);
      box-shadow: var(--app-shadow-none);
      transition: box-shadow 0.2s;
      resize: none;

      &:hover {
        box-shadow: var(--app-shadow-none);
      }

      &:focus {
        box-shadow: 0 0 0 1px var(--app-color-primary) inset;
      }
    }
  }

  .el-message-box__btns {
    padding: 0 var(--app-space-12) var(--app-space-8);

    .el-button {
      min-width: 80px;
      border-radius: var(--app-radius);
    }
  }
}
</style>
